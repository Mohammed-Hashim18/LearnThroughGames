using System;
using System.Collections.Generic;
using UnityEngine;

namespace GameLearning.HollowKnight;

/// <summary>
/// Effect "hollow-knight:lifeblood": blue Lifeblood masks, added the game's own way. Lifeseeds
/// (ScuttlerControl.Heal) send the event "ADD BLUE HEALTH"; the HUD's mask controller adds one
/// blue mask per event and counts it in PlayerData.healthBlue. We send the same event, one mask
/// at a time, so the HUD stays right. Nothing is written to the save: Lifeblood is temporary by
/// nature and goes away at the next bench or respawn, as in the game. The result is honest:
/// "applied" only when healthBlue really went up.
/// </summary>
internal sealed class Lifeblood : MonoBehaviour
{
    public static Lifeblood? Instance { get; private set; }

    /// <summary>Between two masks, like a few lifeseeds caught one after another.</summary>
    private const float MaskGapSeconds = 0.35f;
    /// <summary>Time for the HUD to count the last mask before we check it.</summary>
    private const float CheckAfterSeconds = 1f;
    /// <summary>Never wait longer than this (real seconds) for the check.</summary>
    private const float MaxSeconds = 15f;

    private sealed class Grant
    {
        public int Left;
        public int Before;
        public float NextAt;
        public float StartedAt;
        public Action<string?> Done = _ => { };
    }

    private readonly Queue<Grant> _grants = new();

    private void Awake() => Instance = this;

    /// <summary>Starts adding masks; `done` gets null when applied, otherwise the reason.</summary>
    public void Add(int masks, Action<string?> done)
    {
        var now = Time.unscaledTime;
        _grants.Enqueue(new Grant
        {
            Left = masks,
            Before = PlayerData.instance != null ? PlayerData.instance.GetInt("healthBlue") : 0,
            NextAt = now,
            StartedAt = now,
            Done = done,
        });
    }

    private void Update()
    {
        if (_grants.Count == 0) return;
        var grant = _grants.Peek();
        var now = Time.unscaledTime;
        var running = Time.timeScale > 0f;
        if (running && grant.Left > 0 && now >= grant.NextAt)
        {
            EventRegister.SendEvent("ADD BLUE HEALTH");
            grant.Left--;
            grant.NextAt = now + (grant.Left > 0 ? MaskGapSeconds : CheckAfterSeconds);
            return;
        }
        var timedOut = now - grant.StartedAt > MaxSeconds;
        if (!timedOut && (grant.Left > 0 || !running || now < grant.NextAt)) return;
        _grants.Dequeue();
        var after = PlayerData.instance != null ? PlayerData.instance.GetInt("healthBlue") : 0;
        grant.Done(grant.Left > 0 ? "The game stayed paused too long." : LifebloodRules.Check(grant.Before, after));
    }
}
