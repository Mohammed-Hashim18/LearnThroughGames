using System;
using System.Collections.Generic;
using System.IO;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace GameLearning.HollowKnight;

/// <summary>
/// The companion inside Hollow Knight (issue #93): it floats next to the Knight and reacts to the
/// hub's messages, drawn by the mod so it shows in exclusive full screen too (the overlay's
/// companion needs a borderless window). The art is the overlay's own drawing (Companion.tsx),
/// rendered to PNGs by apps/desktop/scripts/render-companion.tsx and embedded in the DLL.
/// What it does is in CompanionBrain, how it moves in CompanionMotion (both unit-tested).
///
/// Shown when: the hub is connected, the settings "companion" and "companionInGame" are on,
/// questions show in the game (not on the app window), and the Knight is in the world in normal
/// play (not at a menu, in a cutscene, a room transition or the game's pause menu).
/// Purely cosmetic: any failure hides it and is logged once; it never touches the game state.
/// </summary>
internal sealed class Companion : MonoBehaviour
{
    /// <summary>Drawn under the question cards (GUI.depth -1000), over the game.</summary>
    private const int Depth = -500;

    private HubConnection? _hub;
    private Action<string> _log = _ => { };
    private readonly CompanionBrain _brain = new();
    private readonly Dictionary<string, Texture2D?> _sprites = new();
    private bool _spritesLoaded;
    private bool _failed;
    private int _errors;
    /// <summary>After this many errors it stays off until the game restarts.</summary>
    private const int MaxErrors = 20;

    private bool _visible;
    private (float X, float Y) _position;
    private bool _placed;
    /// <summary>A save was loaded: the entrance plays the next time it can be seen.</summary>
    private bool _enterPending;

    private Texture2D? _bubble;
    private Texture2D? _tail;
    private GUIStyle? _text;
    private string? _layoutLine;
    private float _layoutWidth;
    private List<string> _lines = new();

    public static Companion? Instance { get; private set; }

    public void Init(HubConnection hub, Action<string> log)
    {
        _hub = hub;
        _log = log;
    }

    private void Awake() => Instance = this;

    /// <summary>A save was loaded (play.started): drop in and change into the costume.</summary>
    public void PlayStarted() => _enterPending = true;

    private static float Now => Time.realtimeSinceStartup;

    private bool Setting(string key, bool fallback)
    {
        var value = _hub?.Settings?[key];
        return value != null && value.Type == JTokenType.Boolean ? (bool)value : fallback;
    }

    private bool Wanted =>
        _hub != null && _hub.IsConnected
        && Setting("companion", true) && Setting("companionInGame", true)
        // Questions on the app window: the game gets no questions to react to; the overlay keeps it.
        && (string?)_hub.Settings?["questionScreen"] != "overlay";

    private void Update()
    {
        if (_hub == null) return;
        try
        {
            var now = Now;
            _brain.Language = Language();
            while (_hub.TryDequeueCompanion(out var message)) Handle(message, now);
            var wanted = Wanted && !_failed;
            var heroInWorld = wanted && HeroInWorld();
            if (heroInWorld && _enterPending)
            {
                _enterPending = false;
                _placed = false;
                _brain.Enter(now, animate: !Setting("reduceMotion", false));
            }
            if (!heroInWorld) _placed = false; // placed again (no glide) when it comes back
            _visible = heroInWorld;
            _brain.Tick(now, QuestionCard.Showing);
            if (_visible) Move(now);
        }
        catch (Exception e)
        {
            Fail(e);
        }
    }

    private string? _messageLanguage;

    /// <summary>The app's language setting, else the content's ("auto"); Arabic until known.</summary>
    private string Language()
    {
        var ui = (string?)_hub?.Settings?["uiLanguage"];
        if (ui is "ar" or "en") return ui;
        var content = (_messageLanguage ?? _hub?.Language)?.Split('-')[0];
        return content == "en" ? "en" : "ar";
    }

    private void Handle(JObject message, float now)
    {
        _messageLanguage = (string?)message["language"] ?? _messageLanguage;
        _brain.Language = Language();
        switch ((string?)message["type"])
        {
            case "challenge":
                _brain.QuestionAsked(now);
                break;
            case "feedback":
                _brain.Answered((bool?)message["correct"] ?? false, (bool?)message["timedOut"] ?? false, now);
                break;
            case "reward" when (string?)message["status"] == "applied":
                _brain.Reward((string?)message["name"] ?? "", (int?)message["amount"] ?? 0, now);
                break;
            case "fact":
                _brain.Fact(now);
                break;
            case "hint":
                _brain.Hint(now);
                break;
            case "lesson":
                _brain.Lesson(now);
                break;
            case "break" when (string?)message["state"] == "started":
                _brain.BreakStarted(now);
                break;
        }
    }

    /// <summary>The Knight is in the world and the player is in normal play.</summary>
    private static bool HeroInWorld()
    {
        var gm = GameManager.instance;
        var hero = HeroController.instance;
        if (gm == null || hero == null || !hero.gameObject.activeInHierarchy) return false;
        if (gm.gameState != GlobalEnums.GameState.PLAYING || !gm.IsGameplayScene() || gm.IsInSceneTransition) return false;
        var state = hero.cState;
        return !state.transitioning && !state.dead && !state.hazardDeath && !state.hazardRespawning;
    }

    private static Camera? GameCamera()
    {
        var cameras = GameCameras.instance;
        var camera = cameras != null ? cameras.mainCamera : null;
        return camera != null ? camera : Camera.main;
    }

    private float Scale => Screen.height / 1080f;

    private void Move(float now)
    {
        var hero = HeroController.instance;
        var camera = GameCamera();
        if (hero == null || camera == null) return;
        var p = hero.transform.position;
        var world = CompanionMotion.TargetWorld(p.x, p.y, hero.cState.facingRight);
        var screen = camera.WorldToScreenPoint(new Vector3(world.X, world.Y, p.z));
        if (screen.z < 0) return; // behind the camera: should not happen in a 2D game
        var target = CompanionMotion.ScreenToGui(screen.x, screen.y, Screen.height);
        _position = !_placed || CompanionMotion.ShouldSnap(_position, target, Screen.height)
            ? target
            : CompanionMotion.Follow(_position, target, Time.unscaledDeltaTime);
        _placed = true;
    }

    // ── Drawing ────────────────────────────────────────────────────────────────

    private void OnGUI()
    {
        if (!_visible || !_placed || _failed) return;
        try
        {
            GUI.depth = Depth;
            if (!_spritesLoaded) LoadSprites();
            Draw(Now);
        }
        catch (Exception e)
        {
            Fail(e);
        }
    }

    private void Draw(float now)
    {
        var scale = Scale;
        var size = CompanionMotion.SizeAt1080 * scale;
        var half = size / 2f;
        var center = CompanionMotion.ClampToScreen(_position, half, Screen.width, Screen.height);
        var x = center.X;
        var y = center.Y + CompanionMotion.Bob(now, scale);
        var since = now - _brain.MoodSince;
        var phase = _brain.Phase(now);
        var progress = _brain.PhaseProgress(now);
        var tint = Color.white;
        var angle = 0f;
        string sprite;

        switch (phase)
        {
            case CompanionPhase.Drop:
                sprite = "general";
                y = CompanionMotion.DropY(progress, -size, y);
                break;
            case CompanionPhase.Dark:
                sprite = "general";
                var (darkness, sink) = CompanionMotion.Dark(progress, scale);
                tint = Color.Lerp(Color.white, new Color(0.05f, 0.05f, 0.07f, 0.85f), darkness);
                y += sink;
                break;
            case CompanionPhase.Reveal:
                sprite = "reveal";
                tint = new Color(1f, 1f, 1f, Mathf.Clamp01(progress * 1.5f));
                y += (1f - progress) * 18f * scale;
                break;
            default:
                sprite = CompanionArt.For(_brain.Mood, now);
                if (_brain.Mood == CompanionMood.Happy) y += CompanionMotion.Hop(since, scale);
                if (_brain.Mood == CompanionMood.Sad) y += CompanionMotion.Sink(since, scale);
                if (_brain.Mood == CompanionMood.Cheering) angle = CompanionMotion.Spin(since);
                break;
        }

        var texture = Sprite(sprite) ?? Sprite("idle");
        if (texture == null) return;
        var rect = new Rect(x - half, y - half, size, size);
        var colorBefore = GUI.color;
        var matrixBefore = GUI.matrix;
        GUI.color = tint;
        if (angle != 0f) GUIUtility.RotateAroundPivot(angle, new Vector2(x, y));
        GUI.DrawTexture(rect, texture, ScaleMode.ScaleToFit, alphaBlend: true);
        GUI.matrix = matrixBefore;
        GUI.color = colorBefore;

        if (_brain.Line != null && phase is CompanionPhase.Shown or CompanionPhase.Drop or CompanionPhase.Reveal)
        {
            DrawBubble(_brain.Line, x, rect.yMin + size * 0.08f, scale);
        }
    }

    /// <summary>The speech bubble above the companion: cream like the overlay's, dark text.</summary>
    private void DrawBubble(string line, float centerX, float bottomY, float scale)
    {
        EnsureBubbleStyle(scale);
        var pad = 10f * scale;
        var maxInner = 340f * scale;
        if (line != _layoutLine || Math.Abs(maxInner - _layoutWidth) > 0.5f)
        {
            _layoutLine = line;
            _layoutWidth = maxInner;
            _lines = ArabicText.Lines(line, maxInner, Measure);
        }
        var lineHeight = _text!.lineHeight * 1.15f;
        var inner = 0f;
        foreach (var l in _lines) inner = Mathf.Max(inner, Measure(l));
        inner = Mathf.Min(inner + 2f, maxInner);
        var width = inner + 2 * pad;
        var height = _lines.Count * lineHeight + 2 * pad;
        var tail = 10f * scale;
        var x = Mathf.Clamp(centerX - width / 2f, 4f, Screen.width - width - 4f);
        var y = Mathf.Max(4f, bottomY - tail - height);
        GUI.DrawTexture(new Rect(x, y, width, height), _bubble);
        GUI.DrawTexture(new Rect(centerX - tail, y + height, tail * 2f, tail), _tail);
        var rtl = _brain.Language == "ar";
        _text.alignment = rtl ? TextAnchor.UpperRight : TextAnchor.UpperLeft;
        var cy = y + pad;
        foreach (var l in _lines)
        {
            GUI.Label(new Rect(x + pad, cy, inner, lineHeight), l, _text);
            cy += lineHeight;
        }
    }

    private float Measure(string shaped) => _text!.CalcSize(new GUIContent(shaped)).x;

    private void EnsureBubbleStyle(float scale)
    {
        var cream = new Color(1f, 0.98f, 0.92f, 0.96f);
        if (_bubble == null) _bubble = Solid(cream);
        if (_tail == null) _tail = Triangle(cream);
        var size = Mathf.Max(12, Mathf.RoundToInt(22 * scale));
        if (_text != null && _text.fontSize == size) return;
        _text = new GUIStyle(GUI.skin.label)
        {
            fontSize = size,
            wordWrap = false,
            richText = false,
            clipping = TextClipping.Overflow,
        };
        _text.normal.textColor = new Color(0.17f, 0.13f, 0.09f);
        _layoutLine = null;
    }

    private static Texture2D Solid(Color color)
    {
        var texture = new Texture2D(1, 1);
        texture.SetPixel(0, 0, color);
        texture.Apply();
        return texture;
    }

    /// <summary>The bubble's little tail: a triangle pointing down.</summary>
    private static Texture2D Triangle(Color color)
    {
        const int w = 32, h = 16;
        var texture = new Texture2D(w, h, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
        var clear = new Color(0, 0, 0, 0);
        for (var row = 0; row < h; row++)
        {
            // Unity rows go up from the bottom: the point is at row 0.
            var halfWidth = (row + 1) * (w / 2f) / h;
            for (var col = 0; col < w; col++)
            {
                texture.SetPixel(col, row, Math.Abs(col + 0.5f - w / 2f) <= halfWidth ? color : clear);
            }
        }
        texture.Apply();
        return texture;
    }

    // ── Art ────────────────────────────────────────────────────────────────────

    private Texture2D? Sprite(string name) => _sprites.TryGetValue(name, out var t) ? t : null;

    /// <summary>The PNGs embedded in the DLL (GameLearning.art.companion-*.png, see the .csproj).</summary>
    private void LoadSprites()
    {
        _spritesLoaded = true;
        var assembly = typeof(Companion).Assembly;
        foreach (var name in CompanionArt.Names)
        {
            try
            {
                using var stream = assembly.GetManifestResourceStream($"GameLearning.art.companion-{name}.png");
                if (stream == null)
                {
                    _log($"companion art missing: {name}");
                    continue;
                }
                using var memory = new MemoryStream();
                stream.CopyTo(memory);
                var texture = new Texture2D(2, 2, TextureFormat.RGBA32, false)
                {
                    wrapMode = TextureWrapMode.Clamp,
                    filterMode = FilterMode.Bilinear,
                };
                if (!ImageConversion.LoadImage(texture, memory.ToArray(), markNonReadable: true))
                {
                    _log($"companion art unreadable: {name}");
                    continue;
                }
                _sprites[name] = texture;
            }
            catch (Exception e)
            {
                _log($"companion art {name} failed: {e.Message}");
            }
        }
        if (_sprites.Count == 0) Fail(new InvalidOperationException("no companion art"));
    }

    /// <summary>Logs the first error; after many it turns itself off (it is only decoration).</summary>
    private void Fail(Exception e)
    {
        if (_failed) return;
        _errors++;
        if (_errors == 1) _log($"companion: {e.Message}");
        var noArt = _spritesLoaded && _sprites.Count == 0;
        if (_errors < MaxErrors && !noArt) return;
        _failed = true;
        _visible = false;
        _log("The in-game companion is off until the game restarts.");
    }
}
