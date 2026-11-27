namespace GameLearning.HollowKnight;

/// <summary>
/// "I'm sure" on the card: before answering, the player can say they are sure (S, or the quick
/// cast button). Sure and right earns double; sure and wrong is a good one to look at again. The
/// hub decides the reward; the card only sends the flag and says what it meant afterwards.
/// </summary>
public static class SureChoice
{
    /// <summary>The line shown under the choices while answering (none while waiting).</summary>
    public static string? PromptKey(bool sure, bool waiting) =>
        waiting ? null : sure ? "sureOn" : "sureOff";

    /// <summary>The line shown with the result, when the player said they were sure.</summary>
    public static string? FeedbackKey(bool sure, bool correct, bool timedOut) =>
        !sure || timedOut ? null : correct ? "sureRight" : "sureWrong";
}
