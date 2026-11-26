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
    public void EntersInThreeStepsThenGreets()
    {
        var brain = Brain();
        brain.Enter(100f, animate: true);
        Assert.Equal(CompanionPhase.Drop, brain.Phase(100.5f));
        Assert.Equal(CompanionPhase.Dark, brain.Phase(100f + CompanionBrain.DropSeconds + 0.1f));
        Assert.Equal(CompanionPhase.Reveal, brain.Phase(100f + CompanionBrain.DropSeconds + CompanionBrain.DarkSeconds + 0.1f));
        brain.Tick(101f, questionOnScreen: false);
        Assert.Null(brain.Line);

        var shown = 100f + CompanionBrain.DropSeconds + CompanionBrain.DarkSeconds + CompanionBrain.RevealSeconds;
        Assert.Equal(CompanionPhase.Shown, brain.Phase(shown));
        brain.Tick(shown, questionOnScreen: false);
        Assert.Equal(CompanionMood.Happy, brain.Mood);
        Assert.Equal("Let's play and learn together!", brain.Line);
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

    [Fact]
    public void FollowsSmoothlyAndTheSameAtAnyFrameRate()
    {
        var target = (100f, 0f);
        var oneStep = CompanionMotion.Follow((0f, 0f), target, 0.1f);
        Assert.InRange(oneStep.Item1, 1f, 99f);

        var manySteps = (0f, 0f);
        for (var i = 0; i < 10; i++) manySteps = CompanionMotion.Follow(manySteps, target, 0.01f);
        Assert.Equal(oneStep.Item1, manySteps.Item1, 3);

        // A paused frame (no time) does not move it, a long time brings it there.
        Assert.Equal((0f, 0f), CompanionMotion.Follow((0f, 0f), target, 0f));
        Assert.Equal(100f, CompanionMotion.Follow((0f, 0f), target, 10f).X, 2);
    }

    [Fact]
    public void SnapsOnlyWhenFarAway()
    {
        Assert.False(CompanionMotion.ShouldSnap((0f, 0f), (100f, 100f), 1080f));
        Assert.True(CompanionMotion.ShouldSnap((0f, 0f), (900f, 0f), 1080f));
    }

    [Fact]
    public void StaysOnScreen()
    {
        Assert.Equal((60f, 1020f), CompanionMotion.ClampToScreen((-50f, 2000f), 60f, 1920f, 1080f));
        Assert.Equal((500f, 500f), CompanionMotion.ClampToScreen((500f, 500f), 60f, 1920f, 1080f));
    }

    [Fact]
    public void TheDropStartsAboveAndLandsInPlace()
    {
        Assert.Equal(-100f, CompanionMotion.DropY(0f, -100f, 400f), 3);
        Assert.Equal(400f, CompanionMotion.DropY(1f, -100f, 400f), 3);
        // It overshoots a little before settling.
        Assert.Contains(Enumerable.Range(1, 99), i => CompanionMotion.DropY(i / 100f, -100f, 400f) > 400f);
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
