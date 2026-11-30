#nullable enable
using System.Collections.Generic;
using Newtonsoft.Json.Linq;

namespace GameLearning.Core;

/// <summary>
/// Keeps the mod's settings page (Mod Configuration) and the app's settings the same. The app
/// owns the values: they arrive in a "settings" message and fill the page; what the player
/// changes on the page goes back as "settings.set", only the keys that really changed.
/// No Terraria code here, so it runs in the tests.
/// </summary>
public static class SettingsSync
{
    /// <summary>The app settings the page shows (names as in the app's settings file).</summary>
    public static readonly string[] Keys =
    {
        "preset", "askOnDeath", "askAtBench", "askOnNewArea", "askBeforeBoss", "askEveryMinutes",
        "cooldownSeconds", "warmUpQuestions", "hints", "answerSeconds", "currencyReward",
        "rewardsInGame", "companionPowers", "knowledgeBonus", "npcFacts", "dailyGoal", "sounds",
        "highContrast", "companion", "companionPlace", "reduceMotion",
    };

    /// <summary>The templates the app knows (its own templates can be chosen in the app).</summary>
    public static readonly string[] Presets =
    {
        "gentle", "student", "exam", "language", "child", "challenge", "hardcore",
    };

    /// <summary>
    /// The settings to send: the page's values that differ from what was last put on the page
    /// (`shown`, the app's values as the page can show them). So a value the page cannot show
    /// exactly (the app's own template, a number past a slider's end) is not sent back changed.
    /// Nothing when the app's values are not known yet or the settings are locked (parent PIN).
    /// </summary>
    public static List<KeyValuePair<string, JToken>> Changes(
        JObject? shown, bool locked, IReadOnlyDictionary<string, JToken> page)
    {
        var changes = new List<KeyValuePair<string, JToken>>();
        if (shown == null || locked) return changes;
        var app = shown;
        // The template first: the app resets the other settings to it, then applies the rest.
        if (page.TryGetValue("preset", out var preset) && !Same(app["preset"], preset))
        {
            changes.Add(new("preset", preset));
        }
        foreach (var key in Keys)
        {
            if (key == "preset" || !page.TryGetValue(key, out var value)) continue;
            if (!Same(app[key], value)) changes.Add(new(key, value));
        }
        return changes;
    }

    /// <summary>Equal values; numbers compare by value (5 and 5.0 are the same).</summary>
    public static bool Same(JToken? a, JToken? b)
    {
        if (a == null || b == null) return a == null && b == null;
        if (a.Type is JTokenType.Integer or JTokenType.Float && b.Type is JTokenType.Integer or JTokenType.Float)
        {
            return System.Math.Abs((double)a - (double)b) < 1e-9;
        }
        return JToken.DeepEquals(a, b);
    }

    /// <summary>An app value as a whole number for a slider, kept inside [min, max].</summary>
    public static int Int(JObject app, string key, int fallback, int min, int max)
    {
        var token = app[key];
        if (token == null || token.Type is not (JTokenType.Integer or JTokenType.Float)) return fallback;
        var value = (int)System.Math.Round((double)token);
        return value < min ? min : value > max ? max : value;
    }

    public static bool Bool(JObject app, string key, bool fallback) =>
        app[key]?.Type == JTokenType.Boolean ? (bool)app[key]! : fallback;

    /// <summary>An app value that must be one of `allowed` (else the fallback).</summary>
    public static string Choice(JObject app, string key, string[] allowed, string fallback)
    {
        var value = app[key]?.Type == JTokenType.String ? (string)app[key]! : null;
        return value != null && System.Array.IndexOf(allowed, value) >= 0 ? value : fallback;
    }
}
