namespace GameLearning.HollowKnight;

/// <summary>What the game looks like this frame, for <see cref="CalmDetector"/> (read by CalmWatch).</summary>
internal readonly struct CalmInput
{
    public CalmInput(bool inWorld, bool steady, bool bossFight, bool enemyNear)
    {
        InWorld = inWorld;
        Steady = steady;
        BossFight = bossFight;
        EnemyNear = enemyNear;
    }

    /// <summary>The Knight is alive and the player controls it: no transition, cutscene, dialogue, menu or pause (sitting on a bench counts).</summary>
    public bool InWorld { get; }
    /// <summary>On the ground: not in the air, dashing or knocked back.</summary>
    public bool Steady { get; }
    /// <summary>A boss is alive in this room (boss.started without boss.ended).</summary>
    public bool BossFight { get; }
    /// <summary>A living enemy is close to the Knight.</summary>
    public bool EnemyNear { get; }
}

/// <summary>
/// Calm-moment timing (docs/PROTOCOL.md, "player.calm"): decides whether the player can take a
/// question now, without any Unity or game code so it can be unit-tested. The hub keeps
/// questions from the clock or a new area until the player is calm.
///
/// Busy at once: hit in the last <see cref="HurtSeconds"/>, or a boss fight. Busy after
/// <see cref="SoftBusySeconds"/>: not in control (a room transition, a menu), an enemy close, or
/// a long time off the ground; short ones (a jump, a door) do not flip it, so the hub is not
/// flooded with events. Calm again after everything has been quiet for <see cref="SettleSeconds"/>.
/// Times are seconds of real time.
/// </summary>
internal sealed class CalmDetector
{
    /// <summary>Quiet this long before it counts as calm (a moment on the ground).</summary>
    public const float SettleSeconds = 1f;
    /// <summary>Soft reasons (not in control, an enemy close, in the air) last this long before it counts as busy.</summary>
    public const float SoftBusySeconds = 2f;

    private float _lastHurt = float.NegativeInfinity;
    private float? _quietSince;
    private float? _troubleSince;

    /// <summary>Seconds after being hit before the player can be calm again (setting calmAfterHitSeconds).</summary>
    public float HurtSeconds { get; set; } = 4f;

    /// <summary>The reported state: false until the player has been quiet for a moment.</summary>
    public bool Calm { get; private set; }

    /// <summary>Why it is busy ("hurt", "boss", "enemy", "moving", "away"); empty when calm.</summary>
    public string Reason { get; private set; } = "away";

    /// <summary>The Knight took damage.</summary>
    public void Hurt(float now) => _lastHurt = now;

    /// <summary>Called every frame (or a few times a second). True when <see cref="Calm"/> changed: report it.</summary>
    public bool Update(float now, CalmInput input)
    {
        string? hard = now - _lastHurt < HurtSeconds ? "hurt" : input.BossFight ? "boss" : null;
        string? soft = !input.InWorld ? "away" : input.EnemyNear ? "enemy" : !input.Steady ? "moving" : null;
        var why = hard ?? soft;
        if (why == null)
        {
            _quietSince ??= now;
            _troubleSince = null;
        }
        else
        {
            _quietSince = null;
            _troubleSince ??= now;
        }

        if (Calm)
        {
            if (hard == null && (soft == null || now - _troubleSince < SoftBusySeconds)) return false;
            Calm = false;
            Reason = why!;
            return true;
        }
        if (why != null)
        {
            Reason = why;
            return false;
        }
        if (now - _quietSince < SettleSeconds) return false;
        Calm = true;
        Reason = "";
        return true;
    }
}
