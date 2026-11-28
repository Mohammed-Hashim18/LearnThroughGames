using System.Linq;
using GameLearning.HollowKnight;
using Newtonsoft.Json.Linq;
using Xunit;

public class RaceEffectsTests
{
    private static JObject P(string json) => JObject.Parse(json);

    // ── Params: darkness ───────────────────────────────────────────────────────

    [Theory]
    [InlineData("{ \"seconds\": 10 }", 10f)]
    [InlineData("{ \"seconds\": 7.5 }", 7.5f)]
    [InlineData("{ \"seconds\": 0.2 }", 1f)]
    [InlineData("{ \"seconds\": 60 }", 15f)]
    public void DarknessSecondsAreClampedTo1To15(string json, float expected)
    {
        Assert.Null(RaceEffects.ReadDarkness(P(json), out var seconds));
        Assert.Equal(expected, seconds, 3);
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("{ \"seconds\": \"10\" }")]
    [InlineData("{ \"seconds\": null }")]
    [InlineData("{ \"seconds\": 0 }")]
    [InlineData("{ \"seconds\": -3 }")]
    [InlineData("{ \"seconds\": true }")]
    public void DarknessWithoutPositiveSecondsIsRefused(string json)
    {
        Assert.NotNull(RaceEffects.ReadDarkness(P(json), out _));
    }

    // ── Params: soul drain ─────────────────────────────────────────────────────

    [Theory]
    [InlineData("{ \"amount\": 33 }", 33)]
    [InlineData("{ \"amount\": 0.4 }", 1)]
    [InlineData("{ \"amount\": 32.6 }", 33)]
    [InlineData("{ \"amount\": 500 }", 99)]
    public void SoulDrainAmountIsClampedTo1To99(string json, int expected)
    {
        Assert.Null(RaceEffects.ReadSoulDrain(P(json), out var amount));
        Assert.Equal(expected, amount);
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("{ \"amount\": 0 }")]
    [InlineData("{ \"amount\": -33 }")]
    [InlineData("{ \"amount\": \"lots\" }")]
    public void SoulDrainWithoutPositiveAmountIsRefused(string json)
    {
        Assert.NotNull(RaceEffects.ReadSoulDrain(P(json), out _));
    }

    [Theory]
    [InlineData(99, 33, 33)]
    [InlineData(20, 33, 20)]
    [InlineData(0, 33, 0)]
    [InlineData(-5, 33, 0)]
    public void SoulNeverGoesBelowZero(int soulNow, int amount, int taken)
    {
        Assert.Equal(taken, RaceEffects.SoulToTake(soulNow, amount));
    }

    // ── Params: slow ───────────────────────────────────────────────────────────

    [Theory]
    [InlineData("{ \"seconds\": 8, \"factor\": 0.7 }", 8f, 0.7f)]
    [InlineData("{ \"seconds\": 8, \"factor\": 0.1 }", 8f, 0.5f)]
    [InlineData("{ \"seconds\": 8, \"factor\": 2 }", 8f, 1f)]
    [InlineData("{ \"seconds\": 30, \"factor\": 0.6 }", 15f, 0.6f)]
    [InlineData("{ \"seconds\": 8 }", 8f, RaceEffects.DefaultFactor)]
    [InlineData("{ \"seconds\": 8, \"factor\": null }", 8f, RaceEffects.DefaultFactor)]
    public void SlowSecondsAndFactorAreClamped(string json, float seconds, float factor)
    {
        Assert.Null(RaceEffects.ReadSlow(P(json), out var s, out var f));
        Assert.Equal(seconds, s, 3);
        Assert.Equal(factor, f, 3);
    }

    [Theory]
    [InlineData("{ \"factor\": 0.7 }")]
    [InlineData("{ \"seconds\": 8, \"factor\": 0 }")]
    [InlineData("{ \"seconds\": 8, \"factor\": -1 }")]
    [InlineData("{ \"seconds\": 8, \"factor\": \"slow\" }")]
    public void SlowWithBadParamsIsRefused(string json)
    {
        Assert.NotNull(RaceEffects.ReadSlow(P(json), out _, out _));
    }

    // ── The clock: game time, extend instead of stack, at most 15 s ────────────

    [Fact]
    public void ClockRunsOnlyWithGameTime()
    {
        var clock = new TimedEffect();
        Assert.False(clock.Start(10));
        clock.Tick(4f);
        clock.Tick(0f); // paused: time scale 0
        clock.Tick(0f);
        Assert.Equal(6f, clock.Remaining, 3);
        Assert.True(clock.Active);
    }

    [Fact]
    public void ClockEndsOnceAndThenStaysOff()
    {
        var clock = new TimedEffect();
        clock.Start(2);
        Assert.False(clock.Tick(1.5f));
        Assert.True(clock.Tick(1f));
        Assert.False(clock.Active);
        Assert.Equal(0f, clock.Remaining);
        Assert.False(clock.Tick(1f));
    }

    [Fact]
    public void SecondHitExtendsInsteadOfStacking()
    {
        var clock = new TimedEffect();
        clock.Start(10);
        clock.Tick(6f);
        Assert.True(clock.Start(10)); // 4 left + 10
        Assert.Equal(14f, clock.Remaining, 3);
        Assert.Equal(6f, clock.Elapsed, 3); // no new fade-in
    }

    [Fact]
    public void ExtensionNeverPassesFifteenSecondsLeft()
    {
        var clock = new TimedEffect();
        clock.Start(10);
        clock.Start(10);
        clock.Start(15);
        Assert.Equal(RaceEffects.MaxSeconds, clock.Remaining, 3);
    }

    [Fact]
    public void ClearStopsAtOnce()
    {
        var clock = new TimedEffect();
        clock.Start(10);
        clock.Clear();
        Assert.False(clock.Active);
        Assert.Equal(0f, clock.Fade(0.8f, 1.2f));
        Assert.False(clock.Start(5)); // a fresh start after a clear
    }

    [Fact]
    public void FadesInAndOut()
    {
        var clock = new TimedEffect();
        clock.Start(10);
        Assert.Equal(0f, clock.Fade(1f, 1f), 3);
        clock.Tick(0.5f);
        Assert.Equal(0.5f, clock.Fade(1f, 1f), 3);
        clock.Tick(5f);
        Assert.Equal(1f, clock.Fade(1f, 1f), 3);
        clock.Tick(4f); // 0.5 s left
        Assert.Equal(0.5f, clock.Fade(1f, 1f), 3);
    }

    // ── Slow: scales run input only while active, back to exactly 1 afterwards ─

    [Fact]
    public void SlowScalesRunInputWhileActiveAndRestoresExactly()
    {
        var slow = new SlowState();
        Assert.Equal(1f, slow.Scale(1f));
        slow.Start(8, 0.7f);
        Assert.Equal(0.7f, slow.Scale(1f), 4);
        Assert.Equal(-0.35f, slow.Scale(-0.5f), 4);
        slow.Tick(8.01f);
        Assert.False(slow.Active);
        Assert.Equal(1f, slow.Factor);
        Assert.Equal(1f, slow.Scale(1f));
        Assert.Equal(-1f, slow.Scale(-1f));
    }

    [Fact]
    public void SlowClearedByDeathOrMenuRestoresExactly()
    {
        var slow = new SlowState();
        slow.Start(15, 0.5f);
        slow.Tick(1f);
        slow.Clear();
        Assert.False(slow.Active);
        Assert.Equal(0.8f, slow.Scale(0.8f));
    }

    [Fact]
    public void SlowExtensionKeepsTheStrongerFactorAndDoesNotMultiply()
    {
        var slow = new SlowState();
        slow.Start(8, 0.7f);
        Assert.True(slow.Start(8, 0.9f));
        Assert.Equal(0.7f, slow.Factor, 4);
        Assert.True(slow.Start(2, 0.6f));
        Assert.Equal(0.6f, slow.Factor, 4); // not 0.7 * 0.6
        Assert.Equal(RaceEffects.MaxSeconds, slow.Clock.Remaining, 3);
    }

    [Fact]
    public void SlowFactorIsClampedEvenWhenCalledDirectly()
    {
        var slow = new SlowState();
        slow.Start(5, 0.1f);
        Assert.Equal(RaceEffects.MinFactor, slow.Factor, 4);
    }

    // ── Darkness shape: clear around the Knight, never fully black ────────────

    [Fact]
    public void DarknessIsClearAtTheKnightAndNeverBlack()
    {
        var (inner, outer) = DarknessShape.Radii(1920, 1080);
        Assert.True(inner > 0f && inner < outer && outer < 1f);
        Assert.Equal(0f, DarknessShape.Alpha(0f, inner, outer));
        Assert.Equal(0f, DarknessShape.Alpha(inner, inner, outer));
        var last = 0f;
        for (var r = 0f; r <= 1.5f; r += 0.01f)
        {
            var a = DarknessShape.Alpha(r, inner, outer);
            Assert.True(a >= last - 1e-6f, "darker further out");
            Assert.True(a < 1f, "never fully black");
            last = a;
        }
        Assert.Equal(DarknessShape.MaxAlpha, DarknessShape.Alpha(1f, inner, outer), 4);
    }

    [Theory]
    [InlineData(1920, 1080)]
    [InlineData(1280, 1024)]
    [InlineData(3440, 1440)]
    public void ClearCircleIsTheSameShareOfScreenHeight(int w, int h)
    {
        var (inner, _) = DarknessShape.Radii(w, h);
        var (_, _, size) = DarknessShape.Rect(0, 0, w, h);
        Assert.Equal(DarknessShape.ClearRadius * h, inner * size / 2f, 1);
    }

    [Theory]
    [InlineData(0, 0)]
    [InlineData(1920, 1080)]
    [InlineData(960, 540)]
    [InlineData(-200, 300)]
    public void VignetteCoversTheWholeScreenWhereverTheKnightIs(float kx, float ky)
    {
        const float w = 1920, h = 1080;
        var (x, y, size) = DarknessShape.Rect(kx, ky, w, h);
        Assert.True(x <= 0 && y <= 0 && x + size >= w && y + size >= h);
        // The screen's corners are inside the texture's circle (r <= 1), so they get the full darkness.
        foreach (var (cx, cy) in new[] { (0f, 0f), (w, 0f), (0f, h), (w, h) })
        {
            var r = System.Math.Sqrt((cx - kx) * (cx - kx) + (cy - ky) * (cy - ky)) / (size / 2f);
            if (kx is >= 0 and <= w && ky is >= 0 and <= h) Assert.True(r <= 1.0001);
        }
    }

    // ── When a sabotage is refused ─────────────────────────────────────────────

    private static PlaySnapshot Playing() => new()
    {
        HeroPresent = true,
        GameplayScene = true,
        StatePlaying = true,
        AcceptingInput = true,
        MapZone = "CROSSROADS",
    };

    [Fact]
    public void SabotageLandsInNormalPlay() => Assert.Null(SabotageGate.Check(Playing()));

    [Fact]
    public void SabotageIsRefusedWhenNotControllable()
    {
        var s = Playing();
        s.HeroPresent = false;
        Assert.NotNull(SabotageGate.Check(s));
        s = Playing(); s.GameplayScene = false; Assert.NotNull(SabotageGate.Check(s));
        s = Playing(); s.Paused = true; Assert.NotNull(SabotageGate.Check(s));
        s = Playing(); s.StatePlaying = false; Assert.NotNull(SabotageGate.Check(s)); // cutscene, loading
        s = Playing(); s.Transitioning = true; Assert.NotNull(SabotageGate.Check(s));
        s = Playing(); s.Dead = true; Assert.NotNull(SabotageGate.Check(s));
        s = Playing(); s.AcceptingInput = false; Assert.NotNull(SabotageGate.Check(s)); // bench, inventory
        s = Playing(); s.ControlRelinquished = true; Assert.NotNull(SabotageGate.Check(s));
    }

    [Theory]
    [InlineData("DREAM_WORLD")]
    [InlineData("WHITE_PALACE")]
    [InlineData("GODS_GLORY")]
    public void SabotageIsRefusedInADream(string zone)
    {
        var s = Playing();
        s.MapZone = zone;
        Assert.Contains("dream", SabotageGate.Check(s));
    }

    [Fact]
    public void OnlyTheThreeSabotagesWaitForControl()
    {
        Assert.True(RaceEffects.IsSabotage(RaceEffects.Darkness));
        Assert.True(RaceEffects.IsSabotage(RaceEffects.SoulDrain));
        Assert.True(RaceEffects.IsSabotage(RaceEffects.Slow));
        Assert.False(RaceEffects.IsSabotage(RaceEffects.RaceStatus));
        Assert.False(RaceEffects.IsSabotage(RaceEffects.MessageShow));
        Assert.False(RaceEffects.IsSabotage("currency.grant"));
    }

    // ── Banner message ─────────────────────────────────────────────────────────

    [Fact]
    public void MessageIsTrimmedAndArabicIsDetected()
    {
        Assert.Null(RaceEffects.ReadMessage(P("{ \"text\": \"  Sara sent Darkness!  \", \"language\": \"en\" }"), out var text, out var arabic));
        Assert.Equal("Sara sent Darkness!", text);
        Assert.False(arabic);
        Assert.Null(RaceEffects.ReadMessage(P("{ \"text\": \"سارة أرسلت الظلام!\" }"), out _, out arabic));
        Assert.True(arabic);
        Assert.Null(RaceEffects.ReadMessage(P("{ \"text\": \"Sara!\", \"language\": \"ar-SA\" }"), out _, out arabic));
        Assert.True(arabic);
    }

    [Fact]
    public void EmptyOrHugeMessages()
    {
        Assert.NotNull(RaceEffects.ReadMessage(P("{}"), out _, out _));
        Assert.NotNull(RaceEffects.ReadMessage(P("{ \"text\": \"   \" }"), out _, out _));
        Assert.Null(RaceEffects.ReadMessage(P($"{{ \"text\": \"{new string('a', 500)}\" }}"), out var text, out _));
        Assert.Equal(RaceEffects.MaxMessageLength, text.Length);
    }

    // ── Race bar ───────────────────────────────────────────────────────────────

    [Fact]
    public void RaceStatusIsSortedLeaderFirstAndClamped()
    {
        var json = "{ \"goal\": 20, \"players\": [" +
            "{ \"name\": \"Sara\", \"right\": 7 }," +
            "{ \"name\": \"A very long name that goes on\", \"right\": 12, \"you\": true }," +
            "{ \"name\": \"  \", \"right\": -3 }," +
            "{ \"name\": \"Omar\", \"right\": 7 }] }";
        Assert.Null(RaceEffects.ReadRaceStatus(P(json), out var status));
        Assert.NotNull(status);
        Assert.Equal(20, status!.Goal);
        Assert.Equal(new[] { 12, 7, 7, 0 }, System.Linq.Enumerable.Select(status.Players, p => p.Right));
        Assert.Equal(RaceEffects.MaxNameLength, status.Players[0].Name.Length);
        Assert.True(status.Players[0].You);
        Assert.Equal("Sara", status.Players[1].Name); // ties keep the hub's order
        Assert.Equal("Omar", status.Players[2].Name);
        Assert.Equal("?", status.Players[3].Name);
        Assert.Equal(0.6f, status.Share(status.Players[0]), 3);
    }

    [Fact]
    public void RaceBarShareNeverPassesFull()
    {
        Assert.Null(RaceEffects.ReadRaceStatus(P("{ \"goal\": 5, \"players\": [{ \"name\": \"Sara\", \"right\": 9 }] }"), out var status));
        Assert.Equal(1f, status!.Share(status.Players[0]));
    }

    [Fact]
    public void RaceBarHidesOnEmptyListOrVisibleFalse()
    {
        Assert.Null(RaceEffects.ReadRaceStatus(P("{ \"goal\": 20, \"players\": [] }"), out var status));
        Assert.Null(status);
        Assert.Null(RaceEffects.ReadRaceStatus(P("{ \"goal\": 20, \"visible\": false, \"players\": [{ \"name\": \"Sara\", \"right\": 1 }] }"), out status));
        Assert.Null(status);
    }

    [Fact]
    public void RaceBarShowsAtMostEightPlayers()
    {
        var players = string.Join(",", System.Linq.Enumerable.Range(0, 12).Select(i => $"{{ \"name\": \"P{i}\", \"right\": {i} }}"));
        Assert.Null(RaceEffects.ReadRaceStatus(P($"{{ \"goal\": 20, \"players\": [{players}] }}"), out var status));
        Assert.Equal(RaceEffects.MaxRacePlayers, status!.Players.Count);
    }

    [Theory]
    [InlineData("{ \"players\": [] }")]
    [InlineData("{ \"goal\": 0, \"players\": [] }")]
    [InlineData("{ \"goal\": 20 }")]
    [InlineData("{ \"goal\": 20, \"players\": {} }")]
    [InlineData("{ \"goal\": 20, \"players\": [ 3 ] }")]
    [InlineData("{ \"goal\": 20, \"players\": [ { \"name\": \"Sara\" } ] }")]
    public void BadRaceStatusIsRefused(string json)
    {
        Assert.NotNull(RaceEffects.ReadRaceStatus(P(json), out _));
    }
}
