using System;

namespace GameLearning.HollowKnight;

/// <summary>
/// Live voice in the game, without Unity (so it is unit-tested): while the companion talks or
/// the microphone is open for it (companion.voice from the app), the game's sound fades down to
/// the "liveVoiceDuck" setting, so the microphone hears the player over the game; afterwards it
/// fades back to the level it had before. It also says when to show the "Listening…" sign.
/// After a minute without news it stops by itself (the app may have closed).
/// </summary>
internal sealed class VoiceDuck
{
    /// <summary>No companion.voice news for this long: treat it as quiet.</summary>
    public const float MaxSilentSeconds = 60f;
    /// <summary>Seconds for a full fade (1 → 0 or back).</summary>
    public const float FadeSeconds = 0.3f;
    /// <summary>The setting's default: the game at 30% while talking.</summary>
    public const int DefaultPercent = 30;

    public bool Speaking { get; private set; }
    public bool Listening { get; private set; }
    private float _newsAt;

    /// <summary>The volume before the fade started (null while it is not lowered).</summary>
    private float? _before;

    /// <summary>A companion.voice message: <paramref name="listening"/> null keeps the last value.</summary>
    public void Voice(bool speaking, bool? listening, float now)
    {
        Speaking = speaking;
        if (listening.HasValue) Listening = listening.Value;
        _newsAt = now;
    }

    /// <summary>Live voice turned off or the app disconnected: everything quiet.</summary>
    public void Reset()
    {
        Speaking = false;
        Listening = false;
    }

    /// <summary>Talking or listening, and the news is fresh.</summary>
    public bool Active(float now)
    {
        if ((Speaking || Listening) && now - _newsAt > MaxSilentSeconds) Reset();
        return Speaking || Listening;
    }

    /// <summary>Show the "Listening…" sign.</summary>
    public bool ShowListening(float now) => Active(now) && Listening;

    /// <summary>The setting (percent, 0-100) as a volume factor; anything else is the default.</summary>
    public static float Factor(object? percent)
    {
        double value;
        switch (percent)
        {
            case int i: value = i; break;
            case long l: value = l; break;
            case double d: value = d; break;
            case float f: value = f; break;
            default: value = DefaultPercent; break;
        }
        if (double.IsNaN(value)) value = DefaultPercent;
        return (float)Math.Max(0, Math.Min(100, value)) / 100f;
    }

    /// <summary>
    /// One frame: the volume the game should have now, or null to leave it alone (not lowered and
    /// not coming back). <paramref name="current"/> is the game's volume this frame.
    /// </summary>
    public float? Step(float current, float now, float dt, float factor, bool enabled)
    {
        var active = enabled && Active(now);
        if (active && factor < 1f)
        {
            _before ??= current;
            var target = _before.Value * factor;
            return Toward(current, target, dt);
        }
        if (_before == null) return null;
        var back = _before.Value;
        var next = Toward(current, back, dt);
        if (Math.Abs(next - back) < 0.0001f) _before = null;
        return next;
    }

    /// <summary>Right away to the level before (the component is going away).</summary>
    public float? Restore()
    {
        var back = _before;
        _before = null;
        Reset();
        return back;
    }

    private static float Toward(float current, float target, float dt)
    {
        var step = Math.Max(0f, dt) / FadeSeconds;
        if (Math.Abs(target - current) <= step) return target;
        return current + Math.Sign(target - current) * step;
    }

    /// <summary>The sign's words, drawn after a red dot (the mod cannot read the app's locale files).</summary>
    public static string ListeningLabel(string language) => language == "ar" ? "أسمعك…" : "Listening…";
}
