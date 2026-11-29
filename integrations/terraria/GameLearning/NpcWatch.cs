#nullable enable
using Newtonsoft.Json.Linq;
using Terraria;
using Terraria.ModLoader;

namespace GameLearning;

/// <summary>Talking to a town NPC sometimes brings a fact from the player's notes (the app decides).</summary>
public sealed class NpcWatch : GlobalNPC
{
    public override void GetChat(NPC npc, ref string chat)
    {
        if (!npc.townNPC || Main.dedServ) return;
        HubSystem.Hub?.SendEvent("npc.talked", new JObject { ["npc"] = npc.TypeName });
    }
}
