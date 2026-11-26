using System;

namespace GameLearning.HollowKnight;

/// <summary>Where the player wants the in-game companion (setting "companionPlace").</summary>
internal enum CompanionPlace { Follow, Corner, Hidden }

internal static class CompanionPlaces
{
    /// <summary>The setting's value; anything unknown (an older app: none) follows the Knight.</summary>
    public static CompanionPlace Parse(string? value) => value switch
    {
        "corner" => CompanionPlace.Corner,
        "hidden" => CompanionPlace.Hidden,
        _ => CompanionPlace.Follow,
    };

    /// <summary>
    /// Which way it looks (true: right; the art looks right, the mod mirrors it for left).
    /// Following: the same way as the Knight. In the corner: toward the middle of the screen.
    /// A question card is open: at the card (the middle of the screen). An idle glance looks
    /// the other way for a moment (never while a card is open).
    /// </summary>
    public static bool LooksRight(CompanionPlace place, bool heroFacingRight, bool cardOpen, float selfViewportX, bool glancing)
    {
        if (cardOpen) return selfViewportX < 0.5f;
        var right = place == CompanionPlace.Corner || heroFacingRight;
        return glancing ? !right : right;
    }
}

/// <summary>
/// The turn when the companion changes the way it looks: not an instant mirror but a quick
/// squash-and-turn (it gets thin, a little taller, and comes back mirrored), like a paper cut-out.
/// Times are seconds of real time.
/// </summary>
internal sealed class CompanionFacing
{
    public const float TurnSeconds = 0.22f;
    /// <summary>How much taller it gets halfway through the turn.</summary>
    public const float Stretch = 0.12f;

    private float _turnAt = float.NegativeInfinity;
    private float _fromX = 1f;

    /// <summary>The way it looks (or is turning to).</summary>
    public bool Right { get; private set; } = true;

    /// <summary>Look this way; starts a turn if it looked the other way.</summary>
    public void Face(bool right, float now)
    {
        if (right == Right) return;
        _fromX = Scale(now).X; // a turn back halfway through starts from where it is
        Right = right;
        _turnAt = now;
    }

    /// <summary>Look this way at once (it just appeared).</summary>
    public void Snap(bool right)
    {
        Right = right;
        _turnAt = float.NegativeInfinity;
    }

    public bool Turning(float now)
    {
        var t = now - _turnAt;
        return t >= 0f && t < TurnSeconds;
    }

    /// <summary>The picture's scale: X is negative when mirrored (looking left), Y stretches mid-turn.</summary>
    public (float X, float Y) Scale(float now)
    {
        var target = Right ? 1f : -1f;
        var t = (now - _turnAt) / TurnSeconds;
        if (t >= 1f || t < 0f || float.IsNaN(t)) return (target, 1f);
        var eased = (1f - (float)Math.Cos(t * Math.PI)) / 2f;
        return (_fromX + (target - _fromX) * eased, 1f + Stretch * (float)Math.Sin(t * Math.PI));
    }
}

/// <summary>
/// How the companion reacts to what happens to the Knight: it flinches when the Knight is hit and
/// glows while the Knight focuses (heals). No Unity code, so it can be unit-tested.
/// </summary>
internal sealed class CompanionReactions
{
    public const float FlinchSeconds = 0.5f;
    public const float HealGlowSeconds = 1.4f;
    /// <summary>The glow fades in this fast after a heal.</summary>
    private const float GlowRiseSeconds = 0.15f;

    private float _hurtAt = float.NegativeInfinity;
    private float _healAt = float.NegativeInfinity;

    /// <summary>The Knight took damage.</summary>
    public void Hurt(float now) => _hurtAt = now;

    /// <summary>The Knight got health back (a focus heal, or a reward).</summary>
    public void Healed(float now) => _healAt = now;

    /// <summary>How strong the flinch is: 1 right after the hit, down to 0 after FlinchSeconds.</summary>
    public float Flinch(float now)
    {
        var t = now - _hurtAt;
        if (t < 0f || t >= FlinchSeconds) return 0f;
        var left = 1f - t / FlinchSeconds;
        return left * left;
    }

    /// <summary>A quick shake while flinching, -1 to 1 (times the flinch).</summary>
    public float Shake(float now) => (float)Math.Sin((now - _hurtAt) * 55.0) * Flinch(now);

    /// <summary>How much it glows, 0 to 1: softly pulsing while the Knight focuses, a bright pulse on a heal.</summary>
    public float Glow(float now, bool focusing)
    {
        var focus = focusing ? 0.5f + 0.15f * (float)Math.Sin(now * 6.0) : 0f;
        var t = now - _healAt;
        var heal = t < 0f || t >= HealGlowSeconds ? 0f
            : t < GlowRiseSeconds ? t / GlowRiseSeconds
            : 1f - (t - GlowRiseSeconds) / (HealGlowSeconds - GlowRiseSeconds);
        return Math.Max(focus, heal);
    }
}
