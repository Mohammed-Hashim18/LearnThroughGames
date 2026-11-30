#nullable enable
using System.Collections.Generic;

namespace GameLearning.Core;

/// <summary>Which of Terraria's zones the player is in (Player.ZoneX flags), read once per check.</summary>
public readonly record struct Zones(
    bool Temple = false,
    bool Dungeon = false,
    bool Underworld = false,
    bool Meteor = false,
    bool Corruption = false,
    bool Crimson = false,
    bool Hallow = false,
    bool Glowshroom = false,
    bool Jungle = false,
    bool Snow = false,
    bool Desert = false,
    bool Beach = false,
    bool Space = false,
    bool Caverns = false,
    bool Underground = false);

/// <summary>
/// One biome name for the zones the player is in. Zones overlap (a snowy cave is both Snow and
/// Caverns), so the most special one wins: the one that feels like "a new place".
/// </summary>
public static class Biomes
{
    public static string Of(Zones z) =>
        z.Temple ? "temple"
        : z.Dungeon ? "dungeon"
        : z.Underworld ? "underworld"
        : z.Meteor ? "meteor"
        : z.Corruption ? "corruption"
        : z.Crimson ? "crimson"
        : z.Hallow ? "hallow"
        : z.Glowshroom ? "mushroom"
        : z.Jungle ? "jungle"
        : z.Snow ? "snow"
        : z.Desert ? "desert"
        : z.Beach ? "ocean"
        : z.Space ? "space"
        : z.Caverns ? "caverns"
        : z.Underground ? "underground"
        : "forest";
}

/// <summary>A biome the player settled in: the name, and whether it is the first visit this session.</summary>
public readonly record struct BiomeEntered(string Biome, bool First);

/// <summary>
/// Turns the biome under the player into "area.entered" moments. A biome counts only after the
/// player stayed in it for a few seconds, so running along a border does not flood the hub. The
/// biome the player spawns in is not a moment.
/// </summary>
public sealed class BiomeTracker
{
    private readonly double _stableSeconds;
    private readonly HashSet<string> _visited = new();
    private string? _reported;
    private string? _candidate;
    private double _since;

    public BiomeTracker(double stableSeconds = 3) => _stableSeconds = stableSeconds;

    /// <summary>A new world or a new character: start again.</summary>
    public void Reset()
    {
        _visited.Clear();
        _reported = null;
        _candidate = null;
    }

    public BiomeEntered? Update(string biome, double now)
    {
        if (biome != _candidate)
        {
            _candidate = biome;
            _since = now;
            return null;
        }
        if (biome == _reported || now - _since < _stableSeconds) return null;
        var first = _visited.Add(biome);
        var isSpawn = _reported == null;
        _reported = biome;
        return isSpawn ? null : new BiomeEntered(biome, first);
    }
}

/// <summary>
/// One "boss.started" per fight and one "boss.ended" when it is over, from the boss types alive
/// right now (checked a few times a second, so it works on a multiplayer client too, where spawn
/// hooks do not run). A boss in many parts (Eater of Worlds segments) counts once, and a boss that
/// leaves without dying (the player died, day came) ends its fight too.
/// </summary>
public sealed class BossTracker
{
    private readonly HashSet<int> _active = new();

    public bool InFight => _active.Count > 0;

    /// <summary>Returns the types whose fight started and the ones whose fight ended since the last call.</summary>
    public (List<int> Started, List<int> Ended) Update(IEnumerable<int> aliveBossTypes)
    {
        var alive = new HashSet<int>(aliveBossTypes);
        var started = new List<int>();
        var ended = new List<int>();
        foreach (var type in alive)
        {
            if (_active.Add(type)) started.Add(type);
        }
        foreach (var type in new List<int>(_active))
        {
            if (alive.Contains(type)) continue;
            _active.Remove(type);
            ended.Add(type);
        }
        started.Sort();
        ended.Sort();
        return (started, ended);
    }

    public void Reset() => _active.Clear();
}

/// <summary>Sleeping in a bed is Terraria's bench: one "player.rested" per sleep, after a moment.</summary>
public sealed class SleepTracker
{
    private readonly double _afterSeconds;
    private double? _since;
    private bool _sent;

    public SleepTracker(double afterSeconds = 2) => _afterSeconds = afterSeconds;

    public bool Update(bool sleeping, double now)
    {
        if (!sleeping)
        {
            _since = null;
            _sent = false;
            return false;
        }
        _since ??= now;
        if (_sent || now - _since < _afterSeconds) return false;
        _sent = true;
        return true;
    }
}
