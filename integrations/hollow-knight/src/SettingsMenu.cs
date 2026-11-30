using System;
using System.Collections.Generic;
using System.Linq;
using Modding;
using Newtonsoft.Json.Linq;

namespace GameLearning.HollowKnight;

/// <summary>
/// The companion's settings in Options → Mods → Game Learning, changed with left/right like the
/// game's own options. Each change goes to the app, which saves it and applies it a few seconds
/// later (a few settings restart the app; the mod reconnects by itself). English only: the
/// game's menu font has no Arabic.
/// The full list of settings stays in the app (tray → Settings).
/// </summary>
internal static class SettingsMenu
{
    private sealed class Field
    {
        public string Key = "";
        public string Name = "";
        public string Description = "";
        public JToken[] Values = Array.Empty<JToken>();
        public string[] Labels = Array.Empty<string>();
    }

    private static Field OnOff(string key, string name, string description) => new()
    {
        Key = key, Name = name, Description = description,
        Values = new JToken[] { false, true }, Labels = new[] { "Off", "On" },
    };

    private static Field Numbers(string key, string name, string description, int[] values, string? zero = null, string unit = "") => new()
    {
        Key = key, Name = name, Description = description,
        Values = values.Select(v => (JToken)v).ToArray(),
        Labels = values.Select(v => v == 0 && zero != null ? zero : v + unit).ToArray(),
    };

    private static Field Choice(string key, string name, string description, params (string Value, string Label)[] options) => new()
    {
        Key = key, Name = name, Description = description,
        Values = options.Select(o => (JToken)o.Value).ToArray(),
        Labels = options.Select(o => o.Label).ToArray(),
    };

    private static readonly Field[] Fields =
    {
        Choice("preset", "Template", "A starting point; the settings below change it",
            ("gentle", "Learn while having fun"), ("student", "Serious study"), ("exam", "Exam prep"),
            ("language", "Language practice"), ("child", "Child (calm)"), ("challenge", "Challenge"), ("hardcore", "Hardcore")),
        OnOff("askOnDeath", "Question after a death", "Answer right to earn Geo"),
        OnOff("askAtBench", "Question at a bench", "When you sit on a bench"),
        OnOff("askOnNewArea", "Question in a new area", "When you enter a new part of the map"),
        OnOff("askBeforeBoss", "Question before a boss", "When a strong enemy appears"),
        Numbers("bossBreatherDeaths", "Boss breather after", "Deaths to one boss: a short break, then a shield", new[] { 0, 2, 3, 4, 5 }, "Off", " deaths"),
        Numbers("askEveryMinutes", "Question every", "While playing", new[] { 0, 3, 5, 10, 15, 20, 30 }, "Never", " min"),
        Numbers("cooldownSeconds", "Wait between death questions", "Fewer questions when you die often", new[] { 0, 10, 20, 30, 45, 60, 120 }, "No wait", " s"),
        Numbers("warmUpQuestions", "Warm-up questions", "In a row when you load a save", new[] { 0, 1, 2, 3, 5 }, "None"),
        OnOff("lessonAtBench", "Short lesson at a bench", "Read a little, then a question about it"),
        Numbers("hints", "Hints per question", "Dash or H asks for a hint; a right answer then earns half", new[] { 0, 1, 2, 3 }, "None"),
        Numbers("answerSeconds", "Time to answer", "Running out counts as wrong", new[] { 0, 10, 15, 20, 30, 45, 60 }, "No limit", " s"),
        Numbers("currencyReward", "Geo per right answer", "", new[] { 10, 20, 30, 50, 75, 100, 150 }),
        OnOff("rewardsInGame", "Rewards in the game", "Off: only XP in the app"),
        OnOff("companionPowers", "Companion's powers", "Soul, a shield and Lifeblood for right answers"),
        Choice("rewardOnDeath", "Reward after a death", "Back on your feet with full soul (and half the Geo)",
            ("respawn", "Full soul"), ("standard", "Geo as usual")),
        Choice("rewardBeforeBoss", "Reward before a boss", "A shield for the start of the fight",
            ("shield", "Shield"), ("standard", "Geo as usual")),
        Choice("rewardAtBench", "Reward at a bench", "Resting already heals: XP and a little Geo",
            ("calm", "Calm"), ("standard", "Geo as usual")),
        Numbers("rewardStreakLifeblood", "Lifeblood for a streak", "A blue mask every N right answers in a row", new[] { 0, 3, 5, 7, 10 }, "Never", " in a row"),
        OnOff("knowledgeBonus", "Knowledge bonus", "More Geo for answer streaks and what you know well"),
        OnOff("factsOnLoading", "Facts while loading", "A short fact between rooms"),
        Choice("npcFacts", "Facts when talking to NPCs", "", ("off", "Never"), ("sometimes", "Sometimes"), ("often", "Often")),
        Numbers("studyBreakEveryMinutes", "Study break every", "The game pauses for some study", new[] { 0, 10, 15, 20, 25, 30, 45, 60 }, "Never", " min"),
        Choice("studyBreakUnlock", "Study break ends after", "", ("right-answers", "Right answers"), ("questions", "Questions"), ("minutes", "Minutes")),
        Numbers("studyBreakAmount", "How many (answers or minutes)", "", new[] { 1, 3, 5, 10, 15 }),
        OnOff("studyBreakSkippable", "Study break can be skipped", "Attack ends it early"),
        Numbers("dailyGoal", "Daily goal", "Questions per day", new[] { 0, 5, 10, 15, 20, 30, 50 }, "None"),
        Choice("questionScreen", "Show questions", "", ("game", "In the game"), ("overlay", "On the app window")),
        OnOff("companion", "Companion", "The small friend who cheers you on"),
        OnOff("companionInGame", "Companion in the game", "Next to the Knight, works in full screen (Off: on the app window)"),
        Choice("companionPlace", "Where the companion is", "Hidden: no companion anywhere (the app window hides its own too)",
            ("follow", "Follows the Knight"), ("corner", "In a corner"), ("hidden", "Hidden")),
        // Live voice (turned on in the app): Hollow Knight's sound while the companion listens or talks.
        new Field
        {
            Key = "liveVoiceDuck", Name = "Game sound while talking", Description = "Live voice: quieter so the microphone hears you",
            Values = new JToken[] { 100, 70, 50, 30, 15, 0 }, Labels = new[] { "Unchanged", "70 %", "50 %", "30 %", "15 %", "Silent" },
        },
        // Accessibility
        new Field
        {
            Key = "textScale", Name = "Text size", Description = "Question cards, here and in the app",
            Values = new JToken[] { 0.8, 1.0, 1.2, 1.5, 2.0 }, Labels = new[] { "Small", "Normal", "Large", "Larger", "Largest" },
        },
        OnOff("highContrast", "High contrast", "Solid black cards, white text, a bright highlight"),
        OnOff("sounds", "Answer sounds", "A short sound for right and wrong answers (played by the app)"),
        Numbers("feedbackSeconds", "Time to read the answer", "How long the answer stays on screen", new[] { 5, 8, 12, 20, 30 }, null, " s"),
    };

    public static List<IMenuMod.MenuEntry> Entries(Func<HubConnection?> hub)
    {
        var entries = new List<IMenuMod.MenuEntry>();
        foreach (var field in Fields)
        {
            var f = field;
            entries.Add(new IMenuMod.MenuEntry(
                f.Name,
                f.Labels,
                f.Description,
                index =>
                {
                    var h = hub();
                    // Not connected or locked by a PIN: nothing changes (the value springs back).
                    if (h == null || !h.IsConnected || h.SettingsLocked) return;
                    if (index >= 0 && index < f.Values.Length) h.SendSetting(f.Key, f.Values[index]);
                },
                () => Current(hub(), f)));
        }
        return entries;
    }

    /// <summary>The option that matches the app's value (the nearest one for numbers).</summary>
    private static int Current(HubConnection? hub, Field f)
    {
        var value = hub?.Settings?[f.Key];
        if (value == null) return 0;
        for (var i = 0; i < f.Values.Length; i++)
        {
            if (JToken.DeepEquals(f.Values[i], value)) return i;
        }
        if (value.Type is JTokenType.Integer or JTokenType.Float)
        {
            var number = (double)value;
            return Enumerable.Range(0, f.Values.Length)
                .OrderBy(i => Math.Abs((double)f.Values[i] - number))
                .First();
        }
        return 0;
    }
}
