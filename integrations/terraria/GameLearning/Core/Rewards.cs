#nullable enable
using System;
using Newtonsoft.Json.Linq;

namespace GameLearning.Core;

/// <summary>What the mod does in the game for an effect the hub sent.</summary>
public abstract record RewardAction;

/// <summary>Coins dropped at the player, already split into Terraria's coin types.</summary>
public sealed record GiveCoins(int Platinum, int Gold, int Silver) : RewardAction;

public sealed record Heal(int Life) : RewardAction;

/// <summary>A vanilla buff by name (see <see cref="Rewards.BuffNames"/>), for some seconds.</summary>
public sealed record Buff(string Name, int Seconds) : RewardAction;

public sealed record ShowMessage(string Text) : RewardAction;

/// <summary>
/// Free Nurse visits: a right answer to a death question earns one (the mod's own rule, with the
/// app's "Companion's powers" setting), and her next heal costs nothing. At most <see cref="Max"/> are kept, so they stay
/// a small treat, not a stockpile. Saved with the player.
/// </summary>
public sealed class NurseCredit
{
    public const int Max = 3;
    public int Visits { get; private set; }

    /// <summary>True when this feedback earns a visit: right, for a question asked after a death.</summary>
    public static bool Earns(string? reason, bool correct, bool powersOn) =>
        correct && powersOn && reason == "player.died";

    public NurseCredit(int visits = 0) => Visits = Math.Max(0, Math.Min(visits, Max));

    /// <summary>Adds visits (up to the maximum); returns how many were really added.</summary>
    public int Add(int visits)
    {
        var before = Visits;
        Visits = Math.Max(0, Math.Min(Visits + visits, Max));
        return Visits - before;
    }

    /// <summary>Uses one visit if there is one (the Nurse healed for free).</summary>
    public bool Use()
    {
        if (Visits == 0) return false;
        Visits--;
        return true;
    }
}

/// <summary>
/// The effects this mod announces in its hello, and how each becomes a <see cref="RewardAction"/>.
/// Pure: the parameters are checked and clamped here; the game code only applies the action.
/// </summary>
public static class Rewards
{
    /// <summary>params: { amount } in silver coins (100 silver = 1 gold). The "Geo per right answer" setting.</summary>
    public const string Coins = "terraria:coins";
    /// <summary>params: { amount } life points.</summary>
    public const string HealLife = "terraria:heal";
    /// <summary>params: { amount } seconds of Ironskin (+8 defense): the companion's shield.</summary>
    public const string Ironskin = "terraria:ironskin";
    /// <summary>params: { amount } seconds of Regeneration.</summary>
    public const string Regeneration = "terraria:regeneration";
    /// <summary>params: { text } a line in the chat.</summary>
    public const string Message = "message.show";

    public static readonly string[] All = { Coins, HealLife, Ironskin, Regeneration, Message };

    /// <summary>Buff names the game code maps to BuffID values.</summary>
    public static readonly string[] BuffNames = { "Ironskin", "Regeneration" };

    /// <summary>The action for an effect, or the reason it cannot be applied.</summary>
    public static (RewardAction? Action, string? Refusal) Plan(string name, JObject parameters)
    {
        if (name == Message)
        {
            var text = parameters.Value<string>("text")?.Trim();
            if (string.IsNullOrEmpty(text)) return (null, "text is missing.");
            return (new ShowMessage(text!.Length > 200 ? text.Substring(0, 200) : text), null);
        }
        var amount = parameters.Value<double?>("amount") ?? 0;
        if (double.IsNaN(amount) || amount <= 0) return (null, "amount must be a positive number.");
        var whole = (int)Math.Round(Math.Min(amount, 1_000_000));
        switch (name)
        {
            case Coins:
            {
                var silver = Math.Max(1, whole);
                return (new GiveCoins(silver / 10_000, silver / 100 % 100, silver % 100), null);
            }
            case HealLife:
                return (new Heal(Math.Max(1, Math.Min(whole, 500))), null);
            case Ironskin:
                return (new Buff("Ironskin", Math.Max(1, Math.Min(whole, 120))), null);
            case Regeneration:
                return (new Buff("Regeneration", Math.Max(1, Math.Min(whole, 120))), null);
            default:
                return (null, "Unknown effect '" + name + "'.");
        }
    }
}
