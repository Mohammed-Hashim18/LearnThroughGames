using System.Collections.Generic;
using System.Linq;
using GameLearning.Core;
using Newtonsoft.Json.Linq;
using Xunit;

namespace GameLearning.Terraria.Tests;

public class BiomeTests
{
    [Fact]
    public void The_most_special_zone_wins()
    {
        Assert.Equal("forest", Biomes.Of(new Zones()));
        Assert.Equal("snow", Biomes.Of(new Zones(Snow: true, Caverns: true)));
        Assert.Equal("dungeon", Biomes.Of(new Zones(Dungeon: true, Underground: true)));
        Assert.Equal("corruption", Biomes.Of(new Zones(Corruption: true, Desert: true)));
    }

    [Fact]
    public void The_spawn_biome_is_not_a_moment_and_a_new_one_counts_after_a_few_seconds()
    {
        var t = new BiomeTracker(stableSeconds: 3);
        Assert.Null(t.Update("forest", 0));
        Assert.Null(t.Update("forest", 5)); // spawn biome settles: not reported
        Assert.Null(t.Update("desert", 6));
        Assert.Null(t.Update("desert", 8));
        Assert.Equal(new BiomeEntered("desert", true), t.Update("desert", 9.5));
        Assert.Null(t.Update("desert", 20)); // once
    }

    [Fact]
    public void Running_along_a_border_does_not_flood()
    {
        var t = new BiomeTracker(stableSeconds: 3);
        t.Update("forest", 0);
        t.Update("forest", 4);
        for (var s = 5; s < 20; s += 2) Assert.Null(t.Update(s % 4 == 1 ? "snow" : "forest", s));
    }

    [Fact]
    public void Coming_back_to_a_biome_is_not_a_first_visit()
    {
        var t = new BiomeTracker(stableSeconds: 1);
        t.Update("forest", 0);
        t.Update("forest", 2);
        t.Update("jungle", 3);
        Assert.Equal(new BiomeEntered("jungle", true), t.Update("jungle", 5));
        t.Update("forest", 6);
        Assert.Equal(new BiomeEntered("forest", false), t.Update("forest", 8));
        t.Update("jungle", 9);
        Assert.Equal(new BiomeEntered("jungle", false), t.Update("jungle", 11));
    }
}

public class BossAndSleepTests
{
    [Fact]
    public void A_boss_in_many_parts_is_one_fight_and_ends_when_none_is_left()
    {
        var b = new BossTracker();
        Assert.Equal("13|", Lists(b.Update(new[] { 13, 13, 13 }))); // Eater of Worlds segments
        Assert.True(b.InFight);
        Assert.Equal("|", Lists(b.Update(new[] { 13 })));
        Assert.Equal("|13", Lists(b.Update(new int[0])));
        Assert.False(b.InFight);
        Assert.Equal("|", Lists(b.Update(new int[0]))); // ended once
    }

    [Fact]
    public void A_boss_that_leaves_ends_its_fight_and_can_start_again()
    {
        var b = new BossTracker();
        b.Update(new[] { 4 }); // Eye of Cthulhu
        Assert.Equal("|4", Lists(b.Update(new int[0]))); // it left at dawn
        Assert.Equal("4|", Lists(b.Update(new[] { 4 }))); // summoned again
    }

    /// <summary>"started|ended", e.g. "13|" (arrays inside tuples compare by reference).</summary>
    private static string Lists((System.Collections.Generic.List<int> Started, System.Collections.Generic.List<int> Ended) r) =>
        string.Join(",", r.Started) + "|" + string.Join(",", r.Ended);

    [Fact]
    public void Sleeping_counts_once_per_sleep_after_a_moment()
    {
        var s = new SleepTracker(afterSeconds: 2);
        Assert.False(s.Update(true, 0));
        Assert.False(s.Update(true, 1));
        Assert.True(s.Update(true, 2.5));
        Assert.False(s.Update(true, 10));
        Assert.False(s.Update(false, 11));
        Assert.False(s.Update(true, 12));
        Assert.True(s.Update(true, 14));
    }
}

public class RewardTests
{
    private static (RewardAction? Action, string? Refusal) Plan(string name, object amount) =>
        Rewards.Plan(name, new JObject { ["amount"] = JToken.FromObject(amount) });

    [Fact]
    public void Coins_are_silver_split_into_coin_types()
    {
        Assert.Equal(new GiveCoins(0, 0, 50), Plan(Rewards.Coins, 50).Action);
        Assert.Equal(new GiveCoins(0, 2, 5), Plan(Rewards.Coins, 205).Action);
        Assert.Equal(new GiveCoins(1, 3, 7), Plan(Rewards.Coins, 10_307).Action);
    }

    [Fact]
    public void Heal_and_buffs_are_clamped()
    {
        Assert.Equal(new Heal(40), Plan(Rewards.HealLife, 40).Action);
        Assert.Equal(new Heal(500), Plan(Rewards.HealLife, 99_999).Action);
        Assert.Equal(new Buff("Ironskin", 120), Plan(Rewards.Ironskin, 600).Action);
        Assert.Equal(new Buff("Regeneration", 30), Plan(Rewards.Regeneration, 29.6).Action);
    }

    [Fact]
    public void Bad_parameters_and_unknown_effects_are_refused_with_a_reason()
    {
        Assert.Equal("amount must be a positive number.", Plan(Rewards.Coins, 0).Refusal);
        Assert.Equal("amount must be a positive number.", Rewards.Plan(Rewards.HealLife, new JObject()).Refusal);
        Assert.Equal("Unknown effect 'hollow-knight:soul.grant'.", Plan("hollow-knight:soul.grant", 33).Refusal);
        Assert.Equal("text is missing.", Rewards.Plan(Rewards.Message, new JObject()).Refusal);
    }

    [Fact]
    public void Messages_are_kept_short()
    {
        var (action, _) = Rewards.Plan(Rewards.Message, new JObject { ["text"] = new string('a', 500) });
        Assert.Equal(200, Assert.IsType<ShowMessage>(action).Text.Length);
    }
}

public class ChatLineTests
{
    [Fact]
    public void A_question_and_the_result_get_a_line()
    {
        Assert.Contains("question is waiting", ChatLines.For(new JObject { ["type"] = "challenge" })?.Text);
        Assert.Equal("[Game Learning] Right!", ChatLines.For(new JObject { ["type"] = "feedback", ["correct"] = true })?.Text);
    }

    [Fact]
    public void An_English_fact_is_printed_but_an_Arabic_one_points_to_the_overlay()
    {
        var en = ChatLines.For(new JObject { ["type"] = "fact", ["text"] = "Jupiter is the largest planet." });
        Assert.Equal("Did you know? Jupiter is the largest planet.", en?.Text);
        var ar = ChatLines.For(new JObject { ["type"] = "fact", ["text"] = "الحوت حيوان ثديي" });
        Assert.Equal("[Game Learning] A fact from your notes is on the overlay.", ar?.Text);
    }

    [Fact]
    public void Only_rewards_the_game_applied_are_announced()
    {
        var applied = new JObject { ["type"] = "reward", ["name"] = Rewards.Coins, ["amount"] = 50, ["status"] = "applied" };
        Assert.Equal("[Game Learning] +50 silver", ChatLines.For(applied)?.Text);
        applied["status"] = "rejected";
        Assert.Null(ChatLines.For(applied));
    }
}

public class HubMessageTests
{
    [Fact]
    public void The_hello_announces_terraria_its_moments_and_effects()
    {
        var hello = HubConnection.Hello("secret", "0.1.0");
        Assert.Equal("game", (string?)hello["role"]);
        Assert.Equal("terraria", (string?)hello["integration"]?["id"]);
        var effects = hello["capabilities"]?["effects"]?.Select(e => (string?)e).ToArray();
        Assert.Equal(Rewards.All, effects);
        var events = hello["capabilities"]?["events"]?.Select(e => (string?)e).ToArray() ?? [];
        Assert.Contains("player.died", events);
        Assert.Contains("boss.started", events);
        var surface = hello["capabilities"]?["surface"];
        Assert.Equal("in-game", (string?)surface?["kind"]);
        Assert.Equal(QuestionCard.Kinds, surface?["questionKinds"]?.Select(k => (string?)k).ToArray());
        var languages = surface?["languages"]?.Select(l => (string?)l).ToArray() ?? [];
        Assert.Contains("en", languages);
        Assert.DoesNotContain("ar", languages); // Terraria's font has no Arabic: those stay on the overlay
    }

    [Fact]
    public void Hub_messages_go_to_the_right_inbox()
    {
        var hub = new HubConnection(_ => { }, "0");
        hub.Route(new JObject { ["type"] = "effect", ["id"] = "e1", ["name"] = Rewards.Coins, ["params"] = new JObject { ["amount"] = 5 } });
        hub.Route(new JObject { ["type"] = "fact", ["text"] = "x" });
        hub.Route(new JObject { ["type"] = "state" }); // ignored
        Assert.True(hub.TryDequeueEffect(out var effect));
        Assert.Equal(("e1", Rewards.Coins, 5), (effect.Id, effect.Name, (int)effect.Params["amount"]!));
        Assert.True(hub.TryDequeueScreen(out var fact));
        Assert.Equal("fact", (string?)fact["type"]);
        Assert.False(hub.TryDequeueScreen(out _));
    }
}

public class HeldEffectTests
{
    private static PendingEffect E(string id, string name = Rewards.Coins) => new(id, name, new JObject { ["amount"] = 1 });

    [Fact]
    public void Rewards_wait_while_dead_and_arrive_in_order_on_respawn()
    {
        var held = new HeldEffects(maxWaitSeconds: 60);
        var (apply, giveUp) = held.Step(new[] { E("a"), E("b") }, alive: false, now: 0);
        Assert.Empty(apply);
        Assert.Empty(giveUp);
        Assert.Equal(2, held.Count);
        (apply, _) = held.Step(new[] { E("c") }, alive: true, now: 5);
        Assert.Equal(new[] { "a", "b", "c" }, apply.Select(e => e.Id));
        Assert.Equal(0, held.Count);
    }

    [Fact]
    public void Messages_go_through_at_once_and_old_held_rewards_are_given_up()
    {
        var held = new HeldEffects(maxWaitSeconds: 10);
        var (apply, _) = held.Step(new[] { E("m", Rewards.Message), E("a") }, alive: false, now: 0);
        Assert.Equal(new[] { "m" }, apply.Select(e => e.Id));
        held.Step(new[] { E("b") }, alive: false, now: 5);
        var (_, giveUp) = held.Step(new PendingEffect[0], alive: false, now: 11);
        Assert.Equal(new[] { "a" }, giveUp.Select(e => e.Id));
        Assert.Equal(new[] { "b" }, held.Clear().Select(e => e.Id));
    }
}

public class SettingsSyncTests
{
    private static JObject App() => new()
    {
        ["preset"] = "gentle",
        ["askOnDeath"] = true,
        ["askEveryMinutes"] = 0,
        ["currencyReward"] = 50,
        ["npcFacts"] = "sometimes",
    };

    private static Dictionary<string, JToken> Page(JObject shown, params (string Key, JToken Value)[] edits)
    {
        var page = shown.Properties().ToDictionary(p => p.Name, p => p.Value);
        foreach (var (key, value) in edits) page[key] = value;
        return page;
    }

    [Fact]
    public void Only_the_settings_the_player_changed_are_sent()
    {
        var shown = App();
        var changes = SettingsSync.Changes(shown, locked: false, Page(shown, ("askOnDeath", false), ("currencyReward", 100)));
        Assert.Equal("askOnDeath=False,currencyReward=100", string.Join(",", changes.Select(c => $"{c.Key}={c.Value}")));
    }

    [Fact]
    public void The_template_goes_first_so_the_other_changes_apply_on_top_of_it()
    {
        var shown = App();
        var changes = SettingsSync.Changes(shown, false, Page(shown, ("askOnDeath", false), ("preset", "exam")));
        Assert.Equal(new[] { "preset", "askOnDeath" }, changes.Select(c => c.Key));
    }

    [Fact]
    public void Nothing_is_sent_before_the_app_values_arrive_or_when_locked()
    {
        var page = Page(App(), ("askOnDeath", false));
        Assert.Empty(SettingsSync.Changes(null, false, page));
        Assert.Empty(SettingsSync.Changes(App(), locked: true, page));
    }

    [Fact]
    public void Numbers_compare_by_value()
    {
        Assert.True(SettingsSync.Same(5, 5.0));
        Assert.False(SettingsSync.Same(5, 6));
        Assert.Empty(SettingsSync.Changes(App(), false, Page(App(), ("currencyReward", 50.0))));
    }

    [Fact]
    public void App_values_the_page_cannot_show_are_clamped_or_fall_back()
    {
        var app = new JObject { ["askEveryMinutes"] = 120, ["preset"] = "my-own-template", ["hints"] = "x" };
        Assert.Equal(60, SettingsSync.Int(app, "askEveryMinutes", 0, 0, 60));
        Assert.Equal(2, SettingsSync.Int(app, "hints", 2, 0, 3));
        Assert.Equal("gentle", SettingsSync.Choice(app, "preset", SettingsSync.Presets, "gentle"));
        Assert.True(SettingsSync.Bool(app, "missing", true));
    }

    [Fact]
    public void Settings_from_the_app_are_kept_and_counted()
    {
        var hub = new HubConnection(_ => { }, "0");
        Assert.Null(hub.Settings);
        hub.Route(new JObject { ["type"] = "settings", ["values"] = App(), ["locked"] = true });
        Assert.Equal(1, hub.SettingsVersion);
        Assert.True(hub.SettingsLocked);
        Assert.Equal(50, (int)hub.Settings!["currencyReward"]!);
        Assert.True((bool?)HubConnection.Hello("t", "0")["capabilities"]?["settingsMenu"]);
    }
}

public class QuestionCardTests
{
    private static JObject Choice(string id = "c1", double? limit = null)
    {
        var challenge = new JObject
        {
            ["type"] = "challenge",
            ["id"] = id,
            ["reason"] = "player.died",
            ["language"] = "en",
            ["view"] = new JObject { ["kind"] = "multiple-choice", ["prompt"] = "Largest planet?", ["choices"] = new JArray("Mars", "Jupiter", "Venus") },
        };
        if (limit != null) challenge["timeLimitSeconds"] = limit;
        return challenge;
    }

    [Fact]
    public void A_multiple_choice_question_shows_and_an_answer_is_its_index()
    {
        var card = new QuestionCard();
        Assert.True(card.Show(Choice(), now: 0));
        Assert.Equal(CardPhase.Asking, card.Phase);
        Assert.Equal(new[] { "Mars", "Jupiter", "Venus" }, card.Options);
        Assert.Equal("You fell! Answer to recover", QuestionCard.Title(card.Reason));
        var answer = card.Answer(1)!;
        Assert.Equal("answer", (string?)answer["type"]);
        Assert.Equal("c1", (string?)answer["challengeId"]);
        Assert.Equal("choice", (string?)answer["answer"]?["kind"]);
        Assert.Equal(1, (int?)answer["answer"]?["index"]);
        Assert.Equal(CardPhase.Waiting, card.Phase);
        Assert.Null(card.Answer(0)); // one answer only
    }

    [Fact]
    public void True_false_buttons_send_booleans_and_t_f_keys_work()
    {
        var card = new QuestionCard();
        card.Show(new JObject
        {
            ["id"] = "t1",
            ["view"] = new JObject { ["kind"] = "true-false", ["prompt"] = "The Sun is a star." },
        }, 0);
        Assert.Equal(new[] { "True", "False" }, card.Options);
        Assert.Equal(1, card.OptionForKey('F'));
        Assert.Equal(0, card.OptionForKey('t'));
        Assert.Equal(1, card.OptionForKey('2'));
        Assert.Null(card.OptionForKey('3'));
        Assert.False((bool)card.Answer(1)!["answer"]!["value"]!);
    }

    [Fact]
    public void Questions_it_cannot_show_are_refused()
    {
        var card = new QuestionCard();
        var typed = new JObject { ["id"] = "x", ["view"] = new JObject { ["kind"] = "typed", ["prompt"] = "Name it" } };
        Assert.False(card.Show(typed, 0));
        var arabic = Choice();
        arabic["view"]!["prompt"] = "ما أكبر كوكب؟";
        Assert.False(card.Show(arabic, 0));
        Assert.False(card.Visible);
    }

    [Fact]
    public void Feedback_marks_the_right_option_then_the_card_closes()
    {
        var card = new QuestionCard();
        card.Show(Choice(), 0);
        card.Answer(0);
        card.Feedback(new JObject { ["challengeId"] = "other", ["correct"] = true }, 1, 8); // not ours
        Assert.Equal(CardPhase.Waiting, card.Phase);
        card.Feedback(new JObject
        {
            ["challengeId"] = "c1",
            ["correct"] = false,
            ["explanation"] = "Jupiter is the largest planet.",
            ["correctAnswer"] = new JObject { ["kind"] = "choice", ["index"] = 1 },
        }, now: 1, seconds: 8);
        Assert.Equal(CardPhase.Feedback, card.Phase);
        Assert.Equal(1, card.RightOption);
        Assert.False(card.Correct);
        card.Tick(8.5);
        Assert.True(card.Visible);
        card.Tick(9);
        Assert.False(card.Visible);
    }

    [Fact]
    public void Later_dismisses_and_the_time_left_counts_down()
    {
        var card = new QuestionCard();
        card.Show(Choice(limit: 15), now: 100);
        Assert.Equal(15, card.SecondsLeft(100));
        Assert.Equal(5, card.SecondsLeft(110.2));
        var dismiss = card.Dismiss()!;
        Assert.Equal("dismiss", (string?)dismiss["type"]);
        Assert.Equal("c1", (string?)dismiss["challengeId"]);
        Assert.False(card.Visible);
    }

    [Fact]
    public void A_lesson_shows_as_plain_text_and_continue_sends_lesson_done()
    {
        var card = new QuestionCard();
        Assert.True(card.ShowLesson(new JObject
        {
            ["id"] = "l1",
            ["reason"] = "player.rested",
            ["title"] = "Clouds",
            ["body"] = "## Why\n**Clouds** form when [water vapour](x) cools.\n- tiny drops",
        }));
        Assert.Equal(CardPhase.Lesson, card.Phase);
        Assert.Equal("Why\nClouds form when water vapour cools.\n- tiny drops", card.Body);
        var done = card.LessonDone();
        Assert.Equal("lesson.done", (string?)done["type"]);
        Assert.Equal("l1", (string?)done["lessonId"]);
        Assert.False(card.Visible);
    }

    [Fact]
    public void An_arabic_lesson_is_not_shown_but_can_still_be_finished()
    {
        var card = new QuestionCard();
        Assert.False(card.ShowLesson(new JObject { ["id"] = "l2", ["title"] = "الغيوم", ["body"] = "نص" }));
        Assert.False(card.Visible);
        Assert.Equal("l2", (string?)card.LessonDone()["lessonId"]);
    }

    [Fact]
    public void Study_breaks_get_chat_lines()
    {
        Assert.Contains("Study break", ChatLines.For(new JObject { ["type"] = "break", ["state"] = "started" })!.Value.Text);
        Assert.Null(ChatLines.For(new JObject { ["type"] = "break", ["state"] = "progress" }));
    }
}

public class NurseCreditTests
{
    [Fact]
    public void Visits_are_capped_at_three_and_used_one_at_a_time()
    {
        var nurse = new NurseCredit();
        Assert.Equal(1, nurse.Add(1));
        Assert.Equal(2, nurse.Add(5)); // only up to the maximum
        Assert.Equal(0, nurse.Add(1));
        Assert.Equal(NurseCredit.Max, nurse.Visits);
        Assert.True(nurse.Use());
        Assert.Equal(2, nurse.Visits);
        Assert.Equal(3, new NurseCredit(99).Visits); // a hand-edited save is clamped too
        Assert.False(new NurseCredit().Use());
    }

    [Fact]
    public void Only_a_right_answer_after_a_death_earns_one_and_only_with_powers_on()
    {
        Assert.True(NurseCredit.Earns("player.died", correct: true, powersOn: true));
        Assert.False(NurseCredit.Earns("player.died", correct: false, powersOn: true));
        Assert.False(NurseCredit.Earns("player.rested", correct: true, powersOn: true));
        Assert.False(NurseCredit.Earns("player.died", correct: true, powersOn: false));
        Assert.False(NurseCredit.Earns(null, correct: true, powersOn: true));
    }
}

public class CompanionBrainTests
{
    [Fact]
    public void It_appears_beside_the_player_then_trails_without_overshooting()
    {
        var brain = new CompanionBrain();
        brain.Follow(1000, 500, playerFacing: 1);
        Assert.Equal(1000 - CompanionBrain.OffsetX, brain.X);
        Assert.Equal(500 + CompanionBrain.OffsetY, brain.Y);

        // The player walks 100 px right: the companion follows, gets close, never passes its place.
        var target = 1100 - CompanionBrain.OffsetX;
        var maxX = float.MinValue;
        for (var t = 0; t < 600; t++)
        {
            brain.Follow(1100, 500, 1);
            maxX = System.Math.Max(maxX, brain.X);
        }
        Assert.True(maxX <= target + 0.5f, $"overshot to {maxX}");
        Assert.True(System.Math.Abs(brain.X - target) < 1, $"still at {brain.X}");
    }

    [Fact]
    public void It_floats_behind_the_way_the_player_looks_and_jumps_after_a_teleport()
    {
        var brain = new CompanionBrain();
        brain.Follow(0, 0, playerFacing: -1);
        Assert.Equal(CompanionBrain.OffsetX, brain.X); // looking left: it floats on the right
        Assert.Equal(-1, brain.Facing);
        brain.Follow(5000, 0, -1); // a respawn far away
        Assert.Equal(5000 + CompanionBrain.OffsetX, brain.X);
    }

    [Fact]
    public void It_thinks_during_a_question_then_cheers_or_comforts()
    {
        var brain = new CompanionBrain();
        brain.OnMessage(new JObject { ["type"] = "challenge" }, now: 10);
        Assert.Equal(CompanionMood.Thinking, brain.Mood(100)); // until the answer
        brain.OnMessage(new JObject { ["type"] = "feedback", ["correct"] = false }, 101);
        Assert.Equal(CompanionMood.Sad, brain.Mood(102));
        brain.OnMessage(new JObject { ["type"] = "reward", ["status"] = "applied" }, 102);
        Assert.Equal(CompanionMood.Cheering, brain.Mood(103));
        Assert.Contains(brain.Mood(110), new[] { CompanionMood.Idle, CompanionMood.Blink });
    }

    [Fact]
    public void Later_ends_the_thinking_and_idle_blinks_now_and_then()
    {
        var brain = new CompanionBrain();
        brain.OnMessage(new JObject { ["type"] = "challenge" }, 0);
        brain.QuestionGone();
        var moods = Enumerable.Range(0, 600).Select(i => brain.Mood(1 + i / 60.0)).ToArray();
        Assert.Contains(CompanionMood.Blink, moods);
        Assert.True(moods.Count(m => m == CompanionMood.Idle) > moods.Length * 0.9);
    }

    [Fact]
    public void It_shows_only_with_the_app_running_and_the_companion_on()
    {
        Assert.False(CompanionBrain.Shown(connected: false, null));
        Assert.True(CompanionBrain.Shown(true, null));
        Assert.False(CompanionBrain.Shown(true, new JObject { ["companionPlace"] = "hidden" }));
        Assert.False(CompanionBrain.Shown(true, new JObject { ["companion"] = false }));
        Assert.False(CompanionBrain.Shown(true, new JObject { ["companionInGame"] = false }));
        Assert.True(CompanionBrain.Shown(true, new JObject { ["companionPlace"] = "follow" }));
        // Questions on the app window: the overlay shows its own companion.
        Assert.False(CompanionBrain.Shown(true, new JObject { ["questionScreen"] = "overlay" }));
        // An Arabic pack: the companion still shows (it has no text); the card does not.
        Assert.False(QuestionCard.Draws("ar"));
        Assert.True(QuestionCard.Draws("en-US"));
        Assert.True(QuestionCard.Draws(null));
        var hub = new HubConnection(_ => { }, "0");
        hub.Route(new JObject { ["type"] = "settings", ["values"] = new JObject(), ["locked"] = false, ["language"] = "ar" });
        Assert.Equal("ar", hub.Language);
        Assert.True((bool?)HubConnection.Hello("t", "0")["capabilities"]?["companion"]);
    }
}
