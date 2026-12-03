using GameLearning.HollowKnight;
using Xunit;

public class VoiceDuckTests
{
    private const float Frame = 0.05f;

    /// <summary>Runs frames until the volume stops changing (or a few seconds), from <paramref name="volume"/>.</summary>
    private static float Settle(VoiceDuck duck, float volume, ref float now, float factor = 0.3f, bool enabled = true)
    {
        for (var i = 0; i < 100; i++)
        {
            now += Frame;
            var next = duck.Step(volume, now, Frame, factor, enabled);
            if (next == null) break;
            volume = next.Value;
        }
        return volume;
    }

    [Fact]
    public void QuietWithoutVoiceLeavesTheSoundAlone()
    {
        var duck = new VoiceDuck();
        Assert.Null(duck.Step(1f, 1f, Frame, 0.3f, enabled: true));
    }

    [Fact]
    public void TalkingFadesDownAndBackUp()
    {
        var duck = new VoiceDuck();
        var now = 0f;
        duck.Voice(speaking: true, listening: null, now);
        // Not at once: the first frame only moves a bit.
        var first = duck.Step(1f, now + Frame, Frame, 0.3f, enabled: true);
        Assert.NotNull(first);
        Assert.True(first > 0.3f && first < 1f);
        var low = Settle(duck, first!.Value, ref now);
        Assert.Equal(0.3f, low, 3);
        duck.Voice(speaking: false, listening: null, now);
        var back = Settle(duck, low, ref now);
        Assert.Equal(1f, back, 3);
        // Back where it was: it stops touching the volume.
        Assert.Null(duck.Step(back, now + Frame, Frame, 0.3f, enabled: true));
    }

    [Fact]
    public void ListeningAlsoLowersAndShowsTheSign()
    {
        var duck = new VoiceDuck();
        var now = 0f;
        duck.Voice(speaking: false, listening: true, now);
        Assert.True(duck.ShowListening(now));
        Assert.Equal(0.3f, Settle(duck, 1f, ref now), 3);
        // A "speaking" message without "listening" keeps the microphone state.
        duck.Voice(speaking: true, listening: null, now);
        Assert.True(duck.Listening);
        duck.Voice(speaking: false, listening: false, now);
        Assert.False(duck.ShowListening(now));
    }

    [Fact]
    public void ComesBackToTheLevelItHadBefore()
    {
        var duck = new VoiceDuck();
        var now = 0f;
        duck.Voice(true, null, now);
        Assert.Equal(0.4f, Settle(duck, 0.8f, ref now, factor: 0.5f), 3);
        duck.Voice(false, null, now);
        Assert.Equal(0.8f, Settle(duck, 0.4f, ref now, factor: 0.5f), 3);
    }

    [Fact]
    public void StopsByItselfAfterAMinuteWithoutNews()
    {
        var duck = new VoiceDuck();
        duck.Voice(speaking: false, listening: true, 0f);
        Assert.True(duck.Active(59f));
        Assert.False(duck.Active(61f));
        Assert.False(duck.ShowListening(61f));
    }

    [Fact]
    public void TurnedOffOrDisconnectedFadesBack()
    {
        var duck = new VoiceDuck();
        var now = 0f;
        duck.Voice(true, true, now);
        var low = Settle(duck, 1f, ref now);
        Assert.Equal(1f, Settle(duck, low, ref now, enabled: false), 3);
    }

    [Fact]
    public void UnchangedSettingNeverTouchesTheSound()
    {
        var duck = new VoiceDuck();
        duck.Voice(true, true, 0f);
        Assert.Null(duck.Step(1f, Frame, Frame, factor: 1f, enabled: true));
    }

    [Fact]
    public void RestoreGivesTheLevelBackAtOnce()
    {
        var duck = new VoiceDuck();
        var now = 0f;
        duck.Voice(true, null, now);
        Settle(duck, 0.9f, ref now);
        Assert.Equal(0.9f, duck.Restore());
        Assert.Null(duck.Restore());
        Assert.False(duck.Speaking);
    }

    [Theory]
    [InlineData(30, 0.3f)]
    [InlineData(0, 0f)]
    [InlineData(100, 1f)]
    [InlineData(150, 1f)]
    [InlineData(-5, 0f)]
    [InlineData(55.0, 0.55f)]
    [InlineData(null, 0.3f)]
    [InlineData("loud", 0.3f)]
    public void ReadsTheSetting(object? percent, float factor)
    {
        Assert.Equal(factor, VoiceDuck.Factor(percent), 3);
    }

    [Fact]
    public void SignWordsInBothLanguages()
    {
        Assert.Equal("Listening…", VoiceDuck.ListeningLabel("en"));
        Assert.Equal("أسمعك…", VoiceDuck.ListeningLabel("ar"));
    }
}
