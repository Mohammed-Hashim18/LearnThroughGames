using System;
using System.Collections.Generic;
using UnityEngine;

namespace GameLearning.HollowKnight;

/// <summary>Unity APIs may only be called on the main thread; effects from the hub are applied here.</summary>
internal sealed class MainThreadPump : MonoBehaviour
{
    /// <summary>
    /// A sabotage that lands while our question card is up (e.g. right after a missed defend
    /// question, whose answer is still showing) waits for the card to close, at most this long.
    /// </summary>
    private const float MaxWaitSeconds = 20f;

    private HubConnection? _hub;
    private Action<string>? _log;
    private readonly List<(PendingEffect Effect, float Since)> _waiting = new();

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
            if (QuestionCard.Showing && RaceEffects.IsSabotage(effect.Name)) _waiting.Add((effect, now));
            else Apply(effect);
        }
        for (var i = 0; i < _waiting.Count; i++)
        {
            var (effect, since) = _waiting[i];
            if (QuestionCard.Showing && now - since < MaxWaitSeconds) continue;
            _waiting.RemoveAt(i--);
            if (QuestionCard.Showing)
            {
                Report(effect, EffectOutcome.Rejected("A question stayed open."));
                continue;
            }
            Apply(effect);
        }
    }

    private void Apply(PendingEffect effect)
    {
        EffectOutcome outcome;
        try
        {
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
        _hub!.SendEffectResult(effect.Id, outcome.Status, outcome.Message);
    }
}
