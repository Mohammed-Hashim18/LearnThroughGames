using System;
using System.Collections.Concurrent;
using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace GameLearning.HollowKnight;

internal readonly struct PendingEffect
{
    public PendingEffect(string id, string name, JObject @params)
    {
        Id = id;
        Name = name;
        Params = @params;
    }

    public string Id { get; }
    public string Name { get; }
    public JObject Params { get; }
}

/// <summary>
/// Talks to the hub with the Game Learning protocol v1 (JSON over WebSocket on 127.0.0.1).
/// Finds the hub through its discovery file, reconnects on its own, and never blocks the game thread.
/// </summary>
internal sealed class HubConnection
{
    private const string Protocol = "1";
    private static readonly TimeSpan RetryDelay = TimeSpan.FromSeconds(5);

    private readonly string[] _effects;
    private readonly string[] _events;
    private readonly Action<string> _log;
    private readonly string _version;
    private readonly BlockingCollection<string> _outbox = new(new ConcurrentQueue<string>(), 256);
    private readonly ConcurrentQueue<PendingEffect> _effectsInbox = new();
    private readonly ConcurrentQueue<JObject> _uiInbox = new();
    private readonly ConcurrentQueue<JObject> _companionInbox = new();
    private volatile bool _connected;

    /// <summary>True while the hub is connected (the question card hides when it is not).</summary>
    public bool IsConnected => _connected;

    public HubConnection(string[] effects, string[] events, Action<string> log, string version)
    {
        _effects = effects;
        _events = events;
        _log = log;
        _version = version;
    }

    public void Start() => Task.Run(RunAsync);

    private bool _playing;

    /// <summary>The companion's current settings (null until connected), for the options menu.</summary>
    public JObject? Settings { get; private set; }
    public bool SettingsLocked { get; private set; }
    /// <summary>The content's language (from "settings"), null with an older app.</summary>
    public string? Language { get; private set; }

    public void SendSetting(string key, JToken value) =>
        Send(new JObject { ["type"] = "settings.set", ["key"] = key, ["value"] = value });

    /// <summary>
    /// In actual play (a save loaded) or at a menu. The hub waits for play before warm-up,
    /// timed questions and study breaks; sent again after every reconnect.
    /// </summary>
    public void SetPlaying(bool playing)
    {
        if (playing == _playing) return;
        _playing = playing;
        SendEvent(playing ? "play.started" : "play.stopped");
    }

    private bool _calm;
    private string _busyReason = "away";

    /// <summary>
    /// Calm-moment timing: the player can take a question now, or not (and why). The hub keeps
    /// questions from the clock or a new area for a calm moment; sent again after every reconnect.
    /// </summary>
    public void SetCalm(bool calm, string reason)
    {
        if (calm == _calm && (calm || reason == _busyReason)) return;
        _calm = calm;
        _busyReason = reason;
        SendCalm();
    }

    private void SendCalm()
    {
        if (_calm) SendEvent("player.calm");
        else SendEvent("player.busy", new JObject { ["reason"] = _busyReason });
    }

    public void SendEvent(string name, JObject? data = null)
    {
        if (!_connected) return; // Events while the hub is away are dropped on purpose: they are moments, not data.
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

    public bool TryDequeueEffect(out PendingEffect effect) => _effectsInbox.TryDequeue(out effect);

    /// <summary>Questions and feedback to show in the game ("challenge", "feedback", "reward"...).</summary>
    public bool TryDequeueUi(out JObject message) => _uiInbox.TryDequeue(out message);

    /// <summary>The same messages plus "reward", for the companion to react to.</summary>
    public bool TryDequeueCompanion(out JObject message) => _companionInbox.TryDequeue(out message);

    /// <param name="sure">The player said "I'm sure" (sent only when true).</param>
    public void SendAnswer(string challengeId, JObject answer, bool sure = false)
    {
        var message = new JObject { ["type"] = "answer", ["challengeId"] = challengeId, ["answer"] = answer };
        if (sure) message["sure"] = true;
        Send(message);
    }

    public void SendBreakSkip(string breakId) =>
        Send(new JObject { ["type"] = "break.skip", ["breakId"] = breakId });

    public void SendLessonDone(string lessonId) =>
        Send(new JObject { ["type"] = "lesson.done", ["lessonId"] = lessonId });

    public void SendHintRequest(string challengeId) =>
        Send(new JObject { ["type"] = "hint.request", ["challengeId"] = challengeId });

    public void SendDismiss(string challengeId) =>
        Send(new JObject { ["type"] = "dismiss", ["challengeId"] = challengeId });

    private void Send(JObject message)
    {
        if (_connected) _outbox.TryAdd(message.ToString(Newtonsoft.Json.Formatting.None));
    }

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
                // Log each distinct problem once, not every 5 seconds.
                if (e.Message != lastProblem) _log($"Hub not reachable: {e.Message}");
                lastProblem = e.Message;
            }
            _connected = false;
            await Task.Delay(RetryDelay);
        }
    }

    private async Task ConnectOnceAsync()
    {
        var discovery = ReadDiscovery();
        using var socket = new ClientWebSocket();
        using var cancel = new CancellationTokenSource();
        await socket.ConnectAsync(new Uri($"ws://127.0.0.1:{discovery.Port}/"), cancel.Token);

        await SendAsync(socket, new JObject
        {
            ["type"] = "hello",
            ["protocol"] = Protocol,
            ["role"] = "game",
            ["token"] = discovery.Token,
            ["integration"] = new JObject { ["id"] = "hollow-knight", ["name"] = "Hollow Knight mod", ["version"] = _version },
            ["game"] = new JObject { ["id"] = "hollow-knight", ["name"] = "Hollow Knight" },
            ["capabilities"] = new JObject
            {
                ["events"] = new JArray(_events),
                ["effects"] = new JArray(_effects),
                // The mod draws questions itself: works in full screen and with a controller.
                ["surface"] = new JObject
                {
                    ["kind"] = "in-game",
                    ["input"] = new JArray("keyboard", "controller"),
                    ["audio"] = false,
                    // Typed answers need a keyboard field; those stay on the app window.
                    ["questionKinds"] = new JArray("multiple-choice", "true-false", "ordering", "matching"),
                },
                // Options -> Mods -> Game Learning shows the companion's settings.
                ["settingsMenu"] = true,
                // The mod draws the companion next to the Knight (Companion.cs).
                ["companion"] = true,
            },
        }.ToString(Newtonsoft.Json.Formatting.None), cancel.Token);

        var welcome = JObject.Parse(await ReceiveAsync(socket, cancel.Token));
        if ((string?)welcome["type"] != "welcome")
        {
            throw new InvalidOperationException($"hub refused: {welcome["message"]}");
        }
        _log("Connected to the Game Learning hub.");
        _connected = true;
        if (_playing) SendEvent("play.started");
        SendCalm();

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
                var message = JObject.Parse(await ReceiveAsync(socket, cancel.Token));
                switch ((string?)message["type"])
                {
                    case "effect":
                        _effectsInbox.Enqueue(new PendingEffect(
                            (string)message["id"]!,
                            (string)message["name"]!,
                            message["params"] as JObject ?? new JObject()));
                        break;
                    case "challenge":
                    case "feedback":
                    case "lesson":
                    case "fact":
                    case "break":
                    case "hint":
                        _uiInbox.Enqueue(message);
                        _companionInbox.Enqueue(message);
                        break;
                    case "reward":
                        // The card names a reward that fits the moment ("A shield for the fight!").
                        _uiInbox.Enqueue(message);
                        _companionInbox.Enqueue(message);
                        break;
                    case "companion.voice":
                    case "notice":
                        _companionInbox.Enqueue(message);
                        break;
                    case "settings":
                        Settings = message["values"] as JObject;
                        SettingsLocked = (bool?)message["locked"] ?? false;
                        Language = (string?)message["language"] ?? Language;
                        break;
                    case "error":
                        _log($"Hub error: {message["message"]}");
                        break;
                }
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

    private static (int Port, string Token) ReadDiscovery()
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
