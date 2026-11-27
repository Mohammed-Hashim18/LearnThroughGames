namespace GameLearning.HollowKnight;

/// <summary>
/// The Knight's Shade (no game code here, so it can be unit-tested). When the Knight dies, the
/// game sets "soulLimited" (a Shade holds the lost Geo and part of the soul vessel); beating the
/// Shade, or paying Confessor Jiji to call it, sets it back to false.
/// </summary>
internal static class ShadeWatch
{
    public const string Flag = "soulLimited";

    /// <summary>True when this change of a player flag means the Shade is gone.</summary>
    public static bool Recovered(string name, bool newValue, bool oldValue) =>
        name == Flag && oldValue && !newValue;
}
