using System;
using System.Collections.Generic;
using UnityEngine;

namespace GameLearning.HollowKnight;

/// <summary>
/// Unity APIs may only be called on the main thread; effects from the hub are applied here.
/// Each effect waits until the moment is right (EffectTiming): after a death, until the Knight is
/// back in control, so the respawn does not wipe the soul it just got. A Study race sabotage that
/// lands while our question card is up waits for the card to close.
/// </summary>
internal sealed class MainThreadPump : MonoBehaviour
{
    /// <summary>
    /// A sabotage that lands while our question card is up (e.g. right after a missed defend
    /// question, whose answer is still showing) waits for the card to close, at most this long.
    /// </summary>
    private const float MaxWaitSeconds = 20f;

    private HubConnection? _hub;
    private Action<string>? _log;
    /// <summary>Effects waiting for the right moment (see EffectTiming).</summary>
    private readonly List<(PendingEffect Effect, EffectTiming Timing)> _waiting = new();
    /// <summary>Race sabotages waiting for our question card to close.</summary>
    private readonly List<(PendingEffect Effect, float Since)> _sabotages = new();

    public void Init(HubConnection hub, Action<string> log)
    {
        _hub = hub;
        _log = log;
    }

    private void Update()
    {
        if (_hub == null) return;
        var now = Time.realtimeSinceStartup;
        while (_hub.TryDequeueEffect(out var effect))
        {
            if (QuestionCard.Showing && RaceEffects.IsSabotage(effect.Name)) _sabotages.Add((effect, now));
            else _waiting.Add((effect, new EffectTiming(now, Effects.NeedsRunningGame(effect.Name))));
        }
        for (var i = 0; i < _sabotages.Count; i++)
        {
            var (effect, since) = _sabotages[i];
            if (QuestionCard.Showing && now - since < MaxWaitSeconds) continue;
            _sabotages.RemoveAt(i--);
            if (QuestionCard.Showing)
            {
                Report(effect, EffectOutcome.Rejected("A question stayed open."));
                continue;
            }
            Apply(effect);
        }
        if (_waiting.Count == 0) return;
        var hero = Snapshot();
        for (var i = 0; i < _waiting.Count; i++)
        {
            var (effect, timing) = _waiting[i];
            var decision = timing.Decide(hero, now);
            if (decision == EffectDecision.Wait) continue;
            _waiting.RemoveAt(i--);
            if (decision == EffectDecision.GiveUp)
            {
                Report(effect, EffectOutcome.Failed("The Knight was not back in time."));
                continue;
            }
            if (timing.WaitedForRespawn) _log?.Invoke($"{effect.Name} waited for the respawn");
            Apply(effect);
        }
    }

    private void Apply(PendingEffect effect)
    {
        EffectOutcome outcome;
        try
        {
            // Lifeblood reports later (the HUD counts the masks over a few frames).
            if (Effects.TryApplyLater(effect.Name, effect.Params,
                    problem => Report(effect, problem == null ? EffectOutcome.Applied() : EffectOutcome.Failed(problem))))
            {
                return;
            }
            outcome = Effects.Apply(effect.Name, effect.Params);
        }
        catch (Exception e)
        {
            outcome = EffectOutcome.Failed(e.Message);
        }
        Report(effect, outcome);
    }

    private void Report(PendingEffect effect, EffectOutcome outcome)
    {
        _log?.Invoke(outcome.IsApplied ? $"Applied {effect.Name}{(outcome.Message != null ? $" ({outcome.Message})" : "")}" : $"Did not apply {effect.Name}: {outcome}");
        _hub?.SendEffectResult(effect.Id, outcome.Status, outcome.Message);
    }

    private static HeroSnapshot Snapshot()
    {
        var hero = HeroController.instance;
        var data = PlayerData.instance;
        var paused = Time.timeScale == 0f;
        if (hero == null || data == null) return new HeroSnapshot(false, false, false, 0, false, false, paused);
        return new HeroSnapshot(
            exists: true,
            dead: hero.cState.dead,
            transitioning: hero.cState.transitioning,
            health: data.GetInt("health"),
            acceptingInput: hero.acceptingInput,
            atBench: data.GetBool("atBench"),
            paused: paused);
    }
}
