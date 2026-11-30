#nullable enable
using System.Collections.Generic;
using System.Diagnostics;
using GameLearning.Core;
using Newtonsoft.Json.Linq;
using Terraria;
using Terraria.ID;
using Terraria.ModLoader;

namespace GameLearning;

/// <summary>
/// Owns the hub connection. Once per frame (on the game thread) it applies the rewards the hub
/// sent, prints chat lines, and twice a second checks which bosses are alive.
/// </summary>
public sealed class HubSystem : ModSystem
{
    internal static HubConnection? Hub { get; private set; }
    internal static readonly BossTracker Bosses = new();
    private static readonly HeldEffects Held = new();

    public override void Load()
    {
        if (Main.dedServ) return;
        Hub = new HubConnection(message => Mod.Logger.Info(message), Mod.Version.ToString());
        Hub.Start();
        // Every tick, also at the main menu (where the settings page is usually opened).
        Main.OnTickForThirdPartySoftwareOnly += SyncSettings;
    }

    public override void Unload()
    {
        Main.OnTickForThirdPartySoftwareOnly -= SyncSettings;
        Hub = null;
    }

    private static int _settingsSeen;

    /// <summary>New settings from the app fill the settings page (Mod Configuration).</summary>
    private static void SyncSettings()
    {
        var hub = Hub;
        if (hub?.Settings is not { } app || hub.SettingsVersion == _settingsSeen) return;
        _settingsSeen = hub.SettingsVersion;
        ModContent.GetInstance<LearningConfig>()?.FromApp(app);
    }

    public override void OnWorldLoad() => Bosses.Reset();

    public override void OnWorldUnload()
    {
        var hub = Hub;
        if (hub == null) return;
        hub.SetPlaying(false);
        Bosses.Reset();
        foreach (var effect in Held.Clear())
        {
            hub.SendEffectResult(effect.Id, "failed", "The player left the world before it could be applied.");
        }
    }

    /// <summary>Wall clock for the lag check (game time stops while the game hangs).</summary>
    private static readonly Stopwatch Clock = Stopwatch.StartNew();
    private static long _lastUpdateMs = -1;
    private static string _lastFromApp = "nothing yet";
    private static long _lastFromAppMs;

    /// <summary>
    /// Lag check: when the game stood still for 0.4 s or more between two updates, the log says so,
    /// with what last came from the app and how long ago, to tell our work from the game's own
    /// (autosave, world loading).
    /// </summary>
    private void CheckLag()
    {
        var now = Clock.ElapsedMilliseconds;
        var gap = now - _lastUpdateMs;
        if (_lastUpdateMs >= 0 && gap >= 400 && !Main.gameMenu && !Main.gamePaused)
        {
            Mod.Logger.Info($"lag: the game stood still for {gap} ms; last from the app: {_lastFromApp}, "
                + $"{now - _lastFromAppMs} ms before; window in front: {Main.hasFocus}");
        }
        _lastUpdateMs = now;
    }

    public override void PostUpdateEverything()
    {
        var hub = Hub;
        if (hub == null || Main.dedServ) return;
        CheckLag();

        while (hub.TryDequeueScreen(out var message))
        {
            _lastFromApp = (string?)message["type"] ?? "?";
            _lastFromAppMs = Clock.ElapsedMilliseconds;
            FreeNurseVisit(hub, message);
            CompanionSystem.Brain.OnMessage(message, QuestionCardSystem.Now);
            // A pack Terraria's font cannot draw (Arabic): the card and its text are on the app's
            // screen; these messages came only for the companion and the Nurse.
            if (!QuestionCard.Draws(hub.Language)) continue;
            if (OnCard(hub, message)) continue;
            if (ChatLines.For(message) is { } line) Main.NewText(line.Text, line.R, line.G, line.B);
        }

        var arrived = new List<PendingEffect>();
        while (hub.TryDequeueEffect(out var effect)) arrived.Add(effect);
        if (arrived.Count > 0)
        {
            _lastFromApp = "effect " + arrived[^1].Name;
            _lastFromAppMs = Clock.ElapsedMilliseconds;
        }
        var player = Main.LocalPlayer;
        if (Main.gameMenu || player == null || !player.active)
        {
            foreach (var effect in arrived) hub.SendEffectResult(effect.Id, "rejected", "Not in a world right now.");
        }
        else
        {
            var (apply, giveUp) = Held.Step(arrived, alive: !player.dead, now: Main.GameUpdateCount / 60.0);
            foreach (var effect in apply) Apply(hub, player, effect);
            foreach (var effect in giveUp)
            {
                hub.SendEffectResult(effect.Id, "failed", "The player did not respawn in time.");
            }
        }

        if (!Main.gameMenu && Main.GameUpdateCount % 30 == 0) CheckBosses(hub);
    }

    /// <summary>Why each recent question was asked (challenge id → reason), for the Nurse rule.</summary>
    private static readonly Dictionary<string, string> Reasons = new();

    /// <summary>A right answer after a death: the next visit to the Nurse is free (up to 3 saved).</summary>
    private static void FreeNurseVisit(HubConnection hub, JObject message)
    {
        var type = (string?)message["type"];
        if (type == "challenge" && (string?)message["id"] is { } id)
        {
            if (Reasons.Count > 20) Reasons.Clear();
            Reasons[id] = (string?)message["reason"] ?? "";
            return;
        }
        if (type != "feedback" || Main.gameMenu || (string?)message["challengeId"] is not { } answered) return;
        Reasons.Remove(answered, out var reason);
        var powers = (bool?)hub.Settings?["companionPowers"] ?? true;
        if (!NurseCredit.Earns(reason, (bool?)message["correct"] ?? false, powers)) return;
        var nurse = Main.LocalPlayer.GetModPlayer<LearnerPlayer>().Nurse;
        if (nurse.Add(1) > 0)
        {
            Main.NewText($"[Game Learning] Your next visit to the Nurse is free ({nurse.Visits} saved).", 120, 230, 120);
        }
    }

    /// <summary>
    /// Questions and their answers go to the card drawn in the game (QuestionCardSystem). True
    /// when the card took the message (no chat line then).
    /// </summary>
    private static bool OnCard(HubConnection hub, JObject message)
    {
        var card = QuestionCardSystem.Card;
        var now = QuestionCardSystem.Now;
        switch ((string?)message["type"])
        {
            case "challenge":
                if (Main.gameMenu) return false;
                if (card.Show(message, now)) return true;
                // The hub sent it to this card, so no other screen shows it: put it away for later.
                if ((string?)message["id"] is { } id) hub.Send(new JObject { ["type"] = "dismiss", ["challengeId"] = id });
                CompanionSystem.Brain.QuestionGone();
                Main.NewText("[Game Learning] A question could not be shown here (its text needs the app's overlay).", 200, 200, 255);
                return true;
            case "lesson":
                // Shown on the card; text the font cannot draw is skipped so the question still comes.
                if (!card.ShowLesson(message)) hub.Send(card.LessonDone());
                return true;
            case "feedback":
                if (!card.Visible || (string?)message["challengeId"] != card.Id) return false;
                var seconds = (double?)hub.Settings?["feedbackSeconds"] ?? 8;
                card.Feedback(message, now, seconds);
                return true;
            default:
                return false;
        }
    }

    private static void CheckBosses(HubConnection hub)
    {
        var alive = new List<int>();
        var names = new Dictionary<int, string>();
        foreach (var npc in Main.npc)
        {
            if (!npc.active || !npc.boss) continue;
            alive.Add(npc.type);
            names[npc.type] = npc.TypeName;
        }
        var (started, ended) = Bosses.Update(alive);
        foreach (var type in started)
        {
            hub.SendEvent("boss.started", new JObject { ["enemy"] = names[type], ["type"] = type });
        }
        foreach (var type in ended)
        {
            hub.SendEvent("boss.ended", new JObject { ["type"] = type });
        }
    }

    private static void Apply(HubConnection hub, Player player, PendingEffect effect)
    {
        var (action, refusal) = Rewards.Plan(effect.Name, effect.Params);
        switch (action)
        {
            case null:
                hub.SendEffectResult(effect.Id, "rejected", refusal);
                return;
            case GiveCoins coins:
            {
                var source = player.GetSource_GiftOrReward();
                if (coins.Platinum > 0) player.QuickSpawnItem(source, ItemID.PlatinumCoin, coins.Platinum);
                if (coins.Gold > 0) player.QuickSpawnItem(source, ItemID.GoldCoin, coins.Gold);
                if (coins.Silver > 0) player.QuickSpawnItem(source, ItemID.SilverCoin, coins.Silver);
                break;
            }
            case Heal heal:
                player.Heal(heal.Life);
                break;
            case Buff buff:
                player.AddBuff(buff.Name == "Ironskin" ? BuffID.Ironskin : BuffID.Regeneration, buff.Seconds * 60);
                break;
            case ShowMessage show:
                if (ChatLines.Drawable(show.Text)) Main.NewText(show.Text, 255, 215, 90);
                break;
        }
        hub.SendEffectResult(effect.Id, "applied", null);
    }
}
