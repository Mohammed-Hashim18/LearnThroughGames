using System;
using Newtonsoft.Json.Linq;

namespace GameLearning.HollowKnight;

/// <summary>Maps standard protocol effects to Hollow Knight. Runs on Unity's main thread only.</summary>
internal static class Effects
{
    public const string CurrencyGrant = "currency.grant";
    public const string HealthRestore = "health.restore";
    /// <summary>The companion's power: refill soul (amount = soul, 33 = one spell).</summary>
    public const string SoulGrant = "hollow-knight:soul.grant";
    /// <summary>The companion's power: a few seconds of protection (amount = seconds).</summary>
    public const string ShieldGrant = "hollow-knight:shield";
    /// <summary>Blue Lifeblood masks (params.masks = 1 to 3), for a streak of right answers.</summary>
    public const string LifebloodGrant = "hollow-knight:lifeblood";

    /// <summary>Effects that wait until time runs again (no question card, no pause menu).</summary>
    public static bool NeedsRunningGame(string name) => name == LifebloodGrant;

    /// <summary>
    /// Effects whose result comes later (Lifeblood: the HUD counts the masks over a few frames).
    /// Calls `done` with null when applied, otherwise the reason.
    /// </summary>
    public static bool TryApplyLater(string name, JObject parameters, Action<string?> done)
    {
        if (name != LifebloodGrant) return false;
        var masks = LifebloodRules.Masks(parameters.Value<int?>("masks"), parameters.Value<int?>("amount"));
        if (masks == null) done("masks must be 1 to 3.");
        else if (HeroController.instance == null) done("The Knight is not in the world right now.");
        else if (Lifeblood.Instance == null) done("Lifeblood is not ready.");
        else Lifeblood.Instance.Add(masks.Value, done);
        return true;
    }

    /// <returns>null when applied, otherwise the reason it was not.</returns>
    public static string? Apply(string name, JObject parameters)
    {
        var hero = HeroController.instance;
        if (hero == null) return "The Knight is not in the world right now.";
        var amount = parameters.Value<int?>("amount") ?? 0;
        if (amount <= 0) return "amount must be a positive number.";

        switch (name)
        {
            case CurrencyGrant:
                hero.AddGeo(Math.Min(amount, 1000));
                return null;
            case HealthRestore:
                hero.AddHealth(Math.Min(amount, 3));
                return null;
            case SoulGrant:
                hero.AddMPCharge(Math.Min(amount, 99));
                try { GameCameras.instance?.soulOrbFSM?.SendEvent("MP GAIN"); } catch { /* the HUD catches up later */ }
                return null;
            case ShieldGrant:
                if (Shield.Instance == null) return "The shield is not ready.";
                Shield.Instance.Grant(amount);
                return null;
            default:
                return $"Unknown effect '{name}'.";
        }
    }
}
