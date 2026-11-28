using System;
using System.Collections.Generic;
using Newtonsoft.Json.Linq;

namespace GameLearning.HollowKnight;

/// <summary>
/// The answer the mod gives the hub for an effect (<c>effect.result</c>): applied, rejected (we chose
/// not to, e.g. during a cutscene, so the room can fall back) or failed (an error).
/// </summary>
internal readonly struct EffectOutcome
{
    private EffectOutcome(string status, string? message)
    {
        Status = status;
        Message = message;
    }

    public string Status { get; }
    public string? Message { get; }
    public bool IsApplied => Status == "applied";

    public static EffectOutcome Applied(string? message = null) => new("applied", message);
    public static EffectOutcome Rejected(string message) => new("rejected", message);
    public static EffectOutcome Failed(string message) => new("failed", message);

    public override string ToString() => Message == null ? Status : $"{Status}: {Message}";
}

/// <summary>
/// Study race effects (docs/STUDY-RACE.md): their names, how their params are read and clamped,
/// and when the game may not take them. No Unity here, so all of it is unit-tested; the game side
/// is <see cref="Sabotage"/> and <see cref="RaceBar"/>.
/// </summary>
internal static class RaceEffects
{
    public const string Darkness = "hollow-knight:darkness";
    public const string SoulDrain = "hollow-knight:soul.drain";
    public const string Slow = "hollow-knight:slow";
    public const string RaceStatus = "hollow-knight:race.status";
    public const string MessageShow = "message.show";

    /// <summary>Fair play: a sabotage never lasts longer than this, also when it is extended.</summary>
    public const float MaxSeconds = 15f;
    public const float MinSeconds = 1f;
    public const int MinSoul = 1;
    public const int MaxSoul = 99;
    public const float MinFactor = 0.5f;
    public const float MaxFactor = 1f;
    /// <summary>Heavy feet without a factor: the room's default card (docs/STUDY-RACE.md).</summary>
    public const float DefaultFactor = 0.7f;
    public const int MaxNameLength = 20;
    public const int MaxRacePlayers = 8;
    public const int MaxMessageLength = 200;

    /// <summary>The effects that annoy the player: they wait for the hero to be controllable.</summary>
    public static bool IsSabotage(string name) => name is Darkness or SoulDrain or Slow;

    /// <summary>A JSON number (null when missing, not a number, NaN or infinite).</summary>
    public static double? Number(JToken? token)
    {
        if (token == null || (token.Type != JTokenType.Integer && token.Type != JTokenType.Float)) return null;
        var value = token.Value<double>();
        return double.IsNaN(value) || double.IsInfinity(value) ? null : value;
    }

    public static float ClampSeconds(double seconds) => (float)Math.Min(MaxSeconds, Math.Max(MinSeconds, seconds));

    /// <summary><c>{ seconds }</c> (1–15). Null when fine, otherwise why not.</summary>
    public static string? ReadDarkness(JObject parameters, out float seconds)
    {
        seconds = 0;
        var raw = Number(parameters["seconds"]);
        if (raw == null) return "seconds must be a number.";
        if (raw <= 0) return "seconds must be positive.";
        seconds = ClampSeconds(raw.Value);
        return null;
    }

    /// <summary><c>{ amount }</c> (1–99 soul).</summary>
    public static string? ReadSoulDrain(JObject parameters, out int amount)
    {
        amount = 0;
        var raw = Number(parameters["amount"]);
        if (raw == null) return "amount must be a number.";
        if (raw <= 0) return "amount must be positive.";
        amount = (int)Math.Min(MaxSoul, Math.Max(MinSoul, Math.Round(raw.Value)));
        return null;
    }

    /// <summary><c>{ seconds, factor }</c>: seconds 1–15, factor 0.5–1 (run speed is multiplied by it; default 0.7).</summary>
    public static string? ReadSlow(JObject parameters, out float seconds, out float factor)
    {
        factor = 0;
        var problem = ReadDarkness(parameters, out seconds);
        if (problem != null) return problem;
        var token = parameters["factor"];
        if (token == null || token.Type == JTokenType.Null)
        {
            factor = DefaultFactor;
            return null;
        }
        var raw = Number(token);
        if (raw == null) return "factor must be a number.";
        if (raw <= 0) return "factor must be positive.";
        factor = (float)Math.Min(MaxFactor, Math.Max(MinFactor, raw.Value));
        return null;
    }

    /// <summary>Soul really taken: never more than the Knight has (soul never goes below 0).</summary>
    public static int SoulToTake(int soulNow, int amount) => Math.Max(0, Math.Min(soulNow, amount));

    /// <summary><c>{ text, language? }</c> for the banner ("Sara sent Darkness!").</summary>
    public static string? ReadMessage(JObject parameters, out string text, out bool arabic)
    {
        text = ((parameters["text"] as JValue)?.Value as string ?? "").Trim();
        var language = (parameters["language"] as JValue)?.Value as string ?? "";
        arabic = language.Split('-')[0] == "ar" || ArabicText.HasArabic(text);
        if (text.Length == 0) return "text is empty.";
        if (text.Length > MaxMessageLength) text = text.Substring(0, MaxMessageLength - 1) + "…";
        return null;
    }

    /// <summary>
    /// <c>{ players: [{ name, right, you? }], goal, visible? }</c>. An empty list or <c>visible: false</c>
    /// hides the bar (<paramref name="status"/> is then null).
    /// </summary>
    public static string? ReadRaceStatus(JObject parameters, out RaceStanding? status)
    {
        status = null;
        if (parameters["players"] is not JArray players) return "players must be a list.";
        var goal = Number(parameters["goal"]);
        if (goal == null || goal < 1) return "goal must be a number of at least 1.";
        if ((parameters["visible"] as JValue)?.Value is false || players.Count == 0) return null;

        var rows = new List<RacePlayer>();
        foreach (var item in players)
        {
            if (rows.Count == MaxRacePlayers) break;
            if (item is not JObject player) return "each player must be an object.";
            var name = ((player["name"] as JValue)?.Value as string ?? "").Trim();
            if (name.Length == 0) name = "?";
            if (name.Length > MaxNameLength) name = name.Substring(0, MaxNameLength);
            var right = Number(player["right"]);
            if (right == null) return "each player needs a number 'right'.";
            rows.Add(new RacePlayer(name, (int)Math.Max(0, Math.Min(9999, Math.Round(right.Value))), (player["you"] as JValue)?.Value is true));
        }
        status = new RaceStanding(rows, (int)Math.Min(999, Math.Round(goal.Value)));
        return null;
    }
}

internal readonly struct RacePlayer
{
    public RacePlayer(string name, int right, bool you)
    {
        Name = name;
        Right = right;
        You = you;
    }

    public string Name { get; }
    public int Right { get; }
    public bool You { get; }
}

/// <summary>What the race bar shows: the players, leader first (the hub's order breaks ties).</summary>
internal sealed class RaceStanding
{
    public RaceStanding(List<RacePlayer> players, int goal)
    {
        Goal = Math.Max(1, goal);
        // A stable sort: OrderBy keeps the hub's order between equal scores.
        Players = new List<RacePlayer>(System.Linq.Enumerable.OrderByDescending(players, p => p.Right));
    }

    public List<RacePlayer> Players { get; }
    public int Goal { get; }

    /// <summary>How full a player's bar is, 0–1.</summary>
    public float Share(RacePlayer player) => Math.Min(1f, Math.Max(0f, player.Right / (float)Goal));
}

/// <summary>
/// A sabotage's clock in game seconds: it only runs while the game runs (the pause menu and our
/// question card stop it). A second hit while one runs extends it instead of stacking, never past
/// <see cref="RaceEffects.MaxSeconds"/> left.
/// </summary>
internal sealed class TimedEffect
{
    public float Remaining { get; private set; }
    /// <summary>Seconds since it started (not reset by an extension, so a fade-in does not restart).</summary>
    public float Elapsed { get; private set; }
    public bool Active => Remaining > 0f;

    /// <returns>True when it extended one that was already running.</returns>
    public bool Start(float seconds)
    {
        seconds = RaceEffects.ClampSeconds(seconds);
        if (Active)
        {
            Remaining = Math.Min(RaceEffects.MaxSeconds, Remaining + seconds);
            return true;
        }
        Remaining = seconds;
        Elapsed = 0f;
        return false;
    }

    /// <returns>True on the tick it ran out.</returns>
    public bool Tick(float deltaSeconds)
    {
        if (!Active || deltaSeconds <= 0f || float.IsNaN(deltaSeconds)) return false;
        Elapsed += deltaSeconds;
        Remaining -= deltaSeconds;
        if (Remaining > 0f) return false;
        Remaining = 0f;
        return true;
    }

    public void Clear()
    {
        Remaining = 0f;
        Elapsed = 0f;
    }

    /// <summary>0–1: fades in at the start and out at the end.</summary>
    public float Fade(float fadeInSeconds, float fadeOutSeconds)
    {
        if (!Active) return 0f;
        var fadeIn = fadeInSeconds <= 0f ? 1f : Math.Min(1f, Elapsed / fadeInSeconds);
        var fadeOut = fadeOutSeconds <= 0f ? 1f : Math.Min(1f, Remaining / fadeOutSeconds);
        return fadeIn * fadeOut;
    }
}

/// <summary>Heavy feet: run speed times a factor while the clock runs; nothing is changed in the game, so nothing needs restoring.</summary>
internal sealed class SlowState
{
    public TimedEffect Clock { get; } = new();
    public float Factor { get; private set; } = 1f;
    public bool Active => Clock.Active;

    /// <returns>True when it extended one that was already running (the stronger factor is kept).</returns>
    public bool Start(float seconds, float factor)
    {
        factor = Math.Min(RaceEffects.MaxFactor, Math.Max(RaceEffects.MinFactor, factor));
        var extended = Clock.Start(seconds);
        Factor = extended ? Math.Min(Factor, factor) : factor;
        return extended;
    }

    public void Tick(float deltaSeconds)
    {
        if (Clock.Tick(deltaSeconds)) Factor = 1f;
    }

    public void Clear()
    {
        Clock.Clear();
        Factor = 1f;
    }

    /// <summary>The run input (-1..1) the game's Move() gets: scaled while slowed, untouched otherwise.</summary>
    public float Scale(float moveDirection) => Active ? moveDirection * Factor : moveDirection;
}

/// <summary>The darkness vignette's shape: clear around the Knight, dark further out, never black.</summary>
internal static class DarknessShape
{
    /// <summary>The darkest it gets (the HUD and the room's shapes still show a little).</summary>
    public const float MaxAlpha = 0.9f;
    /// <summary>Clear up to this share of the screen height around the Knight…</summary>
    public const float ClearRadius = 0.16f;
    /// <summary>…and fully dark from this share on.</summary>
    public const float DarkRadius = 0.48f;

    /// <summary>The square to draw the texture in: centred on the Knight, big enough to cover the screen wherever he stands.</summary>
    public static (float X, float Y, float Size) Rect(float knightX, float knightY, float screenW, float screenH)
    {
        var reach = (float)Math.Sqrt(screenW * screenW + screenH * screenH);
        return (knightX - reach, knightY - reach, 2f * reach);
    }

    /// <summary>The clear and dark radii as shares of the texture's radius (which is the screen's diagonal).</summary>
    public static (float Inner, float Outer) Radii(float screenW, float screenH)
    {
        var reach = (float)Math.Sqrt(screenW * screenW + screenH * screenH);
        if (reach <= 0f) return (0.1f, 0.3f);
        return (ClearRadius * screenH / reach, DarkRadius * screenH / reach);
    }

    /// <summary>Opacity at <paramref name="r"/> (0 = the Knight, 1 = the texture's edge).</summary>
    public static float Alpha(float r, float inner, float outer)
    {
        if (r <= inner) return 0f;
        if (r >= outer) return MaxAlpha;
        var t = (r - inner) / (outer - inner);
        return MaxAlpha * t * t * (3f - 2f * t); // smoothstep
    }
}

/// <summary>What the game looks like right now, for <see cref="SabotageGate"/>.</summary>
internal struct PlaySnapshot
{
    public bool HeroPresent;
    public bool GameplayScene;
    /// <summary>GameManager.gameState is PLAYING (not a menu, cutscene, loading or level change).</summary>
    public bool StatePlaying;
    public bool Paused;
    public bool Transitioning;
    public bool Dead;
    public bool AcceptingInput;
    public bool ControlRelinquished;
    public string? MapZone;
}

/// <summary>When a sabotage is refused (and the room falls back to a message).</summary>
internal static class SabotageGate
{
    /// <summary>Dreams: the Dream Nail's worlds, the White Palace and Godhome.</summary>
    public static bool IsDream(string? mapZone) => mapZone is "DREAM_WORLD" or "WHITE_PALACE" or "GODS_GLORY";

    /// <returns>Null when a sabotage may be applied, otherwise why not.</returns>
    public static string? Check(PlaySnapshot s)
    {
        if (!s.HeroPresent) return "The Knight is not in the world right now.";
        if (!s.GameplayScene) return "Not in play (title screen or a menu).";
        if (s.Paused) return "The game is paused.";
        if (!s.StatePlaying) return "A menu, cutscene or loading screen is open.";
        if (s.Transitioning) return "The Knight is between rooms.";
        if (IsDream(s.MapZone)) return "The Knight is in a dream.";
        if (s.Dead) return "The Knight is dead.";
        if (!s.AcceptingInput || s.ControlRelinquished) return "The Knight cannot move right now (a bench, a cutscene or a menu).";
        return null;
    }
}
