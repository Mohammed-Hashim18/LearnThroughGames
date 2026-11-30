#nullable enable
using System.Collections.Generic;

namespace GameLearning.Core;

/// <summary>
/// Effects that arrive while the player is dead wait for the respawn: death questions are answered
/// during the respawn timer, and a reward given to a dead player would be lost. Messages are shown
/// at once. After <c>maxWaitSeconds</c> a held effect is given up (reported as failed, never silently
/// lost).
/// </summary>
public sealed class HeldEffects
{
    private readonly double _maxWaitSeconds;
    private readonly List<(PendingEffect Effect, double Since)> _held = new();

    public HeldEffects(double maxWaitSeconds = 60) => _maxWaitSeconds = maxWaitSeconds;

    public int Count => _held.Count;

    /// <summary>
    /// Adds the newly arrived effects and returns what to apply now and what to give up on.
    /// While the player is dead only messages go through; once alive, everything held is applied
    /// in the order it came.
    /// </summary>
    public (List<PendingEffect> Apply, List<PendingEffect> GiveUp) Step(
        IEnumerable<PendingEffect> arrived,
        bool alive,
        double now)
    {
        var apply = new List<PendingEffect>();
        var giveUp = new List<PendingEffect>();
        if (alive)
        {
            // Held ones first, in the order they came, then the new ones.
            foreach (var (effect, _) in _held) apply.Add(effect);
            _held.Clear();
            apply.AddRange(arrived);
            return (apply, giveUp);
        }
        foreach (var effect in arrived)
        {
            if (effect.Name == Rewards.Message) apply.Add(effect);
            else _held.Add((effect, now));
        }
        for (var i = _held.Count - 1; i >= 0; i--)
        {
            if (now - _held[i].Since < _maxWaitSeconds) continue;
            giveUp.Insert(0, _held[i].Effect);
            _held.RemoveAt(i);
        }
        return (apply, giveUp);
    }

    /// <summary>Leaving the world: everything held is given up.</summary>
    public List<PendingEffect> Clear()
    {
        var all = new List<PendingEffect>();
        foreach (var (effect, _) in _held) all.Add(effect);
        _held.Clear();
        return all;
    }
}
