#nullable enable
using Terraria.ModLoader;

namespace GameLearning;

/// <summary>
/// Game Learning for Terraria: reports moments (death, boss, bed, new biome, talking to a town
/// NPC) to the Game Learning app and applies the rewards it sends. The logic that does not need
/// the game lives in Core/ (tested in integrations/terraria/tests); the files next to this one
/// are the thin layer that reads and changes the game.
/// </summary>
public sealed class GameLearningMod : Mod
{
}
