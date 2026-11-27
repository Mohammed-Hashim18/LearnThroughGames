import type { Answer, ChallengeMessage, HubToClient, LessonMessage } from '@game-learning/protocol';

/**
 * Judge mode: a guided tour of every learning moment in about a minute, for someone who has
 * not got time to play (a hackathon judge, a teacher). It drives the real game and the real
 * engine: the knight falls, sits at a bench and walks through a door, and the tour answers
 * one question right and one wrong, with a caption for each step. Stoppable at any time.
 */
export type TourStep =
  | 'intro'
  | 'death'
  | 'question'
  | 'reward'
  | 'bench'
  | 'wrong'
  | 'door'
  | 'end';

export const TOUR_STEPS: readonly TourStep[] = [
  'intro',
  'death',
  'question',
  'reward',
  'bench',
  'wrong',
  'door',
  'end',
];

export interface TourDriver {
  /** Every message the engine sends to screens. Returns an unsubscribe function. */
  subscribe(listener: (message: HubToClient) => void): () => void;
  /** The knight falls (a death). */
  kill(): void;
  /** The knight goes to the first bench (it sits, and a lesson comes). */
  goToBench(): void;
  /** The knight walks through the first door (a new area: a fact). */
  goThroughDoor(): void;
  /** The right (or a wrong) answer to a question on screen, if it can be worked out. */
  answerFor(challenge: ChallengeMessage, right: boolean): Answer | undefined;
  answer(challengeId: string, answer: Answer): void;
  lessonDone(lessonId: string): void;
  /** Closes the card on screen (the game goes on). */
  closeCard(): void;
  onStep(step: TourStep): void;
}

/** How long each caption stays before the tour acts (ms). Tests make these shorter. */
export interface TourTiming {
  read: number;
  look: number;
  waitMax: number;
}

export const TOUR_TIMING: TourTiming = { read: 2_600, look: 3_400, waitMax: 9_000 };

class Stopped extends Error {}

/** Runs the tour. Resolves when it ends or is stopped (stop()). */
export function runTour(
  driver: TourDriver,
  timing: TourTiming = TOUR_TIMING,
): {
  done: Promise<void>;
  stop: () => void;
} {
  let stopped = false;
  const waiters = new Set<() => void>();
  const inbox: HubToClient[] = [];
  const unsubscribe = driver.subscribe((message) => {
    inbox.push(message);
    for (const wake of [...waiters]) wake();
  });

  const check = () => {
    if (stopped) throw new Stopped();
  };
  const wait = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.delete(wake);
        stopped ? reject(new Stopped()) : resolve();
      }, ms);
      const wake = () => {
        if (!stopped) return;
        clearTimeout(timer);
        waiters.delete(wake);
        reject(new Stopped());
      };
      waiters.add(wake);
    });
  /** The next message of this type (from now on), or undefined after waitMax. */
  function next<T extends HubToClient['type']>(
    type: T,
  ): Promise<Extract<HubToClient, { type: T }> | undefined> {
    const from = inbox.length;
    return new Promise((resolve, reject) => {
      const look = () => {
        if (stopped) {
          finish();
          reject(new Stopped());
          return;
        }
        const found = inbox.slice(from).find((m) => m.type === type);
        if (found) {
          finish();
          resolve(found as Extract<HubToClient, { type: T }>);
        }
      };
      const timer = setTimeout(() => {
        finish();
        stopped ? reject(new Stopped()) : resolve(undefined);
      }, timing.waitMax);
      const finish = () => {
        clearTimeout(timer);
        waiters.delete(look);
      };
      waiters.add(look);
    });
  }
  const step = (s: TourStep) => {
    check();
    driver.onStep(s);
  };
  const answer = (challenge: ChallengeMessage | undefined, right: boolean) => {
    if (!challenge) return;
    const given = driver.answerFor(challenge, right);
    if (given) driver.answer(challenge.id, given);
  };

  const done = (async () => {
    try {
      step('intro');
      await wait(timing.read);

      // 1. A natural moment: the knight falls, and a question comes.
      step('death');
      const asked = next('challenge');
      driver.kill();
      const first = await asked;
      step('question');
      await wait(timing.look);
      const firstFeedback = next('feedback');
      answer(first, true);
      await firstFeedback;
      step('reward');
      await wait(timing.look);
      driver.closeCard();

      // 2. A bench: a short lesson, then its question, answered wrong to show the explanation.
      step('bench');
      const lessonComing = next('lesson');
      driver.goToBench();
      const lesson: LessonMessage | undefined = await lessonComing;
      await wait(timing.look);
      const second = next('challenge');
      if (lesson) driver.lessonDone(lesson.id);
      const question = await second;
      await wait(timing.read);
      const secondFeedback = next('feedback');
      answer(question, false);
      await secondFeedback;
      step('wrong');
      await wait(timing.look + 800);
      driver.closeCard();

      // 3. A door: a new area, and the companion tells a fact.
      step('door');
      driver.goThroughDoor();
      await wait(timing.look + 1_600);

      step('end');
    } catch (error) {
      if (!(error instanceof Stopped)) throw error;
    } finally {
      unsubscribe();
    }
  })();

  return {
    done,
    stop: () => {
      stopped = true;
      for (const wake of [...waiters]) wake();
    },
  };
}

/** Questions with no single right answer to pick (or an unknown kind) are left to the player. */
export function wrongAnswer(right: Answer, choices: number): Answer | undefined {
  switch (right.kind) {
    case 'choice':
      return choices > 1 ? { kind: 'choice', index: (right.index + 1) % choices } : undefined;
    case 'boolean':
      return { kind: 'boolean', value: !right.value };
    case 'text':
      return { kind: 'text', value: '?' };
    case 'order':
      return right.items.length > 1
        ? { kind: 'order', items: [...right.items].reverse() }
        : undefined;
    case 'pairs':
      return right.right.length > 1
        ? { kind: 'pairs', right: [...right.right.slice(1), right.right[0] as string] }
        : undefined;
  }
}
