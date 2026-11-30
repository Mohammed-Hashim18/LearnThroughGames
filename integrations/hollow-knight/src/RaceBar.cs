using System;
using System.Collections.Generic;
using UnityEngine;

namespace GameLearning.HollowKnight;

/// <summary>
/// The study race's score bar (effect "hollow-knight:race.status"): a small panel in the top-right
/// corner, one row per player (name, right answers / goal, a thin bar). Hidden until the hub sends
/// one, again when it sends an empty list or <c>visible: false</c>, and outside play.
/// </summary>
internal sealed class RaceBar : MonoBehaviour
{
    public static RaceBar? Instance { get; private set; }

    private static readonly Color TextWhite = new(0.96f, 0.96f, 0.97f);
    private static readonly Color Grey = new(0.73f, 0.75f, 0.79f);
    private static readonly Color Gold = new(0.96f, 0.87f, 0.62f);
    private static readonly Color Track = new(1f, 1f, 1f, 0.16f);

    private HubConnection? _hub;
    private CardStyle? _style;
    private RaceStanding? _status;
    private float _shownAt;
    private int _layoutFor = -1;
    /// <summary>Each row's name, shaped for drawing (Arabic in visual order), and whether it is Arabic.</summary>
    private readonly List<(string Name, bool Arabic)> _names = new();

    public void Init(HubConnection hub, Action<string> log)
    {
        _hub = hub;
        _style = new CardStyle(log);
    }

    private void Awake() => Instance = this;

    /// <summary>Null hides the bar.</summary>
    public void Show(RaceStanding? status)
    {
        if (_status == null && status != null) _shownAt = Time.realtimeSinceStartup;
        _status = status;
        _layoutFor = -1;
    }

    private bool ReduceMotion => (bool?)_hub?.Settings?["reduceMotion"] ?? false;
    private bool HighContrast => (bool?)_hub?.Settings?["highContrast"] ?? false;
    private float TextScale => Mathf.Clamp((float?)_hub?.Settings?["textScale"] ?? 1f, 0.5f, 3f);

    private void OnGUI()
    {
        var status = _status;
        if (status == null || _style == null || _hub == null || !_hub.IsConnected) return;
        var gm = GameManager.instance;
        if (gm == null || !gm.IsGameplayScene()) return;
        GUI.depth = -900; // over the darkness, under the question card
        if (Event.current.type != EventType.Repaint) return;
        try
        {
            Draw(status);
        }
        catch (Exception e) when (e is not ExitGUIException)
        {
            if (_style.Plain) throw;
            _style.UsePlainLook();
            _layoutFor = -1;
        }
    }

    private void Draw(RaceStanding status)
    {
        _style!.EnsureLoaded();
        var s = CardLayout.Scale(Screen.height);
        var size = CardLayout.FontSize(17f, s, TextScale);
        var width = 250f * s * Mathf.Clamp(TextScale, 1f, 1.6f);
        var pad = 12f * s;
        var rowH = size * 1.35f + 8f * s;
        var key = (int)width * 31 + size + _style.Version;
        if (key != _layoutFor)
        {
            _layoutFor = key;
            _names.Clear();
            foreach (var player in status.Players)
            {
                var arabic = ArabicText.HasArabic(player.Name);
                var style = _style.Style(_style.Pick(arabic, title: false), size);
                var lines = ArabicText.Lines(player.Name, float.MaxValue, t => style.CalcSize(new GUIContent(t)).x);
                _names.Add((lines.Count > 0 ? lines[0] : "?", arabic));
            }
        }

        var alpha = CardLayout.FadeIn(Time.realtimeSinceStartup - _shownAt, ReduceMotion);
        var height = pad * 2 + rowH * status.Players.Count;
        var panel = new Box(Screen.width - width - 24f * s, 24f * s, width, height);
        var shade = HighContrast ? new Color(0f, 0f, 0f, 0.95f * alpha) : new Color(0.01f, 0.015f, 0.03f, 0.62f * alpha);
        CardStyle.Image(panel, _style.White, shade);

        var numberStyle = _style.Style(_style.Pick(false, title: false), size);
        var scoreWidth = numberStyle.CalcSize(new GUIContent($"{status.Goal}/{status.Goal}")).x;
        for (var i = 0; i < status.Players.Count; i++)
        {
            var player = status.Players[i];
            var (name, arabic) = i < _names.Count ? _names[i] : ("?", false);
            var top = panel.Y + pad + i * rowH;
            var inner = panel.W - 2 * pad;
            var color = player.You ? (HighContrast ? new Color(1f, 0.85f, 0f) : Gold) : player.Right >= status.Goal ? TextWhite : Grey;
            var nameStyle = _style.Style(_style.Pick(arabic, title: false), size);
            CardStyle.Text(new Box(panel.X + pad, top, inner - scoreWidth - 6f * s, size * 1.35f), name, nameStyle, TextAnchor.UpperLeft, color, alpha, shadow: true);
            CardStyle.Text(new Box(panel.Right - pad - scoreWidth, top, scoreWidth, size * 1.35f), $"{player.Right}/{status.Goal}", numberStyle, TextAnchor.UpperRight, color, alpha, shadow: true);
            var bar = new Box(panel.X + pad, top + size * 1.35f + 1f * s, inner, Mathf.Max(2f, 3f * s));
            CardStyle.Image(bar, _style.White, new Color(Track.r, Track.g, Track.b, Track.a * alpha));
            CardStyle.Image(new Box(bar.X, bar.Y, bar.W * status.Share(player), bar.H), _style.White, new Color(color.r, color.g, color.b, 0.9f * alpha));
        }
    }
}
