#nullable enable
using System;
using System.Collections.Concurrent;
using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace GameLearning.Core;

public readonly record struct PendingEffect(string Id, string Name, JObject Params);

/// <summary>
/// Talks to the Game Learning hub with protocol v1 (JSON over WebSocket on 127.0.0.1): the same
/// contract as the Hollow Knight mod. Finds the hub through its discovery file, reconnects on its
/// own, and never blocks the game thread (the game reads the inboxes once per frame).
/// No Terraria code here, so it builds and runs in the tests.
/// </summary>
public sealed class HubConnection
{
    public const string Protocol = "1";
    public const string IntegrationId = "terraria";
    private static readonly TimeSpan RetryDelay = TimeSpan.FromSeconds(5);

    /// <summary>Moments this mod reports (docs/PROTOCOL.md standard names).</summary>
    public static readonly string[] Events =
    {
        "play.started", "play.stopped", "player.died", "player.rested",
        "area.entered", "boss.started", "boss.ended", "npc.talked",
    };

    private readonly Action<string> _log;
    private readonly string _version;
    private readonly BlockingCollection<string> _outbox = new(new ConcurrentQueue<string>(), 256);
    private readonly ConcurrentQueue<PendingEffect> _effects = new();
    private readonly ConcurrentQueue<JObject> _screen = new();
    private volatile bool _connected;
    private bool _playing;

    public HubConnection(Action<string> log, string version)
    {
        _log = log;
        _version = version;
    }

    public bool IsConnected => _connected;

    private volatile JObject? _settings;
    private volatile bool _settingsLocked;
    private int _settingsVersion;

    /// <summary>The app's settings (from "settings"), null until the first message arrives.</summary>
    public JObject? Settings => _settings;
    /// <summary>The parent PIN locks the settings: changes from the game are not sent.</summary>
    public bool SettingsLocked => _settingsLocked;
    /// <summary>The pack's language (from "settings"), null until it arrives or with an older app.</summary>
    public string? Language => _language;
    private volatile string? _language;

    /// <summary>Goes up by one with every "settings" message, so the game sees new values.</summary>
    public int SettingsVersion => Volatile.Read(ref _settingsVersion);

    /// <summary>Sends a message from the question card ("answer", "dismiss").</summary>
    public void Send(JObject message)
    {
        if (!_connected) return;
        _outbox.TryAdd(message.ToString(Newtonsoft.Json.Formatting.None));
    }

    /// <summary>Changes one app setting (the app saves it and applies it a moment later).</summary>
    public void SendSetting(string key, JToken value)
    {
        if (!_connected) return;
        var json = new JObject { ["type"] = "settings.set", ["key"] = key, ["value"] = value };
        _outbox.TryAdd(json.ToString(Newtonsoft.Json.Formatting.None));
    }

    public void Start() => Task.Run(RunAsync);

    /// <summary>The hello this mod sends: who it is and what it can do.</summary>
    public static JObject Hello(string token, string version) => new()
    {
        ["type"] = "hello",
        ["protocol"] = Protocol,
        ["role"] = "game",
        ["token"] = token,
        ["integration"] = new JObject { ["id"] = IntegrationId, ["name"] = "Terraria mod (tModLoader)", ["version"] = version },
        ["game"] = new JObject { ["id"] = "terraria", ["name"] = "Terraria" },
        ["capabilities"] = new JObject
        {
            ["events"] = new JArray(Events),
            ["effects"] = new JArray(Rewards.All),
            // The mod's settings page (Mod Configuration) shows and changes the app's settings.
            ["settingsMenu"] = true,
            // The mod draws the companion next to the player (CompanionSystem); the overlay then
            // hides its own while the questions are in the game.
            ["companion"] = true,
            // The question card drawn in the game (QuestionCard): multiple choice and true / false,
            // in languages Terraria's font can draw. Other questions stay on the app's overlay.
            ["surface"] = new JObject
            {
                ["kind"] = "in-game",
                ["input"] = new JArray("keyboard", "mouse"),
                ["audio"] = false,
                ["questionKinds"] = new JArray(QuestionCard.Kinds),
                ["languages"] = new JArray(QuestionCard.Languages),
            },
        },
    };

    /// <summary>In a world (true) or at the menu. Sent again after every reconnect.</summary>
    public void SetPlaying(bool playing)
    {
        if (playing == _playing) return;
        _playing = playing;
        SendEvent(playing ? "play.started" : "play.stopped");
    }

    public void SendEvent(string name, JObject? data = null)
    {
        if (!_connected) return; // Moments while the hub is away are dropped on purpose.
        var message = new JObject
        {
            ["type"] = "event",
            ["id"] = Guid.NewGuid().ToString(),
            ["name"] = name,
            ["at"] = DateTime.UtcNow.ToString("o"),
        };
        if (data != null) message["data"] = data;
        _outbox.TryAdd(message.ToString(Newtonsoft.Json.Formatting.None));
    }

    public void SendEffectResult(string effectId, string status, string? message)
    {
        var json = new JObject { ["type"] = "effect.result", ["effectId"] = effectId, ["status"] = status };
        if (message != null) json["message"] = message;
        _outbox.TryAdd(json.ToString(Newtonsoft.Json.Formatting.None));
    }

    public bool TryDequeueEffect(out PendingEffect effect) => _effects.TryDequeue(out effect);

    /// <summary>Messages for the card or the chat: "challenge", "feedback", "lesson", "break", "fact", "reward".</summary>
    public bool TryDequeueScreen(out JObject message) => _screen.TryDequeue(out message!);

    private async Task RunAsync()
    {
        var lastProblem = "";
        while (true)
        {
            try
            {
                await ConnectOnceAsync();
                lastProblem = "";
            }
            catch (Exception e)
            {
                if (e.Message != lastProblem) _log($"Hub not reachable: {e.Message}");
                lastProblem = e.Message;
            }
            _connected = false;
            await Task.Delay(RetryDelay);
        }
    }

    private async Task ConnectOnceAsync()
    {
        var (port, token) = ReadDiscovery();
        using var socket = new ClientWebSocket();
        using var cancel = new CancellationTokenSource();
        await socket.ConnectAsync(new Uri($"ws://127.0.0.1:{port}/"), cancel.Token);
        await SendAsync(socket, Hello(token, _version).ToString(Newtonsoft.Json.Formatting.None), cancel.Token);

        var welcome = JObject.Parse(await ReceiveAsync(socket, cancel.Token));
        if ((string?)welcome["type"] != "welcome")
        {
            throw new InvalidOperationException($"hub refused: {welcome["message"]}");
        }
        _log("Connected to the Game Learning hub.");
        _connected = true;
        if (_playing) SendEvent("play.started");

        var sender = Task.Run(async () =>
        {
            while (!cancel.IsCancellationRequested && socket.State == WebSocketState.Open)
            {
                if (_outbox.TryTake(out var text, 250)) await SendAsync(socket, text, cancel.Token);
            }
        });

        try
        {
            while (socket.State == WebSocketState.Open)
            {
                Route(JObject.Parse(await ReceiveAsync(socket, cancel.Token)));
            }
        }
        finally
        {
            _connected = false;
            cancel.Cancel();
            try { await sender; } catch (OperationCanceledException) { }
            _log("Disconnected from the hub.");
        }
    }

    /// <summary>Sorts one hub message into the right inbox (public for the tests).</summary>
    public void Route(JObject message)
    {
        switch ((string?)message["type"])
        {
            case "effect":
                _effects.Enqueue(new PendingEffect(
                    (string?)message["id"] ?? "",
                    (string?)message["name"] ?? "",
                    message["params"] as JObject ?? new JObject()));
                break;
            case "challenge":
            case "feedback":
            case "fact":
            case "reward":
            case "lesson":
            case "break":
                _screen.Enqueue(message);
                break;
            case "settings":
                if (message["values"] is JObject values)
                {
                    _settingsLocked = (bool?)message["locked"] ?? false;
                    _language = (string?)message["language"] ?? _language;
                    _settings = values;
                    Interlocked.Increment(ref _settingsVersion);
                }
                break;
            case "error":
                _log($"Hub error: {message["message"]}");
                break;
        }
    }

    private static async Task SendAsync(ClientWebSocket socket, string text, CancellationToken token)
    {
        var bytes = Encoding.UTF8.GetBytes(text);
        await socket.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, token);
    }

    private static async Task<string> ReceiveAsync(ClientWebSocket socket, CancellationToken token)
    {
        var buffer = new byte[8192];
        using var stream = new MemoryStream();
        WebSocketReceiveResult result;
        do
        {
            result = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), token);
            if (result.MessageType == WebSocketMessageType.Close) throw new IOException("hub closed the connection");
            stream.Write(buffer, 0, result.Count);
        } while (!result.EndOfMessage);
        return Encoding.UTF8.GetString(stream.ToArray());
    }

    /// <summary>The hub's port and token from %APPDATA%\game-learning\hub.json (or $GAME_LEARNING_HOME).</summary>
    public static (int Port, string Token) ReadDiscovery()
    {
        var home = Environment.GetEnvironmentVariable("GAME_LEARNING_HOME");
        if (string.IsNullOrEmpty(home))
        {
            home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "game-learning");
        }
        var file = Path.Combine(home, "hub.json");
        if (!File.Exists(file)) throw new FileNotFoundException("the hub is not running (no hub.json)");
        var json = JObject.Parse(File.ReadAllText(file));
        return ((int)json["port"]!, (string)json["token"]!);
    }
}
