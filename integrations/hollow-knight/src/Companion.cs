using System;
using System.Collections.Generic;
using System.IO;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace GameLearning.HollowKnight;

/// <summary>
/// The companion inside Hollow Knight (issue #93): it floats behind the Knight and reacts to the
/// hub's messages, drawn by the mod so it shows in exclusive full screen too (the overlay's
/// companion needs a borderless window). The art is the overlay's own drawing (Companion.tsx),
/// rendered to PNGs by apps/desktop/scripts/render-companion.tsx and embedded in the DLL.
/// What it does is in CompanionBrain, how it moves in CompanionMotion and CompanionFeel (all
/// unit-tested).
///
/// It lives in the game's world: a sprite next to the Knight (same sorting layer, just behind
/// it), seen through the game's camera, with a faint soul glow and small particles (a trail when
/// it moves, sparkles when it cheers, a puff when it jumps far). Only the speech bubble is drawn
/// on the screen (IMGUI, under the question cards). If the world sprite cannot be made, it falls
/// back to drawing everything on the screen as before.
///
/// Shown when: the hub is connected, the settings "companion" and "companionInGame" are on,
/// "companionPlace" is not "hidden", questions show in the game (not on the app window), and the
/// Knight is in the world in normal play (not at a menu, in a cutscene, a room transition or the
/// game's pause menu). Purely cosmetic: any failure hides it and is logged once; it never
/// touches the game state.
/// </summary>
internal sealed class Companion : MonoBehaviour
{
    /// <summary>Drawn under the question cards (GUI.depth -1000), over the game.</summary>
    private const int Depth = -500;

    private HubConnection? _hub;
    private Action<string> _log = _ => { };
    private readonly CompanionBrain _brain = new();
    private readonly CompanionFacing _facing = new();
    private readonly CompanionReactions _reactions = new();
    /// <summary>Live voice: the game's sound lowers and the "Listening…" sign shows (VoiceDuck.cs).</summary>
    private readonly VoiceDuck _duck = new();
    private GUIStyle? _signText;
    private Texture2D? _signBack;
    private string? _signLabel;
    private string? _signShaped;
    private readonly Dictionary<string, Texture2D?> _textures = new();
    private readonly Dictionary<string, Sprite?> _sprites = new();
    private bool _artLoaded;
    private bool _failed;
    private int _errors;
    /// <summary>After this many errors it stays off until the game restarts.</summary>
    private const int MaxErrors = 20;

    private bool _visible;
    private bool _placed;
    /// <summary>A save was loaded: the entrance plays the next time it can be seen.</summary>
    private bool _enterPending;
    private CompanionPlace _place = CompanionPlace.Follow;

    // Where it is (world units) and how fast it moves: a critically damped spring.
    private (float X, float Y) _position;
    private (float X, float Y) _velocity;
    private Vector3 _lastCamera;
    private float _quietSince;
    private CompanionMood _lastMood = CompanionMood.Idle;
    private float _trailDebt;

    // What to draw this frame (worked out in Update, used by the world sprite or OnGUI).
    private Vector3 _drawWorld;
    private float _sizeUnits;
    private (float X, float Y) _drawScale = (1f, 1f);
    private float _drawAngle;
    private Color _tint = Color.white;
    private string _spriteName = "idle";
    private float _glow;
    private float _unitsPerPixel = 0.01f;

    // The world sprite (null until made; _worldFailed: drawn on the screen instead).
    private GameObject? _root;
    private Transform? _bodyTransform;
    /// <summary>The puff when it changes look has played (once per entrance).</summary>
    private bool _changePuffed;
    private SpriteRenderer? _body;
    private SpriteRenderer? _glowRenderer;
    private GameObject? _effects;
    private ParticleSystem? _particles;
    private ParticleSystemRenderer? _particleRenderer;
    private AudioSource? _audio;
    private bool _worldFailed;

    private Texture2D? _bubble;
    private Texture2D? _tail;
    private GUIStyle? _text;
    private string? _layoutLine;
    private float _layoutWidth;
    private List<string> _lines = new();

    public static Companion? Instance { get; private set; }

    public void Init(HubConnection hub, Action<string> log)
    {
        _hub = hub;
        _log = log;
    }

    private void Awake() => Instance = this;

    /// <summary>A save was loaded (play.started): it flies in and changes into the game's style.</summary>
    public void PlayStarted() => _enterPending = true;

    /// <summary>The Knight took damage: it flinches.</summary>
    public void HeroHurt() => _reactions.Hurt(Now);

    /// <summary>The Knight got health back (a focus heal): it glows.</summary>
    public void HeroHealed() => _reactions.Healed(Now);

    private static float Now => Time.realtimeSinceStartup;

    private bool Setting(string key, bool fallback)
    {
        var value = _hub?.Settings?[key];
        return value != null && value.Type == JTokenType.Boolean ? (bool)value : fallback;
    }

    private bool Wanted =>
        _hub != null && _hub.IsConnected
        && Setting("companion", true) && Setting("companionInGame", true)
        // Questions on the app window: the game gets no questions to react to; the overlay keeps it.
        && (string?)_hub.Settings?["questionScreen"] != "overlay";

    private bool ReduceMotion => Setting("reduceMotion", false);

    private void Update()
    {
        if (_hub == null) return;
        try
        {
            var now = Now;
            _brain.Language = Language();
            while (_hub.TryDequeueCompanion(out var message)) Handle(message, now);
            ListenForTalkButton();
            DuckGameSound(now);
            _place = CompanionPlaces.Parse((string?)_hub.Settings?["companionPlace"]);
            var wanted = Wanted && !_failed;
            var heroInWorld = wanted && HeroInWorld();
            // Hidden: nothing is drawn (the overlay hides its own too), but it keeps up with the hub.
            if (heroInWorld && _place == CompanionPlace.Hidden)
            {
                _enterPending = false;
                heroInWorld = false;
            }
            if (heroInWorld && _enterPending)
            {
                _enterPending = false;
                _placed = false;
                _brain.Enter(now, animate: !ReduceMotion);
            }
            if (!heroInWorld && _placed)
            {
                _placed = false; // placed again (with a puff, no glide) when it comes back
                _particles?.Clear();
            }
            _visible = heroInWorld;
            _brain.Tick(now, QuestionCard.Showing);
            if (_visible && !Move(now)) _visible = false;
            ApplyWorld();
        }
        catch (Exception e)
        {
            Fail(e);
        }
    }

    /// <summary>
    /// Live voice: pressing the right stick (unused in Hollow Knight) works like the app's voice
    /// hotkey, so a controller player can talk to the companion without the keyboard.
    /// </summary>
    private void ListenForTalkButton()
    {
        if (_hub == null || !LiveVoiceOn) return;
        var device = InControl.InputManager.ActiveDevice;
        if (device != null && device.RightStickButton.WasPressed) _hub.SendEvent("voice.talk");
    }

    /// <summary>
    /// Live voice: fades the game's sound down while the companion talks or listens (setting
    /// liveVoiceDuck, percent) and back afterwards. Off, disconnected or no news: back to normal.
    /// </summary>
    private void DuckGameSound(float now)
    {
        var enabled = _hub != null && _hub.IsConnected && LiveVoiceOn;
        if (!enabled) _duck.Reset();
        var setting = _hub?.Settings?["liveVoiceDuck"];
        object? percent = setting != null && setting.Type is JTokenType.Integer or JTokenType.Float ? (double)setting : null;
        var next = _duck.Step(AudioListener.volume, now, Time.unscaledDeltaTime, VoiceDuck.Factor(percent), enabled);
        if (next.HasValue) AudioListener.volume = next.Value;
    }

    private bool LiveVoiceOn =>
        (string?)_hub?.Settings?["liveVoice"] is "own-key" or "hosted" && Setting("liveVoiceAgreed", false);

    private string? _messageLanguage;

    /// <summary>The app's language setting, else the content's ("auto"); Arabic until known.</summary>
    private string Language()
    {
        var ui = (string?)_hub?.Settings?["uiLanguage"];
        if (ui is "ar" or "en") return ui;
        var content = (_messageLanguage ?? _hub?.Language)?.Split('-')[0];
        return content == "en" ? "en" : "ar";
    }

    private void Handle(JObject message, float now)
    {
        _messageLanguage = (string?)message["language"] ?? _messageLanguage;
        _brain.Language = Language();
        switch ((string?)message["type"])
        {
            case "challenge":
                _brain.QuestionAsked(now);
                break;
            case "feedback":
                _brain.Answered((bool?)message["correct"] ?? false, (bool?)message["timedOut"] ?? false, now);
                break;
            case "reward" when (string?)message["status"] == "applied":
                _brain.Reward((string?)message["name"] ?? "", (int?)message["amount"] ?? 0, now, (string?)message["line"]);
                break;
            case "fact":
                _brain.Fact(now);
                break;
            case "hint":
                _brain.Hint(now);
                break;
            case "lesson":
                _brain.Lesson(now);
                break;
            case "break" when (string?)message["state"] == "started":
                _brain.BreakStarted(now);
                break;
            case "companion.voice":
                var speaking = (bool?)message["speaking"] ?? false;
                _brain.VoiceSpeaking(speaking, now);
                _duck.Voice(speaking, (bool?)message["listening"], now);
                break;
            case "notice" when (string?)message["kind"] == "back-off":
                _brain.BackOff(now);
                break;
        }
    }

    /// <summary>The Knight is in the world and the player is in normal play.</summary>
    private static bool HeroInWorld()
    {
        var gm = GameManager.instance;
        var hero = HeroController.instance;
        if (gm == null || hero == null || !hero.gameObject.activeInHierarchy) return false;
        if (gm.gameState != GlobalEnums.GameState.PLAYING || !gm.IsGameplayScene() || gm.IsInSceneTransition) return false;
        var state = hero.cState;
        return !state.transitioning && !state.dead && !state.hazardDeath && !state.hazardRespawning;
    }

    private static Camera? GameCamera()
    {
        var cameras = GameCameras.instance;
        var camera = cameras != null ? cameras.mainCamera : null;
        return camera != null ? camera : Camera.main;
    }

    private static float Scale => Screen.height / 1080f;

    // ── Movement ───────────────────────────────────────────────────────────────

    /// <summary>Moves it toward its place and works out how it looks this frame. False: cannot be shown.</summary>
    private bool Move(float now)
    {
        var hero = HeroController.instance;
        var camera = GameCamera();
        if (hero == null || camera == null) return false;
        var dt = Mathf.Min(Time.unscaledDeltaTime, 0.25f);
        var heroPosition = hero.transform.position;
        var cameraPosition = camera.transform.position;
        // How far the Knight's layer is from the camera (the game's camera may be a perspective one).
        var depth = heroPosition.z - cameraPosition.z;
        if (depth <= 0f) return false;
        var bottom = camera.ScreenToWorldPoint(new Vector3(0f, 0f, depth));
        var top = camera.ScreenToWorldPoint(new Vector3(0f, Screen.height, depth));
        _unitsPerPixel = Mathf.Max(1e-5f, (top.y - bottom.y) / Mathf.Max(1, Screen.height));

        var scale = Scale;
        var corner = _place == CompanionPlace.Corner;
        var sizePixels = CompanionMotion.SizeAt1080 * scale * (corner ? CompanionMotion.CornerScale : 1f);
        _sizeUnits = sizePixels * _unitsPerPixel;
        var cardOpen = QuestionCard.Showing;
        var facingRight = hero.cState.facingRight;
        var selfViewportX = _placed ? camera.WorldToViewportPoint(new Vector3(_position.X, _position.Y, heroPosition.z)).x : 0.5f;

        (float X, float Y) target;
        if (corner)
        {
            var c = camera.ViewportToWorldPoint(new Vector3(CompanionMotion.CornerViewportX, CompanionMotion.CornerViewportY, depth));
            target = (c.x, c.y);
            // It stays on the screen: carried along with the camera.
            if (_placed)
            {
                _position.X += cameraPosition.x - _lastCamera.x;
                _position.Y += cameraPosition.y - _lastCamera.y;
            }
        }
        else
        {
            target = CompanionMotion.TargetWorld(heroPosition.x, heroPosition.y, facingRight);
            if (cardOpen)
            {
                // Closer to the question card, on its side of the screen.
                var side = camera.ViewportToWorldPoint(new Vector3(CompanionMotion.CardSideViewportX(selfViewportX), 0.5f, depth));
                target = CompanionMotion.Toward(target, (side.x, side.y), CompanionMotion.CardPull);
            }
            target = KeepOnScreen(camera, target, heroPosition.z, depth, sizePixels / 2f);
        }
        _lastCamera = cameraPosition;

        var reduceMotion = ReduceMotion;
        var phase = _brain.Phase(now);
        if (!_placed && phase == CompanionPhase.Approach && !corner)
        {
            // The entrance: it starts just off the screen, behind the Knight, and flies to him.
            var (sx, sy) = CompanionMotion.ApproachStart(facingRight, sizePixels, Screen.width, Screen.height);
            var start = camera.ScreenToWorldPoint(new Vector3(sx, sy, depth));
            _position = (start.x, start.y);
            _velocity = (0f, 0f);
            _facing.Snap(facingRight); // it starts on the side behind the Knight and flies his way
            _quietSince = now;
            _placed = true;
            _changePuffed = false;
        }
        else if (!_placed)
        {
            _position = target;
            _velocity = (0f, 0f);
            _facing.Snap(CompanionPlaces.LooksRight(_place, facingRight, cardOpen, selfViewportX, false));
            _quietSince = now;
            _placed = true;
            // Back after a room change or a respawn: a small puff (the entrance has its own show).
            if (phase == CompanionPhase.Shown) Puff(target);
        }
        else if (phase != CompanionPhase.Approach && CompanionMotion.IsTeleport(_position, target))
        {
            Puff(_position);
            _position = target;
            _velocity = (0f, 0f);
            Puff(target);
        }
        else
        {
            var dx = target.X - _position.X;
            var dy = target.Y - _position.Y;
            var omega = CompanionMotion.SpringOmega(Mathf.Sqrt(dx * dx + dy * dy));
            (_position.X, _velocity.X) = CompanionMotion.SpringStep(_position.X, _velocity.X, target.X, omega, dt);
            (_position.Y, _velocity.Y) = CompanionMotion.SpringStep(_position.Y, _velocity.Y, target.Y, omega, dt);
        }

        if (phase == CompanionPhase.Approach && CompanionMotion.Reached(_position, target)) _brain.Reached(now);

        var speed = Mathf.Sqrt(_velocity.X * _velocity.X + _velocity.Y * _velocity.Y);
        var mood = _brain.Mood;
        if (mood != CompanionMood.Idle || speed > 0.6f || cardOpen || phase != CompanionPhase.Shown) _quietSince = now;
        var glancing = !reduceMotion && CompanionMotion.Glancing(now - _quietSince);
        var looksRight = CompanionPlaces.LooksRight(_place, facingRight, cardOpen, selfViewportX, glancing);
        if (reduceMotion) _facing.Snap(looksRight);
        else _facing.Face(looksRight, now);

        Look(now, phase, scale, sizePixels, camera, heroPosition.z, facingRight, speed, reduceMotion, hero.cState.focusing);
        Trail(dt, speed, reduceMotion);
        if (mood != _lastMood && phase == CompanionPhase.Shown) MoodChanged(mood);
        _lastMood = mood;
        return true;
    }

    /// <summary>Moves a target so the whole companion stays on the screen.</summary>
    private static (float X, float Y) KeepOnScreen(Camera camera, (float X, float Y) world, float z, float depth, float halfPixels)
    {
        var screen = camera.WorldToScreenPoint(new Vector3(world.X, world.Y, z));
        var clamped = CompanionMotion.ClampToScreen((screen.x, screen.y), halfPixels, Screen.width, Screen.height);
        if (Math.Abs(clamped.X - screen.x) < 0.01f && Math.Abs(clamped.Y - screen.y) < 0.01f) return world;
        var back = camera.ScreenToWorldPoint(new Vector3(clamped.X, clamped.Y, depth));
        return (back.x, back.y);
    }

    /// <summary>The picture, its offset, scale, lean and colour for this frame.</summary>
    private void Look(float now, CompanionPhase phase, float scale, float sizePixels, Camera camera, float z,
        bool heroFacingRight, float speed, bool reduceMotion, bool focusing)
    {
        // Offsets in screen pixels (y down), turned into world units at the end.
        var offsetX = 0f;
        var offsetY = reduceMotion ? 0f : CompanionMotion.Bob(now, scale) * (_place == CompanionPlace.Corner ? 0.6f : 1f);
        var since = now - _brain.MoodSince;
        var progress = _brain.PhaseProgress(now);
        var tint = Color.white;
        var angle = 0f;
        var swellScale = 1f;
        var changeGlow = 0f;
        string sprite;

        switch (phase)
        {
            case CompanionPhase.Approach:
                // Its own look while it flies in.
                sprite = "general";
                break;
            case CompanionPhase.Change:
                // A burst of soul light; at the peak it takes the game's look.
                var (swell, flash, newLook) = CompanionMotion.Change(progress);
                sprite = newLook ? "reveal" : "general";
                if (newLook && !_changePuffed)
                {
                    _changePuffed = true;
                    Puff(_position);
                }
                swellScale = swell;
                tint = Color.Lerp(Color.white, new Color(0.82f, 0.93f, 1f, 1f), flash);
                changeGlow = flash;
                break;
            default:
                sprite = CompanionArt.For(_brain.Mood, now);
                if (_brain.Mood == CompanionMood.Happy) offsetY += CompanionMotion.Hop(since, scale);
                if (_brain.Mood == CompanionMood.Sad) offsetY += CompanionMotion.Sink(since, scale);
                // Spin is clockwise on the screen; angles here are Unity's (counter-clockwise).
                if (_brain.Mood == CompanionMood.Cheering) angle = -CompanionMotion.Spin(since);
                break;
        }

        // The Knight was hit: it squeezes its eyes shut, jumps back a little and shakes.
        var flinch = _reactions.Flinch(now);
        if (flinch > 0f && phase == CompanionPhase.Shown)
        {
            if (flinch > 0.3f) sprite = "blink";
            var away = _place == CompanionPlace.Corner ? 0f : heroFacingRight ? -1f : 1f;
            offsetX += (away * 14f * flinch + _reactions.Shake(now) * 6f) * scale;
            tint = Color.Lerp(tint, new Color(1f, 0.62f, 0.62f, tint.a), flinch * 0.7f);
        }

        if (!reduceMotion && phase != CompanionPhase.Change) angle += CompanionMotion.Tilt(_velocity.X);
        var (facingX, facingY) = _facing.Scale(now);
        facingX *= swellScale;
        facingY *= swellScale;
        _spriteName = sprite;
        _tint = tint;
        _drawAngle = angle;
        _drawScale = (facingX, facingY);
        _glow = Mathf.Clamp01(0.12f + _reactions.Glow(now, focusing) + changeGlow) * tint.a;
        _drawWorld = new Vector3(_position.X + offsetX * _unitsPerPixel, _position.Y - offsetY * _unitsPerPixel, z);
    }

    // ── The world sprite ───────────────────────────────────────────────────────

    /// <summary>Shows, moves or hides the world sprite. Any failure: drawn on the screen instead.</summary>
    private void ApplyWorld()
    {
        if (_worldFailed) return;
        try
        {
            var show = _visible && _placed && !_failed;
            if (!show)
            {
                if (_root != null && _root.activeSelf) _root.SetActive(false);
                return;
            }
            if (!_artLoaded) LoadArt();
            if (_root == null) MakeWorld();
            var hero = HeroController.instance;
            if (_root == null || _body == null || _bodyTransform == null || hero == null) return;
            if (!_root.activeSelf) _root.SetActive(true);
            SortLikeKnight(hero, _body);
            if (_glowRenderer != null) SortLikeKnight(hero, _glowRenderer);
            if (_particleRenderer != null) SortLikeKnight(hero, _particleRenderer);

            // Just behind the Knight's plane, so it is seen through the same camera and parallax.
            _root.transform.position = new Vector3(_drawWorld.x, _drawWorld.y, _drawWorld.z + BehindKnightZ);
            _bodyTransform.localScale = new Vector3(_sizeUnits * _drawScale.X, _sizeUnits * _drawScale.Y, 1f);
            _bodyTransform.localRotation = Quaternion.Euler(0f, 0f, _drawAngle);
            _body.sprite = WorldSprite(_spriteName) ?? WorldSprite("idle");
            _body.color = _tint;
            if (_glowRenderer != null)
            {
                _glowRenderer.transform.localScale = new Vector3(_sizeUnits * 2.2f, _sizeUnits * 2.2f, 1f);
                _glowRenderer.color = new Color(0.81f, 0.89f, 1f, _glow);
            }
        }
        catch (Exception e)
        {
            WorldFailed(e);
        }
    }

    /// <summary>
    /// How far behind the Knight's plane it floats (world z, away from the camera). The game sorts
    /// most of its sprites by depth within one sorting order, so with the Knight's own order this
    /// puts it behind the Knight, in front of the background and behind the foreground. Enough
    /// that its sideways offset from the Knight does not bring it in front with a perspective camera.
    /// </summary>
    private const float BehindKnightZ = 0.08f;

    /// <summary>The Knight's sorting layer and order (depth decides the rest).</summary>
    private static void SortLikeKnight(HeroController hero, Renderer renderer)
    {
        var knight = hero.GetComponent<Renderer>();
        if (knight == null) return;
        renderer.sortingLayerID = knight.sortingLayerID;
        renderer.sortingOrder = knight.sortingOrder;
    }

    private void MakeWorld()
    {
        _root = new GameObject("GameLearning.Companion");
        DontDestroyOnLoad(_root);
        var body = new GameObject("Body");
        body.transform.SetParent(_root.transform, false);
        _bodyTransform = body.transform;
        _body = body.AddComponent<SpriteRenderer>();
        var spriteShader = Shader.Find("Sprites/Default");
        if (spriteShader != null) _body.material = new Material(spriteShader);

        var glowTexture = SoftDot(64);
        var glowMaterial = AdditiveMaterial(glowTexture);
        var glow = new GameObject("Glow");
        glow.transform.SetParent(_root.transform, false);
        glow.transform.localPosition = new Vector3(0f, 0f, 0.01f); // just behind the body
        _glowRenderer = glow.AddComponent<SpriteRenderer>();
        _glowRenderer.sprite = Sprite.Create(glowTexture, new Rect(0, 0, glowTexture.width, glowTexture.height), new Vector2(0.5f, 0.5f), glowTexture.width);
        if (glowMaterial != null) _glowRenderer.material = glowMaterial;
        else if (spriteShader != null) _glowRenderer.material = new Material(spriteShader);

        try
        {
            MakeEffects(glowTexture, glowMaterial);
        }
        catch (Exception e)
        {
            // Particles and sounds are extras: the companion still shows without them.
            _log($"companion effects off: {e.Message}");
            if (_effects != null) Destroy(_effects);
            _effects = null;
            _particles = null;
            _audio = null;
            _particleRenderer = null;
        }
        _root.SetActive(false);
    }

    /// <summary>The particles (trail, sparkles, puffs) and the sound player: their own object, so a puff outlives a hide.</summary>
    private void MakeEffects(Texture2D dot, Material? material)
    {
        _effects = new GameObject("GameLearning.CompanionEffects");
        DontDestroyOnLoad(_effects);
        var particles = _effects.AddComponent<ParticleSystem>();
        particles.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
        var main = particles.main;
        main.loop = true;
        main.playOnAwake = false;
        main.useUnscaledTime = true; // the question cards pause the game (time scale 0)
        main.simulationSpace = ParticleSystemSimulationSpace.World;
        main.maxParticles = 400;
        main.startSpeed = 0f;
        main.gravityModifier = 0f;
        var emission = particles.emission;
        emission.enabled = false; // emitted by hand
        var shape = particles.shape;
        shape.enabled = false;
        var fade = particles.colorOverLifetime;
        fade.enabled = true;
        var gradient = new Gradient();
        gradient.SetKeys(
            new[] { new GradientColorKey(Color.white, 0f), new GradientColorKey(Color.white, 1f) },
            new[] { new GradientAlphaKey(1f, 0f), new GradientAlphaKey(0.8f, 0.4f), new GradientAlphaKey(0f, 1f) });
        fade.color = new ParticleSystem.MinMaxGradient(gradient);
        var size = particles.sizeOverLifetime;
        size.enabled = true;
        size.size = new ParticleSystem.MinMaxCurve(1f, AnimationCurve.Linear(0f, 1f, 1f, 0.3f));
        var renderer = _effects.GetComponent<ParticleSystemRenderer>();
        _particleRenderer = renderer;
        renderer.material = material ?? new Material(Shader.Find("Sprites/Default")) { mainTexture = dot };
        particles.Play();
        _particles = particles;

        _audio = _effects.AddComponent<AudioSource>();
        _audio.playOnAwake = false;
        _audio.spatialBlend = 0f;
        _audio.ignoreListenerPause = true;
    }

    /// <summary>An additive material (glows, like the game's soul) with a soft round dot; null if the shader is missing.</summary>
    private static Material? AdditiveMaterial(Texture2D dot)
    {
        foreach (var name in new[] { "Legacy Shaders/Particles/Additive", "Particles/Additive" })
        {
            var shader = Shader.Find(name);
            if (shader == null) continue;
            var material = new Material(shader) { mainTexture = dot };
            if (material.HasProperty("_TintColor")) material.SetColor("_TintColor", new Color(0.5f, 0.5f, 0.5f, 0.5f));
            return material;
        }
        return null;
    }

    /// <summary>A white dot that fades out to its edge (our own, for the glow and the particles).</summary>
    private static Texture2D SoftDot(int size)
    {
        var texture = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
        var half = (size - 1) / 2f;
        for (var y = 0; y < size; y++)
        {
            for (var x = 0; x < size; x++)
            {
                var d = Mathf.Sqrt((x - half) * (x - half) + (y - half) * (y - half)) / half;
                var a = Mathf.Clamp01(1f - d);
                texture.SetPixel(x, y, new Color(1f, 1f, 1f, a * a));
            }
        }
        texture.Apply();
        return texture;
    }

    private void WorldFailed(Exception e)
    {
        _worldFailed = true;
        _log($"companion: drawn on the screen instead of in the world ({e.Message})");
        try
        {
            if (_root != null) Destroy(_root);
            if (_effects != null) Destroy(_effects);
        }
        catch
        {
            // already gone
        }
        _root = null;
        _effects = null;
        _particles = null;
        _audio = null;
        _particleRenderer = null;
    }

    // ── Particles and sounds (extras: never fatal) ─────────────────────────────

    private void Emit(Vector3 position, Vector3 velocity, Color color, float size, float lifetime)
    {
        if (_particles == null) return;
        var p = new ParticleSystem.EmitParams
        {
            position = new Vector3(position.x, position.y, position.z + BehindKnightZ),
            velocity = velocity,
            startColor = color,
            startSize = size,
            startLifetime = lifetime,
            applyShapeToPosition = false,
        };
        _particles.Emit(p, 1);
    }

    /// <summary>A faint soul trail behind it while it moves fast.</summary>
    private void Trail(float dt, float speed, bool reduceMotion)
    {
        if (_particles == null || reduceMotion) return;
        _trailDebt += CompanionMotion.TrailRate(speed) * dt;
        var behind = new Vector3(-_velocity.X, -_velocity.Y, 0f).normalized * _sizeUnits * 0.25f;
        while (_trailDebt >= 1f)
        {
            _trailDebt -= 1f;
            var jitter = UnityEngine.Random.insideUnitCircle * _sizeUnits * 0.15f;
            Emit(_drawWorld + behind + new Vector3(jitter.x, jitter.y, 0f),
                new Vector3(0f, _sizeUnits * 0.3f, 0f),
                new Color(0.75f, 0.85f, 1f, 0.45f), _sizeUnits * UnityEngine.Random.Range(0.12f, 0.22f), 0.6f);
        }
    }

    /// <summary>A small pale puff where it vanishes or appears.</summary>
    private void Puff((float X, float Y) at)
    {
        if (_particles == null || ReduceMotion) return;
        try
        {
            var center = new Vector3(at.X, at.Y, _drawWorld.z);
            for (var i = 0; i < 14; i++)
            {
                var dir = UnityEngine.Random.insideUnitCircle.normalized;
                Emit(center + new Vector3(dir.x, dir.y, 0f) * _sizeUnits * 0.15f,
                    new Vector3(dir.x, dir.y, 0f) * _sizeUnits * UnityEngine.Random.Range(1f, 2f),
                    new Color(0.85f, 0.9f, 1f, 0.6f), _sizeUnits * UnityEngine.Random.Range(0.25f, 0.4f), 0.45f);
            }
        }
        catch (Exception e)
        {
            _log($"companion puff: {e.Message}");
        }
    }

    /// <summary>Sparkles when it cheers (a few when happy), and a soft sound from the game's own menu.</summary>
    private void MoodChanged(CompanionMood mood)
    {
        try
        {
            if ((mood is CompanionMood.Cheering or CompanionMood.Happy) && _particles != null && !ReduceMotion)
            {
                var count = mood == CompanionMood.Cheering ? 20 : 8;
                for (var i = 0; i < count; i++)
                {
                    var dir = UnityEngine.Random.insideUnitCircle.normalized;
                    Emit(_drawWorld + new Vector3(dir.x, dir.y, 0f) * _sizeUnits * 0.3f,
                        new Vector3(dir.x, dir.y + 0.4f, 0f) * _sizeUnits * UnityEngine.Random.Range(1.2f, 2.4f),
                        new Color(1f, 0.96f, 0.76f, 0.9f), _sizeUnits * UnityEngine.Random.Range(0.08f, 0.16f), UnityEngine.Random.Range(0.6f, 1f));
                }
            }
            if (mood == CompanionMood.Cheering) PlaySound("ui_button_confirm");
            else if (mood == CompanionMood.Sad) PlaySound("ui_change_selection");
        }
        catch (Exception e)
        {
            _log($"companion sparkles: {e.Message}");
        }
    }

    private readonly Dictionary<string, AudioClip?> _clips = new();

    /// <summary>
    /// One of the game's own menu sounds, found among what the game has loaded (nothing is copied),
    /// at the player's sound volume. Missing: silent.
    /// </summary>
    private void PlaySound(string name)
    {
        if (_audio == null) return;
        if (!_clips.TryGetValue(name, out var clip))
        {
            clip = null;
            foreach (var c in Resources.FindObjectsOfTypeAll<AudioClip>())
            {
                if (c != null && c.name == name)
                {
                    clip = c;
                    break;
                }
            }
            _clips[name] = clip;
            if (clip == null) _log($"companion: the game's sound {name} was not found (silent)");
        }
        if (clip == null) return;
        var settings = GameManager.instance != null ? GameManager.instance.gameSettings : null;
        var volume = settings == null ? 0.5f : Mathf.Clamp01(settings.masterVolume / 10f) * Mathf.Clamp01(settings.soundVolume / 10f);
        if (volume > 0f) _audio.PlayOneShot(clip, volume * 0.6f);
    }

    // ── On the screen: the speech bubble (and the whole companion if the world sprite failed) ──

    private void OnGUI()
    {
        // The sign shows even when the companion cannot be seen (hidden, a question card up).
        try
        {
            GUI.depth = Depth;
            if (_hub != null && _hub.IsConnected && LiveVoiceOn && _duck.ShowListening(Now)) DrawListeningSign(Scale);
        }
        catch (Exception e)
        {
            Fail(e);
        }
        if (!_visible || !_placed || _failed) return;
        try
        {
            GUI.depth = Depth;
            if (!_artLoaded) LoadArt();
            var camera = GameCamera();
            if (camera == null) return;
            var center = camera.WorldToScreenPoint(_drawWorld);
            if (center.z < 0) return;
            var gui = CompanionMotion.ScreenToGui(center.x, center.y, Screen.height);
            var size = _unitsPerPixel > 0f ? _sizeUnits / _unitsPerPixel : CompanionMotion.SizeAt1080 * Scale;
            if (_worldFailed || _root == null) DrawSprite(gui, size);
            var phase = _brain.Phase(Now);
            if (_brain.Line != null && phase is CompanionPhase.Shown or CompanionPhase.Approach)
            {
                var top = Mathf.Max(gui.Y - size / 2f, 4f);
                DrawBubble(_brain.Line, gui.X, top + size * 0.08f, Scale);
            }
        }
        catch (Exception e)
        {
            Fail(e);
        }
    }

    /// <summary>Live voice: a small dark pill at the top centre, a red dot and "Listening…".</summary>
    private void DrawListeningSign(float scale)
    {
        var size = Mathf.Max(12, Mathf.RoundToInt(22 * scale));
        if (_signText == null || _signText.fontSize != size)
        {
            _signText = new GUIStyle(GUI.skin.label)
            {
                fontSize = size,
                wordWrap = false,
                richText = false,
                alignment = TextAnchor.MiddleLeft,
                clipping = TextClipping.Overflow,
            };
            _signText.normal.textColor = Color.white;
        }
        if (_signBack == null) _signBack = Solid(new Color(0.04f, 0.05f, 0.09f, 0.78f));
        var label = VoiceDuck.ListeningLabel(_brain.Language);
        if (label != _signLabel)
        {
            _signLabel = label;
            _signShaped = ArabicText.HasArabic(label) ? ArabicText.Visual(ArabicText.Shape(label)) : label;
        }
        var text = _signShaped ?? label;
        var dot = "●";
        var dotWidth = _signText.CalcSize(new GUIContent(dot)).x;
        var textWidth = _signText.CalcSize(new GUIContent(text)).x;
        var pad = 12f * scale;
        var gap = 6f * scale;
        var height = _signText.lineHeight + 10f * scale;
        var width = pad + dotWidth + gap + textWidth + pad;
        var x = (Screen.width - width) / 2f;
        var y = 16f * scale;
        GUI.DrawTexture(new Rect(x, y, width, height), _signBack);
        var colorBefore = GUI.color;
        var rtl = _brain.Language == "ar";
        var dotX = rtl ? x + width - pad - dotWidth : x + pad;
        var textX = rtl ? x + pad : x + pad + dotWidth + gap;
        // A slow pulse on the dot, like a recording light.
        GUI.color = new Color(1f, 0.32f, 0.3f, 0.65f + 0.35f * Mathf.Abs(Mathf.Sin(Now * 3f)));
        GUI.Label(new Rect(dotX, y, dotWidth + 2f, height), dot, _signText);
        GUI.color = colorBefore;
        GUI.Label(new Rect(textX, y, textWidth + 2f, height), text, _signText);
    }

    /// <summary>The fallback: the companion drawn on the screen (always on top of the game).</summary>
    private void DrawSprite((float X, float Y) center, float size)
    {
        var texture = Texture(_spriteName) ?? Texture("idle");
        if (texture == null) return;
        var half = size / 2f;
        var c = CompanionMotion.ClampToScreen(center, half, Screen.width, Screen.height);
        var rect = new Rect(c.X - half, c.Y - half, size, size);
        var colorBefore = GUI.color;
        var matrixBefore = GUI.matrix;
        GUI.color = _tint;
        var pivot = new Vector2(c.X, c.Y);
        // Unity's angle turns counter-clockwise, the GUI's clockwise.
        if (_drawAngle != 0f) GUIUtility.RotateAroundPivot(-_drawAngle, pivot);
        GUIUtility.ScaleAroundPivot(new Vector2(_drawScale.X, _drawScale.Y), pivot);
        GUI.DrawTexture(rect, texture, ScaleMode.ScaleToFit, alphaBlend: true);
        GUI.matrix = matrixBefore;
        GUI.color = colorBefore;
    }

    /// <summary>The speech bubble above the companion: cream like the overlay's, dark text.</summary>
    private void DrawBubble(string line, float centerX, float bottomY, float scale)
    {
        EnsureBubbleStyle(scale);
        var pad = 10f * scale;
        var maxInner = 340f * scale;
        if (line != _layoutLine || Math.Abs(maxInner - _layoutWidth) > 0.5f)
        {
            _layoutLine = line;
            _layoutWidth = maxInner;
            _lines = ArabicText.Lines(line, maxInner, Measure);
        }
        var lineHeight = _text!.lineHeight * 1.15f;
        var inner = 0f;
        foreach (var l in _lines) inner = Mathf.Max(inner, Measure(l));
        inner = Mathf.Min(inner + 2f, maxInner);
        var width = inner + 2 * pad;
        var height = _lines.Count * lineHeight + 2 * pad;
        var tail = 10f * scale;
        var x = Mathf.Clamp(centerX - width / 2f, 4f, Screen.width - width - 4f);
        var y = Mathf.Max(4f, bottomY - tail - height);
        GUI.DrawTexture(new Rect(x, y, width, height), _bubble);
        GUI.DrawTexture(new Rect(centerX - tail, y + height, tail * 2f, tail), _tail);
        var rtl = _brain.Language == "ar";
        _text.alignment = rtl ? TextAnchor.UpperRight : TextAnchor.UpperLeft;
        var cy = y + pad;
        foreach (var l in _lines)
        {
            GUI.Label(new Rect(x + pad, cy, inner, lineHeight), l, _text);
            cy += lineHeight;
        }
    }

    private float Measure(string shaped) => _text!.CalcSize(new GUIContent(shaped)).x;

    private void EnsureBubbleStyle(float scale)
    {
        var cream = new Color(1f, 0.98f, 0.92f, 0.96f);
        if (_bubble == null) _bubble = Solid(cream);
        if (_tail == null) _tail = Triangle(cream);
        var size = Mathf.Max(12, Mathf.RoundToInt(22 * scale));
        if (_text != null && _text.fontSize == size) return;
        _text = new GUIStyle(GUI.skin.label)
        {
            fontSize = size,
            wordWrap = false,
            richText = false,
            clipping = TextClipping.Overflow,
        };
        _text.normal.textColor = new Color(0.17f, 0.13f, 0.09f);
        _layoutLine = null;
    }

    private static Texture2D Solid(Color color)
    {
        var texture = new Texture2D(1, 1);
        texture.SetPixel(0, 0, color);
        texture.Apply();
        return texture;
    }

    /// <summary>The bubble's little tail: a triangle pointing down.</summary>
    private static Texture2D Triangle(Color color)
    {
        const int w = 32, h = 16;
        var texture = new Texture2D(w, h, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
        var clear = new Color(0, 0, 0, 0);
        for (var row = 0; row < h; row++)
        {
            // Unity rows go up from the bottom: the point is at row 0.
            var halfWidth = (row + 1) * (w / 2f) / h;
            for (var col = 0; col < w; col++)
            {
                texture.SetPixel(col, row, Math.Abs(col + 0.5f - w / 2f) <= halfWidth ? color : clear);
            }
        }
        texture.Apply();
        return texture;
    }

    // ── Art ────────────────────────────────────────────────────────────────────

    private Texture2D? Texture(string name) => _textures.TryGetValue(name, out var t) ? t : null;

    /// <summary>The picture as a world sprite, one world unit wide (scaled to its size each frame).</summary>
    private Sprite? WorldSprite(string name)
    {
        if (_sprites.TryGetValue(name, out var sprite)) return sprite;
        var texture = Texture(name);
        sprite = texture == null ? null
            : Sprite.Create(texture, new Rect(0, 0, texture.width, texture.height), new Vector2(0.5f, 0.5f), texture.width);
        _sprites[name] = sprite;
        return sprite;
    }

    /// <summary>The PNGs embedded in the DLL (GameLearning.art.companion-*.png, see the .csproj).</summary>
    private void LoadArt()
    {
        _artLoaded = true;
        var assembly = typeof(Companion).Assembly;
        foreach (var name in CompanionArt.Names)
        {
            try
            {
                using var stream = assembly.GetManifestResourceStream($"GameLearning.art.companion-{name}.png");
                if (stream == null)
                {
                    _log($"companion art missing: {name}");
                    continue;
                }
                using var memory = new MemoryStream();
                stream.CopyTo(memory);
                var texture = new Texture2D(2, 2, TextureFormat.RGBA32, false)
                {
                    wrapMode = TextureWrapMode.Clamp,
                    filterMode = FilterMode.Bilinear,
                };
                if (!ImageConversion.LoadImage(texture, memory.ToArray(), markNonReadable: false))
                {
                    _log($"companion art unreadable: {name}");
                    continue;
                }
                _textures[name] = texture;
            }
            catch (Exception e)
            {
                _log($"companion art {name} failed: {e.Message}");
            }
        }
        if (_textures.Count == 0) Fail(new InvalidOperationException("no companion art"));
    }

    private void OnDestroy()
    {
        var volume = _duck.Restore();
        if (volume.HasValue) AudioListener.volume = volume.Value;
        if (_root != null) Destroy(_root);
        if (_effects != null) Destroy(_effects);
    }

    /// <summary>Logs the first error; after many it turns itself off (it is only decoration).</summary>
    private void Fail(Exception e)
    {
        if (_failed) return;
        _errors++;
        if (_errors == 1) _log($"companion: {e.Message}");
        var noArt = _artLoaded && _textures.Count == 0;
        if (_errors < MaxErrors && !noArt) return;
        _failed = true;
        _visible = false;
        if (_root != null) _root.SetActive(false);
        _log("The in-game companion is off until the game restarts.");
    }
}
