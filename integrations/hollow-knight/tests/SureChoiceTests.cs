using GameLearning.HollowKnight;
using Xunit;

public class SureChoiceTests
{
    [Fact]
    public void The_card_says_how_to_be_sure_and_that_you_are()
    {
        Assert.Equal("sureOff", SureChoice.PromptKey(sure: false, waiting: false));
        Assert.Equal("sureOn", SureChoice.PromptKey(sure: true, waiting: false));
        Assert.Null(SureChoice.PromptKey(sure: true, waiting: true));
    }

    [Fact]
    public void The_result_mentions_sure_only_when_the_player_said_it()
    {
        Assert.Null(SureChoice.FeedbackKey(sure: false, correct: true, timedOut: false));
        Assert.Equal("sureRight", SureChoice.FeedbackKey(sure: true, correct: true, timedOut: false));
        Assert.Equal("sureWrong", SureChoice.FeedbackKey(sure: true, correct: false, timedOut: false));
        Assert.Null(SureChoice.FeedbackKey(sure: true, correct: false, timedOut: true));
    }
}
