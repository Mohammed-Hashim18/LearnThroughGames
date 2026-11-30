#nullable enable
using System;
using System.Linq;
using Newtonsoft.Json.Linq;

namespace GameLearning.Core;

public enum CardPhase { Hidden, Asking, Waiting, Feedback, Lesson }

/// <summary>
/// The question card drawn inside Terraria: what it shows and what an answer sends. The mod
/// layer only draws it and reads the mouse and keys. Multiple choice and true / false; the hub
/// sends only those (the hello's surface.questionKinds), and only for languages Terraria's font
/// can draw (surface.languages). No Terraria code here, so it runs in the tests.
/// </summary>
public sealed class QuestionCard
{
    /// <summary>Question kinds the card can show (the hello announces them).</summary>
    public static readonly string[] Kinds = { "multiple-choice", "true-false" };

    /// <summary>Whether Terraria's font draws this language (unknown: yes).</summary>
    public static bool Draws(string? language) =>
        language == null || System.Array.IndexOf(Languages, language.ToLowerInvariant().Split('-')[0]) >= 0;

    /// <summary>Languages Terraria's font draws (Latin and Cyrillic scripts; no Arabic).</summary>
    public static readonly string[] Languages =
    {
        "en", "fr", "de", "es", "it", "pt", "pl", "nl", "tr", "id", "ms", "sw", "ru", "uk",
    };

    public CardPhase Phase { get; private set; } = CardPhase.Hidden;
    public string Id { get; private set; } = "";
    public string Kind { get; private set; } = "";
    public string Reason { get; private set; } = "";
    public string Prompt { get; private set; } = "";
    /// <summary>The buttons, in order: the choices, or True / False.</summary>
    public string[] Options { get; private set; } = Array.Empty<string>();
    /// <summary>When the time to answer runs out (game seconds), or null with no limit.</summary>
    public double? Deadline { get; private set; }
    /// <summary>The option the player picked (highlighted while waiting for the hub).</summary>
    public int? Picked { get; private set; }
    public int? RightOption { get; private set; }
    public bool Correct { get; private set; }
    public bool TimedOut { get; private set; }
    public string Explanation { get; private set; } = "";
    private double _closeAt;

    public bool Visible => Phase != CardPhase.Hidden;

    /// <summary>Shows a "challenge" message. False (and nothing changes) for one it cannot show.</summary>
    public bool Show(JObject challenge, double now)
    {
        var view = challenge["view"] as JObject;
        var kind = (string?)view?["kind"] ?? "";
        if (!Kinds.Contains(kind)) return false;
        var prompt = (string?)view?["prompt"] ?? "";
        var options = kind == "true-false"
            ? new[] { "True", "False" }
            : view?["choices"]?.Select(c => (string?)c ?? "").ToArray() ?? Array.Empty<string>();
        if (prompt.Length == 0 || options.Length < 2) return false;
        // Text the font cannot draw would show as boxes: leave it to the app's screens.
        if (!ChatLines.Drawable(prompt) || !options.All(ChatLines.Drawable)) return false;

        Id = (string?)challenge["id"] ?? "";
        Kind = kind;
        Reason = (string?)challenge["reason"] ?? "";
        Prompt = prompt;
        Options = options;
        var limit = (double?)challenge["timeLimitSeconds"];
        Deadline = limit > 0 ? now + limit : null;
        Picked = null;
        RightOption = null;
        Correct = false;
        TimedOut = false;
        Explanation = "";
        Phase = CardPhase.Asking;
        return true;
    }

    /// <summary>The lesson's text (plain, from its Markdown) while a lesson is shown.</summary>
    public string Body { get; private set; } = "";

    /// <summary>
    /// Shows a short "lesson" (read, then Continue; the question comes after it). False when its
    /// text cannot be drawn: then send `LessonDone` at once so the question still comes.
    /// </summary>
    public bool ShowLesson(JObject lesson)
    {
        var title = (string?)lesson["title"] ?? "";
        var body = PlainText((string?)lesson["body"] ?? "");
        Id = (string?)lesson["id"] ?? "";
        if (!ChatLines.Drawable(title) || !ChatLines.Drawable(body)) return false;
        Kind = "lesson";
        Reason = (string?)lesson["reason"] ?? "";
        Prompt = title;
        Body = body;
        Options = Array.Empty<string>();
        Deadline = null;
        Picked = null;
        Phase = CardPhase.Lesson;
        return true;
    }

    /// <summary>"Continue" after a lesson: the "lesson.done" message (also for a skipped lesson).</summary>
    public JObject LessonDone()
    {
        if (Phase == CardPhase.Lesson) Phase = CardPhase.Hidden;
        return new JObject { ["type"] = "lesson.done", ["lessonId"] = Id };
    }

    /// <summary>Markdown to plain text: no headings, bold, links or list marks.</summary>
    public static string PlainText(string markdown)
    {
        var text = System.Text.RegularExpressions.Regex.Replace(markdown, @"\[([^\]]*)\]\([^)]*\)", "$1");
        text = System.Text.RegularExpressions.Regex.Replace(text, @"(?m)^\s{0,3}#{1,6}\s*", "");
        text = System.Text.RegularExpressions.Regex.Replace(text, @"(?m)^\s*[-*+]\s+", "- ");
        text = text.Replace("**", "").Replace("__", "").Replace("`", "");
        return System.Text.RegularExpressions.Regex.Replace(text, @"[ 	]+", " ").Trim();
    }

    /// <summary>The player chose option `index`: the "answer" message to send, or null.</summary>
    public JObject? Answer(int index)
    {
        if (Phase != CardPhase.Asking || index < 0 || index >= Options.Length) return null;
        Picked = index;
        Phase = CardPhase.Waiting;
        var answer = Kind == "true-false"
            ? new JObject { ["kind"] = "boolean", ["value"] = index == 0 }
            : new JObject { ["kind"] = "choice", ["index"] = index };
        return new JObject { ["type"] = "answer", ["challengeId"] = Id, ["answer"] = answer };
    }

    /// <summary>"Later": the "dismiss" message to send (the question is put away, not graded).</summary>
    public JObject? Dismiss()
    {
        if (Phase != CardPhase.Asking) return null;
        Phase = CardPhase.Hidden;
        return new JObject { ["type"] = "dismiss", ["challengeId"] = Id };
    }

    /// <summary>The hub's "feedback": right or wrong, the right option, the explanation.</summary>
    public void Feedback(JObject feedback, double now, double seconds)
    {
        if (Phase == CardPhase.Hidden || (string?)feedback["challengeId"] != Id) return;
        Correct = (bool?)feedback["correct"] ?? false;
        TimedOut = (bool?)feedback["timedOut"] ?? false;
        Explanation = (string?)feedback["explanation"] ?? "";
        if (!ChatLines.Drawable(Explanation)) Explanation = "";
        var right = feedback["correctAnswer"] as JObject;
        RightOption = (string?)right?["kind"] switch
        {
            "choice" => (int?)right?["index"],
            "boolean" => (bool?)right?["value"] == true ? 0 : 1,
            _ => null,
        };
        Phase = CardPhase.Feedback;
        _closeAt = now + Math.Max(2, seconds);
    }

    /// <summary>Closes the card once the answer was shown long enough.</summary>
    public void Tick(double now)
    {
        if (Phase == CardPhase.Feedback && now >= _closeAt) Phase = CardPhase.Hidden;
    }

    /// <summary>Closes the feedback now (a click or a key after reading it).</summary>
    public void Close()
    {
        if (Phase == CardPhase.Feedback) Phase = CardPhase.Hidden;
    }

    /// <summary>Whole seconds left to answer, or null with no limit.</summary>
    public int? SecondsLeft(double now) =>
        Deadline is { } end && Phase == CardPhase.Asking ? Math.Max(0, (int)Math.Ceiling(end - now)) : null;

    /// <summary>A key to an option: 1-4 (or the numpad), T / F for true / false.</summary>
    public int? OptionForKey(char key)
    {
        if (key >= '1' && key <= '9' && key - '1' < Options.Length) return key - '1';
        if (Kind == "true-false")
        {
            var k = char.ToLowerInvariant(key);
            if (k == 't') return 0;
            if (k == 'f') return 1;
        }
        return null;
    }

    /// <summary>The card's title for why it appeared.</summary>
    public static string Title(string reason) => reason switch
    {
        "player.died" => "You fell! Answer to recover",
        "player.rested" => "A quiet moment in bed",
        "area.entered" => "A new place, a new question",
        "boss.started" => "Before the fight",
        "boss-breather" => "Take a breath",
        "timer" => "Time for a question",
        "warm-up" => "Warm-up",
        _ => "A question from your notes",
    };
}
