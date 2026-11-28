using System;
using System.Collections.Generic;
using UnityEngine;

namespace GameLearning.HollowKnight;

/// <summary>
/// Unity APIs may only be called on the main thread; effects from the hub are applied here.
/// Each effect waits until the moment is right (EffectTiming): after a death, until the Knight is
/// back in control, so the respawn does not wipe the soul it just got.
/// </summary>
internal sealed class MainThreadPump : MonoBehaviour
{
    private HubConnection? _hub;
    private Action<string>? _log;
    private readonly List<(PendingEffect Effect, EffectTiming Timing)> _waiting = new();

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
            _waiting.Add((effect, new EffectTiming(now, Effects.NeedsRunningGame(effect.Name))));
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
                Report(effect, "The Knight was not back in time.");
                continue;
            }
            if (timing.WaitedForRespawn) _log?.Invoke($"{effect.Name} waited for the respawn");
            Apply(effect);
        }
    }

    private void Apply(PendingEffect effect)
    {
        try
        {
            if (Effects.TryApplyLater(effect.Name, effect.Params, problem => Report(effect, problem))) return;
            Report(effect, Effects.Apply(effect.Name, effect.Params));
        }
        catch (Exception e)
        {
            Report(effect, e.Message);
        }
    }

    private void Report(PendingEffect effect, string? problem)
    {
        _log?.Invoke(problem == null ? $"Applied {effect.Name}" : $"Could not apply {effect.Name}: {problem}");
        _hub?.SendEffectResult(effect.Id, problem == null ? "applied" : "failed", problem);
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
