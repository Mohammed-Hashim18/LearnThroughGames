import {
  BenchLesson,
  correctAnswer,
  DeathRecovery,
  Engine,
  LoadingFacts,
  type Outbound,
  type ProgressStore,
} from '@game-learning/core';
import type { Answer, ChallengeMessage, GameHello, HubToClient } from '@game-learning/protocol';
import { EFFECTS, type EffectTarget } from './effects.ts';
import { audioUrl, type DemoPack } from './packs.ts';
import { wrongAnswer } from './tour.ts';

export { EFFECTS, type EffectTarget };

/** What a right answer earns: XP, coins, a heart back and a short shield. */
export const REWARDS = {
  xpForCorrect: 10,
  effects: [
    { name: EFFECTS.coins, amount: 10 },
    { name: EFFECTS.heart, amount: 1 },
    { name: EFFECTS.shield, amount: 6 },
  ],
};

const INTEGRATION_ID = 'web-demo';

const HELLO: GameHello = {
  type: 'hello',
  protocol: '1',
  role: 'game',
  token: 'web-demo',
  integration: { id: INTEGRATION_ID, name: 'Web demo', version: '0.2.0' },
  game: { id: 'web-demo', name: 'Lantern Knight (web demo)' },
  capabilities: {
    events: ['player.died', 'player.rested', 'loading.started'],
    effects: Object.values(EFFECTS),
  },
};

type Listener = (message: HubToClient) => void;

/**
 * The web page plays both parts the desktop app keeps apart: it is the GAME (it reports deaths,
 * bench rests and loading screens, and applies rewards) and the SCREEN (it shows questions,
 * lessons and facts). In between runs the real engine from @game-learning/core, with the same
 * mechanics the desktop app uses. No hub and no network: messages are passed in memory.
 */
export class DemoSession {
  readonly engine: Engine;
  readonly pack: DemoPack;
  readonly #target: EffectTarget;
  readonly #listeners = new Set<Listener>();
  #events = 0;
  /** The latest state, and the question or lesson open now (for live voice turned on later). */
  #lastState: HubToClient | undefined;
  #open: HubToClient | undefined;

  constructor(options: {
    pack: DemoPack;
    store: ProgressStore;
    target: EffectTarget;
    clock?: () => Date;
    random?: () => number;
  }) {
    this.pack = options.pack;
    this.#target = options.target;
    let ids = 0;
    const { pack } = options;
    this.engine = new Engine({
      pack: { id: pack.id, title: pack.title, language: pack.language },
      questions: pack.questions,
      lessons: pack.lessons,
      facts: pack.facts,
      store: options.store,
      audioUrl: (id) => audioUrl(pack, id),
      mechanics: [
        // Short cooldowns: a demo lasts a few minutes, every moment should show.
        new DeathRecovery({ cooldownMs: 4_000 }),
        new BenchLesson({ cooldownMs: 0 }),
        new LoadingFacts({ cooldownMs: 0 }),
      ],
      rewards: REWARDS,
      hints: 2,
      // No hidden window here: a question stays until it is answered or put off.
      staleChallengeMs: 60 * 60_000,
      newId: () => `m${++ids}`,
      ...(options.clock ? { clock: options.clock } : {}),
      ...(options.random ? { random: options.random } : {}),
    });
  }

  /** Listens to everything the engine sends to screens (questions, feedback, facts…). */
  subscribe = (listener: Listener): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** The game "connects": screens get the first state (the companion drops in). */
  start() {
    this.#send(this.engine.gameConnected(HELLO));
  }

  /** What a screen that starts listening now needs to catch up: the state, then what is open. */
  catchUp(): HubToClient[] {
    return [this.#lastState, this.#open].filter((m): m is HubToClient => m !== undefined);
  }

  stop() {
    this.#send(this.engine.gameDisconnected(INTEGRATION_ID));
    this.#listeners.clear();
  }

  died() {
    this.#event('player.died');
  }
  rested() {
    this.#event('player.rested');
  }
  loading() {
    this.#event('loading.started');
  }

  answer(challengeId: string, answer: Answer, sure = false) {
    this.#send(
      this.engine.handleAnswer({ type: 'answer', challengeId, answer, ...(sure ? { sure } : {}) }),
    );
  }
  hint(challengeId: string) {
    this.#send(this.engine.handleHintRequest(challengeId));
  }
  lessonDone(lessonId: string) {
    if (this.#open?.type === 'lesson' && this.#open.id === lessonId) this.#open = undefined;
    this.#send(this.engine.handleLessonDone(lessonId));
  }
  /** Live voice: the player asked for a question or a lesson ("quiz me"). */
  request(what: 'question' | 'lesson', prompt?: string) {
    this.#send(this.engine.handleRequest(what, prompt));
  }
  dismiss(challengeId: string) {
    if (this.#open?.type === 'challenge' && this.#open.id === challengeId) this.#open = undefined;
    this.#send(this.engine.handleDismiss(challengeId));
  }

  /**
   * Judge mode: the right (or a wrong) answer to a question on screen, found by its prompt in
   * the pack. Undefined when the question cannot be found.
   */
  answerFor(challenge: ChallengeMessage, right: boolean): Answer | undefined {
    const question = this.pack.questions.find((q) => q.prompt === challenge.view.prompt);
    if (!question) return undefined;
    const answer = correctAnswer(question);
    if (right) return answer;
    const choices = challenge.view.kind === 'multiple-choice' ? challenge.view.choices.length : 0;
    return wrongAnswer(answer, choices);
  }

  #event(name: string) {
    // Live voice may react ("ouch!") when no question comes of it.
    if (name === 'player.died' || name === 'player.rested') {
      for (const listener of [...this.#listeners]) listener({ type: 'moment', name });
    }
    this.#send(
      this.engine.handleGameEvent(INTEGRATION_ID, {
        type: 'event',
        id: `e${++this.#events}`,
        name,
        at: new Date().toISOString(),
      }),
    );
  }

  #remember(message: HubToClient) {
    if (message.type === 'state') this.#lastState = message;
    else if (message.type === 'challenge' || message.type === 'lesson') this.#open = message;
    else if (
      message.type === 'feedback' &&
      this.#open?.type === 'challenge' &&
      this.#open.id === message.challengeId
    ) {
      this.#open = undefined;
    }
  }

  /** Delivers the engine's messages: screens get theirs, rewards go to the game. */
  #send(out: Outbound[]) {
    for (const item of out) {
      // One screen here, so replies (the daily review) go to it like everything else.
      if (item.to === 'clients' || item.to === 'reply') {
        this.#remember(item.message);
        for (const listener of [...this.#listeners]) listener(item.message);
        continue;
      }
      const effect = item.message;
      const amount = Number(effect.params.amount) || 0;
      const status = this.#target.applyEffect(effect.name, amount);
      this.#send(
        this.engine.handleEffectResult({ type: 'effect.result', effectId: effect.id, status }),
      );
    }
  }
}
