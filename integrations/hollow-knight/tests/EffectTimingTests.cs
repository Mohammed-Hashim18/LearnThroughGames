using GameLearning.HollowKnight;
using Xunit;

public class EffectTimingTests
{
    private static HeroSnapshot Alive(bool input = true, bool paused = false, bool bench = false, bool transitioning = false) =>
        new(exists: true, dead: false, transitioning: transitioning, health: 5, acceptingInput: input, atBench: bench, paused: paused);

    private static readonly HeroSnapshot Dead = new(true, true, false, 0, false, false, false);
    private static readonly HeroSnapshot Gone = new(false, false, false, 0, false, false, false);

    [Fact]
    public void AppliesAtOnceWhenTheKnightIsFine()
    {
        Assert.Equal(EffectDecision.Apply, new EffectTiming(0f, false).Decide(Alive(), 0f));
        // Paused by the question card, sitting on a bench without input: Geo, soul and shield still land.
        Assert.Equal(EffectDecision.Apply, new EffectTiming(0f, false).Decide(Alive(input: false, paused: true, bench: true), 0f));
    }

    [Fact]
    public void AfterADeathWaitsUntilTheKnightIsBackInControlForAMoment()
    {
        var timing = new EffectTiming(0f, false);
        Assert.Equal(EffectDecision.Wait, timing.Decide(Dead, 1f));
        Assert.Equal(EffectDecision.Wait, timing.Decide(Gone, 2f)); // the scene changes
        Assert.Equal(EffectDecision.Wait, timing.Decide(Alive(transitioning: true), 3f));
        Assert.Equal(EffectDecision.Wait, timing.Decide(Alive(input: false), 4f)); // waking up
        Assert.Equal(EffectDecision.Wait, timing.Decide(Alive(), 5f));
        Assert.Equal(EffectDecision.Wait, timing.Decide(Alive(), 5f + EffectTiming.SettleSeconds / 2));
        Assert.Equal(EffectDecision.Apply, timing.Decide(Alive(), 5f + EffectTiming.SettleSeconds));
        Assert.True(timing.WaitedForRespawn);
    }

    [Fact]
    public void LosingControlAgainRestartsTheSettleTime()
    {
        var timing = new EffectTiming(0f, false);
        timing.Decide(Dead, 0f);
        timing.Decide(Alive(), 1f);
        timing.Decide(Alive(input: false), 1.5f);
        Assert.Equal(EffectDecision.Wait, timing.Decide(Alive(), 1.6f));
        Assert.Equal(EffectDecision.Apply, timing.Decide(Alive(), 1.6f + EffectTiming.SettleSeconds + 0.01f));
    }

    [Fact]
    public void WakingUpOnTheBenchCounts()
    {
        var timing = new EffectTiming(0f, false);
        timing.Decide(Dead, 0f);
        timing.Decide(Alive(input: false, bench: true), 1f);
        Assert.Equal(EffectDecision.Apply, timing.Decide(Alive(input: false, bench: true), 1f + EffectTiming.SettleSeconds));
    }

    [Fact]
    public void LifebloodWaitsForTimeToRun()
    {
        var timing = new EffectTiming(0f, needsRunningGame: true);
        Assert.Equal(EffectDecision.Wait, timing.Decide(Alive(paused: true), 0f));
        Assert.Equal(EffectDecision.Apply, timing.Decide(Alive(), 1f));
    }

    [Fact]
    public void GivesUpInsteadOfApplyingVeryLate()
    {
        var timing = new EffectTiming(0f, false);
        timing.Decide(Dead, 0f);
        Assert.Equal(EffectDecision.GiveUp, timing.Decide(Alive(), EffectTiming.TimeoutSeconds + 1f));
    }

    [Fact]
    public void LifebloodMasksStayBetweenOneAndThree()
    {
        Assert.Equal(1, LifebloodRules.Masks(1, null));
        Assert.Equal(3, LifebloodRules.Masks(7, null));
        Assert.Equal(2, LifebloodRules.Masks(null, 2));
        Assert.Null(LifebloodRules.Masks(0, null));
        Assert.Null(LifebloodRules.Masks(null, null));
    }

    [Fact]
    public void LifebloodIsAppliedOnlyWhenTheGameCountedIt()
    {
        Assert.Null(LifebloodRules.Check(0, 1));
        Assert.NotNull(LifebloodRules.Check(2, 2));
    }
}
