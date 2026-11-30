using GameLearning.HollowKnight;
using Xunit;

public class CalmDetectorTests
{
    private static readonly CalmInput Quiet = new(inWorld: true, steady: true, bossFight: false, enemyNear: false);

    private static CalmDetector CalmAt(float now)
    {
        var d = new CalmDetector();
        d.Update(now - 2f, Quiet);
        Assert.True(d.Update(now, Quiet));
        Assert.True(d.Calm);
        return d;
    }

    [Fact]
    public void StartsBusyAndTurnsCalmAfterAQuietMoment()
    {
        var d = new CalmDetector();
        Assert.False(d.Calm);
        Assert.False(d.Update(0f, Quiet));
        Assert.False(d.Update(0.9f, Quiet));
        Assert.True(d.Update(1f, Quiet));
        Assert.True(d.Calm);
        Assert.Equal("", d.Reason);
        Assert.False(d.Update(5f, Quiet)); // no change, nothing to report
    }

    [Fact]
    public void AHitMakesItBusyAtOnceForTheHurtSeconds()
    {
        var d = CalmAt(10f);
        d.Hurt(10.5f);
        Assert.True(d.Update(10.5f, Quiet));
        Assert.False(d.Calm);
        Assert.Equal("hurt", d.Reason);
        Assert.False(d.Update(14.4f, Quiet)); // still within 4 s of the hit
        Assert.False(d.Update(14.6f, Quiet)); // quiet from here…
        Assert.False(d.Update(15.5f, Quiet));
        Assert.True(d.Update(15.7f, Quiet)); // …and calm after a quiet second
    }

    [Fact]
    public void HurtSecondsCanBeChanged()
    {
        var d = CalmAt(10f);
        d.HurtSeconds = 1f;
        d.Hurt(10f);
        d.Update(10f, Quiet);
        Assert.False(d.Update(11.1f, Quiet)); // 1 s after the hit: quiet from here
        Assert.True(d.Update(12.1f, Quiet));
        Assert.True(d.Calm);
    }

    [Fact]
    public void ABossFightIsBusyAtOnceUntilItEnds()
    {
        var d = CalmAt(10f);
        var boss = new CalmInput(true, true, bossFight: true, enemyNear: false);
        Assert.True(d.Update(10.1f, boss));
        Assert.Equal("boss", d.Reason);
        Assert.False(d.Update(100f, boss));
        Assert.False(d.Update(101f, Quiet));
        Assert.True(d.Update(102f, Quiet));
    }

    [Fact]
    public void AJumpOrADoorDoesNotFlipIt()
    {
        var d = CalmAt(10f);
        var jumping = new CalmInput(true, steady: false, false, false);
        var door = new CalmInput(inWorld: false, true, false, false);
        Assert.False(d.Update(10.5f, jumping));
        Assert.False(d.Update(11.8f, jumping));
        Assert.False(d.Update(12f, Quiet));
        Assert.False(d.Update(13f, door));
        Assert.False(d.Update(14.5f, door));
        Assert.False(d.Update(15f, Quiet));
        Assert.True(d.Calm);
    }

    [Fact]
    public void EnemiesCloseOrLongAirTimeTurnItBusyAfterTwoSeconds()
    {
        var d = CalmAt(10f);
        var enemy = new CalmInput(true, true, false, enemyNear: true);
        Assert.False(d.Update(10f, enemy));
        Assert.False(d.Update(11.9f, enemy));
        Assert.True(d.Update(12f, enemy));
        Assert.Equal("enemy", d.Reason);

        var e = CalmAt(20f);
        var air = new CalmInput(true, steady: false, false, false);
        e.Update(20f, air);
        Assert.True(e.Update(22.1f, air));
        Assert.Equal("moving", e.Reason);
    }

    [Fact]
    public void AMenuOrCutsceneKeepsItBusy()
    {
        var d = new CalmDetector();
        var away = new CalmInput(inWorld: false, steady: false, false, false);
        for (var t = 0f; t < 10f; t += 0.2f) Assert.False(d.Update(t, away));
        Assert.False(d.Calm);
        Assert.Equal("away", d.Reason);
    }
}
