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

    /// <summary>Every effect the mod declares in its hello.</summary>
    public static readonly string[] All =
    {
        CurrencyGrant, HealthRestore, SoulGrant, ShieldGrant, LifebloodGrant,
        RaceEffects.MessageShow,
        RaceEffects.Darkness, RaceEffects.SoulDrain, RaceEffects.Slow, RaceEffects.RaceStatus,
    };

    public static EffectOutcome Apply(string name, JObject parameters)
    {
        switch (name)
        {
            case RaceEffects.MessageShow:
                return ShowMessage(parameters);
            case RaceEffects.RaceStatus:
                return RaceStatus(parameters);
            case RaceEffects.Darkness:
            case RaceEffects.SoulDrain:
            case RaceEffects.Slow:
                return ApplySabotage(name, parameters);
        }

        var hero = HeroController.instance;
        if (hero == null) return EffectOutcome.Rejected("The Knight is not in the world right now.");
        var amount = parameters.Value<int?>("amount") ?? 0;
        if (amount <= 0) return EffectOutcome.Rejected("amount must be a positive number.");

        switch (name)
        {
            case CurrencyGrant:
                hero.AddGeo(Math.Min(amount, 1000));
                return EffectOutcome.Applied();
            case HealthRestore:
                hero.AddHealth(Math.Min(amount, 3));
                return EffectOutcome.Applied();
            case SoulGrant:
                hero.AddMPCharge(Math.Min(amount, 99));
                try { GameCameras.instance?.soulOrbFSM?.SendEvent("MP GAIN"); } catch { /* the HUD catches up later */ }
                return EffectOutcome.Applied();
            case ShieldGrant:
                if (Shield.Instance == null) return EffectOutcome.Failed("The shield is not ready.");
                Shield.Instance.Grant(amount);
                return EffectOutcome.Applied();
            default:
                return EffectOutcome.Rejected($"Unknown effect '{name}'.");
        }
    }

    /// <summary>Darkness, soul drain, heavy feet: checked params first, then whether the Knight can take it now.</summary>
    private static EffectOutcome ApplySabotage(string name, JObject parameters)
    {
        float seconds = 0, factor = 0;
        var amount = 0;
        var problem = name switch
        {
            RaceEffects.Darkness => RaceEffects.ReadDarkness(parameters, out seconds),
            RaceEffects.SoulDrain => RaceEffects.ReadSoulDrain(parameters, out amount),
            _ => RaceEffects.ReadSlow(parameters, out seconds, out factor),
        };
        if (problem != null) return EffectOutcome.Rejected(problem);
        var blocked = Sabotage.Blocked();
        if (blocked != null) return EffectOutcome.Rejected(blocked);
        var sabotage = Sabotage.Instance;
        if (sabotage == null) return EffectOutcome.Failed("The race effects are not ready.");
        return name switch
        {
            RaceEffects.Darkness => sabotage.Darkness(seconds),
            RaceEffects.SoulDrain => Sabotage.DrainSoul(amount),
            _ => sabotage.Slow(seconds, factor),
        };
    }

    private static EffectOutcome ShowMessage(JObject parameters)
    {
        var problem = RaceEffects.ReadMessage(parameters, out var text, out var arabic);
        if (problem != null) return EffectOutcome.Rejected(problem);
        if (QuestionCard.Instance == null) return EffectOutcome.Failed("The banner is not ready.");
        QuestionCard.Instance.ShowMessage(text, arabic);
        return EffectOutcome.Applied();
    }

    private static EffectOutcome RaceStatus(JObject parameters)
    {
        var problem = RaceEffects.ReadRaceStatus(parameters, out var status);
        if (problem != null) return EffectOutcome.Rejected(problem);
        if (RaceBar.Instance == null) return EffectOutcome.Failed("The race bar is not ready.");
        RaceBar.Instance.Show(status);
        return EffectOutcome.Applied(status == null ? "hidden" : null);
    }
}
