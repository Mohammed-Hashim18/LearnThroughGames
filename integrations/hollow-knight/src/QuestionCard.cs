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
    /// <summary>Default 8 s gives 3.6 s after a right answer and 6 s after a wrong one (Jump closes sooner).</summary>
    private float FeedbackSeconds => ((float?)_hub?.Settings?["feedbackSeconds"] ?? 8f) * 0.45f;
    private float WrongFeedbackSeconds => ((float?)_hub?.Settings?["feedbackSeconds"] ?? 8f) * 0.75f;
    /// <summary>Extra reading time when a wrong answer comes with a memory tip.</summary>
    private const float TipExtraSeconds = 4f;
    private bool _contrastFor;
    /// <summary>Safety net: never keep the game paused longer than this.</summary>
    private const float MaxOpenSeconds = 120f;

    private HubConnection? _hub;
    private Action<string> _log = _ => { };

    private string? _challengeId;
    private string _language = "ar";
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
    private bool _hintAsked;
    private readonly HashSet<int> _removed = new();
    private string _clue = "";
    private readonly List<string> _clueLines = new();

    private bool _showingFeedback;
    private bool _correct;
    private string _feedbackText = "";
    private float _feedbackUntil;

    // A study break: the game stays paused between questions until the break ends.
    private string? _breakId;
    private bool _breakSkippable;
    private string _breakText = "";

    // A short lesson (e.g. at a bench) uses the text card; its question comes after Continue.
    private string? _lessonId;

    // A fact while the game loads: a banner at the bottom, the game keeps running.
    private string _factText = "";
    private float _factUntil;
    private const float FactSeconds = 5f;

    private bool _paused;
    private float _timeScaleBefore = 1f;
    // Whether the Knight accepted input before the card paused the game. At a bench (and in
    // cutscenes) the game itself has taken input away; giving it back there would let the Knight
    // move while still sitting.
    private bool _inputWasAccepted = true;

    private Texture2D? _panel;
    private Texture2D? _highlight;
    private GUIStyle? _text;
    private int _layoutFor = -1;
    private readonly List<string> _promptLines = new();
    private readonly List<List<string>> _choiceLines = new();
    private readonly List<string> _feedbackLines = new();
    private readonly List<string> _hintLines = new();

    public void Init(HubConnection hub, Action<string> log)
    {
        _hub = hub;
        _log = log;
    }

    private bool Open => _challengeId != null || _showingFeedback;

    /// <summary>A question or its answer is on screen (the companion thinks along until then).</summary>
    public static bool Showing { get; private set; }

    private void Update()
    {
        if (_hub == null) return;
        while (_hub.TryDequeueUi(out var message)) Handle(message);
        Showing = Open;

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
            case "hint" when (string?)message["challengeId"] == _challengeId:
                ShowHint(message);
                break;
            case "fact":
                var source = (string?)message["source"];
                _factText = ((string?)message["text"] ?? "") + (string.IsNullOrEmpty(source) ? "" : "  · " + source);
                _language = ((string?)message["language"] ?? _language).Split('-')[0];
                // A fact while an NPC talks stays longer than one while loading.
                _factUntil = Time.realtimeSinceStartup + ((string?)message["reason"] == "npc.talked" ? 9f : FactSeconds);
                break;
        }
    }

    private void ShowChallenge(JObject message)
    {
        var view = (JObject)message["view"]!;
        _challengeId = (string)message["id"]!;
        _language = ((string?)message["language"] ?? "ar").Split('-')[0];
        _prompt = (string?)view["prompt"] ?? "";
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
        _removed.Clear();
        _clue = "";
        _layoutFor = -1;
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
        _breakId = (string?)message["id"];
        _breakSkippable = (bool?)message["skippable"] ?? false;
        var done = (int?)message["done"] ?? 0;
        var needed = (int?)message["needed"] ?? 0;
        var key = "break." + ((string?)message["unlock"] ?? "right-answers");
        _breakText = Word("breakTitle") + "  " + Word(key).Replace("{done}", done.ToString()).Replace("{needed}", needed.ToString())
            + (_breakSkippable ? "  " + Word("breakSkip") : "");
        Pause();
    }

    private void ShowLesson(JObject message)
    {
        _language = ((string?)message["language"] ?? "ar").Split('-')[0];
        _lessonId = (string?)message["id"];
        // The body is Markdown; the card shows plain text.
        var body = System.Text.RegularExpressions.Regex.Replace((string?)message["body"] ?? "", @"[*_#>]", "");
        _feedbackText = ((string?)message["title"] ?? "") + "\n" + body;
        _correct = true;
        _showingFeedback = true;
        _challengeId = null;
        _feedbackUntil = Time.realtimeSinceStartup + 90f;
        _layoutFor = -1;
        Pause();
    }

    private void ShowFeedback(JObject message)
    {
        _correct = (bool?)message["correct"] ?? false;
        var miss = (bool?)message["timedOut"] == true ? Word("timeUp") : Word("wrong");
        var text = _correct ? Word("right") : miss + " " + Word("answerIs") + " " + CorrectAnswer(message["correctAnswer"] as JObject);
        var explanation = (string?)message["explanation"];
        _feedbackText = string.IsNullOrEmpty(explanation) ? text : text + "\n" + explanation;
        // After a wrong answer: the memory tip, when the question has one (and a little more time to read it).
        var tip = _correct ? null : (string?)message["tip"];
        if (!string.IsNullOrEmpty(tip)) _feedbackText += "\n" + Word("tip") + " " + tip;
        _showingFeedback = true;
        _challengeId = null;
        _feedbackUntil = Time.realtimeSinceStartup + (_correct ? FeedbackSeconds : WrongFeedbackSeconds)
            + (string.IsNullOrEmpty(tip) ? 0f : TipExtraSeconds);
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
                return string.Join(_language == "ar" ? " ← " : " → ", Strings(answer["items"]).ToArray());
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
                : new JObject { ["kind"] = "pairs", ["right"] = new JArray(_picked.ToArray()) });
            return;
        }
        _selected = index;
        _waiting = true;
        var answer = _trueFalse
            ? new JObject { ["kind"] = "boolean", ["value"] = index == 0 }
            : new JObject { ["kind"] = "choice", ["index"] = index };
        _hub!.SendAnswer(_challengeId, answer);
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

    private void OnGUI()
    {
        GUI.depth = -1000;
        var scale = Screen.height / 1080f;
        EnsureStyles(scale);
        if (_breakId != null) DrawBreak();
        if (!Open)
        {
            if (Time.realtimeSinceStartup < _factUntil) DrawFact();
            return;
        }

        var width = Mathf.Min(Screen.width * 0.62f, 1150f * scale);
        var pad = 36f * scale;
        var lineHeight = _text!.lineHeight * 1.25f;
        var inner = width - 2 * pad;
        Layout(inner);

        var lines = _showingFeedback
            ? _feedbackLines.Count + 1
            : _promptLines.Count + 0.5f + _progressLines.Count + (_progressLines.Count > 0 ? 0.4f : 0f)
              + _choiceLines.Sum(c => c.Count) + _choiceLines.Count * 0.35f + 0.4f + _hintLines.Count + (_timeLimit > 0 ? 1f : 0f)
              + _clueLines.Count + (_clueLines.Count > 0 ? 0.4f : 0f);
        var height = lines * lineHeight + 2 * pad;
        var x = (Screen.width - width) / 2f;
        var y = (Screen.height - height) / 2f;
        GUI.DrawTexture(new Rect(x, y, width, height), _panel);

        var rtl = _language == "ar";
        _text.alignment = rtl ? TextAnchor.UpperRight : TextAnchor.UpperLeft;
        var cy = y + pad;

        if (_showingFeedback)
        {
            _text.normal.textColor = _lessonId != null ? Color.white
                : _correct ? new Color(0.45f, 0.9f, 0.6f) : new Color(1f, 0.72f, 0.35f);
            foreach (var line in _feedbackLines)
            {
                GUI.Label(new Rect(x + pad, cy, inner, lineHeight), line, _text);
                cy += lineHeight;
            }
            return;
        }

        _text.normal.textColor = Color.white;
        foreach (var line in _promptLines)
        {
            GUI.Label(new Rect(x + pad, cy, inner, lineHeight), line, _text);
            cy += lineHeight;
        }
        cy += lineHeight * 0.5f;

        // Ordering / matching: what was picked so far.
        _text.normal.textColor = new Color(0.62f, 0.88f, 0.71f);
        foreach (var line in _progressLines)
        {
            GUI.Label(new Rect(x + pad, cy, inner, lineHeight), line, _text);
            cy += lineHeight;
        }
        if (_progressLines.Count > 0) cy += lineHeight * 0.4f;

        for (var i = 0; i < _choiceLines.Count; i++)
        {
            var blockHeight = _choiceLines[i].Count * lineHeight;
            if (i == _selected)
            {
                GUI.DrawTexture(new Rect(x + pad * 0.5f, cy - lineHeight * 0.1f, width - pad, blockHeight + lineHeight * 0.2f), _highlight);
            }
            _text.normal.textColor = _removed.Contains(i) ? new Color(0.4f, 0.42f, 0.47f)
                : i == _selected ? Color.white : new Color(0.82f, 0.85f, 0.9f);
            foreach (var line in _choiceLines[i])
            {
                GUI.Label(new Rect(x + pad, cy, inner, lineHeight), line, _text);
                cy += lineHeight;
            }
            cy += lineHeight * 0.35f;
        }

        if (_clueLines.Count > 0)
        {
            _text.normal.textColor = new Color(1f, 0.84f, 0.4f);
            foreach (var line in _clueLines)
            {
                GUI.Label(new Rect(x + pad, cy, inner, lineHeight), line, _text);
                cy += lineHeight;
            }
            cy += lineHeight * 0.4f;
        }

        _text.normal.textColor = new Color(0.65f, 0.68f, 0.75f);
        cy += lineHeight * 0.4f;
        if (_timeLimit > 0 && !_waiting)
        {
            // Countdown: drawn every frame, outside the cached layout.
            var left = Mathf.Max(0, Mathf.CeilToInt(_timeLimit - (Time.realtimeSinceStartup - _openedAt)));
            _text.normal.textColor = new Color(1f, 0.71f, 0.33f);
            GUI.Label(new Rect(x + pad, cy, inner, lineHeight), left.ToString(), _text);
            _text.normal.textColor = new Color(0.65f, 0.68f, 0.75f);
            cy += lineHeight;
        }
        foreach (var line in _waiting ? new List<string> { "…" } : _hintLines)
        {
            GUI.Label(new Rect(x + pad, cy, inner, lineHeight), line, _text);
            cy += lineHeight;
        }
    }

    /// <summary>The study break: a banner at the top with what is left to do.</summary>
    private void DrawBreak()
    {
        var width = Mathf.Min(Screen.width * 0.7f, 1300f * Screen.height / 1080f);
        var pad = 16f * Screen.height / 1080f;
        var lines = ArabicText.Lines(_breakText, width - 2 * pad, Measure);
        var lineHeight = _text!.lineHeight * 1.2f;
        var x = (Screen.width - width) / 2f;
        var y = Screen.height * 0.04f;
        GUI.DrawTexture(new Rect(x, y, width, lines.Count * lineHeight + 2 * pad), _panel);
        _text.alignment = _language == "ar" ? TextAnchor.UpperRight : TextAnchor.UpperLeft;
        _text.normal.textColor = new Color(1f, 0.83f, 0.47f);
        foreach (var line in lines)
        {
            GUI.Label(new Rect(x + pad, y + pad, width - 2 * pad, lineHeight), line, _text);
            y += lineHeight;
        }
    }

    /// <summary>The loading-screen fact: a banner near the bottom; play is not paused.</summary>
    private void DrawFact()
    {
        var width = Mathf.Min(Screen.width * 0.7f, 1300f * Screen.height / 1080f);
        var pad = 20f * Screen.height / 1080f;
        var lines = ArabicText.Lines(_factText, width - 2 * pad, Measure);
        var lineHeight = _text!.lineHeight * 1.2f;
        var height = lines.Count * lineHeight + 2 * pad;
        var x = (Screen.width - width) / 2f;
        var y = Screen.height - height - Screen.height * 0.06f;
        GUI.DrawTexture(new Rect(x, y, width, height), _panel);
        _text.alignment = _language == "ar" ? TextAnchor.UpperRight : TextAnchor.UpperLeft;
        _text.normal.textColor = Color.white;
        foreach (var line in lines)
        {
            GUI.Label(new Rect(x + pad, y + pad, width - 2 * pad, lineHeight), line, _text);
            y += lineHeight;
        }
    }

    private void Layout(float inner)
    {
        var key = (int)inner * 31 + (_showingFeedback ? 1 : 0);
        if (key == _layoutFor) return;
        _layoutFor = key;
        _promptLines.Clear();
        _choiceLines.Clear();
        _feedbackLines.Clear();
        _progressLines.Clear();
        _hintLines.Clear();
        _clueLines.Clear();
        if (_showingFeedback)
        {
            _feedbackLines.AddRange(ArabicText.Lines(_feedbackText, inner, Measure));
            return;
        }
        _promptLines.AddRange(ArabicText.Lines(_prompt, inner, Measure));
        if (_slots != null)
        {
            // Matching: one line per left item, "?" on the one waiting for a partner.
            for (var i = 0; i < _slots.Count; i++)
            {
                var partner = i < _picked.Count ? _picked[i] : i == _picked.Count ? "?" : "";
                _progressLines.AddRange(ArabicText.Lines($"{_slots[i]}: {partner}", inner, Measure));
            }
        }
        else if (_picked.Count > 0)
        {
            var order = string.Join("   ", _picked.Select((item, i) => $"{i + 1}. {item}").ToArray());
            _progressLines.AddRange(ArabicText.Lines(order, inner, Measure));
        }
        if (_clue.Length > 0) _clueLines.AddRange(ArabicText.Lines(_clue, inner, Measure));
        _hintLines.AddRange(ArabicText.Lines(Word(_sequence ? "hintPick" : "hint"), inner, Measure));
        // Its own line: Latin key names inside an Arabic sentence come out jumbled.
        if (_hintsLeft > 0) _hintLines.AddRange(ArabicText.Lines(Word("hintKey").Replace("{n}", _hintsLeft.ToString()), inner, Measure));
        for (var i = 0; i < _choices.Count; i++)
        {
            // "1. choice" in reading order; the number is the key that answers it.
            _choiceLines.Add(ArabicText.Lines($"{i + 1}. {_choices[i]}", inner, Measure));
        }
    }

    private float Measure(string shaped) => _text!.CalcSize(new GUIContent(shaped)).x;

    private void EnsureStyles(float scale)
    {
        if (_panel == null || _contrastFor != HighContrast)
        {
            // High contrast: a solid black card and a bright yellow highlight.
            _contrastFor = HighContrast;
            _panel = Solid(_contrastFor ? Color.black : new Color(0.07f, 0.08f, 0.11f, 0.92f));
            _highlight = Solid(_contrastFor ? new Color(1f, 0.83f, 0f, 0.6f) : new Color(0.25f, 0.42f, 0.75f, 0.55f));
        }
        var size = Mathf.RoundToInt(30 * scale * TextScale);
        if (_text == null || _text.fontSize != size)
        {
            _text = new GUIStyle(GUI.skin.label) { fontSize = size, wordWrap = false, richText = false, clipping = TextClipping.Overflow };
            _layoutFor = -1;
        }
    }

    private static Texture2D Solid(Color color)
    {
        var texture = new Texture2D(1, 1);
        texture.SetPixel(0, 0, color);
        texture.Apply();
        return texture;
    }

    // ── Words ──────────────────────────────────────────────────────────────────

    private static readonly Dictionary<string, (string Ar, string En)> Words = new()
    {
        ["true"] = ("صح", "True"),
        ["false"] = ("خطأ", "False"),
        ["right"] = ("أحسنت! إجابة صحيحة.", "Well done! That's right."),
        ["wrong"] = ("ليست هذه.", "Not quite."),
        ["answerIs"] = ("الإجابة:", "The answer:"),
        ["tip"] = ("فكرة تساعدك على التذكّر:", "Memory tip:"),
        ["hint"] = ("اختر بالأسهم أو بالأرقام 1-4، ثم اقفز للإجابة. الضرب: لاحقًا.", "Choose with Up/Down or 1-4, then Jump to answer. Attack: later."),
        ["waiting"] = ("…", "…"),
        ["hintKey"] = ("تلميحات متبقية {n}، اطلبها بالاندفاع أو H", "Hints left: {n}. Dash or H for a hint."),
        ["breakTitle"] = ("استراحة دراسة:", "Study break:"),
        ["timeUp"] = ("انتهى الوقت.", "Time's up."),
        ["break.right-answers"] = ("أجب {done}/{needed} إجابات صحيحة لتعود للعب.", "get {done}/{needed} right answers to play again."),
        ["break.questions"] = ("أجب {done}/{needed} أسئلة لتعود للعب.", "answer {done}/{needed} questions to play again."),
        ["break.minutes"] = ("ادرس {done}/{needed} دقائق ثم تعود للعب.", "study {done}/{needed} minutes, then play again."),
        ["breakSkip"] = ("(الضرب: إنهاء)", "(Attack: end it)"),
        ["hintPick"] = ("اختر العناصر بالترتيب: بالأسهم ثم القفز، أو بالأرقام. الضرب: تراجع.", "Pick the items in order: Up/Down then Jump, or 1-6. Attack: undo."),
    };

    private string Word(string key) =>
        Words.TryGetValue(key, out var w) ? (_language == "ar" ? w.Ar : w.En) : key;
}
