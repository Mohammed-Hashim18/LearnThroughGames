using GameLearning.HollowKnight;
using Xunit;

public class ShadeWatchTests
{
    [Fact]
    public void BeatingTheShadeIsARecovery()
    {
        Assert.True(ShadeWatch.Recovered("soulLimited", newValue: false, oldValue: true));
    }

    [Fact]
    public void DyingOrOtherFlagsAreNot()
    {
        Assert.False(ShadeWatch.Recovered("soulLimited", newValue: true, oldValue: false)); // a death
        Assert.False(ShadeWatch.Recovered("soulLimited", newValue: false, oldValue: false)); // no Shade
        Assert.False(ShadeWatch.Recovered("atBench", newValue: false, oldValue: true));
    }
}
