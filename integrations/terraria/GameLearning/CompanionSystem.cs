#nullable enable
using GameLearning.Core;
using Microsoft.Xna.Framework;
using Microsoft.Xna.Framework.Graphics;
using ReLogic.Content;
using Terraria;
using Terraria.ModLoader;

namespace GameLearning;

/// <summary>
/// The companion in Terraria's world: it floats behind and above the player, looks the way the
/// player looks, thinks while a question is open, cheers or comforts after the answer, and stays
/// at the spot where the player died while the respawn question is answered. Drawn after the
/// tiles (in the world, with a little of the light around it). Pictures: Companion/*.png.
/// </summary>
public sealed class CompanionSystem : ModSystem
{
    internal static readonly CompanionBrain Brain = new();
    private static Asset<Texture2D>[]? _moods;

    public override void Load()
    {
        if (Main.dedServ) return;
        var names = System.Enum.GetNames(typeof(CompanionMood));
        _moods = new Asset<Texture2D>[names.Length];
        for (var i = 0; i < names.Length; i++) _moods[i] = ModContent.Request<Texture2D>($"GameLearning/Companion/{names[i]}");
    }

    public override void Unload() => _moods = null;

    public override void OnWorldUnload() => Brain.QuestionGone();

    public override void PostUpdatePlayers()
    {
        if (Main.dedServ || Main.gameMenu) return;
        var player = Main.LocalPlayer;
        if (player == null || !player.active) return;
        Brain.Follow(player.Center.X, player.Center.Y, player.direction);
    }

    public override void PostDrawTiles()
    {
        var hub = HubSystem.Hub;
        if (_moods == null || Main.gameMenu || hub == null || !CompanionBrain.Shown(hub.IsConnected, hub.Settings, hub.Language)) return;
        var now = QuestionCardSystem.Now;
        var texture = _moods[(int)Brain.Mood(now)];
        if (!texture.IsLoaded) return;

        var reduceMotion = (bool?)hub.Settings?["reduceMotion"] ?? false;
        var world = new Vector2(Brain.X, Brain.Y + CompanionBrain.Bob(now, reduceMotion));
        // A soft glow of its own: mostly its colours, a little of the light where it floats.
        var light = Lighting.GetColor((int)(world.X / 16), (int)(world.Y / 16));
        var color = Color.Lerp(light, Color.White, 0.65f);
        var value = texture.Value;

        var sb = Main.spriteBatch;
        sb.Begin(SpriteSortMode.Deferred, BlendState.AlphaBlend, SamplerState.PointClamp, DepthStencilState.None,
            RasterizerState.CullCounterClockwise, null, Main.GameViewMatrix.TransformationMatrix);
        sb.Draw(value, world - Main.screenPosition, null, color, 0f, value.Size() / 2, 1f,
            Brain.Facing < 0 ? SpriteEffects.FlipHorizontally : SpriteEffects.None, 0f);
        sb.End();
    }
}
