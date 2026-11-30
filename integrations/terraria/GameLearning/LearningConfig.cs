#nullable enable
using System.Collections.Generic;
using System.ComponentModel;
using GameLearning.Core;
using Newtonsoft.Json.Linq;
using Terraria;
using Terraria.ModLoader;
using Terraria.ModLoader.Config;

namespace GameLearning;

public enum Template { Gentle, Student, Exam, Language, Child, Challenge, Hardcore }

public enum NpcFactsChoice { Off, Sometimes, Often }

/// <summary>
/// Settings → Mod Configuration → Game Learning: the app's main settings, inside Terraria. The
/// app owns them: the page shows the app's values (they arrive from the hub) and a saved change
/// goes back to the app, which applies it a moment later. The full list stays in the app (tray →
/// Settings). Labels: Localization/en-US_Mods.GameLearning.hjson.
/// </summary>
public sealed class LearningConfig : ModConfig
{
    public override ConfigScope Mode => ConfigScope.ClientSide;

    [Header("Template")]
    [DefaultValue(Template.Gentle)]
    public Template Preset;

    [Header("Moments")]
    [DefaultValue(true)] public bool AskOnDeath;
    [DefaultValue(true)] public bool AskAtBench;
    [DefaultValue(false)] public bool AskOnNewArea;
    [DefaultValue(false)] public bool AskBeforeBoss;
    [Range(0, 60), Increment(5), Slider, DefaultValue(0)] public int AskEveryMinutes;
    [Range(0, 120), Increment(5), Slider, DefaultValue(30)] public int CooldownSeconds;
    [Range(0, 10), Slider, DefaultValue(0)] public int WarmUpQuestions;

    [Header("Questions")]
    [Range(0, 3), Slider, DefaultValue(0)] public int Hints;
    [Range(0, 60), Increment(5), Slider, DefaultValue(0)] public int AnswerSeconds;
    [Range(0, 200), Increment(5), Slider, DefaultValue(10)] public int DailyGoal;
    [DefaultValue(NpcFactsChoice.Sometimes)] public NpcFactsChoice NpcFacts;

    [Header("Rewards")]
    [DefaultValue(true)] public bool RewardsInGame;
    [Range(0, 1000), Increment(10), Slider, DefaultValue(50)] public int CurrencyReward;
    [DefaultValue(true)] public bool CompanionPowers;
    [DefaultValue(false)] public bool KnowledgeBonus;

    [Header("Companion")]
    [DefaultValue(true)] public bool Companion;
    [DefaultValue(true)] public bool CompanionNearYou;
    [DefaultValue(false)] public bool ReduceMotion;

    [Header("Overlay")]
    [DefaultValue(true)] public bool Sounds;
    [DefaultValue(false)] public bool HighContrast;

    /// <summary>The app's values as last put on the page (null until the app sent them).</summary>
    internal JObject? Shown;

    /// <summary>The page's values, with the app's setting names.</summary>
    internal Dictionary<string, JToken> Values() => new()
    {
        ["preset"] = Preset.ToString().ToLowerInvariant(),
        ["askOnDeath"] = AskOnDeath,
        ["askAtBench"] = AskAtBench,
        ["askOnNewArea"] = AskOnNewArea,
        ["askBeforeBoss"] = AskBeforeBoss,
        ["askEveryMinutes"] = AskEveryMinutes,
        ["cooldownSeconds"] = CooldownSeconds,
        ["warmUpQuestions"] = WarmUpQuestions,
        ["hints"] = Hints,
        ["answerSeconds"] = AnswerSeconds,
        ["dailyGoal"] = DailyGoal,
        ["npcFacts"] = NpcFacts.ToString().ToLowerInvariant(),
        ["rewardsInGame"] = RewardsInGame,
        ["currencyReward"] = CurrencyReward,
        ["companionPowers"] = CompanionPowers,
        ["knowledgeBonus"] = KnowledgeBonus,
        ["sounds"] = Sounds,
        ["highContrast"] = HighContrast,
        ["companion"] = Companion,
        // The page shows on / hidden; the app's "corner" (Hollow Knight) shows as on.
        ["companionPlace"] = CompanionNearYou ? "follow" : "hidden",
        ["reduceMotion"] = ReduceMotion,
    };

    /// <summary>Fills the page with the app's values (on the game thread).</summary>
    internal void FromApp(JObject app)
    {
        var preset = SettingsSync.Choice(app, "preset", SettingsSync.Presets, "gentle");
        Preset = (Template)System.Array.IndexOf(SettingsSync.Presets, preset);
        AskOnDeath = SettingsSync.Bool(app, "askOnDeath", AskOnDeath);
        AskAtBench = SettingsSync.Bool(app, "askAtBench", AskAtBench);
        AskOnNewArea = SettingsSync.Bool(app, "askOnNewArea", AskOnNewArea);
        AskBeforeBoss = SettingsSync.Bool(app, "askBeforeBoss", AskBeforeBoss);
        AskEveryMinutes = SettingsSync.Int(app, "askEveryMinutes", AskEveryMinutes, 0, 60);
        CooldownSeconds = SettingsSync.Int(app, "cooldownSeconds", CooldownSeconds, 0, 120);
        WarmUpQuestions = SettingsSync.Int(app, "warmUpQuestions", WarmUpQuestions, 0, 10);
        Hints = SettingsSync.Int(app, "hints", Hints, 0, 3);
        AnswerSeconds = SettingsSync.Int(app, "answerSeconds", AnswerSeconds, 0, 60);
        DailyGoal = SettingsSync.Int(app, "dailyGoal", DailyGoal, 0, 200);
        var facts = SettingsSync.Choice(app, "npcFacts", new[] { "off", "sometimes", "often" }, "sometimes");
        NpcFacts = facts == "off" ? NpcFactsChoice.Off : facts == "often" ? NpcFactsChoice.Often : NpcFactsChoice.Sometimes;
        RewardsInGame = SettingsSync.Bool(app, "rewardsInGame", RewardsInGame);
        CurrencyReward = SettingsSync.Int(app, "currencyReward", CurrencyReward, 0, 1000);
        CompanionPowers = SettingsSync.Bool(app, "companionPowers", CompanionPowers);
        KnowledgeBonus = SettingsSync.Bool(app, "knowledgeBonus", KnowledgeBonus);
        Sounds = SettingsSync.Bool(app, "sounds", Sounds);
        HighContrast = SettingsSync.Bool(app, "highContrast", HighContrast);
        Companion = SettingsSync.Bool(app, "companion", Companion);
        CompanionNearYou = SettingsSync.Choice(app, "companionPlace", new[] { "follow", "corner", "hidden" }, "follow") != "hidden";
        ReduceMotion = SettingsSync.Bool(app, "reduceMotion", ReduceMotion);
        Shown = JObject.FromObject(Values());
    }

    /// <summary>After the player saves the page (and once at load): send what changed to the app.</summary>
    public override void OnChanged()
    {
        var hub = HubSystem.Hub;
        if (hub == null || Shown == null) return; // At load, before the app's values arrived.
        var changes = SettingsSync.Changes(Shown, hub.SettingsLocked, Values());
        if (changes.Count == 0) return;
        if (!hub.IsConnected || hub.SettingsLocked)
        {
            // Nothing is saved: show the app's values again and say why.
            if (hub.Settings is { } app) FromApp(app);
            if (!Main.dedServ)
            {
                Main.NewText(hub.SettingsLocked
                    ? "[Game Learning] Settings are locked with the parent PIN; change them in the app."
                    : "[Game Learning] The app is not running, so the settings were not changed.", 255, 215, 90);
            }
            return;
        }
        foreach (var change in changes) hub.SendSetting(change.Key, change.Value);
        Shown = JObject.FromObject(Values());
    }
}
