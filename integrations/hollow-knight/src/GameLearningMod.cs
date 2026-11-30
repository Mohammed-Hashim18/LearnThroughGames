using Modding;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace GameLearning.HollowKnight;

/// <summary>
/// Reports Hollow Knight events to the Game Learning hub and applies the rewards it sends back.
/// All game-specific code lives here; the hub only sees standard protocol names.
/// </summary>
public sealed class GameLearningMod : Mod, IMenuMod
{
    internal static GameLearningMod? Instance { get; private set; }

    private HubConnection? _hub;

    public GameLearningMod() : base("Game Learning") { }

    public override string GetVersion() => typeof(GameLearningMod).Assembly.GetName().Version.ToString(3);

    // Options -> Mods -> Game Learning: the companion's settings (see SettingsMenu).
    public bool ToggleButtonInsideMenu => false;

    public System.Collections.Generic.List<IMenuMod.MenuEntry> GetMenuData(IMenuMod.MenuEntry? toggleButtonEntry) =>
        SettingsMenu.Entries(() => _hub);

    public override void Initialize()
    {
        Instance = this;
        _hub = new HubConnection(
            effects: Effects.All,
            events: new[] { "play.started", "play.stopped", "player.died", "player.rested", "player.recovered", "area.entered", "boss.started", "boss.ended", "loading.started", "npc.talked", "player.calm", "player.busy" },
            log: Log,
            version: GetVersion());

        ModHooks.AfterPlayerDeadHook += OnPlayerDied;
        ModHooks.SetPlayerBoolHook += OnSetPlayerBool;
        ModHooks.TakeHealthHook += OnTakeHealth;
        ModHooks.BeforeAddHealthHook += OnAddHealth;
        UnityEngine.SceneManagement.SceneManager.activeSceneChanged += OnSceneChanged;
        On.HealthManager.Start += OnEnemyStart;
        On.GameManager.BeginSceneTransition += OnSceneTransition;
        On.DialogueBox.StartConversation += OnConversation;

        var runner = new GameObject("GameLearning.MainThread");
        Object.DontDestroyOnLoad(runner);
        runner.AddComponent<MainThreadPump>().Init(_hub, Log);
        runner.AddComponent<QuestionCard>().Init(_hub, Log);
        runner.AddComponent<Shield>();
        runner.AddComponent<Lifeblood>();
        runner.AddComponent<Sabotage>().Init(Log);
        runner.AddComponent<RaceBar>().Init(_hub, Log);
        runner.AddComponent<Companion>().Init(_hub, Log);
        runner.AddComponent<CalmWatch>().Init(_hub, Log);

        _hub.Start();
        Log("Game Learning loaded; looking for the hub.");
    }

    private void OnPlayerDied()
    {
        Sabotage.Instance?.ClearAll(); // a sabotage never follows the Knight past death
        _hub?.SendEvent("player.died");
    }

    // ── The companion reacts to the Knight: flinches when hit, glows on a heal (cosmetic only) ──
    private static int OnTakeHealth(int damage)
    {
        if (damage > 0)
        {
            Companion.Instance?.HeroHurt();
            CalmWatch.Instance?.HeroHurt(); // no question for the next few seconds
        }
        return damage;
    }

    private static int OnAddHealth(int amount)
    {
        if (amount > 0) Companion.Instance?.HeroHealed();
        return amount;
    }

    // ── NPCs: talking to someone may bring a fact (shown in our banner, not in their words:
    //    the game's dialogue font has no Arabic letters) ─────────────────────────
    private void OnConversation(On.DialogueBox.orig_StartConversation orig, DialogueBox self, string convName, string sheetName)
    {
        orig(self, convName, sheetName);
        _hub?.SendEvent("npc.talked", new JObject { ["npc"] = sheetName, ["conversation"] = convName });
    }

    // ── Loading: a fact while the next room loads ──────────────────────────────
    private void OnSceneTransition(On.GameManager.orig_BeginSceneTransition orig, GameManager self, GameManager.SceneLoadInfo info)
    {
        orig(self, info);
        _hub?.SendEvent("loading.started");
    }

    // ── New area ───────────────────────────────────────────────────────────────
    private string? _lastZone;
    private bool _playing;

    private void OnSceneChanged(UnityEngine.SceneManagement.Scene from, UnityEngine.SceneManagement.Scene to)
    {
        var gm = GameManager.instance;
        CalmWatch.Instance?.SceneChanged();
        var playing = gm != null && gm.IsGameplayScene();
        // The darkness ends with the room; at the title screen or a menu everything ends.
        if (playing) Sabotage.Instance?.ClearDarkness();
        else Sabotage.Instance?.ClearAll();
        if (playing && !_playing) Companion.Instance?.PlayStarted(); // a save was loaded: its entrance
        _playing = playing;
        _hub?.SetPlaying(playing);
        if (!playing)
        {
            _lastZone = null; // the next save loaded is not "entering" an area
            return;
        }
        var zone = gm!.GetCurrentMapZone();
        if (string.IsNullOrEmpty(zone) || zone == _lastZone) return;
        var first = _lastZone == null;
        _lastZone = zone;
        // Loading a save is not "entering" an area.
        if (!first) _hub?.SendEvent("area.entered", new JObject { ["area"] = zone });
    }

    // ── Boss (a rule of thumb: an enemy with a lot of health) ──────────────────
    private const int BossHealth = 200;
    private string? _bossScene;

    private void OnEnemyStart(On.HealthManager.orig_Start orig, HealthManager self)
    {
        orig(self);
        try
        {
            CalmWatch.Instance?.EnemyStarted(self, self.hp >= BossHealth);
            if (self.hp < BossHealth) return;
            var scene = self.gameObject.scene.name;
            if (scene == _bossScene) return; // once per room
            _bossScene = scene;
            _hub?.SendEvent("boss.started", new JObject { ["enemy"] = self.gameObject.name, ["hp"] = self.hp });
        }
        catch (System.Exception e)
        {
            Log($"boss check failed: {e.Message}");
        }
    }

    private bool OnSetPlayerBool(string name, bool value)
    {
        // The Shade was beaten (or Jiji called it): what was lost at the death is back, and the
        // question missed at that death gets a second chance.
        if (ShadeWatch.Recovered(name, value, PlayerData.instance.GetBool(name)))
        {
            _hub?.SendEvent("player.recovered");
        }
        // "atBench" turns true when the Knight sits on a bench.
        if (name == "atBench" && value && !PlayerData.instance.GetBool("atBench"))
        {
            _hub?.SendEvent("player.rested");
        }
        return value;
    }
}
