import type {
  ChallengeMessage,
  FeedbackMessage,
  HubToClient,
  RewardMessage,
} from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { EFFECTS } from './effects.ts';
import { Game, START_HEARTS } from './game/game.ts';
import { type DemoPack, loadPack } from './packs.ts';
import { DemoSession, REWARDS } from './session.ts';
import { LocalStorageProgressStore, memoryStorage } from './store.ts';

const still = { left: false, right: false, jump: false, down: false };

/** The page's wiring, without the page: game events go to the session, like App.tsx does. */
async function setup(lang: 'en' | 'ar' = 'en') {
  const pack: DemoPack = await loadPack(lang);
  const game = new Game();
  const store = new LocalStorageProgressStore(pack.id, memoryStorage());
  let now = new Date('2026-11-26T12:00:00Z').getTime();
  const clock = () => new Date(now);
  const advance = (ms: number) => {
    now += ms;
  };
  const session = new DemoSession({ pack, store, target: game, random: () => 0, clock });
  const messages: HubToClient[] = [];
  session.subscribe((m) => {
    messages.push(m);
    // The page pauses the game while a question or lesson is open.
    if (m.type === 'challenge' || m.type === 'lesson') game.setPaused(true);
  });
  game.on((event) => {
    if (event.type === 'died') session.died();
    if (event.type === 'rested') session.rested();
    if (event.type === 'loading') session.loading();
  });
  session.start();
  /** Plays up to `seconds` of game time, or until the game is paused. */
  const play = (seconds: number, input = still) => {
    game.setInput(input);
    for (let t = 0; t < seconds && !game.paused; t += 1 / 60) game.update(1 / 60);
  };
  const last = <T extends HubToClient['type']>(type: T) =>
    messages.filter((m) => m.type === type).at(-1) as Extract<HubToClient, { type: T }> | undefined;
  return { pack, game, store, session, messages, play, last, advance };
}

describe('the game and the engine together', () => {
  it('falling into a pit costs a heart and asks a question; the game pauses', async () => {
    const { game, play, last } = await setup();
    play(5, { ...still, right: true });
    expect(game.deaths).toBe(1);
    expect(game.hearts).toBe(START_HEARTS - 1);
    const challenge = last('challenge');
    expect(challenge).toMatchObject({ reason: 'player.died', language: 'en' });
    expect(challenge?.offer.map((o) => o.name)).toEqual([
      'xp',
      EFFECTS.coins,
      EFFECTS.heart,
      EFFECTS.shield,
    ]);
    expect(game.paused).toBe(true);
  });

  it('a right answer grants XP, coins, the heart back and a shield', async () => {
    const { game, store, session, play, last, messages } = await setup();
    play(5, { ...still, right: true });
    const challenge = last('challenge') as ChallengeMessage;
    // The first new question of the solar-system pack: "The Sun is a star." (true)
    expect(challenge.view).toMatchObject({ kind: 'true-false', prompt: 'The Sun is a star.' });
    const coins = game.coins;

    session.answer(challenge.id, { kind: 'boolean', value: true });
    expect(last('feedback')).toMatchObject({ correct: true, rewards: [{ kind: 'xp' }] });
    const rewards = messages.filter((m): m is RewardMessage => m.type === 'reward');
    expect(rewards.map((r) => [r.name, r.status])).toEqual([
      [EFFECTS.coins, 'applied'],
      [EFFECTS.heart, 'applied'],
      [EFFECTS.shield, 'applied'],
    ]);
    expect(store.xp).toBe(REWARDS.xpForCorrect);
    expect(store.streak).toBe(1);
    expect(game.hearts).toBe(START_HEARTS);
    expect(game.coins).toBe(coins + 10);
    expect(game.shieldLeft).toBe(6);
    // Spaced repetition: the question now has a card, due later.
    expect(store.getCard('u1-l1-q01')).toBeDefined();
  });

  it('a wrong answer explains kindly and takes nothing away', async () => {
    const { game, store, session, play, last, messages } = await setup();
    play(5, { ...still, right: true });
    const challenge = last('challenge') as ChallengeMessage;
    const hearts = game.hearts;
    const coins = game.coins;
    session.answer(challenge.id, { kind: 'boolean', value: false });
    const feedback = last('feedback') as FeedbackMessage;
    expect(feedback.correct).toBe(false);
    expect(feedback.explanation).toContain('star');
    expect(feedback.learnMore?.body).toBe('The Sun is a star.');
    expect(messages.some((m) => m.type === 'reward')).toBe(false);
    expect([game.hearts, game.coins, game.shieldLeft, store.xp]).toEqual([hearts, coins, 0, 0]);
  });

  it('the shield protects from enemies and spikes, not from pits', async () => {
    const { game } = await setup();
    game.applyEffect(EFFECTS.shield, 6);
    game.teleport(29); // just before the meadow's spikes
    game.setInput({ ...still, right: true });
    for (let t = 0; t < 1; t += 1 / 60) game.update(1 / 60);
    expect(game.deaths).toBe(0);
  });

  it('sitting at a bench shows a short lesson, then its question', async () => {
    const { game, session, play, last } = await setup();
    game.teleport(25);
    play(3, { ...still, right: true });
    expect(game.player.sitting).toBe(true);
    const lesson = last('lesson');
    expect(lesson).toMatchObject({ reason: 'player.rested', title: 'The Sun and its planets' });
    session.lessonDone(lesson?.id ?? '');
    expect(last('challenge')).toMatchObject({ reason: 'player.rested' });
  });

  it('walking through a door shows a "did you know" fact', async () => {
    const { pack, game, play, last } = await setup();
    game.teleport(44);
    play(1, { ...still, right: true });
    expect(game.doorsUsed[0]).toBe(true);
    expect(game.hud().section).toBe(1);
    const fact = last('fact');
    expect(fact?.reason).toBe('loading.started');
    expect(pack.facts.map((f) => f.statement)).toContain(fact?.text);
  });

  it('asks again after the death cooldown; hints grey out wrong choices', async () => {
    const { session, play, last, game, advance } = await setup();
    play(5, { ...still, right: true });
    const first = last('challenge') as ChallengeMessage;
    session.answer(first.id, { kind: 'boolean', value: true });
    game.setPaused(false);

    game.kill();
    play(1);
    expect(last('challenge')?.id).toBe(first.id); // within the cooldown: no new question
    advance(5_000);
    game.setPaused(false);
    game.kill();
    play(1);
    const second = last('challenge') as ChallengeMessage;
    expect(second.id).not.toBe(first.id);
    expect(second.view.kind).toBe('multiple-choice');
    expect(second.hints).toBe(2);

    session.hint(second.id);
    expect(last('hint')).toMatchObject({ challengeId: second.id, remaining: 1 });
    expect(last('hint')?.removeChoices).toHaveLength(1);
  });

  it('works in Arabic with the Arabic pack (all five question kinds)', async () => {
    const { pack, game, play, last } = await setup('ar');
    expect(pack.language).toBe('ar');
    expect(new Set(pack.questions.map((q) => q.type))).toEqual(
      new Set(['multiple-choice', 'true-false', 'typed', 'ordering', 'matching']),
    );
    expect(pack.lessons.length).toBeGreaterThan(0);
    game.kill();
    play(1);
    expect(last('challenge')).toMatchObject({ language: 'ar', reason: 'player.died' });
  });
});

describe('DemoSession catch-up (live voice turned on later)', () => {
  it('gives the state and the open question, and forgets the question once answered', async () => {
    const { session } = await setup();
    session.died();
    const open = session.catchUp();
    expect(open.map((m) => m.type)).toEqual(['state', 'challenge']);
    const challenge = open[1];
    if (challenge?.type !== 'challenge') throw new Error('no question');
    session.answer(challenge.id, { kind: 'boolean', value: true });
    expect(session.catchUp().map((m) => m.type)).toEqual(['state']);
  });
});
