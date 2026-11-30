using System;
using System.Collections.Generic;

namespace GameLearning.HollowKnight;

/// <summary>The companion's faces (the same moods as the overlay's Companion.tsx).</summary>
internal enum CompanionMood { Idle, Happy, Sad, Thinking, Talking, Cheering }

/// <summary>
/// The entrance when a save loads: it arrives in its own look from the edge of the screen
/// (Approach), changes into the game's style with a soul burst once it reaches the Knight
/// (Change), then follows him (Shown).
/// </summary>
internal enum CompanionPhase { Approach, Change, Shown }

/// <summary>
/// What the in-game companion does and says (issue #93), without any Unity or game code so it can
/// be unit-tested: the same reactions as the overlay's useCompanion.ts. It thinks while a question
/// is open, cheers or comforts after the answer, cheers when a reward arrives, says "Did you know?"
/// when a fact comes (the fact banner shows the fact), and greets the player after its entrance.
/// Times are seconds of real time (the game may be paused).
/// </summary>
internal sealed class CompanionBrain
{
    public const float LineSeconds = 5f;
    /// <summary>The longest it keeps thinking (the card closes itself after two minutes).</summary>
    public const float ThinkSeconds = 120f;
    public const float FactIntroSeconds = 3f;
    public const float RewardSeconds = 3f;
    /// <summary>The longest the flight to the Knight may take (then it changes anyway).</summary>
    public const float MaxApproachSeconds = 4f;
    /// <summary>It flies at least this long, so the player sees it arrive.</summary>
    public const float MinApproachSeconds = 0.6f;
    public const float ChangeSeconds = 0.8f;
    /// <summary>A reward this soon after a line keeps that line ("Great job!" then the rewards).</summary>
    private const float KeepLineSeconds = 2f;
    /// <summary>A question card takes a frame to open; until then "no card" does not end the thinking.</summary>
    private const float CardGraceSeconds = 0.5f;

    private readonly Func<int, int> _random;
    private float _moodUntil;
    private float _lineUntil;
    private float _lineAt = float.NegativeInfinity;
    private float _enteredAt = float.NegativeInfinity;
    private bool _animatedEntrance;
    /// <summary>When it reached the Knight (the change starts), or +infinity while still flying.</summary>
    private float _arrivedAt = float.PositiveInfinity;
    private bool _greetPending;
    /// <summary>Until then it reacts to an answer or a reward (facts wait).</summary>
    private float _reactingUntil = float.NegativeInfinity;
    /// <summary>Live voice: its voice is playing (since when).</summary>
    private bool _voice;
    private float _voiceSince;
    private const float VoiceMaxSeconds = 60f;

    /// <param name="random">Returns a number in [0, n), to pick one of n lines.</param>
    public CompanionBrain(Func<int, int>? random = null)
    {
        var rng = new Random();
        _random = random ?? (n => rng.Next(n));
    }

    /// <summary>"ar" or "en": the language of the lines.</summary>
    public string Language { get; set; } = "ar";
    public CompanionMood Mood { get; private set; } = CompanionMood.Idle;
    /// <summary>When the current mood started (for its hop, spin or sink).</summary>
    public float MoodSince { get; private set; }
    /// <summary>The speech bubble's text (not shaped yet), or null.</summary>
    public string? Line { get; private set; }

    /// <summary>A save was loaded: the entrance, then a greeting. `animate` false: just appear.</summary>
    public void Enter(float now, bool animate)
    {
        _enteredAt = now;
        _arrivedAt = float.PositiveInfinity;
        _animatedEntrance = animate;
        _greetPending = true;
        Line = null;
        SetMood(CompanionMood.Idle, now, now);
        if (!animate) Tick(now, false);
    }

    /// <summary>
    /// It is close to the Knight (the game checks every frame while it flies): the change starts,
    /// but never before it has flown for MinApproachSeconds.
    /// </summary>
    public void Reached(float now)
    {
        if (!_animatedEntrance || !float.IsPositiveInfinity(_arrivedAt)) return;
        if (now - _enteredAt < MinApproachSeconds) return;
        _arrivedAt = now;
    }

    /// <summary>When the change starts: when it reached the Knight, or after the longest flight.</summary>
    private float ChangeStart => Math.Min(_arrivedAt, _enteredAt + MaxApproachSeconds);

    public CompanionPhase Phase(float now)
    {
        if (!_animatedEntrance) return CompanionPhase.Shown;
        var change = ChangeStart;
        if (now < change) return CompanionPhase.Approach;
        if (now < change + ChangeSeconds) return CompanionPhase.Change;
        return CompanionPhase.Shown;
    }

    /// <summary>How far into the current entrance phase, 0 to 1 (1 when shown).</summary>
    public float PhaseProgress(float now) => Phase(now) switch
    {
        CompanionPhase.Approach => Math.Min(1f, (now - _enteredAt) / MaxApproachSeconds),
        CompanionPhase.Change => (now - ChangeStart) / ChangeSeconds,
        _ => 1f,
    };

    public void QuestionAsked(float now)
    {
        Line = null;
        SetMood(CompanionMood.Thinking, now, now + ThinkSeconds);
    }

    public void Answered(bool correct, bool timedOut, float now)
    {
        _reactingUntil = now + LineSeconds;
        if (correct) Say(CompanionMood.Happy, CompanionLines.Pick("correct", Language, _random), now, LineSeconds);
        else Say(CompanionMood.Sad, CompanionLines.Pick(timedOut ? "timeUp" : "wrong", Language, _random), now, LineSeconds);
    }

    /// <summary>A fact (the game's banner shows it): "Did you know?", never over a question.</summary>
    public void Fact(float now)
    {
        if (Busy(now)) return;
        Say(CompanionMood.Talking, CompanionLines.Pick("factIntro", Language, _random), now, FactIntroSeconds);
    }

    public void Hint(float now) => Say(CompanionMood.Talking, CompanionLines.Pick("hint", Language, _random), now, LineSeconds);

    public void Lesson(float now) => Say(CompanionMood.Talking, CompanionLines.Pick("lesson", Language, _random), now, LineSeconds);

    /// <summary>
    /// Live voice: the companion's voice is playing on the app's screen. It shows the Talking mood
    /// (mouth moving) until the voice stops; after a minute without news it stops by itself.
    /// </summary>
    public void VoiceSpeaking(bool speaking, float now)
    {
        _voice = speaking;
        _voiceSince = now;
        if (speaking) SetMood(CompanionMood.Talking, now, now + 1f);
        else if (Mood == CompanionMood.Talking) _moodUntil = now;
    }

    /// <summary>"Later" pressed again and again: the hub asks less for a while ("I'll give you some space").</summary>
    public void BackOff(float now) => Say(CompanionMood.Talking, CompanionLines.Pick("backOff", Language, _random), now, LineSeconds);

    public void BreakStarted(float now) => Say(CompanionMood.Talking, CompanionLines.Pick("breakStart", Language, _random), now, LineSeconds);

    /// <summary>
    /// A reward was applied in the game (Geo, soul, a shield, Lifeblood): it cheers with sparkles.
    /// A reward that fits the moment says its own line ("Back on your feet with full soul!"). Other
    /// rewards right after "Great job!" keep that line; otherwise it says what the reward was.
    /// </summary>
    public void Reward(string effect, int amount, float now, string? line = null)
    {
        var until = Math.Max(_moodUntil, now + RewardSeconds);
        _reactingUntil = Math.Max(_reactingUntil, until);
        if (Mood != CompanionMood.Cheering) SetMood(CompanionMood.Cheering, now, until);
        else _moodUntil = until;
        var momentLine = CompanionLines.RewardLine(line, Language);
        if (momentLine == null && Line != null && now - _lineAt < KeepLineSeconds)
        {
            _lineUntil = Math.Max(_lineUntil, until);
            return;
        }
        Line = momentLine ?? CompanionLines.Reward(effect, amount, Language);
        _lineAt = now;
        _lineUntil = until;
    }

    /// <summary>Called every frame: moods calm down, lines go away, the greeting comes after the entrance.</summary>
    public void Tick(float now, bool questionOnScreen)
    {
        if (_greetPending && Phase(now) == CompanionPhase.Shown)
        {
            _greetPending = false;
            // A question or a fact that came while it arrived wins over the greeting.
            if (Mood == CompanionMood.Idle) Say(CompanionMood.Happy, CompanionLines.Pick("greet", Language, _random), now, LineSeconds);
        }
        // The player put the question off ("later"): stop thinking.
        if (Mood == CompanionMood.Thinking && !questionOnScreen && now - MoodSince > CardGraceSeconds) _moodUntil = now;
        if (Line != null && now >= _lineUntil) Line = null;
        if (_voice && now - _voiceSince > VoiceMaxSeconds) _voice = false;
        if (_voice)
        {
            if (Mood != CompanionMood.Talking) SetMood(CompanionMood.Talking, now, now + 1f);
            else _moodUntil = Math.Max(_moodUntil, now + 1f);
        }
        if (Mood != CompanionMood.Idle && now >= _moodUntil) SetMood(CompanionMood.Idle, now, now);
    }

    /// <summary>A question or its answer is on: facts wait.</summary>
    private bool Busy(float now) => Mood == CompanionMood.Thinking || now < _reactingUntil;

    private void Say(CompanionMood mood, string line, float now, float seconds)
    {
        SetMood(mood, now, now + seconds);
        Line = line;
        _lineAt = now;
        _lineUntil = now + seconds;
    }

    private void SetMood(CompanionMood mood, float now, float until)
    {
        if (mood != Mood) MoodSince = now;
        Mood = mood;
        _moodUntil = until;
    }
}

/// <summary>
/// The companion's lines, copied from packages/locales/src/{ar,en}.json ("companion" and the
/// reward names in "overlay"): the mod cannot read the app's files. A unit test checks they
/// match, so a change there fails the tests until it is copied here.
/// </summary>
internal static class CompanionLines
{
    public static readonly Dictionary<string, (string[] Ar, string[] En)> All = new()
    {
        ["greet"] = (
            new[] { "هيا نلعب ونتعلّم معاً!", "أنا هنا معك. لنبدأ!", "أهلاً بعودتك! أنا مستعد." },
            new[] { "Let's play and learn together!", "I'm right here with you. Let's go!", "Welcome back! I'm ready." }),
        ["correct"] = (
            new[] { "رائع! أحسنت!", "صحيح! أنت ذكي!", "نعم! هذه هي!", "كنت تعرفها!" },
            new[] { "Great job!", "Correct! You're so smart!", "Yes! That's it!", "You knew it!" }),
        ["wrong"] = (
            new[] { "لا بأس، سنتعلّمها معاً.", "قريب! لنتذكّرها في المرة القادمة.", "كل خطأ يعلّمنا شيئاً جديداً." },
            new[] { "That's okay, we'll learn it together.", "Close! Let's remember it for next time.", "Every mistake teaches us something." }),
        ["timeUp"] = (
            new[] { "انتهى الوقت! أسرع قليلاً في المرة القادمة.", "انتهى الوقت، ستنجح في المرة القادمة!" },
            new[] { "Time's up! A bit faster next time.", "Oops, time ran out. You'll get it next time!" }),
        ["hint"] = (
            new[] { "هذا تلميح صغير مني.", "دعني أساعدك قليلاً." },
            new[] { "Here's a little hint from me.", "Let me help you a bit." }),
        ["lesson"] = (
            new[] { "لنقرأ هذا معاً.", "هذا الجزء ممتع!" },
            new[] { "Let's read this together.", "This part is interesting!" }),
        ["breakStart"] = (
            new[] { "استراحة دراسة! سأنتظرك هنا.", "وقت الدراسة قليلاً، أنت قادر!" },
            new[] { "Study break! I'll wait right here.", "Time to study a little. You can do it!" }),
        ["factIntro"] = (new[] { "هل تعلم؟" }, new[] { "Did you know?" }),
        ["backOff"] = (new[] { "سأترك لك بعض المساحة." }, new[] { "I'll give you some space." }),
        ["reward"] = (new[] { "تفضّل: {amount} {name}!" }, new[] { "Here you go: {amount} {name}!" }),
    };

    /// <summary>Reward names ("overlay" in the locale files).</summary>
    public static readonly Dictionary<string, (string Ar, string En)> RewardNames = new()
    {
        ["currency.grant"] = ("جيو", "Geo"),
        ["health.restore"] = ("صحة", "health"),
        ["hollow-knight:soul.grant"] = ("روح", "soul"),
        ["hollow-knight:shield"] = ("ثوانٍ من الدرع", "seconds of shield"),
        ["hollow-knight:lifeblood"] = ("قناع دم الحياة", "Lifeblood mask"),
    };

    /// <summary>Lines for rewards that fit the moment (companion.rewardLines in the locale files).</summary>
    public static readonly Dictionary<string, (string Ar, string En)> RewardLines = new()
    {
        ["respawn"] = ("عدت إلى قدميك بروح كاملة!", "Back on your feet with full soul!"),
        ["boss"] = ("درع للمعركة!", "A shield for the fight!"),
        ["streak"] = ("دم الحياة لتتابعك!", "Lifeblood for your streak!"),
    };

    /// <summary>The moment's line for a reward, or null when it has none (or an unknown one).</summary>
    public static string? RewardLine(string? line, string language) =>
        line != null && RewardLines.TryGetValue(line, out var text) ? (language == "ar" ? text.Ar : text.En) : null;

    public static string Pick(string key, string language, Func<int, int> random)
    {
        if (!All.TryGetValue(key, out var lines)) return "";
        var list = language == "ar" ? lines.Ar : lines.En;
        var index = random(list.Length);
        return list[index < 0 || index >= list.Length ? 0 : index];
    }

    public static string Reward(string effect, int amount, string language)
    {
        var name = RewardNames.TryGetValue(effect, out var n) ? (language == "ar" ? n.Ar : n.En) : effect;
        return Pick("reward", language, _ => 0).Replace("{amount}", amount.ToString()).Replace("{name}", name);
    }
}
