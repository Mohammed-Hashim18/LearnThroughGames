using System;
using System.IO;
using System.Linq;
using System.Text.Json;
using GameLearning.HollowKnight;
using Xunit;

public class CompanionBrainTests
{
    /// <summary>Always the first line, so the tests know what it says.</summary>
    private static CompanionBrain Brain(string language = "en") => new(_ => 0) { Language = language };

    [Fact]
    public void TalksWhileItsLiveVoicePlays()
    {
        var brain = Brain();
        brain.VoiceSpeaking(true, 10f);
        brain.Tick(15f, questionOnScreen: false);
        Assert.Equal(CompanionMood.Talking, brain.Mood);
        brain.VoiceSpeaking(false, 16f);
        brain.Tick(16.1f, questionOnScreen: false);
        Assert.Equal(CompanionMood.Idle, brain.Mood);
    }

    [Fact]
    public void StopsTalkingByItselfWhenTheStopNeverComes()
    {
        var brain = Brain();
        brain.VoiceSpeaking(true, 10f);
        brain.Tick(50f, questionOnScreen: false);
        Assert.Equal(CompanionMood.Talking, brain.Mood);
        brain.Tick(71f, questionOnScreen: false);
        brain.Tick(73f, questionOnScreen: false);
        Assert.Equal(CompanionMood.Idle, brain.Mood);
    }

    [Fact]
    public void ThinksWhileAQuestionIsOpen()
    {
        var brain = Brain();
        brain.QuestionAsked(10f);
        brain.Tick(20f, questionOnScreen: true);
        Assert.Equal(CompanionMood.Thinking, brain.Mood);
        Assert.Null(brain.Line);
    }

    [Fact]
    public void StopsThinkingWhenTheQuestionIsPutOff()
    {
        var brain = Brain();
        brain.QuestionAsked(10f);
        brain.Tick(10.1f, questionOnScreen: false); // the card opens a frame later
        Assert.Equal(CompanionMood.Thinking, brain.Mood);
        brain.Tick(12f, questionOnScreen: false);
        Assert.Equal(CompanionMood.Idle, brain.Mood);
    }

    [Fact]
    public void SaysItGivesSpaceWhenTheHubBacksOff()
    {
        var brain = Brain();
        brain.BackOff(3f);
        Assert.Equal(CompanionMood.Talking, brain.Mood);
        Assert.Equal("I'll give you some space.", brain.Line);
    }

    [Fact]
    public void CheersARightAnswerAndComfortsAWrongOne()
    {
        var brain = Brain();
        brain.Answered(correct: true, timedOut: false, now: 1f);
        Assert.Equal(CompanionMood.Happy, brain.Mood);
        Assert.Equal("Great job!", brain.Line);

        brain.Answered(correct: false, timedOut: false, now: 20f);
        Assert.Equal(CompanionMood.Sad, brain.Mood);
        Assert.Equal("That's okay, we'll learn it together.", brain.Line);

        brain.Answered(correct: false, timedOut: true, now: 40f);
        Assert.Equal("Time's up! A bit faster next time.", brain.Line);
    }

    [Fact]
    public void LinesGoAwayAndTheMoodCalmsDown()
    {
        var brain = Brain();
        brain.Answered(correct: true, timedOut: false, now: 1f);
        brain.Tick(1f + CompanionBrain.LineSeconds + 0.1f, questionOnScreen: false);
        Assert.Equal(CompanionMood.Idle, brain.Mood);
        Assert.Null(brain.Line);
    }

    [Fact]
    public void ARewardAfterARightAnswerCheersButKeepsTheLine()
    {
        var brain = Brain();
        brain.Answered(correct: true, timedOut: false, now: 1f);
        brain.Reward("hollow-knight:soul.grant", 33, 1.2f);
        Assert.Equal(CompanionMood.Cheering, brain.Mood);
        Assert.Equal("Great job!", brain.Line);
    }

    [Fact]
    public void ARewardOnItsOwnSaysWhatItWas()
    {
        var brain = Brain("ar");
        brain.Reward("hollow-knight:shield", 5, 1f);
        Assert.Equal(CompanionMood.Cheering, brain.Mood);
        Assert.Equal("تفضّل: 5 ثوانٍ من الدرع!", brain.Line);
    }

    [Fact]
    public void ARewardThatFitsTheMomentSaysItsOwnLineEvenRightAfterAnAnswer()
    {
        var brain = Brain();
        brain.Answered(correct: true, timedOut: false, now: 1f);
        brain.Reward("hollow-knight:shield", 8, 1.2f, "boss");
        Assert.Equal(CompanionMood.Cheering, brain.Mood);
        Assert.Equal("A shield for the fight!", brain.Line);
        brain.Reward("hollow-knight:lifeblood", 1, 5f, "streak");
        Assert.Equal("Lifeblood for your streak!", brain.Line);
        // An unknown line: the usual words.
        brain.Reward("currency.grant", 25, 20f, "something-new");
        Assert.Equal("Here you go: 25 Geo!", brain.Line);
    }

    [Fact]
    public void RespawnLineInArabic()
    {
        var brain = Brain("ar");
        brain.Reward("hollow-knight:soul.grant", 99, 1f, "respawn");
        Assert.Equal("عدت إلى قدميك بروح كاملة!", brain.Line);
    }

    [Fact]
    public void SaysDidYouKnowForAFactButNeverOverAQuestion()
    {
        var brain = Brain();
        brain.Fact(1f);
        Assert.Equal(CompanionMood.Talking, brain.Mood);
        Assert.Equal("Did you know?", brain.Line);

        var asking = Brain();
        asking.QuestionAsked(1f);
        asking.Fact(2f);
        Assert.Equal(CompanionMood.Thinking, asking.Mood);
        Assert.Null(asking.Line);

        var answered = Brain();
        answered.Answered(correct: false, timedOut: false, now: 1f);
        answered.Fact(2f);
        Assert.Equal(CompanionMood.Sad, answered.Mood);
    }

    [Fact]
    public void FliesInThenChangesWhenItReachesTheKnightThenGreets()
    {
        var brain = Brain();
        brain.Enter(100f, animate: true);
        Assert.Equal(CompanionPhase.Approach, brain.Phase(100.5f));
        // Still flying while it is far: no change yet.
        Assert.Equal(CompanionPhase.Approach, brain.Phase(102f));
        brain.Tick(101f, questionOnScreen: false);
        Assert.Null(brain.Line);

        brain.Reached(102f);
        Assert.Equal(CompanionPhase.Change, brain.Phase(102.1f));
        var shown = 102f + CompanionBrain.ChangeSeconds;
        Assert.Equal(CompanionPhase.Shown, brain.Phase(shown));
        brain.Tick(shown, questionOnScreen: false);
        Assert.Equal(CompanionMood.Happy, brain.Mood);
        Assert.Equal("Let's play and learn together!", brain.Line);
    }

    [Fact]
    public void ItFliesAShortWhileEvenWhenItStartsClose()
    {
        var brain = Brain();
        brain.Enter(10f, animate: true);
        brain.Reached(10.1f); // too soon: ignored
        Assert.Equal(CompanionPhase.Approach, brain.Phase(10.2f));
        brain.Reached(10f + CompanionBrain.MinApproachSeconds);
        Assert.Equal(CompanionPhase.Change, brain.Phase(10f + CompanionBrain.MinApproachSeconds + 0.01f));
    }

    [Fact]
    public void ItChangesAnywayIfItNeverReachesTheKnight()
    {
        var brain = Brain();
        brain.Enter(0f, animate: true);
        Assert.Equal(CompanionPhase.Change, brain.Phase(CompanionBrain.MaxApproachSeconds + 0.1f));
        Assert.Equal(CompanionPhase.Shown, brain.Phase(CompanionBrain.MaxApproachSeconds + CompanionBrain.ChangeSeconds));
        // Reaching it later changes nothing.
        brain.Reached(CompanionBrain.MaxApproachSeconds + 2f);
        Assert.Equal(CompanionPhase.Shown, brain.Phase(CompanionBrain.MaxApproachSeconds + 2.1f));
    }

    [Fact]
    public void ANewSaveStartsANewArrival()
    {
        var brain = Brain();
        brain.Enter(0f, animate: true);
        brain.Reached(1f);
        brain.Enter(50f, animate: true);
        Assert.Equal(CompanionPhase.Approach, brain.Phase(51f));
    }

    [Fact]
    public void WithReducedMotionItJustAppearsAndGreets()
    {
        var brain = Brain();
        brain.Enter(5f, animate: false);
        Assert.Equal(CompanionPhase.Shown, brain.Phase(5f));
        Assert.Equal(CompanionMood.Happy, brain.Mood);
    }

    [Fact]
    public void AQuestionDuringTheEntranceWinsOverTheGreeting()
    {
        var brain = Brain();
        brain.Enter(0f, animate: true);
        brain.QuestionAsked(1f);
        brain.Tick(10f, questionOnScreen: true);
        Assert.Equal(CompanionMood.Thinking, brain.Mood);
        Assert.Null(brain.Line);
    }
}

public class CompanionMotionTests
{
    [Fact]
    public void FloatsBehindTheKnightAndAboveIt()
    {
        var right = CompanionMotion.TargetWorld(10f, 5f, facingRight: true);
        Assert.True(right.X < 10f);
        Assert.True(right.Y > 5f);
        var left = CompanionMotion.TargetWorld(10f, 5f, facingRight: false);
        Assert.True(left.X > 10f);
    }

    [Fact]
    public void ScreenPointsBecomeGuiPoints()
    {
        Assert.Equal((100f, 980f), CompanionMotion.ScreenToGui(100f, 100f, 1080f));
    }

    /// <summary>Runs the spring from rest at 0 toward 1 with this frame time; the positions it went through.</summary>
    private static float[] Spring(float dt, float seconds, float omega = CompanionMotion.FollowOmega)
    {
        var steps = (int)Math.Round(seconds / dt);
        var path = new float[steps];
        float x = 0f, v = 0f;
        for (var i = 0; i < steps; i++)
        {
            (x, v) = CompanionMotion.SpringStep(x, v, 1f, omega, dt);
            path[i] = x;
        }
        return path;
    }

    [Fact]
    public void TheSpringTrailsBehindThenArrivesWithoutOvershooting()
    {
        var path = Spring(1f / 60f, 3f);
        // A slight lag: after a tenth of a second it has not caught up yet.
        Assert.InRange(path[5], 0.01f, 0.5f);
        // It never goes past the target (critically damped) and gets there.
        Assert.All(path, x => Assert.InRange(x, 0f, 1.0001f));
        for (var i = 1; i < path.Length; i++) Assert.True(path[i] >= path[i - 1] - 1e-6f);
        Assert.Equal(1f, path[^1], 2);
    }

    [Theory]
    [InlineData(0.25f)]
    [InlineData(1f)]
    [InlineData(5f)]
    [InlineData(60f)]
    public void TheSpringStaysStableWithLongFrames(float dt)
    {
        // A hitch, an alt-tab, a long pause: no explosion, no overshoot, at the fastest stiffness too.
        foreach (var omega in new[] { CompanionMotion.FollowOmega, CompanionMotion.CatchUpOmega })
        {
            var path = Spring(dt, dt * 20, omega);
            Assert.All(path, x => Assert.InRange(x, 0f, 1.0001f));
            Assert.Equal(1f, path[^1], 2);
        }
        // Moving fast the wrong way: bounded, and it settles.
        float x2 = 0f, v2 = -50f;
        for (var i = 0; i < 20; i++)
        {
            (x2, v2) = CompanionMotion.SpringStep(x2, v2, 1f, CompanionMotion.CatchUpOmega, dt);
            Assert.InRange(x2, -10f, 10f);
        }
        Assert.Equal(1f, x2, 2);
    }

    [Fact]
    public void TheSpringIsTheSameAtAnyFrameRate()
    {
        var at30 = Spring(1f / 30f, 0.5f)[^1];
        var at144 = Spring(1f / 144f, 0.5f)[^1];
        Assert.Equal(at30, at144, 3);
        // A paused frame (no time, or a broken one) does not move it.
        Assert.Equal((0f, 2f), CompanionMotion.SpringStep(0f, 2f, 1f, 5f, 0f));
        Assert.Equal((0f, 2f), CompanionMotion.SpringStep(0f, 2f, 1f, 5f, float.NaN));
    }

    [Fact]
    public void ItHurriesWhenFarBehind()
    {
        Assert.Equal(CompanionMotion.FollowOmega, CompanionMotion.SpringOmega(0.5f));
        Assert.True(CompanionMotion.SpringOmega(3f) > CompanionMotion.FollowOmega);
        Assert.Equal(CompanionMotion.CatchUpOmega, CompanionMotion.SpringOmega(100f));
    }

    [Fact]
    public void ATeleportOnlyWhenTheKnightJumpsFar()
    {
        Assert.False(CompanionMotion.IsTeleport((0f, 0f), (3f, 4f)));
        Assert.False(CompanionMotion.IsTeleport((0f, 0f), (CompanionMotion.TeleportUnits - 0.1f, 0f)));
        Assert.True(CompanionMotion.IsTeleport((0f, 0f), (CompanionMotion.TeleportUnits + 0.1f, 0f)));
        Assert.True(CompanionMotion.IsTeleport((0f, 0f), (9f, 9f)));
    }

    [Fact]
    public void LeansIntoTheWayItMoves()
    {
        Assert.Equal(0f, CompanionMotion.Tilt(0f));
        // Moving right leans right: a clockwise turn, negative in Unity.
        Assert.True(CompanionMotion.Tilt(3f) < 0f);
        Assert.True(CompanionMotion.Tilt(-3f) > 0f);
        Assert.Equal(-CompanionMotion.MaxTiltDegrees, CompanionMotion.Tilt(500f));
    }

    [Fact]
    public void LeavesATrailOnlyWhenMovingFast()
    {
        Assert.Equal(0f, CompanionMotion.TrailRate(0.5f));
        Assert.True(CompanionMotion.TrailRate(6f) > 0f);
        Assert.Equal(40f, CompanionMotion.TrailRate(1000f));
    }

    [Fact]
    public void WithACardOpenItFloatsTowardTheCardOnItsSide()
    {
        Assert.Equal(0.11f, CompanionMotion.CardSideViewportX(0.3f));
        Assert.Equal(0.89f, CompanionMotion.CardSideViewportX(0.7f));
        var closer = CompanionMotion.Toward((0f, 0f), (10f, 4f), CompanionMotion.CardPull);
        Assert.InRange(closer.X, 0.1f, 9.9f);
        Assert.Equal((10f, 4f), CompanionMotion.Toward((0f, 0f), (10f, 4f), 2f));
    }

    [Fact]
    public void GlancesAroundOnlyAfterAQuietWhile()
    {
        Assert.False(CompanionMotion.Glancing(1f));
        Assert.True(CompanionMotion.Glancing(CompanionMotion.GlanceEvery + 0.1f));
        Assert.False(CompanionMotion.Glancing(CompanionMotion.GlanceEvery + CompanionMotion.GlanceSeconds + 0.1f));
        Assert.True(CompanionMotion.Glancing(2 * CompanionMotion.GlanceEvery + 0.1f));
    }

    [Fact]
    public void StaysOnScreen()
    {
        Assert.Equal((60f, 1020f), CompanionMotion.ClampToScreen((-50f, 2000f), 60f, 1920f, 1080f));
        Assert.Equal((500f, 500f), CompanionMotion.ClampToScreen((500f, 500f), 60f, 1920f, 1080f));
    }

    [Fact]
    public void TheFlightStartsOffTheScreenBehindTheKnight()
    {
        // Facing right: it comes from the top-left, off the screen.
        var (x, y) = CompanionMotion.ApproachStart(heroFacingRight: true, half: 50f, width: 1920f, height: 1080f);
        Assert.True(x < 0f && y > 1080f);
        // Facing left: from the top-right.
        (x, y) = CompanionMotion.ApproachStart(heroFacingRight: false, half: 50f, width: 1920f, height: 1080f);
        Assert.True(x > 1920f && y > 1080f);
    }

    [Fact]
    public void ItHasReachedTheKnightWhenCloseToItsPlace()
    {
        Assert.True(CompanionMotion.Reached((10f, 5f), (11f, 5.5f)));
        Assert.False(CompanionMotion.Reached((0f, 0f), (5f, 5f)));
    }

    [Fact]
    public void TheChangeSwellsFlashesAndSwapsLookAtThePeak()
    {
        var start = CompanionMotion.Change(0f);
        var peak = CompanionMotion.Change(0.5f);
        var end = CompanionMotion.Change(1f);
        Assert.Equal(1f, start.Scale, 3);
        Assert.False(start.NewLook);
        Assert.True(peak.Scale > 1.2f && peak.Flash > 0.99f && peak.NewLook);
        Assert.Equal(1f, end.Scale, 3);
        Assert.Equal(0f, end.Flash, 3);
        Assert.True(end.NewLook);
    }

    [Fact]
    public void MoodMovesEndAndStayBounded()
    {
        Assert.Equal(0f, CompanionMotion.Hop(1.5f, 1f));
        Assert.True(CompanionMotion.Hop(0.25f, 1f) < 0f);
        Assert.Equal(0f, CompanionMotion.Spin(2f));
        Assert.InRange(CompanionMotion.Sink(10f, 1f), 13.9f, 14.1f);
        Assert.InRange(CompanionMotion.Bob(0.8f, 1f), -8.01f, 8.01f);
    }

    [Fact]
    public void BlinksAndTalksWithTheRightPictures()
    {
        Assert.Equal("idle", CompanionArt.For(CompanionMood.Idle, 1f));
        Assert.Equal("blink", CompanionArt.For(CompanionMood.Idle, 4.4f));
        Assert.Equal("talking", CompanionArt.For(CompanionMood.Talking, 0.05f));
        Assert.Equal("talking-closed", CompanionArt.For(CompanionMood.Talking, 0.2f));
        Assert.Equal("cheering", CompanionArt.For(CompanionMood.Cheering, 0f));
    }
}

public class CompanionFeelTests
{
    [Theory]
    [InlineData("follow", "Follow")]
    [InlineData("corner", "Corner")]
    [InlineData("hidden", "Hidden")]
    [InlineData(null, "Follow")]
    [InlineData("somewhere", "Follow")]
    public void ReadsWhereThePlayerWantsIt(string? value, string place)
    {
        Assert.Equal(place, CompanionPlaces.Parse(value).ToString());
    }

    [Fact]
    public void LooksTheWayTheKnightLooksAndFloatsBehindIt()
    {
        foreach (var right in new[] { true, false })
        {
            Assert.Equal(right, CompanionPlaces.LooksRight(CompanionPlace.Follow, right, cardOpen: false, selfViewportX: 0.4f, glancing: false));
            // Behind the Knight: on the side it does not face.
            var target = CompanionMotion.TargetWorld(0f, 0f, right);
            Assert.Equal(right, target.X < 0f);
        }
    }

    [Fact]
    public void InTheCornerItLooksAtTheMiddleOfTheScreen()
    {
        Assert.True(CompanionPlaces.LooksRight(CompanionPlace.Corner, heroFacingRight: false, cardOpen: false, selfViewportX: 0.07f, glancing: false));
    }

    [Fact]
    public void LooksAtAnOpenCardAndDoesNotGlanceAway()
    {
        Assert.True(CompanionPlaces.LooksRight(CompanionPlace.Follow, heroFacingRight: false, cardOpen: true, selfViewportX: 0.2f, glancing: true));
        Assert.False(CompanionPlaces.LooksRight(CompanionPlace.Follow, heroFacingRight: true, cardOpen: true, selfViewportX: 0.8f, glancing: false));
    }

    [Fact]
    public void AnIdleGlanceLooksTheOtherWay()
    {
        Assert.False(CompanionPlaces.LooksRight(CompanionPlace.Follow, heroFacingRight: true, cardOpen: false, selfViewportX: 0.4f, glancing: true));
    }

    [Fact]
    public void TurnsWithASquashNotAnInstantMirror()
    {
        var facing = new CompanionFacing();
        Assert.Equal((1f, 1f), facing.Scale(0f));
        facing.Face(false, 10f);
        Assert.True(facing.Turning(10.05f));
        // Halfway: thin and a little taller, then mirrored.
        var half = facing.Scale(10f + CompanionFacing.TurnSeconds / 2f);
        Assert.InRange(half.X, -0.05f, 0.05f);
        Assert.Equal(1f + CompanionFacing.Stretch, half.Y, 3);
        var early = facing.Scale(10f + CompanionFacing.TurnSeconds * 0.2f);
        Assert.InRange(early.X, 0.1f, 0.99f);
        Assert.Equal((-1f, 1f), facing.Scale(10f + CompanionFacing.TurnSeconds));
        Assert.False(facing.Turning(11f));
        // Facing the same way again does not restart the turn.
        facing.Face(false, 12f);
        Assert.Equal((-1f, 1f), facing.Scale(12.05f));
    }

    [Fact]
    public void TurningBackHalfwayStartsFromWhereItIs()
    {
        var facing = new CompanionFacing();
        facing.Face(false, 0f);
        var quarter = CompanionFacing.TurnSeconds / 4f;
        var before = facing.Scale(quarter).X;
        facing.Face(true, quarter);
        Assert.Equal(before, facing.Scale(quarter).X, 4); // no jump
        Assert.Equal((1f, 1f), facing.Scale(quarter + CompanionFacing.TurnSeconds));
    }

    [Fact]
    public void SnapsTheWayItLooksWhenItAppears()
    {
        var facing = new CompanionFacing();
        facing.Snap(false);
        Assert.Equal((-1f, 1f), facing.Scale(0f));
        Assert.False(facing.Turning(0f));
    }

    [Fact]
    public void FlinchesWhenTheKnightIsHit()
    {
        var reactions = new CompanionReactions();
        Assert.Equal(0f, reactions.Flinch(5f));
        reactions.Hurt(5f);
        Assert.Equal(1f, reactions.Flinch(5f));
        Assert.InRange(reactions.Flinch(5.2f), 0.01f, 0.99f);
        Assert.InRange(reactions.Shake(5.03f), -1f, 1f);
        Assert.Equal(0f, reactions.Flinch(5f + CompanionReactions.FlinchSeconds));
        Assert.Equal(0f, reactions.Shake(6f));
    }

    [Fact]
    public void GlowsWhileTheKnightFocusesAndWhenItHeals()
    {
        var reactions = new CompanionReactions();
        Assert.Equal(0f, reactions.Glow(1f, focusing: false));
        Assert.InRange(reactions.Glow(1f, focusing: true), 0.3f, 0.7f);
        reactions.Healed(2f);
        Assert.Equal(1f, reactions.Glow(2.15f, focusing: false), 3);
        Assert.InRange(reactions.Glow(2.8f, focusing: false), 0.01f, 0.99f);
        Assert.Equal(0f, reactions.Glow(2f + CompanionReactions.HealGlowSeconds, focusing: false));
    }
}

/// <summary>The embedded lines and art match the app's files.</summary>
public class CompanionFilesTests
{
    private static string RepoFile(params string[] parts)
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null && !File.Exists(Path.Combine(dir.FullName, "pnpm-workspace.yaml"))) dir = dir.Parent;
        Assert.NotNull(dir);
        return Path.Combine(new[] { dir!.FullName }.Concat(parts).ToArray());
    }

    [Theory]
    [InlineData("ar")]
    [InlineData("en")]
    public void LinesMatchTheLocaleFiles(string language)
    {
        using var json = JsonDocument.Parse(File.ReadAllText(RepoFile("packages", "locales", "src", language + ".json")));
        var companion = json.RootElement.GetProperty("companion");
        foreach (var (key, lines) in CompanionLines.All)
        {
            var expected = companion.GetProperty(key);
            var texts = expected.ValueKind == JsonValueKind.Array
                ? expected.EnumerateArray().Select(e => e.GetString()!).ToArray()
                : new[] { expected.GetString()! };
            Assert.Equal(texts, language == "ar" ? lines.Ar : lines.En);
        }
        var overlay = json.RootElement.GetProperty("overlay");
        foreach (var (effect, name) in CompanionLines.RewardNames)
        {
            Assert.Equal(overlay.GetProperty(effect).GetString(), language == "ar" ? name.Ar : name.En);
        }
        var rewardLines = companion.GetProperty("rewardLines");
        Assert.Equal(rewardLines.EnumerateObject().Count(), CompanionLines.RewardLines.Count);
        foreach (var (key, text) in CompanionLines.RewardLines)
        {
            Assert.Equal(rewardLines.GetProperty(key).GetString(), language == "ar" ? text.Ar : text.En);
        }
    }

    [Fact]
    public void EveryPictureIsThere()
    {
        foreach (var name in CompanionArt.Names)
        {
            Assert.True(File.Exists(RepoFile("integrations", "hollow-knight", "art", $"companion-{name}.png")), name);
        }
    }
}
