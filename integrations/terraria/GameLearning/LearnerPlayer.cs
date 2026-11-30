#nullable enable
using GameLearning.Core;
using Newtonsoft.Json.Linq;
using Terraria;
using Terraria.DataStructures;
using Terraria.ModLoader;
using Terraria.ModLoader.IO;

namespace GameLearning;

/// <summary>The local player's moments: entering a world, dying, sleeping in a bed, a new biome.</summary>
public sealed class LearnerPlayer : ModPlayer
{
    private readonly BiomeTracker _biomes = new();
    private readonly SleepTracker _sleep = new();

    private bool IsLocal => Player.whoAmI == Main.myPlayer && !Main.dedServ;

    /// <summary>Free Nurse visits earned with right answers (the terraria:nurse reward).</summary>
    internal NurseCredit Nurse { get; private set; } = new();

    public override void SaveData(TagCompound tag) => tag["freeNurseVisits"] = Nurse.Visits;

    public override void LoadData(TagCompound tag) => Nurse = new NurseCredit(tag.GetInt("freeNurseVisits"));

    /// <summary>A free visit makes the Nurse's price 0 (she still heals and cures as usual).</summary>
    public override void ModifyNursePrice(NPC nurse, int health, bool removeDebuffs, ref int price)
    {
        if (IsLocal && Nurse.Visits > 0) price = 0;
    }

    public override void PostNurseHeal(NPC nurse, int health, bool removeDebuffs, int price)
    {
        if (!IsLocal || price != 0 || !Nurse.Use()) return;
        var left = Nurse.Visits;
        Main.NewText(left > 0
            ? $"[Game Learning] Free visit from your answers ({left} left)."
            : "[Game Learning] Free visit from your answers.", 120, 230, 120);
    }

    public override void OnEnterWorld()
    {
        if (!IsLocal) return;
        _biomes.Reset();
        HubSystem.Hub?.SetPlaying(true);
    }

    public override void Kill(double damage, int hitDirection, bool pvp, PlayerDeathReason damageSource)
    {
        if (!IsLocal) return;
        // The respawn timer is a natural pause: the question comes while the player waits.
        HubSystem.Hub?.SendEvent("player.died", new JObject { ["boss"] = HubSystem.Bosses.InFight, ["pvp"] = pvp });
    }

    public override void PostUpdate()
    {
        var hub = HubSystem.Hub;
        if (hub == null || !IsLocal || Main.gameMenu || Main.GameUpdateCount % 30 != 0) return;
        var now = Main.GameUpdateCount / 60.0;
        if (!Player.dead && _biomes.Update(Biomes.Of(ZonesOf(Player)), now) is { } entered)
        {
            hub.SendEvent("area.entered", new JObject { ["area"] = entered.Biome, ["first"] = entered.First });
        }
        if (_sleep.Update(Player.sleeping.isSleeping, now)) hub.SendEvent("player.rested");
    }

    private static Zones ZonesOf(Player p) => new(
        Temple: p.ZoneLihzhardTemple,
        Dungeon: p.ZoneDungeon,
        Underworld: p.ZoneUnderworldHeight,
        Meteor: p.ZoneMeteor,
        Corruption: p.ZoneCorrupt,
        Crimson: p.ZoneCrimson,
        Hallow: p.ZoneHallow,
        Glowshroom: p.ZoneGlowshroom,
        Jungle: p.ZoneJungle,
        Snow: p.ZoneSnow,
        Desert: p.ZoneDesert,
        Beach: p.ZoneBeach,
        Space: p.ZoneSkyHeight,
        Caverns: p.ZoneRockLayerHeight,
        Underground: p.ZoneDirtLayerHeight);
}
