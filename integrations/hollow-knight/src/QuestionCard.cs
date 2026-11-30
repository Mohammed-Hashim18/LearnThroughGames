using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace GameLearning.HollowKnight;

/// <summary>
/// Draws the hub's questions inside Hollow Knight, so they work in full screen and with a
/// controller. The game is paused while a question is open.
///
/// Controls: Up/Down choose, Jump answers, Attack = "later"; keys 1-4 answer directly; Dash or H = hint.
/// These are the player's own Hollow Knight bindings, keyboard or controller.
/// </summary>
internal sealed class QuestionCard : MonoBehaviour
{
    // Accessibility settings from the app (textScale, highContrast, feedbackSeconds).
    private float TextScale => Mathf.Clamp((float?)_hub?.Settings?["textScale"] ?? 1f, 0.5f, 3f);
    private bool HighContrast => (bool?)_hub?.Settings?["highContrast"] ?? false;
    private bool ReduceMotion => (bool?)_hub?.Settings?["reduceMotion"] ?? false;
    /// <summary>Default 8 s gives 3.6 s after a right answer and 6 s after a wrong one (Jump closes sooner).</summary>
    private float FeedbackSeconds => ((float?)_hub?.Settings?["feedbackSeconds"] ?? 8f) * 0.45f;
    private float WrongFeedbackSeconds => ((float?)_hub?.Settings?["feedbackSeconds"] ?? 8f) * 0.75f;
    /// <summary>Extra reading time when a wrong answer comes with a memory tip.</summary>
    private const float TipExtraSeconds = 4f;
    /// <summary>Safety net: never keep the game paused longer than this.</summary>
    private const float MaxOpenSeconds = 120f;

    private HubConnection? _hub;
    private Action<string> _log = _ => { };

    private string? _challengeId;
    private string _language = "ar";
    /// <summary>Why the card opened ("player.died", "player.rested"...): its title says so.</summary>
    private string _reason = "";
    /// <summary>When the card appeared (it fades in) and when its content last changed (the answer fades in).</summary>
    private float _shownAt;
    private float _contentAt;
    private string _prompt = "";
    private List<string> _choices = new();
    private bool _trueFalse;

    // Ordering and matching: the player picks items one by one (works with a controller).
    private bool _sequence;
    private List<string> _items = new();
    /// <summary>Matching only: the left items, each waiting for a partner.</summary>
    private List<string>? _slots;
    private readonly List<string> _picked = new();
    private readonly List<string> _progressLines = new();
    private int _selected;
    private bool _waiting;
    private float _openedAt;
    /// <summary>Seconds to answer (0 = no limit); the hub decides when time is up.</summary>
    private float _timeLimit;

    // Hints: how many are left, wrong choices greyed out, and the latest clue.
    private int _hintsLeft;
    // "I'm sure": said before answering; the note shown with the result.
    private bool _sure;
    private string _sureNote = "";
    private bool _hintAsked;
    private readonly HashSet<int> _removed = new();
    private string _clue = "";
    private readonly List<string> _clueLines = new();

    private bool _showingFeedback;
    private bool _correct;
    private string _verdict = "";
    private string _answerText = "";
    private string _explanation = "";
    /// <summary>The question whose answer is on the card (for its rewards, which come later).</summary>
    private string? _feedbackFor;
    private string _tip = "";
    private float _feedbackUntil;

    // A study break: the game stays paused between questions until the break ends.
    private string? _breakId;
    private bool _breakSkippable;
    private string _breakText = "";
    private float _breakShownAt;

    // A short lesson (e.g. at a bench) uses the text card; its question comes after Continue.
    private string? _lessonId;
    private string _lessonTitle = "";
    private string _lessonBody = "";

    // A fact while the game loads: a banner at the bottom, the game keeps running.
    private string _factText = "";
    private string _factSource = "";
    private float _factAt;
    private float _factUntil;
    private const float FactSeconds = 5f;

    // A short message (effect "message.show", e.g. "Sara sent Darkness!"): a banner near the top.
    // One that comes while a question is open waits for it to close.
    private string _messageText = "";
    private bool _messageArabic;
    private bool _messagePending;
    private float _messageAt;
    private float _messageUntil;
    private const float MessageSeconds = 4.5f;

    private bool _paused;
    private float _timeScaleBefore = 1f;
    // Whether the Knight accepted input before the card paused the game. At a bench (and in
    // cutscenes) the game itself has taken input away; giving it back there would let the Knight
    // move while still sitting.
    private bool _inputWasAccepted = true;

    private CardStyle? _style;
    private int _layoutFor = -1;
    private readonly List<string> _titleLines = new();
    private readonly List<string> _promptLines = new();
    private readonly List<List<string>> _choiceLines = new();
    private readonly List<string> _answerLines = new();
    private readonly List<string> _bodyLines = new();
    private readonly List<string> _tipLabelLines = new();
    private readonly List<string> _tipLines = new();
    private readonly List<string> _hintLines = new();

    /// <summary>The one card (for the "message.show" effect).</summary>
    public static QuestionCard? Instance { get; private set; }

    /// <summary>Shows a short message as a banner (Arabic shaped and in the Arabic font like the card).</summary>
    public void ShowMessage(string text, bool arabic)
    {
        _messageText = text;
        _messageArabic = arabic;
        _messagePending = true;
        _messageLayoutFor = -1;
    }

    public void Init(HubConnection hub, Action<string> log)
    {
        Instance = this;
        _hub = hub;
        _log = log;
        _style = new CardStyle(log);
    }

    private bool Open => _challengeId != null || _showingFeedback;

    /// <summary>A question or its answer is on screen (the companion thinks along until then).</summary>
    public static bool Showing { get; private set; }

    private void Update()
    {
        if (_hub == null) return;
        while (_hub.TryDequeueUi(out var message)) Handle(message);
        Showing = Open;
        if (_messagePending && !Open)
        {
            _messagePending = false;
            // A new message replaces the one on screen without fading in again.
            if (Time.realtimeSinceStartup >= _messageUntil) _messageAt = Time.realtimeSinceStartup;
            _messageUntil = Time.realtimeSinceStartup + MessageSeconds;
        }

        if (Open && !_hub.IsConnected)
        {
            Close("the hub disconnected");
            return;
        }
        if (_showingFeedback)
        {
            if (Time.realtimeSinceStartup >= _feedbackUntil || Pressed(a => a.jump)) Close(null);
        }
        else if (_challengeId != null)
        {
            if (Time.realtimeSinceStartup - _openedAt > MaxOpenSeconds)
            {
                _hub.SendDismiss(_challengeId);
                Close("no answer for two minutes");
                return;
            }
            if (!_waiting) ReadInput();
        }
        if (Open || _breakId != null) KeepPaused();
        if (!Open && _breakId != null && _breakSkippable && Pressed(a => a.attack))
        {
            _hub.SendBreakSkip(_breakId);
            _breakId = null;
            Resume();
        }
    }

    private void Handle(JObject message)
    {
        switch ((string?)message["type"])
        {
            case "challenge":
                ShowChallenge(message);
                break;
            case "feedback" when (string?)message["challengeId"] == _challengeId:
                ShowFeedback(message);
                break;
            case "lesson":
                ShowLesson(message);
                break;
            case "break":
                UpdateBreak(message);
                break;
            case "reward" when _showingFeedback && _correct && _lessonId == null && (string?)message["challengeId"] == _feedbackFor:
                ShowRewardLine(message);
                break;
            case "hint" when (string?)message["challengeId"] == _challengeId:
                ShowHint(message);
                break;
            case "fact":
                _factText = (string?)message["text"] ?? "";
                _factSource = (string?)message["source"] ?? "";
                _language = ((string?)message["language"] ?? _language).Split('-')[0];
                if (Time.realtimeSinceStartup >= _factUntil) _factAt = Time.realtimeSinceStartup;
                _factLayoutFor = -1;
                // A fact while an NPC talks stays longer than one while loading.
                _factUntil = Time.realtimeSinceStartup + ((string?)message["reason"] == "npc.talked" ? 9f : FactSeconds);
                break;
        }
    }

    private void ShowChallenge(JObject message)
    {
        var wasOpen = Open;
        var view = (JObject)message["view"]!;
        _challengeId = (string)message["id"]!;
        _language = ((string?)message["language"] ?? "ar").Split('-')[0];
        _prompt = (string?)view["prompt"] ?? "";
        _reason = (string?)message["reason"] ?? "";
        var kind = (string?)view["kind"];
        _trueFalse = kind == "true-false";
        _sequence = kind is "ordering" or "matching";
        _slots = kind == "matching" ? Strings(view["left"]) : null;
        _items = kind switch
        {
            "ordering" => Strings(view["items"]),
            "matching" => Strings(view["right"]),
            _ => new List<string>(),
        };
        _picked.Clear();
        _choices = _trueFalse
            ? new List<string> { Word("true"), Word("false") }
            : _sequence ? new List<string>(_items) : Strings(view["choices"]);
        _selected = 0;
        _waiting = false;
        _showingFeedback = false;
        _openedAt = Time.realtimeSinceStartup;
        _timeLimit = (float?)message["timeLimitSeconds"] ?? 0f;
        _hintsLeft = (int?)message["hints"] ?? 0;
        _hintAsked = false;
        _sure = false;
        _removed.Clear();
        _clue = "";
        _layoutFor = -1;
        // A question right after its lesson stays on the same card; otherwise the card fades in.
        if (!wasOpen) _shownAt = Time.realtimeSinceStartup;
        _contentAt = Time.realtimeSinceStartup;
        Pause();
    }

    private void ShowHint(JObject message)
    {
        _hintAsked = false;
        _hintsLeft = (int?)message["remaining"] ?? 0;
        _removed.Clear();
        if (!_sequence && !_trueFalse)
        {
            foreach (var index in (message["removeChoices"] as JArray) ?? new JArray()) _removed.Add((int)index);
        }
        var text = (string?)message["text"];
        if (!string.IsNullOrEmpty(text))
        {
            var title = (string?)message["title"];
            var plain = System.Text.RegularExpressions.Regex.Replace(text, @"[*_#>]", "");
            _clue = (string.IsNullOrEmpty(title) ? "" : title + ": ") + plain;
        }
        if (_removed.Contains(_selected)) _selected = Step(_selected, 1);
        _layoutFor = -1;
    }

    /// <summary>The next choice up or down that is not greyed out by a hint.</summary>
    private int Step(int from, int direction)
    {
        var index = from;
        for (var n = 0; n < _choices.Count; n++)
        {
            index = (index + direction + _choices.Count) % _choices.Count;
            if (!_removed.Contains(index)) return index;
        }
        return from;
    }

    private void UpdateBreak(JObject message)
    {
        _language = ((string?)message["language"] ?? _language).Split('-')[0];
        if ((string?)message["state"] == "ended")
        {
            _breakId = null;
            if (!Open) Resume();
            return;
        }
        if (_breakId == null) _breakShownAt = Time.realtimeSinceStartup;
        _breakId = (string?)message["id"];
        _breakSkippable = (bool?)message["skippable"] ?? false;
        var done = (int?)message["done"] ?? 0;
        var needed = (int?)message["needed"] ?? 0;
        var key = "break." + ((string?)message["unlock"] ?? "right-answers");
        _breakText = Word(key).Replace("{done}", done.ToString()).Replace("{needed}", needed.ToString())
            + (_breakSkippable ? "  " + Word("breakSkip") : "");
        Pause();
    }

    private void ShowLesson(JObject message)
    {
        _language = ((string?)message["language"] ?? "ar").Split('-')[0];
        _lessonId = (string?)message["id"];
        // The body is Markdown; the card shows plain text.
        _lessonBody = System.Text.RegularExpressions.Regex.Replace((string?)message["body"] ?? "", @"[*_#>]", "");
        _lessonTitle = (string?)message["title"] ?? "";
        _reason = (string?)message["reason"] ?? "";
        _correct = true;
        if (!Open) _shownAt = Time.realtimeSinceStartup;
        _contentAt = Time.realtimeSinceStartup;
        _showingFeedback = true;
        _challengeId = null;
        _feedbackUntil = Time.realtimeSinceStartup + 90f;
        _layoutFor = -1;
        Pause();
    }

    /// <summary>
    /// A reward that fits the moment, confirmed by the game: the card says so under the verdict
    /// (the same line as the companion). Rewards that wait for a respawn arrive after the card closed.
    /// </summary>
    private void ShowRewardLine(JObject message)
    {
        if ((string?)message["status"] != "applied") return;
        var line = CompanionLines.RewardLine((string?)message["line"], _language);
        if (line == null) return;
        _answerText = line;
        _layoutFor = -1;
    }

    private void ShowFeedback(JObject message)
    {
        _feedbackFor = (string?)message["challengeId"];
        _correct = (bool?)message["correct"] ?? false;
        var timedOut = (bool?)message["timedOut"] == true;
        _verdict = _correct ? Word("right") : timedOut ? Word("timeUp") : Word("wrong");
        var sureKey = SureChoice.FeedbackKey((bool?)message["sure"] == true, _correct, timedOut);
        _sureNote = sureKey == null ? "" : Word(sureKey);
        _answerText = _correct ? "" : Word("answerIs") + " " + CorrectAnswer(message["correctAnswer"] as JObject);
        _explanation = (string?)message["explanation"] ?? "";
        // After a wrong answer: the memory tip, when the hub sends one (and a little more time to read it).
        _tip = _correct ? "" : (string?)message["tip"] ?? "";
        _showingFeedback = true;
        _challengeId = null;
        _contentAt = Time.realtimeSinceStartup;
        _feedbackUntil = Time.realtimeSinceStartup + (_correct ? FeedbackSeconds : WrongFeedbackSeconds)
            + (_tip.Length > 0 ? TipExtraSeconds : 0f);
        _layoutFor = -1;
    }

    private static List<string> Strings(JToken? array) =>
        ((array as JArray) ?? new JArray()).Select(c => (string)c!).ToList();

    private string CorrectAnswer(JObject? answer)
    {
        if (answer == null) return "";
        switch ((string?)answer["kind"])
        {
            case "boolean":
                return Word((bool?)answer["value"] == true ? "true" : "false");
            case "order":
                return string.Join(_language == "ar" ? " ‹ " : " › ", Strings(answer["items"]).ToArray());
            case "pairs":
                var right = Strings(answer["right"]);
                return string.Join(_language == "ar" ? "، " : ", ",
                    (_slots ?? new List<string>()).Select((left, i) => $"{left}: {(i < right.Count ? right[i] : "")}").ToArray());
            case "text":
                return (string?)answer["value"] ?? "";
        }
        var index = (int?)answer["index"] ?? -1;
        return index >= 0 && index < _choices.Count ? _choices[index] : "";
    }

    private void ReadInput()
    {
        if (_choices.Count == 0) return;
        for (var i = 0; i < _choices.Count && i < 6; i++)
        {
            if ((Input.GetKeyDown(KeyCode.Alpha1 + i) || Input.GetKeyDown(KeyCode.Keypad1 + i)) && !_removed.Contains(i))
            {
                Answer(i);
                return;
            }
        }
        if (_challengeId != null && !_waiting && (Input.GetKeyDown(KeyCode.S) || Pressed(a => a.quickCast)))
        {
            _sure = !_sure;
            _layoutFor = -1;
            return;
        }
        if (_hintsLeft > 0 && !_hintAsked && _challengeId != null && (Pressed(a => a.dash) || Input.GetKeyDown(KeyCode.H)))
        {
            _hintAsked = true; // one request at a time; the hub's reply says how many are left
            _hub!.SendHintRequest(_challengeId);
            return;
        }
        if (Pressed(a => a.up)) _selected = Step(_selected, -1);
        if (Pressed(a => a.down)) _selected = Step(_selected, 1);
        if (Pressed(a => a.jump)) Answer(_selected);
        else if (Pressed(a => a.attack) && _challengeId != null)
        {
            if (_sequence && _picked.Count > 0)
            {
                Undo();
                return;
            }
            _hub!.SendDismiss(_challengeId);
            Close(null);
        }
    }

    /// <summary>Ordering and matching: take back the last pick.</summary>
    private void Undo()
    {
        _picked.RemoveAt(_picked.Count - 1);
        _choices = _items.Where(item => !_picked.Contains(item)).ToList();
        _selected = 0;
        _layoutFor = -1;
    }

    private void Answer(int index)
    {
        if (_challengeId == null) return;
        if (_sequence)
        {
            _picked.Add(_choices[index]);
            _choices.RemoveAt(index);
            _selected = 0;
            _layoutFor = -1;
            if (_picked.Count < (_slots?.Count ?? _items.Count)) return;
            _waiting = true;
            _hub!.SendAnswer(_challengeId, _slots == null
                ? new JObject { ["kind"] = "order", ["items"] = new JArray(_picked.ToArray()) }
                : new JObject { ["kind"] = "pairs", ["right"] = new JArray(_picked.ToArray()) }, _sure);
            return;
        }
        _selected = index;
        _waiting = true;
        var answer = _trueFalse
            ? new JObject { ["kind"] = "boolean", ["value"] = index == 0 }
            : new JObject { ["kind"] = "choice", ["index"] = index };
        _hub!.SendAnswer(_challengeId, answer, _sure);
    }

    private void Close(string? reason)
    {
        if (_lessonId != null)
        {
            _hub?.SendLessonDone(_lessonId); // the hub now asks the lesson's question
            _lessonId = null;
        }
        if (reason != null) _log($"Question closed: {reason}");
        _challengeId = null;
        _showingFeedback = false;
        _waiting = false;
        if (_breakId == null) Resume();
    }

    // ── Pausing ────────────────────────────────────────────────────────────────

    private void Pause()
    {
        if (_paused) return;
        _paused = true;
        _timeScaleBefore = Time.timeScale > 0 ? Time.timeScale : 1f;
        Time.timeScale = 0f;
        _inputWasAccepted = HeroController.instance == null || HeroController.instance.acceptingInput;
        try { HeroController.instance?.IgnoreInput(); } catch (Exception e) { _log($"IgnoreInput failed: {e.Message}"); }
    }

    /// <summary>The game sometimes resets the time scale (hit pauses, transitions); keep it at 0.</summary>
    private void KeepPaused()
    {
        if (_paused && Time.timeScale != 0f) Time.timeScale = 0f;
    }

    private void Resume()
    {
        if (!_paused) return;
        _paused = false;
        Time.timeScale = _timeScaleBefore;
        if (!_inputWasAccepted) return;
        try { HeroController.instance?.AcceptInput(); } catch (Exception e) { _log($"AcceptInput failed: {e.Message}"); }
    }

    private void OnDestroy() => Resume();

    private static bool Pressed(Func<HeroActions, InControl.PlayerAction> pick)
    {
        var actions = GameManager.instance?.inputHandler?.inputActions;
        return actions != null && pick(actions).WasPressed;
    }

    // ── Drawing ────────────────────────────────────────────────────────────────
    // Hollow Knight's look: a dark translucent card with a thin pale frame and fleurs, the game's
    // serif fonts, white text, the chosen line marked by a pointer and a soft glow. Sizes and
    // positions come from CardLayout (unit-tested); fonts and art from CardStyle.

    // Colours: pale whites and greys, a soft gold, a muted red. No saturated colours.
    private static readonly Color TextWhite = new(0.96f, 0.96f, 0.97f);
    private static readonly Color TitleGrey = new(0.80f, 0.81f, 0.84f);
    private static readonly Color ChoiceGrey = new(0.73f, 0.75f, 0.79f);
    private static readonly Color Dim = new(0.55f, 0.57f, 0.61f);
    private static readonly Color RemovedGrey = new(0.34f, 0.35f, 0.38f);
    private static readonly Color Gold = new(0.96f, 0.87f, 0.62f);
    private static readonly Color PaleRed = new(0.87f, 0.57f, 0.54f);
    private static readonly Color SoftText = new(0.83f, 0.84f, 0.87f);
    /// <summary>High contrast: the chosen line and the right answer in bright yellow.</summary>
    private static readonly Color Yellow = new(1f, 0.85f, 0f);

    private int _factLayoutFor = -1;
    private int _messageLayoutFor = -1;
    private readonly List<string> _messageLines = new();
    private readonly List<string> _factLines = new();
    private readonly List<string> _factSourceLines = new();
    private int _breakLayoutFor = -1;
    private string _breakLaidOut = "";
    private readonly List<string> _breakLines = new();
    private readonly List<string> _breakTitleLines = new();

    private float Scale => CardLayout.Scale(Screen.height);
    private bool Rtl => _language == "ar";
    private TextAnchor Leading => Rtl ? TextAnchor.UpperRight : TextAnchor.UpperLeft;
    private int Size(float baseSize) => CardLayout.FontSize(baseSize, Scale, TextScale);
    private CardFont TitleKind => _style!.Pick(Rtl, title: true);
    private CardFont BodyKind => _style!.Pick(Rtl, title: false);
    private GUIStyle StyleOf(CardFont kind, float baseSize) => _style!.Style(kind, Size(baseSize));
    private float LineStep(CardFont kind, float baseSize) => CardLayout.LineStep(Size(baseSize), kind);

    private List<string> Wrap(string text, float width, CardFont kind, float baseSize)
    {
        var style = StyleOf(kind, baseSize);
        return ArabicText.Lines(text, width, s => style.CalcSize(new GUIContent(s)).x);
    }

    /// <summary>Changes when anything that moves the lines changes: the screen, the text size, the fonts.</summary>
    private int LayoutKey(float width) =>
        ((int)width * 31 + Size(CardLayout.BodySize)) * 31 + _style!.Version;

    private void OnGUI()
    {
        if (_style == null) return;
        var fact = !Open && Time.realtimeSinceStartup < _factUntil;
        var message = !Open && Time.realtimeSinceStartup < _messageUntil;
        if (!Open && _breakId == null && !fact && !message) return;
        GUI.depth = -1000;
        try
        {
            _style.EnsureLoaded();
            if (_breakId != null) DrawBreak();
            if (message) DrawMessage();
            if (fact) DrawFact();
            else if (Open) DrawCard();
        }
        catch (Exception e) when (e is not ExitGUIException)
        {
            // Never leave a paused game with nothing on screen: drop the fonts and art and draw plainly.
            if (_style.Plain) throw;
            _log($"card: drawing failed ({e.Message}); using the plain look");
            _style.UsePlainLook();
            _layoutFor = _factLayoutFor = _breakLayoutFor = _messageLayoutFor = -1;
        }
    }

    private void DrawCard()
    {
        var now = Time.realtimeSinceStartup;
        var s = Scale;
        var width = CardLayout.CardWidth(Screen.width, Screen.height);
        Layout(width, s);

        var titleKind = TitleKind;
        var bodyKind = BodyKind;
        var lesson = _lessonId != null;
        var stack = new CardStack();
        var title = stack.Add(_titleLines.Count, LineStep(titleKind, _showingFeedback && !lesson ? CardLayout.VerdictSize : CardLayout.TitleSize));
        var divider = stack.AddHeight(CardLayout.DividerHeight * s, 8 * s);
        int prompt = -1, progress = -1, clue = -1, timer = -1, answer = -1, body = -1, tipLabel = -1, tip = -1;
        var choices = new List<int>();
        var choiceStep = LineStep(bodyKind, CardLayout.ChoiceSize);
        var bodyStep = LineStep(bodyKind, CardLayout.BodySize);
        var showTimer = !_showingFeedback && _timeLimit > 0 && !_waiting;
        if (_showingFeedback)
        {
            answer = stack.Add(_answerLines.Count, LineStep(bodyKind, CardLayout.PromptSize - 2), 22 * s);
            body = stack.Add(_bodyLines.Count, bodyStep, 14 * s);
            tipLabel = stack.Add(_tipLabelLines.Count, LineStep(titleKind, CardLayout.SmallSize), 24 * s);
            tip = stack.Add(_tipLines.Count, bodyStep, 4 * s);
        }
        else
        {
            prompt = stack.Add(_promptLines.Count, LineStep(bodyKind, CardLayout.PromptSize), 22 * s);
            progress = stack.Add(_progressLines.Count, bodyStep, 16 * s);
            for (var i = 0; i < _choiceLines.Count; i++) choices.Add(stack.Add(_choiceLines[i].Count, choiceStep, i == 0 ? 26 * s : 12 * s));
            clue = stack.Add(_clueLines.Count, bodyStep, 22 * s);
            timer = stack.Add(showTimer ? 1 : 0, LineStep(titleKind, CardLayout.BodySize), 18 * s);
        }
        var footerLines = _waiting ? new List<string> { "…" } : _hintLines;
        var footer = stack.Add(footerLines.Count, LineStep(bodyKind, CardLayout.SmallSize), 26 * s);

        var height = stack.Height + (CardLayout.PadTop + CardLayout.PadBottom) * s;
        var reduce = ReduceMotion;
        var card = CardLayout.Card(Screen.width, Screen.height, width, height, CardLayout.RiseOffset(now - _shownAt, s, reduce));
        var alpha = CardLayout.FadeIn(now - _shownAt, reduce)
            * (_showingFeedback && !lesson ? CardLayout.FadeOut(_feedbackUntil - now, CardLayout.FadeSeconds, reduce) : 1f);
        var content = alpha * CardLayout.FadeIn(now - _contentAt, reduce);
        var contrast = HighContrast;

        _style!.Panel(card, s, contrast, alpha);
        _style.Fleurs(card, s, alpha);

        var inner = new Box(card.X + CardLayout.PadX * s, card.Y + CardLayout.PadTop * s, CardLayout.InnerWidth(width, s), stack.Height);
        float Top(int block) => inner.Y + stack.Top(block);

        // Title: the moment ("After the fall"), the verdict, or "A lesson". Centred, in the game's caps serif.
        var titleColor = !_showingFeedback || lesson ? TitleGrey
            : _correct ? (contrast ? Yellow : Gold) : (contrast ? new Color(1f, 0.6f, 0.6f) : PaleRed);
        var titleSize = _showingFeedback && !lesson ? CardLayout.VerdictSize : CardLayout.TitleSize;
        var titleStyle = StyleOf(titleKind, titleSize);
        var titleStep = LineStep(titleKind, titleSize);
        if (_showingFeedback && !lesson && _correct && !contrast && _titleLines.Count > 0)
        {
            // A right answer glows softly gold.
            var w = titleStyle.CalcSize(new GUIContent(_titleLines[0])).x + 220 * s;
            var h = titleStep * _titleLines.Count + 40 * s;
            CardStyle.Image(new Box(card.X + (card.W - w) / 2f, Top(title) - 20 * s, w, h), _style.Glow, new Color(Gold.r, Gold.g, Gold.b, 0.22f * content));
        }
        Lines(_titleLines, new Box(inner.X, Top(title), inner.W, titleStep), titleStep, titleStyle, TextAnchor.UpperCenter, titleColor, content);
        CardStyle.Image(CardLayout.Divider(card.X + card.W / 2f, Top(divider), s), _style.Divider, new Color(1f, 1f, 1f, 0.8f * content));

        if (_showingFeedback)
        {
            var answerSize = CardLayout.PromptSize - 2;
            var anchor = lesson ? Leading : TextAnchor.UpperCenter;
            Lines(_answerLines, new Box(inner.X, Top(answer), inner.W, 0), LineStep(bodyKind, answerSize), StyleOf(bodyKind, answerSize), anchor, TextWhite, content);
            Lines(_bodyLines, new Box(inner.X, Top(body), inner.W, 0), bodyStep, StyleOf(bodyKind, CardLayout.BodySize), Leading, SoftText, content);
            Lines(_tipLabelLines, new Box(inner.X, Top(tipLabel), inner.W, 0), LineStep(titleKind, CardLayout.SmallSize), StyleOf(titleKind, CardLayout.SmallSize), Leading, contrast ? Yellow : Gold, content);
            Lines(_tipLines, new Box(inner.X, Top(tip), inner.W, 0), bodyStep, StyleOf(bodyKind, CardLayout.BodySize), Leading, contrast ? TextWhite : SoftText, content);
        }
        else
        {
            Lines(_promptLines, new Box(inner.X, Top(prompt), inner.W, 0), LineStep(bodyKind, CardLayout.PromptSize), StyleOf(bodyKind, CardLayout.PromptSize), Leading, TextWhite, content);
            // Ordering / matching: what was picked so far.
            Lines(_progressLines, new Box(inner.X, Top(progress), inner.W, 0), bodyStep, StyleOf(bodyKind, CardLayout.BodySize), Leading, contrast ? TextWhite : Gold, content);
            DrawChoices(inner, choices, stack, choiceStep, s, contrast, content);
            Lines(_clueLines, new Box(inner.X, Top(clue), inner.W, 0), bodyStep, StyleOf(bodyKind, CardLayout.BodySize), Leading, contrast ? Yellow : Gold, content);
            if (showTimer)
            {
                // Countdown: drawn every frame, outside the cached layout.
                var left = Mathf.Max(0, Mathf.CeilToInt(_timeLimit - (now - _openedAt)));
                var color = left <= 5 ? (contrast ? Yellow : PaleRed) : (contrast ? TextWhite : TitleGrey);
                CardStyle.Text(new Box(inner.X, Top(timer), inner.W, LineStep(titleKind, CardLayout.BodySize)), left.ToString(), StyleOf(titleKind, CardLayout.BodySize), TextAnchor.UpperCenter, color, content);
            }
        }
        var smallStep = LineStep(bodyKind, CardLayout.SmallSize);
        Lines(footerLines, new Box(inner.X, Top(footer), inner.W, 0), smallStep, StyleOf(bodyKind, CardLayout.SmallSize), TextAnchor.UpperCenter, contrast ? TextWhite : Dim, content);
    }

    /// <summary>Each choice: its key number, its text, and for the chosen one the pointer and a soft glow.</summary>
    private void DrawChoices(Box inner, List<int> blocks, CardStack stack, float step, float s, bool contrast, float alpha)
    {
        var style = StyleOf(BodyKind, CardLayout.ChoiceSize);
        var numberStyle = StyleOf(BodyKind, CardLayout.SmallSize + 3);
        for (var i = 0; i < _choiceLines.Count; i++)
        {
            var top = inner.Y + stack.Top(blocks[i]);
            var (pointer, number, text) = CardLayout.Choice(inner, top, stack.HeightOf(blocks[i]), step, s, Rtl);
            var removed = _removed.Contains(i);
            var chosen = i == _selected && !removed;
            if (chosen && !contrast)
            {
                var widest = 0f;
                foreach (var line in _choiceLines[i]) widest = Mathf.Max(widest, style.CalcSize(new GUIContent(line)).x);
                var glowText = new Box(Rtl ? text.Right - widest : text.X, text.Y, widest, text.H);
                CardStyle.Image(CardLayout.Glow(glowText, s, Rtl), _style!.Glow, new Color(1f, 1f, 1f, 0.11f * alpha));
            }
            if (chosen)
            {
                var tint = contrast ? new Color(Yellow.r, Yellow.g, Yellow.b, alpha) : new Color(1f, 1f, 1f, alpha);
                if (_style!.Pointer != null) CardStyle.Image(pointer, _style.Pointer, tint, mirror: Rtl);
                // Without the art: a plain arrow of text.
                else CardStyle.Text(new Box(pointer.X, top, pointer.W, step), Rtl ? "«" : "»", style, TextAnchor.UpperCenter, tint, 1f);
            }
            var color = removed ? RemovedGrey : chosen ? (contrast ? Yellow : TextWhite) : (contrast ? TextWhite : ChoiceGrey);
            CardStyle.Text(number, (i + 1).ToString(), numberStyle, Rtl ? TextAnchor.MiddleRight : TextAnchor.MiddleLeft,
                removed ? RemovedGrey : chosen ? color : (contrast ? TextWhite : Dim), alpha);
            Lines(_choiceLines[i], text, step, style, Leading, color, alpha);
        }
    }

    /// <summary>Draws lines one under the other from the top of <paramref name="box"/>.</summary>
    private static void Lines(List<string> lines, Box box, float step, GUIStyle style, TextAnchor anchor, Color color, float alpha, bool shadow = false)
    {
        for (var i = 0; i < lines.Count; i++)
        {
            CardStyle.Text(new Box(box.X, box.Y + i * step, box.W, step), lines[i], style, anchor, color, alpha, shadow);
        }
    }

    /// <summary>The study break: like the game's area titles, at the top: a title, a thin line, what is left to do.</summary>
    private void DrawBreak()
    {
        var s = Scale;
        var width = Mathf.Min(Screen.width * CardLayout.BannerWidthShare, CardLayout.BannerMaxWidth * s);
        var key = LayoutKey(width);
        if (key != _breakLayoutFor || _breakLaidOut != _breakText + _language)
        {
            _breakLayoutFor = key;
            _breakLaidOut = _breakText + _language;
            _breakTitleLines.Clear();
            _breakTitleLines.AddRange(Wrap(Word("breakTitle"), width, TitleKind, CardLayout.TitleSize));
            _breakLines.Clear();
            _breakLines.AddRange(Wrap(_breakText, width, BodyKind, CardLayout.BreakSize));
        }
        var alpha = CardLayout.FadeIn(Time.realtimeSinceStartup - _breakShownAt, ReduceMotion);
        var titleStep = LineStep(TitleKind, CardLayout.TitleSize);
        var step = LineStep(BodyKind, CardLayout.BreakSize);
        var stack = new CardStack();
        var title = stack.Add(_breakTitleLines.Count, titleStep);
        var divider = stack.AddHeight(CardLayout.DividerHeight * s, 6 * s);
        var text = stack.Add(_breakLines.Count, step, 8 * s);
        var x = (Screen.width - width) / 2f;
        var y = Screen.height * 0.05f;
        Backdrop(new Box(x, y, width, stack.Height), s, alpha);
        Lines(_breakTitleLines, new Box(x, y + stack.Top(title), width, 0), titleStep, StyleOf(TitleKind, CardLayout.TitleSize), TextAnchor.UpperCenter, HighContrast ? Yellow : Gold, alpha, shadow: true);
        CardStyle.Image(CardLayout.Divider(Screen.width / 2f, y + stack.Top(divider), s), _style!.Divider, new Color(1f, 1f, 1f, 0.8f * alpha));
        Lines(_breakLines, new Box(x, y + stack.Top(text), width, 0), step, StyleOf(BodyKind, CardLayout.BreakSize), TextAnchor.UpperCenter, TextWhite, alpha, shadow: true);
    }

    /// <summary>The fact while loading: like the game's area titles, centred near the bottom with a thin fleur under it. Play goes on.</summary>
    private void DrawFact()
    {
        var s = Scale;
        var now = Time.realtimeSinceStartup;
        var width = Mathf.Min(Screen.width * CardLayout.BannerWidthShare, CardLayout.BannerMaxWidth * s);
        var key = LayoutKey(width);
        if (key != _factLayoutFor)
        {
            _factLayoutFor = key;
            _factLines.Clear();
            _factLines.AddRange(Wrap(_factText, width, BodyKind, CardLayout.FactSize));
            _factSourceLines.Clear();
            if (_factSource.Length > 0) _factSourceLines.AddRange(Wrap(_factSource, width, TitleKind, CardLayout.SmallSize));
        }
        var reduce = ReduceMotion;
        var alpha = CardLayout.FadeIn(now - _factAt, reduce) * CardLayout.FadeOut(_factUntil - now, CardLayout.FactFadeOutSeconds, reduce);
        var step = LineStep(BodyKind, CardLayout.FactSize);
        var sourceStep = LineStep(TitleKind, CardLayout.SmallSize);
        var fleurH = CardLayout.FleurBottomHeight * 0.8f * s;
        var stack = new CardStack();
        var text = stack.Add(_factLines.Count, step);
        var source = stack.Add(_factSourceLines.Count, sourceStep, 4 * s);
        var fleur = stack.AddHeight(fleurH, 6 * s);
        var x = (Screen.width - width) / 2f;
        var y = Screen.height * 0.93f - stack.Height;
        Backdrop(new Box(x, y, width, stack.Height), s, alpha);
        Lines(_factLines, new Box(x, y + stack.Top(text), width, 0), step, StyleOf(BodyKind, CardLayout.FactSize), TextAnchor.UpperCenter, TextWhite, alpha, shadow: true);
        Lines(_factSourceLines, new Box(x, y + stack.Top(source), width, 0), sourceStep, StyleOf(TitleKind, CardLayout.SmallSize), TextAnchor.UpperCenter, HighContrast ? TextWhite : TitleGrey, alpha, shadow: true);
        var fleurW = CardLayout.FleurWidth * 0.8f * s;
        CardStyle.Image(new Box((Screen.width - fleurW) / 2f, y + stack.Top(fleur), fleurW, fleurH), _style!.FleurBottom, new Color(1f, 1f, 1f, 0.9f * alpha));
    }

    /// <summary>A message ("Sara sent Darkness!"): gold, centred in the upper part of the screen, under a study break's banner. Play goes on.</summary>
    private void DrawMessage()
    {
        var s = Scale;
        var now = Time.realtimeSinceStartup;
        var width = Mathf.Min(Screen.width * CardLayout.BannerWidthShare, CardLayout.BannerMaxWidth * s);
        // Its own font choice: the message's language, not the last question's.
        var kind = _style!.Pick(_messageArabic, title: true);
        var key = LayoutKey(width);
        if (key != _messageLayoutFor)
        {
            _messageLayoutFor = key;
            _messageLines.Clear();
            _messageLines.AddRange(Wrap(_messageText, width, kind, CardLayout.FactSize));
        }
        var reduce = ReduceMotion;
        var alpha = CardLayout.FadeIn(now - _messageAt, reduce) * CardLayout.FadeOut(_messageUntil - now, CardLayout.FactFadeOutSeconds, reduce);
        var step = LineStep(kind, CardLayout.FactSize);
        var stack = new CardStack();
        var text = stack.Add(_messageLines.Count, step);
        var divider = stack.AddHeight(CardLayout.DividerHeight * s, 6 * s);
        var x = (Screen.width - width) / 2f;
        var y = Screen.height * (_breakId != null ? 0.24f : 0.16f);
        Backdrop(new Box(x, y, width, stack.Height), s, alpha);
        Lines(_messageLines, new Box(x, y + stack.Top(text), width, 0), step, StyleOf(kind, CardLayout.FactSize), TextAnchor.UpperCenter, HighContrast ? Yellow : Gold, alpha, shadow: true);
        CardStyle.Image(CardLayout.Divider(Screen.width / 2f, y + stack.Top(divider), s), _style.Divider, new Color(1f, 1f, 1f, 0.8f * alpha));
    }

    /// <summary>Behind a banner: a soft dark shade (no box), or solid black in high contrast.</summary>
    private void Backdrop(Box text, float s, float alpha)
    {
        var pad = 28 * s;
        if (HighContrast)
        {
            CardStyle.Image(new Box(text.X - pad, text.Y - pad, text.W + 2 * pad, text.H + 2 * pad), _style!.Black, new Color(1f, 1f, 1f, alpha));
            return;
        }
        var w = text.W + 260 * s;
        var h = text.H + 150 * s;
        CardStyle.Image(new Box(text.X + (text.W - w) / 2f, text.Y + (text.H - h) / 2f, w, h), _style!.Glow, new Color(0.01f, 0.015f, 0.03f, 0.82f * alpha));
    }

    private void Layout(float width, float s)
    {
        var key = LayoutKey(width) * 2 + (_showingFeedback ? 1 : 0);
        if (key == _layoutFor) return;
        _layoutFor = key;
        foreach (var list in new[] { _titleLines, _promptLines, _answerLines, _bodyLines, _tipLabelLines, _tipLines, _progressLines, _hintLines, _clueLines }) list.Clear();
        _choiceLines.Clear();
        var inner = CardLayout.InnerWidth(width, s);
        var titleKind = TitleKind;
        var bodyKind = BodyKind;
        if (_showingFeedback)
        {
            if (_lessonId != null)
            {
                _titleLines.AddRange(Wrap(Word("lessonTitle"), inner, titleKind, CardLayout.TitleSize));
                _answerLines.AddRange(Wrap(_lessonTitle, inner, bodyKind, CardLayout.PromptSize - 2));
                _bodyLines.AddRange(Wrap(_lessonBody, inner, bodyKind, CardLayout.BodySize));
            }
            else
            {
                _titleLines.AddRange(Wrap(_verdict, inner, titleKind, CardLayout.VerdictSize));
                if (_answerText.Length > 0) _answerLines.AddRange(Wrap(_answerText, inner, bodyKind, CardLayout.PromptSize - 2));
                if (_sureNote.Length > 0) _answerLines.AddRange(Wrap(_sureNote, inner, bodyKind, CardLayout.PromptSize - 2));
                if (_explanation.Length > 0) _bodyLines.AddRange(Wrap(_explanation, inner, bodyKind, CardLayout.BodySize));
                if (_tip.Length > 0)
                {
                    _tipLabelLines.AddRange(Wrap(Word("tip"), inner, titleKind, CardLayout.SmallSize));
                    _tipLines.AddRange(Wrap(_tip, inner, bodyKind, CardLayout.BodySize));
                }
            }
            _hintLines.AddRange(Wrap(Word("continue"), inner, bodyKind, CardLayout.SmallSize));
            return;
        }
        _titleLines.AddRange(Wrap(Word(TitleKey(_reason)), inner, titleKind, CardLayout.TitleSize));
        _promptLines.AddRange(Wrap(_prompt, inner, bodyKind, CardLayout.PromptSize));
        if (_slots != null)
        {
            // Matching: one line per left item, "?" on the one waiting for a partner.
            for (var i = 0; i < _slots.Count; i++)
            {
                var partner = i < _picked.Count ? _picked[i] : i == _picked.Count ? "?" : "";
                _progressLines.AddRange(Wrap($"{_slots[i]}: {partner}", inner, bodyKind, CardLayout.BodySize));
            }
        }
        else if (_picked.Count > 0)
        {
            var order = string.Join("   ", _picked.Select((item, i) => $"{i + 1}. {item}").ToArray());
            _progressLines.AddRange(Wrap(order, inner, bodyKind, CardLayout.BodySize));
        }
        if (_clue.Length > 0) _clueLines.AddRange(Wrap(_clue, inner, bodyKind, CardLayout.BodySize));
        _hintLines.AddRange(Wrap(Word(_sequence ? "hintPick" : "hint"), inner, bodyKind, CardLayout.SmallSize));
        // Its own line: Latin key names inside an Arabic sentence come out jumbled.
        if (_hintsLeft > 0) _hintLines.AddRange(Wrap(Word("hintKey").Replace("{n}", _hintsLeft.ToString()), inner, bodyKind, CardLayout.SmallSize));
        var sureKey = SureChoice.PromptKey(_sure, _waiting);
        if (sureKey != null) _hintLines.AddRange(Wrap(Word(sureKey), inner, bodyKind, CardLayout.SmallSize));
        var choiceWidth = CardLayout.ChoiceTextWidth(width, s);
        // The number (the key that answers it) is drawn beside the text, in its own column.
        foreach (var choice in _choices) _choiceLines.Add(Wrap(choice, choiceWidth, bodyKind, CardLayout.ChoiceSize));
    }

    /// <summary>The card's title says why it appeared.</summary>
    private static string TitleKey(string reason) => reason switch
    {
        "player.died" => "title.died",
        "player.rested" => "title.bench",
        "player.recovered" => "title.shade",
        "area.entered" => "title.area",
        "boss.started" => "title.boss",
        "boss-breather" => "title.breather",
        _ => "title.question",
    };

    // ── Words ──────────────────────────────────────────────────────────────────

    private static readonly Dictionary<string, (string Ar, string En)> Words = new()
    {
        ["true"] = ("صح", "True"),
        ["false"] = ("خطأ", "False"),
        ["right"] = ("أحسنت! إجابة صحيحة.", "Well done! That's right."),
        ["wrong"] = ("ليست هذه.", "Not quite."),
        ["answerIs"] = ("الإجابة:", "The answer:"),
        ["hint"] = ("اختر بالأسهم أو بالأرقام 1-4، ثم اقفز للإجابة. الضرب: لاحقًا.", "Choose with Up/Down or 1-4, then Jump to answer. Attack: later."),
        ["waiting"] = ("…", "…"),
        ["hintKey"] = ("تلميحات متبقية {n}، اطلبها بالاندفاع أو H", "Hints left: {n}. Dash or H for a hint."),
        ["breakTitle"] = ("استراحة دراسة", "Study break"),
        ["timeUp"] = ("انتهى الوقت.", "Time's up."),
        ["break.right-answers"] = ("أجب {done}/{needed} إجابات صحيحة لتعود للعب.", "Get {done}/{needed} right answers to play again."),
        ["break.questions"] = ("أجب {done}/{needed} أسئلة لتعود للعب.", "Answer {done}/{needed} questions to play again."),
        ["break.minutes"] = ("ادرس {done}/{needed} دقائق ثم تعود للعب.", "Study {done}/{needed} minutes, then play again."),
        ["breakSkip"] = ("(الضرب: إنهاء)", "(Attack: end it)"),
        ["tip"] = ("فكرة تساعدك على التذكّر", "Memory tip"),
        ["continue"] = ("القفز: متابعة", "Jump: continue"),
        ["lessonTitle"] = ("درس قصير", "A short lesson"),
        // The card's title: why it appeared (the game's caps serif in English).
        ["title.question"] = ("سؤال", "A question"),
        ["title.died"] = ("بعد السقوط", "After the fall"),
        ["title.bench"] = ("عند المقعد", "At the bench"),
        ["title.area"] = ("أرض جديدة", "A new land"),
        ["title.boss"] = ("قبل المعركة", "Before the battle"),
        ["title.shade"] = ("ما احتفظ به ظلّك", "What your Shade kept"),
        // "I'm sure" (S or quick cast). Latin key names on their own words, as with hintKey.
        ["sureOff"] = ("متأكد؟ اضغط S أو الإلقاء السريع: الصحيحة تكسب الضعف", "Sure? Press S or Quick Cast: right earns double"),
        ["sureOn"] = ("أنت متأكد: الصحيحة بالضعف (S للتراجع)", "You're sure: right earns double (S to undo)"),
        ["sureRight"] = ("كنت متأكدًا وأصبت: المكافأة مضاعفة!", "You were sure, and right: double reward!"),
        ["sureWrong"] = ("كنت متأكدًا، فهذه تستحق نظرة ثانية.", "You were sure, so this one is worth a second look."),
        ["title.breather"] = ("التقط أنفاسك", "Catch your breath"),
        ["hintPick"] = ("اختر العناصر بالترتيب: بالأسهم ثم القفز، أو بالأرقام. الضرب: تراجع.", "Pick the items in order: Up/Down then Jump, or 1-6. Attack: undo."),
    };

    private string Word(string key) =>
        Words.TryGetValue(key, out var w) ? (_language == "ar" ? w.Ar : w.En) : key;
}
