using System;
using System.Collections.Generic;
using UnityEngine;

namespace GameLearning.HollowKnight;

/// <summary>
/// Calm-moment timing: reads the game a few times a second, lets <see cref="CalmDetector"/> decide,
/// and reports "player.calm" / "player.busy" to the hub when it changes. Also tracks the boss
/// fight (boss.started → boss.ended) and the enemies in the room. Cheap: no searching the scene,
/// only the enemies the game started (HealthManager.Start) are checked.
/// </summary>
internal sealed class CalmWatch : MonoBehaviour
{
    /// <summary>How often the game is read (seconds of real time).</summary>
    private const float CheckSeconds = 0.2f;
    /// <summary>An enemy closer than this (world units; the Knight is about 1.3 tall) counts as close.</summary>
    private const float EnemyDistance = 8f;

    internal static CalmWatch? Instance { get; private set; }

    private readonly CalmDetector _detector = new();
    private readonly List<HealthManager> _enemies = new();
    private HubConnection? _hub;
    private Action<string>? _log;
    private HealthManager? _boss;
    private float _nextCheck;

    public void Init(HubConnection hub, Action<string> log)
    {
        _hub = hub;
        _log = log;
        Instance = this;
    }

    /// <summary>The Knight took damage (ModHooks.TakeHealthHook).</summary>
    public void HeroHurt() => _detector.Hurt(Time.unscaledTime);

    /// <summary>An enemy started in the room; `boss` when it looks like a boss (lots of health).</summary>
    public void EnemyStarted(HealthManager enemy, bool boss)
    {
        _enemies.Add(enemy);
        if (boss) _boss = enemy;
    }

    /// <summary>A new room: forget its enemies; a boss left behind is no longer a fight.</summary>
    public void SceneChanged()
    {
        _enemies.Clear();
        EndBoss();
    }

    private void Update()
    {
        if (_hub == null) return;
        var now = Time.unscaledTime;
        if (now < _nextCheck) return;
        _nextCheck = now + CheckSeconds;
        // Our own question card pauses the game: keep the state from before it opened.
        if (QuestionCard.Showing) return;
        try
        {
            if (_boss is not null && (_boss == null || _boss.isDead)) EndBoss();
            _detector.HurtSeconds = Mathf.Clamp((float?)_hub.Settings?["calmAfterHitSeconds"] ?? 4f, 1f, 30f);
            if (_detector.Update(now, Read())) _hub.SetCalm(_detector.Calm, _detector.Reason);
        }
        catch (Exception e)
        {
            // Never break the game over it; the hub then simply asks as before.
            _log?.Invoke($"calm check failed: {e.Message}");
            _nextCheck = now + 5f;
        }
    }

    private void EndBoss()
    {
        if (_boss is null) return;
        _boss = null;
        _hub?.SendEvent("boss.ended");
    }

    private CalmInput Read()
    {
        var gm = GameManager.instance;
        var hero = HeroController.instance;
        if (gm == null || hero == null || !hero.gameObject.activeInHierarchy) return new CalmInput(false, false, false, false);
        var state = hero.cState;
        var atBench = PlayerData.instance != null && PlayerData.instance.GetBool("atBench");
        var inWorld = gm.gameState == GlobalEnums.GameState.PLAYING
            && gm.IsGameplayScene()
            && !gm.IsInSceneTransition
            && !gm.IsGamePaused()
            && !state.transitioning && !state.dead && !state.hazardDeath && !state.hazardRespawning
            // Sitting on a bench is the calmest moment, though the game takes control then.
            && (atBench || (hero.acceptingInput && !hero.controlReqlinquished));
        var steady = atBench || (state.onGround && !state.dashing && !state.superDashing
            && !state.backDashing && !state.recoiling && !state.shadowDashing);
        var bossFight = _boss != null && !_boss.isDead;
        return new CalmInput(inWorld, steady, bossFight, EnemyNear(hero.transform.position));
    }

    private bool EnemyNear(Vector3 hero)
    {
        const float limit = EnemyDistance * EnemyDistance;
        var near = false;
        for (var i = _enemies.Count - 1; i >= 0; i--)
        {
            var enemy = _enemies[i];
            if (enemy == null || enemy.isDead)
            {
                _enemies.RemoveAt(i); // destroyed or killed: not checked again
                continue;
            }
            if (near || !enemy.gameObject.activeInHierarchy || enemy.hp <= 0) continue;
            var d = enemy.transform.position - hero;
            if (d.x * d.x + d.y * d.y < limit) near = true;
        }
        return near;
    }
}
