using System;
using GlobalEnums;
using UnityEngine;

namespace GameLearning.HollowKnight;

/// <summary>
/// The study race's sabotages (docs/STUDY-RACE.md), applied on Unity's main thread:
/// <list type="bullet">
/// <item><c>hollow-knight:darkness</c>: a dark vignette around the Knight (drawn over the game, never black).</item>
/// <item><c>hollow-knight:soul.drain</c>: takes soul from the soul orb, never below 0.</item>
/// <item><c>hollow-knight:slow</c>: scales the run input HeroController.Move() gets; dash, jumps and gravity are untouched.</item>
/// </list>
/// Clocks count game time (the pause menu and the question card stop them). Nothing is written to
/// the game's fields or the save: the slow is a hook that passes through when inactive, so death,
/// a room change or quitting to the menu cannot leave the Knight slow.
/// </summary>
internal sealed class Sabotage : MonoBehaviour
{
    public static Sabotage? Instance { get; private set; }

    private const float DarkFadeIn = 0.8f;
    private const float DarkFadeOut = 1.2f;

    private readonly TimedEffect _darkness = new();
    private readonly SlowState _slow = new();
    private Action<string> _log = _ => { };
    private Texture2D? _vignette;
    private int _vignetteFor = -1;
    private float _shownAlpha;

    public void Init(Action<string> log)
    {
        _log = log;
        On.HeroController.Move += OnMove;
    }

    private void Awake() => Instance = this;

    private void OnDestroy()
    {
        On.HeroController.Move -= OnMove;
        if (_vignette != null) Destroy(_vignette);
    }

    public bool Slowed => _slow.Active;

    /// <summary>Null when a sabotage may land now, otherwise why not (sent back as "rejected").</summary>
    public static string? Blocked()
    {
        var hero = HeroController.instance;
        var gm = GameManager.instance;
        var snapshot = new PlaySnapshot { HeroPresent = hero != null && gm != null };
        if (snapshot.HeroPresent)
        {
            snapshot.GameplayScene = gm!.IsGameplayScene();
            snapshot.StatePlaying = gm.gameState == GameState.PLAYING;
            snapshot.Paused = gm.isPaused || hero!.cState.isPaused;
            snapshot.Transitioning = gm.IsInSceneTransition || hero!.cState.transitioning;
            snapshot.MapZone = gm.sm != null ? gm.sm.mapZone.ToString() : null;
            snapshot.Dead = hero!.cState.dead || hero.cState.hazardDeath;
            snapshot.AcceptingInput = hero.acceptingInput;
            snapshot.ControlRelinquished = hero.controlReqlinquished;
        }
        return SabotageGate.Check(snapshot);
    }

    public EffectOutcome Darkness(float seconds)
    {
        var extended = _darkness.Start(seconds);
        return EffectOutcome.Applied(extended ? $"extended, {_darkness.Remaining:0.#} s left" : null);
    }

    public EffectOutcome Slow(float seconds, float factor)
    {
        var extended = _slow.Start(seconds, factor);
        return EffectOutcome.Applied(extended ? $"extended, {_slow.Clock.Remaining:0.#} s left" : null);
    }

    public static EffectOutcome DrainSoul(int amount)
    {
        var hero = HeroController.instance;
        var data = PlayerData.instance;
        if (hero == null || data == null) return EffectOutcome.Rejected("The Knight is not in the world right now.");
        var take = RaceEffects.SoulToTake(data.GetInt("MPCharge"), amount);
        if (take == 0) return EffectOutcome.Rejected("The Knight has no soul to drain.");
        hero.TakeMP(take); // updates the soul orb (the game's own "MP LOSE")
        return EffectOutcome.Applied(take < amount ? $"took {take} (all the soul there was)" : null);
    }

    /// <summary>Death, a room change or the menu: the darkness goes at once.</summary>
    public void ClearDarkness()
    {
        if (_darkness.Active) _log("Darkness cleared");
        _darkness.Clear();
        _shownAlpha = 0f;
    }

    /// <summary>Death or the menu: everything ends (the slow too).</summary>
    public void ClearAll()
    {
        ClearDarkness();
        if (_slow.Active) _log("Slow cleared");
        _slow.Clear();
    }

    private void OnMove(On.HeroController.orig_Move orig, HeroController self, float moveDirection) =>
        orig(self, _slow.Scale(moveDirection));

    private void Update()
    {
        // Game time: 0 while the game is paused (its menu, our question card).
        var dt = Time.deltaTime;
        if (_darkness.Tick(dt)) _log("Darkness ended");
        var wasSlow = _slow.Active;
        _slow.Tick(dt);
        if (wasSlow && !_slow.Active) _log("Slow ended");
        if (HeroController.instance == null) ClearAll();
    }

    private void OnGUI()
    {
        GUI.depth = 10; // under the question card and the banners
        if (Event.current.type != EventType.Repaint) return;
        var target = _darkness.Fade(DarkFadeIn, DarkFadeOut);
        // Smooth jumps (an extension during the fade-out); real time so it also settles while paused.
        _shownAlpha = Mathf.MoveTowards(_shownAlpha, target, Time.unscaledDeltaTime / DarkFadeIn);
        if (_shownAlpha <= 0.001f) return;
        var hero = HeroController.instance;
        var camera = GameCameras.instance != null ? GameCameras.instance.mainCamera : Camera.main;
        if (hero == null || camera == null) return;

        EnsureVignette();
        var point = camera.WorldToScreenPoint(hero.transform.position);
        var (x, y, size) = DarknessShape.Rect(point.x, Screen.height - point.y, Screen.width, Screen.height);
        var before = GUI.color;
        GUI.color = new Color(1f, 1f, 1f, _shownAlpha);
        GUI.DrawTexture(new Rect(x, y, size, size), _vignette, ScaleMode.StretchToFill, true);
        GUI.color = before;
    }

    /// <summary>A round gradient (clear centre, dark rim), rebuilt when the screen's shape changes.</summary>
    private void EnsureVignette()
    {
        var key = Screen.width * 10007 + Screen.height;
        if (_vignette != null && key == _vignetteFor) return;
        _vignetteFor = key;
        const int size = 512;
        if (_vignette == null)
        {
            _vignette = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
            DontDestroyOnLoad(_vignette);
        }
        var (inner, outer) = DarknessShape.Radii(Screen.width, Screen.height);
        var pixels = new Color32[size * size];
        var half = size / 2f;
        for (var j = 0; j < size; j++)
        {
            for (var i = 0; i < size; i++)
            {
                var dx = (i + 0.5f - half) / half;
                var dy = (j + 0.5f - half) / half;
                var alpha = DarknessShape.Alpha(Mathf.Sqrt(dx * dx + dy * dy), inner, outer);
                pixels[j * size + i] = new Color32(2, 3, 8, (byte)Mathf.RoundToInt(alpha * 255f));
            }
        }
        _vignette.SetPixels32(pixels);
        _vignette.Apply(false);
    }
}
