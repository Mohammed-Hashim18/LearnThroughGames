#nullable enable
using System;
using Newtonsoft.Json.Linq;

namespace GameLearning.Core;

public enum CompanionMood { Idle, Blink, Happy, Sad, Thinking, Cheering }

/// <summary>
/// The companion that floats next to the player in Terraria: how it feels (from the hub's
/// messages) and where it is (it follows like a pet: a spring that trails a little, never
/// overshoots, and jumps when the player teleports). World units are pixels, y grows downward.
/// No Terraria code here, so it runs in the tests.
/// </summary>
public sealed class CompanionBrain
{
    /// <summary>Behind and above the player's centre (x is mirrored with the facing).</summary>
    public const float OffsetX = 34, OffsetY = -46;
    /// <summary>Farther than this (a teleport, a respawn, a world change): it reappears beside the player.</summary>
    public const float JumpDistance = 600;

    public float X { get; private set; }
    public float Y { get; private set; }
    private float _vx, _vy;
    private bool _placed;
    /// <summary>1 = looking right, -1 = left (the way the player looks).</summary>
    public int Facing { get; private set; } = 1;

    private CompanionMood _mood = CompanionMood.Idle;
    private double _moodUntil;
    private bool _waitingForAnswer;
    private double _nextBlink = 3;

    /// <summary>A hub message changes the mood: a question (thinking), the answer, a reward.</summary>
    public void OnMessage(JObject message, double now)
    {
        switch ((string?)message["type"])
        {
            case "challenge":
                _waitingForAnswer = true;
                Set(CompanionMood.Thinking, double.MaxValue);
                break;
            case "feedback":
                _waitingForAnswer = false;
                Set((bool?)message["correct"] == true ? CompanionMood.Happy : CompanionMood.Sad, now + 2.5);
                break;
            case "reward":
                if ((string?)message["status"] == "applied") Set(CompanionMood.Cheering, now + 1.5);
                break;
            case "fact":
                if (!_waitingForAnswer) Set(CompanionMood.Happy, now + 1.5);
                break;
        }
    }

    /// <summary>Put away without an answer ("Later"): back to idle.</summary>
    public void QuestionGone()
    {
        _waitingForAnswer = false;
        if (_mood == CompanionMood.Thinking) _moodUntil = 0;
    }

    private void Set(CompanionMood mood, double until)
    {
        _mood = mood;
        _moodUntil = until;
    }

    /// <summary>The mood to draw now (blinks now and then while idle).</summary>
    public CompanionMood Mood(double now)
    {
        if (now < _moodUntil) return _mood;
        if (now >= _nextBlink)
        {
            if (now < _nextBlink + 0.15) return CompanionMood.Blink;
            // Every 3 to 5 seconds, a little irregular.
            _nextBlink = now + 3 + (Math.Sin(now * 12.9898) * 0.5 + 0.5) * 2;
        }
        return CompanionMood.Idle;
    }

    /// <summary>
    /// One game tick (1/60 s): moves toward its place beside the player, a critically damped
    /// spring, so it trails and never bounces past.
    /// </summary>
    public void Follow(float playerX, float playerY, int playerFacing)
    {
        if (playerFacing != 0) Facing = playerFacing;
        var tx = playerX - Facing * OffsetX;
        var ty = playerY + OffsetY;
        var dx = tx - X;
        var dy = ty - Y;
        if (!_placed || dx * dx + dy * dy > JumpDistance * JumpDistance)
        {
            X = tx;
            Y = ty;
            _vx = _vy = 0;
            _placed = true;
            return;
        }
        // Critically damped: stiffness k, damping 2*sqrt(k).
        const float k = 0.012f;
        var damping = 2 * (float)Math.Sqrt(k);
        _vx += dx * k - _vx * damping;
        _vy += dy * k - _vy * damping;
        X += _vx;
        Y += _vy;
    }

    /// <summary>A slow hover bob, in pixels (none with reduced motion).</summary>
    public static float Bob(double now, bool reduceMotion) =>
        reduceMotion ? 0 : (float)Math.Sin(now * 2.2) * 3;

    /// <summary>
    /// Whether to draw it: the app is running, the companion is on and not hidden, and the
    /// questions come to the game (so it has something to react to). Otherwise the app's overlay
    /// shows its own companion: questions set to "On the app window", or a pack in a language
    /// Terraria's font cannot draw (Arabic).
    /// </summary>
    public static bool Shown(bool connected, JObject? settings, string? language = null)
    {
        if (!connected) return false;
        if (language != null)
        {
            var primary = language.ToLowerInvariant().Split('-')[0];
            if (System.Array.IndexOf(QuestionCard.Languages, primary) < 0) return false;
        }
        if (settings == null) return true;
        if ((string?)settings["questionScreen"] == "overlay") return false;
        if ((bool?)settings["companion"] == false || (bool?)settings["companionInGame"] == false) return false;
        return (string?)settings["companionPlace"] != "hidden";
    }
}
