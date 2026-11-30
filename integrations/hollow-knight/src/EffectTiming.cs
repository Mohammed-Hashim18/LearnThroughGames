using System;

namespace GameLearning.HollowKnight;

/// <summary>What the game looks like right now, for deciding when a reward can be applied.</summary>
internal readonly struct HeroSnapshot
{
    public HeroSnapshot(bool exists, bool dead, bool transitioning, int health, bool acceptingInput, bool atBench, bool paused)
    {
        Exists = exists; Dead = dead; Transitioning = transitioning; Health = health;
        AcceptingInput = acceptingInput; AtBench = atBench; Paused = paused;
    }

    public bool Exists { get; }
    public bool Dead { get; }
    public bool Transitioning { get; }
    public int Health { get; }
    public bool AcceptingInput { get; }
    public bool AtBench { get; }
    /// <summary>Time stands still (a question card or the pause menu).</summary>
    public bool Paused { get; }
}

internal enum EffectDecision { Wait, Apply, GiveUp }

/// <summary>
/// When to apply a reward (pure logic, unit-tested). A right answer after a death must not be
/// lost: the game clears soul and resets health and Lifeblood when the Knight respawns
/// (HeroController.Respawn calls ClearMP and MaxHealth), so rewards wait until the Knight is back
/// in control. Lifeblood also waits for time to run (its HUD masks are animated), so the player
/// sees the blue mask appear.
/// </summary>
internal sealed class EffectTiming
{
    /// <summary>The Knight must stay back in control this long after a death before rewards land.</summary>
    public const float SettleSeconds = 0.75f;
    /// <summary>Longest wait (real seconds); then the effect is reported as failed, never applied late.</summary>
    public const float TimeoutSeconds = 180f;

    private readonly bool _needsRunningGame;
    private readonly float _queuedAt;
    private bool _sawDeath;
    private float _readySince = float.NaN;

    /// <param name="needsRunningGame">Lifeblood: wait until time runs (no card, no pause menu).</param>
    public EffectTiming(float now, bool needsRunningGame)
    {
        _queuedAt = now;
        _needsRunningGame = needsRunningGame;
    }

    /// <summary>Whether the reward was held back by a death (for the log).</summary>
    public bool WaitedForRespawn => _sawDeath;

    /// <param name="now">Real time in seconds (the game may be paused).</param>
    public EffectDecision Decide(HeroSnapshot hero, float now)
    {
        if (now - _queuedAt > TimeoutSeconds) return EffectDecision.GiveUp;
        var down = !hero.Exists || hero.Dead || hero.Health <= 0;
        if (down) _sawDeath = true;
        var ready = !down && !hero.Transitioning && !(_needsRunningGame && hero.Paused);
        // After a death: back in control (or resting on the bench it woke up at), for a moment.
        if (ready && _sawDeath) ready = hero.AcceptingInput || hero.AtBench;
        if (!ready)
        {
            _readySince = float.NaN;
            return EffectDecision.Wait;
        }
        if (!_sawDeath) return EffectDecision.Apply;
        if (float.IsNaN(_readySince)) _readySince = now;
        return now - _readySince >= SettleSeconds ? EffectDecision.Apply : EffectDecision.Wait;
    }
}

/// <summary>Lifeblood rules (pure): how many masks, and whether the game added them.</summary>
internal static class LifebloodRules
{
    public const int MaxMasks = 3;

    /// <summary>Masks asked for: "masks" (1 to 3); older hubs might send "amount". Null when invalid.</summary>
    public static int? Masks(int? masks, int? amount)
    {
        var n = masks ?? amount;
        if (n == null || n <= 0) return null;
        return Math.Min(n.Value, MaxMasks);
    }

    /// <summary>Honest result: applied only when the game's own Lifeblood count went up.</summary>
    public static string? Check(int before, int after) =>
        after > before ? null : "The game did not add the Lifeblood mask.";
}
