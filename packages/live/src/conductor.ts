import { canAnswerByVoice, matchSpokenAnswer } from '@game-learning/core/voice';
import type {
  Answer,
  ChallengeMessage,
  FeedbackMessage,
  HintMessage,
  HubToClient,
  LessonMessage,
  MomentMessage,
  StateMessage,
} from '@game-learning/protocol';
import { pcm16ToBase64 } from './audio.ts';
import type { LinkEvents, LiveLink, ToolCall, ToolResult } from './link.ts';
import type { CompanionMemory } from './memory.ts';
import { languageName, type PromptOptions } from './prompt.ts';
import type { Snippet } from './search.ts';
import { answerText, TOOL, toolAnswer } from './tools.ts';

export type LivePhase = 'off' | 'connecting' | 'ready' | 'talking' | 'error';

export interface LiveState {
  phase: LivePhase;
  /** What the player said last (for the small caption). */
  heard: string;
  /** What the companion is saying (caption). */
  said: string;
  /** Why it stopped, when phase is "error". */
  error?: string;
  /** The player muted the companion (hotkey): it says nothing and does not listen. */
  muted?: boolean;
}

/** "Shut up", «اسكت»…: the player wants the companion to stop talking now. */
const QUIET = [
  /\bshut up\b/i,
  /\bbe quiet\b/i,
  /\bstop talking\b/i,
  /\bquiet please\b/i,
  /\bsilence\b/i,
  /اسكت|اسكتي|اصمت|سكوت|كفى|كفاية/,
];

export function isQuietCommand(text: string): boolean {
  return QUIET.some((r) => r.test(text));
}

interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  now(): number;
}

export interface ConductorOptions {
  /**
   * Opens a session with this prompt; the conductor passes the events to wire up. `resume`: a
   * handle to go on with the last conversation (Gemini Live), when there is a fresh one.
   */
  connect(prompt: PromptOptions, events: LinkEvents, resume?: string): Promise<LiveLink> | LiveLink;
  /** Send to the hub, like a click would. */
  answer(challengeId: string, answer: Answer): void;
  hint(challengeId: string): void;
  lessonDone(lessonId: string): void;
  /** Search the pack (the look_up tool); without it, look_up says it cannot. */
  lookUp?(topic: string): Promise<Snippet[]>;
  /** Ask the hub for a question or a lesson now (quiz_me, teach_me). */
  request?(what: 'question' | 'lesson', prompt?: string): void;
  /** What it remembers between sessions (the remember tool, earlier mistakes). */
  memory?: CompanionMemory;
  /** Teach bench lessons out loud (a short spoken lesson, then the question). */
  teachLessons: boolean;
  /** Mention "did you know" facts out loud when nothing else is going on. */
  speakFacts: boolean;
  /** The game keeps running (no pause): shorter talk. */
  keepPlaying: boolean;
  /** The pack's language, until a question or lesson says otherwise (default English). */
  language?: string;
  /** Audio, voice and captions for the screen. */
  media?: Pick<LinkEvents, 'onAudio' | 'onInterrupted'>;
  onState?(state: LiveState): void;
  log?(message: string): void;
  timers?: Timers;
  /** How long to wait for the game's grade before telling the model it failed. */
  feedbackTimeoutMs?: number;
  /** Close the session after this long with nothing going on (saves the free minutes). */
  idleCloseMs?: number;
  /**
   * While a game is being played, keep the session this long instead, so the next question is
   * asked at once, with no "Connecting…" (default 4 minutes). Nothing is sent while it waits.
   */
  playingIdleCloseMs?: number;
  /** Say a short line at game moments (a boss, a new area) while a session is open. */
  reactToGame?: boolean;
  /** At most one reaction this often (default 45 s). */
  reactEveryMs?: number;
  /** Keep listening this long after the companion speaks (for "wait, why?"). */
  followUpMs?: number;
  /** After a failed connection, wait this long before trying again. */
  retryAfterMs?: number;
  /** The player spoke and nothing came back for this long: nudge the model (default 5 s). */
  stallMs?: number;
}

const defaultTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

/** The open question, with choices a hint removed. */
interface OpenQuestion {
  challenge: ChallengeMessage;
  removed: number[];
}

/**
 * The live companion's brain, without any audio or network code: it turns what happens in the
 * game into short notes for the model, and the model's tool calls into answers, hints and
 * "lesson done" for the hub. One session is opened when there is something to talk about and
 * closed after a quiet while.
 */
/** How long to go on with the last conversation (Gemini keeps handles about 2 hours). */
const RESUME_FOR_MS = 90 * 60_000;

const shortData = (value: unknown) =>
  typeof value === 'string' ? value.replace(/[_-]+/g, ' ').slice(0, 60) : '';

/** The note for a game moment, or nothing for moments the companion lets pass. */
export function reactionNote(moment: MomentMessage): string | undefined {
  const rule =
    'Say ONE short, natural line (a few words) like a friend watching, in the language you are speaking. No question, no quiz, no tool. If it would interrupt, say nothing.';
  switch (moment.name) {
    case 'boss.started': {
      const enemy = shortData(moment.data?.enemy);
      return `[GAME] A boss fight is starting${enemy ? ` (${enemy})` : ''}. Cheer the player on. ${rule}`;
    }
    case 'boss.ended':
      return `[GAME] The boss fight just ended. React warmly (they may have won). ${rule}`;
    case 'area.entered': {
      const area = shortData(moment.data?.area);
      return `[GAME] The player just reached a new area${area ? `: ${area}` : ''}. React with a little excitement; you may name the place. ${rule}`;
    }
    case 'player.died':
      return `[GAME] The player just died in the game (no question this time). Comfort or tease them kindly. ${rule}`;
    default:
      return undefined;
  }
}

export class LiveConductor {
  readonly #o: ConductorOptions;
  readonly #t: Timers;
  #link: LiveLink | undefined;
  #connecting = false;
  #pending: string[] = [];
  #pendingAudio: string[] = [];
  #prompt: PromptOptions = { language: 'en' };
  #question: OpenQuestion | undefined;
  #lesson: LessonMessage | undefined;
  /** submit_answer waiting for the game's grade. */
  #grading: { callId: string; challengeId: string; timer: unknown } | undefined;
  /** get_hint waiting for the hub's hint. */
  #hinting: { callId: string; challengeId: string; timer: unknown } | undefined;
  /** Challenge ids answered through submit_answer (so their feedback is not told twice). */
  readonly #answeredByVoice = new Set<string>();
  #state: LiveState = { phase: 'off', heard: '', said: '' };
  #lastTurnAt = 0;
  #stallTimer: unknown;
  /** The next words from the companion start a new caption. */
  #freshTurn = true;
  /** What the player said since the companion's last turn ended. */
  #heardSinceTurn = '';
  /** The latest XP, streak and daily goal from the hub. */
  #lastState: StateMessage | undefined;
  /** This session's answers and mistakes (for my_progress, my_mistakes). */
  #answered = 0;
  #right = 0;
  readonly #mistakes: { question: string; rightAnswer: string; explanation: string }[] = [];
  #lastLesson: LessonMessage | undefined;
  /** The player asked for a lesson (teach_me): teach it even when bench lessons are off. */
  #lessonAsked = false;
  /** When "teach me" asked the hub for a lesson (it may say no: a question is open). */
  #lessonAskedAt = 0;
  /** The note that opened the question or lesson now open (sent again to a fresh session). */
  #openNote: string | undefined;
  /** Waiting for the game to ask an old mistake again (retry_mistake). */
  #retryTimer: unknown;
  /** When the player's words last came in. */
  #heardAt = Number.NEGATIVE_INFINITY;
  /** A question that opened while the player was talking, not asked out loud yet. */
  #notAskedYet: string | undefined;
  /** Questions the model was already reminded to submit (once each). */
  readonly #reminded = new Set<string>();
  #idleTimer: unknown;
  /** The open link answered setupComplete. */
  #linkReady = false;
  /** Notes sent to a link that is not set up yet (sent again if it fails before that). */
  #unconfirmed: string[] = [];
  /**
   * The player closed the question ("Later"): the companion's voice is cut and whatever it was
   * still saying is dropped, until the game or the player starts something new.
   */
  #hushed = false;
  /** Muted by the player (setMuted): stays quiet until unmuted. */
  #muted = false;
  /** Told to be quiet by voice: the rest of that sentence does not count as talking again. */
  #quietUntil = 0;
  /** A failed setup was already tried again once (until a session works). */
  #retried = false;
  /** The last conversation's resume handle (the next session goes on with it). */
  #resume: { handle: string; at: number } | undefined;
  /** A game is in play (from the hub's state and play.started / play.stopped). */
  #gamePlaying = false;
  #reactedAt = -Infinity;
  #reactTimer: unknown;
  #failedAt = -Infinity;
  #disposed = false;

  constructor(options: ConductorOptions) {
    this.#o = options;
    this.#t = options.timers ?? defaultTimers;
    if (options.language) this.#prompt = { language: options.language };
  }

  get state(): LiveState {
    return this.#state;
  }

  /** A question that can be answered by voice, or a lesson, is open. */
  get busy(): boolean {
    return this.#question !== undefined || (this.#lesson !== undefined && this.#o.teachLessons);
  }

  /**
   * Whether the microphone should be open (when the game is paused for a question): a session
   * is up and a question or lesson is open, or the companion just spoke (a follow-up).
   */
  wantsMic(): boolean {
    if (this.#muted) return false;
    if (!this.#link || this.#state.phase === 'error') return false;
    if (this.busy || this.#state.phase === 'talking') return true;
    return this.#t.now() - this.#lastTurnAt < (this.#o.followUpMs ?? 10_000);
  }

  /**
   * Mutes or unmutes the companion (the mute hotkey). Muted, it is cut off at once, sends and
   * says nothing, and does not ask for the microphone; questions still work on screen.
   */
  setMuted(muted: boolean): void {
    if (this.#disposed || this.#muted === muted) return;
    this.#muted = muted;
    if (muted) {
      this.#pending = [];
      this.#hush('[GAME] The player muted you. Say nothing until you get another game note.');
    } else {
      this.#hushed = false;
    }
    this.#setState({ muted });
  }

  get muted(): boolean {
    return this.#muted;
  }

  /** The player wants to talk now (hotkey): open a session if none is open. */
  talk(): void {
    if (this.#disposed || this.#muted) return;
    this.#ensureLink(true);
    this.#touch();
  }

  /**
   * The player called the companion with the wake word (heard on the PC). `rest` is what they
   * said after it, if anything; it is passed on so the first words are not lost.
   */
  called(rest: string): void {
    if (this.#disposed) return;
    const words = rest.trim();
    this.#say(
      words
        ? `[GAME] The player called you by name and said (heard on the PC, may have small mistakes): "${words.slice(0, 300)}". Answer them.`
        : '[GAME] The player called you by name. Answer with a very short, warm "yes?" (one or two words) and listen.',
      true,
    );
  }

  /** Audio from the microphone (16 kHz PCM16, base64). */
  sendAudio(pcm16Base64: string): void {
    if (this.#link) {
      this.#link.sendAudio(pcm16Base64);
      return;
    }
    // Connecting: keep the last few seconds so nothing the player says is lost.
    if (!this.#connecting) return;
    this.#pendingAudio.push(pcm16Base64);
    if (this.#pendingAudio.length > 200) this.#pendingAudio.shift();
  }

  /**
   * The player called the companion (wake word heard on the PC) and this is what they said, as
   * audio: the live model hears their own words (much better than the PC's quick transcript,
   * especially in Arabic). More audio follows from the microphone.
   */
  callWithVoice(pcm: Int16Array): void {
    if (this.#disposed) return;
    this.#ensureLink(true);
    this.#touch();
    for (let i = 0; i < pcm.length; i += 640) {
      this.sendAudio(pcm16ToBase64(pcm.subarray(i, i + 640)));
    }
  }

  /** A message from the hub. */
  hub(message: HubToClient): void {
    if (this.#disposed) return;
    switch (message.type) {
      case 'state': {
        this.#lastState = message;
        const game = message.games.find((g) => g.playing) ?? message.games[0];
        this.#gamePlaying = message.games.some((g) => g.playing);
        const next: PromptOptions = {
          ...this.#prompt,
          ...(game ? { gameName: game.gameName } : {}),
          ...(message.pack ? { packTitle: message.pack.title } : {}),
        };
        // Takes effect with the next session (prompts cannot change mid-session).
        this.#prompt = next;
        // The question or lesson was closed without an answer ("Later", or nobody answered):
        // stop waiting for it (the microphone, the quiet-close and quiz requests depend on it).
        if (message.open) {
          const open = message.open;
          if (
            this.#question &&
            !this.#grading &&
            open.challengeId !== this.#question.challenge.id
          ) {
            this.#o.log?.('live: the question was closed');
            this.#question = undefined;
            this.#hush(
              '[GAME] The player chose "Later" and closed the question. Stop talking about it and stay quiet until the next game note or until the player talks to you.',
            );
          }
          if (this.#lesson && open.lessonId !== this.#lesson.id) this.#lesson = undefined;
        }
        return;
      }
      case 'challenge':
        this.#onChallenge(message);
        return;
      case 'moment':
        this.#onMoment(message);
        return;
      case 'feedback':
        this.#onFeedback(message);
        return;
      case 'hint':
        this.#onHint(message);
        return;
      case 'lesson':
        this.#onLesson(message);
        return;
      case 'fact':
        if (this.#o.speakFacts && !this.#question && !this.#lesson && this.#link) {
          this.#say(
            `[GAME] A fun fact from the player's material. Mention it casually in one short sentence: ${message.text}`,
          );
        }
        return;
      case 'break':
        if (message.state === 'started' && this.#link) {
          const what =
            message.unlock === 'right-answers'
              ? `${message.needed} right answers`
              : message.unlock === 'questions'
                ? `${message.needed} answered questions`
                : `${message.needed} minutes`;
          this.#say(
            `[GAME] A study break started: the game waits for ${what}. Cheer the player on in one short sentence.`,
          );
        }
        return;
      default:
        return;
    }
  }

  /** Ends everything (the setting was turned off, the window closes). */
  dispose(): void {
    this.#disposed = true;
    this.#clearGrading();
    this.#clearHinting();
    if (this.#idleTimer !== undefined) this.#t.clearTimeout(this.#idleTimer);
    if (this.#reactTimer !== undefined) this.#t.clearTimeout(this.#reactTimer);
    if (this.#retryTimer !== undefined) this.#t.clearTimeout(this.#retryTimer);
    this.#link?.close();
    this.#link = undefined;
  }

  // ─── Game events ────────────────────────────────────────────────────────────

  #onChallenge(challenge: ChallengeMessage) {
    // The player was talking when it opened: those words were for what came before.
    this.#notAskedYet = this.#t.now() - this.#heardAt < 3_000 ? challenge.id : undefined;
    if (this.#retryTimer !== undefined) this.#t.clearTimeout(this.#retryTimer);
    this.#retryTimer = undefined;
    this.#lesson = undefined;
    this.#question = { challenge, removed: [] };
    this.#prompt = { ...this.#prompt, language: challenge.language };
    const view = challenge.view;
    const lines = [
      `[GAME] A new question is open${reasonNote(challenge.reason)}. Ask it out loud now in a short, natural way, then wait for the player's answer.`,
      `Question: ${view.prompt}`,
    ];
    if (view.kind === 'multiple-choice') {
      lines.push(
        `Choices (read them briefly; the player may answer with the words or the number): ${view.choices.map((c, i) => `${i + 1}. ${c}`).join('; ')}`,
      );
    } else if (view.kind === 'true-false') {
      lines.push('The player answers true or false.');
    } else if (view.kind === 'ordering') {
      lines.push(
        `Items to put in order, shuffled (read them briefly in exactly this order, never in the right order, which would give the answer away; the player says the order, or uses the buttons): ${view.items.join('; ')}`,
        'When they have said the whole order, submit it with submit_answer "order". If they give only part, ask for the rest.',
      );
    } else if (view.kind === 'matching') {
      lines.push(
        `Match each of these: ${view.left.join('; ')}`,
        `with one of these: ${view.right.join('; ')}`,
        'Go through the pairs with the player one at a time, keep track, then submit all of them at once with submit_answer "matches" (in the order of the first list). They may also use the buttons.',
      );
    } else {
      lines.push('The player answers in a few words.');
    }
    if (challenge.hints) lines.push(`Hints left: ${challenge.hints}.`);
    if (challenge.timeLimitSeconds)
      lines.push(`Time limit: ${challenge.timeLimitSeconds} seconds, so be quick.`);
    this.#openNote = lines.join('\n');
    this.#say(this.#openNote, true);
  }

  #onFeedback(feedback: FeedbackMessage) {
    const question = this.#question;
    if (question?.challenge.id === feedback.challengeId) this.#question = undefined;
    if (question?.challenge.id === feedback.challengeId) {
      this.#answered++;
      const prompt = question.challenge.view.prompt;
      if (feedback.correct) {
        this.#right++;
        this.#o.memory?.right(prompt);
      } else {
        this.#o.memory?.mistake(
          prompt,
          answerText(feedback.correctAnswer, question.challenge.view),
        );
        this.#mistakes.push({
          question: question.challenge.view.prompt,
          rightAnswer: answerText(feedback.correctAnswer, question.challenge.view),
          explanation: feedback.explanation,
        });
        if (this.#mistakes.length > 20) this.#mistakes.shift();
      }
    }
    if (this.#grading?.challengeId === feedback.challengeId) {
      const { callId } = this.#grading;
      this.#clearGrading();
      this.#reply({
        id: callId,
        name: TOOL.submitAnswer,
        response: gradeReport(feedback, question),
      });
      return;
    }
    if (this.#answeredByVoice.has(feedback.challengeId)) return;
    // Answered with a button, a key, the phone or in the game.
    if (!this.#link || !question) return;
    const right = question ? answerText(feedback.correctAnswer, question.challenge.view) : '';
    this.#say(
      feedback.timedOut
        ? `[GAME] Time ran out on the question. The right answer was: ${right}. ${feedback.explanation} Comfort the player in one short sentence and say the answer.`
        : `[GAME] The player answered on screen and was ${feedback.correct ? 'right' : 'wrong'}. Right answer: ${right}. Explanation: ${feedback.explanation} React in one short sentence${feedback.correct ? '' : ' and say the right answer simply'}.`,
    );
  }

  #onHint(hint: HintMessage) {
    if (this.#question?.challenge.id === hint.challengeId) {
      this.#question = { ...this.#question, removed: hint.removeChoices };
    }
    if (this.#hinting?.challengeId !== hint.challengeId) return;
    const { callId } = this.#hinting;
    this.#clearHinting();
    const view = this.#question?.challenge.view;
    const removed =
      view?.kind === 'multiple-choice'
        ? hint.removeChoices.map((i) => `${i + 1}. ${view.choices[i] ?? ''}`)
        : [];
    this.#reply({
      id: callId,
      name: TOOL.getHint,
      response: {
        ...(removed.length ? { removedWrongChoices: removed } : {}),
        ...(hint.text ? { clue: hint.text } : {}),
        hintsLeft: hint.remaining,
        note: 'Give the player this hint in your own words, without giving the answer away.',
      },
    });
  }

  #onLesson(lesson: LessonMessage) {
    this.#prompt = { ...this.#prompt, language: lesson.language };
    this.#lastLesson = lesson;
    // "Teach me" counts for the lesson that comes soon after it, not one hours later.
    const asked = this.#lessonAsked && this.#t.now() - this.#lessonAskedAt < 60_000;
    this.#lessonAsked = false;
    if (!this.#o.teachLessons && !asked) return;
    this.#question = undefined;
    this.#lesson = lesson;
    this.#openNote = [
      `[GAME] The player is resting${reasonNote(lesson.reason)}. Teach this short lesson out loud in your own words, like a friend: about three or four short spoken sentences (around 20 seconds), only the key ideas. Then ask if they have a question. Answer their questions briefly. When they say they are ready or have no questions, call lesson_done.`,
      `Lesson: ${lesson.title}`,
      lesson.body.slice(0, 4000),
    ].join('\n');
    this.#say(this.#openNote, true);
  }

  // ─── Model events ───────────────────────────────────────────────────────────

  #onToolCall(call: ToolCall) {
    this.#touch();
    this.#o.log?.(`live: tool ${call.name} ${JSON.stringify(call.args)}`);
    if (call.name === TOOL.submitAnswer) {
      this.#submit(call);
      return;
    }
    if (call.name === TOOL.getHint) {
      const question = this.#question;
      if (!question) {
        this.#reply(fail(call, 'No question is open right now.'));
        return;
      }
      if (!question.challenge.hints) {
        this.#reply(fail(call, 'This question has no hints.'));
        return;
      }
      this.#clearHinting();
      const timer = this.#t.setTimeout(() => {
        if (this.#hinting?.callId !== call.id) return;
        this.#hinting = undefined;
        this.#reply(fail(call, 'No hints are left.'));
      }, this.#o.feedbackTimeoutMs ?? 5000);
      this.#hinting = { callId: call.id, challengeId: question.challenge.id, timer };
      this.#o.hint(question.challenge.id);
      return;
    }
    if (call.name === TOOL.lookUp) {
      this.#lookUp(call);
      return;
    }
    if (call.name === TOOL.retryMistake) {
      this.#retryMistake(call);
      return;
    }
    if (call.name === TOOL.quizMe) {
      if (this.#question) {
        this.#reply(fail(call, 'A question is already open: ask that one.'));
        return;
      }
      if (!this.#o.request) {
        this.#reply(fail(call, 'Questions cannot be asked for here.'));
        return;
      }
      this.#o.request('question');
      this.#reply({
        id: call.id,
        name: call.name,
        response: { ok: true, note: 'The game opens a question now: wait for it, then ask it.' },
      });
      return;
    }
    if (call.name === TOOL.teachMe) {
      const lesson = this.#lastLesson;
      if (call.args.again !== false && lesson) {
        this.#reply({
          id: call.id,
          name: call.name,
          response: {
            lesson: `${lesson.title}
${lesson.body.slice(0, 4000)}`,
            note: 'Teach it again in your own words, simply, in a few short sentences; then ask if it makes sense.',
          },
        });
        return;
      }
      if (!this.#o.request) {
        this.#reply(fail(call, 'No lesson to teach yet.'));
        return;
      }
      this.#lessonAsked = true;
      this.#lessonAskedAt = this.#t.now();
      this.#o.request('lesson');
      this.#reply({
        id: call.id,
        name: call.name,
        response: { ok: true, note: 'The game opens a lesson now: wait for it, then teach it.' },
      });
      return;
    }
    if (call.name === TOOL.myProgress) {
      const state = this.#lastState;
      this.#reply({
        id: call.id,
        name: call.name,
        response: {
          ...(state ? { xp: state.xp, streak: state.streak } : {}),
          ...(state?.today
            ? { today: `${state.today.answered} of ${state.today.goal} questions` }
            : {}),
          thisSession: {
            answered: this.#answered,
            right: this.#right,
            wrong: this.#answered - this.#right,
          },
          note: 'Say it in one or two cheerful sentences.',
        },
      });
      return;
    }
    if (call.name === TOOL.myMistakes) {
      const now = new Set(this.#mistakes.map((m) => m.question));
      const before = (this.#o.memory?.data.mistakes ?? [])
        .filter((m) => !now.has(m.question))
        .slice(-5)
        .map((m) => ({ question: m.question, rightAnswer: m.rightAnswer, day: m.day }));
      this.#reply({
        id: call.id,
        name: call.name,
        response:
          this.#mistakes.length > 0 || before.length > 0
            ? {
                mistakes: this.#mistakes.slice(-10),
                ...(before.length > 0 ? { fromEarlierSessions: before } : {}),
              }
            : { mistakes: [], note: 'No mistakes: say so happily.' },
      });
      return;
    }
    if (call.name === TOOL.remember) {
      const note = typeof call.args.note === 'string' ? call.args.note : '';
      const kept = this.#o.memory?.note(note) ?? false;
      this.#reply({
        id: call.id,
        name: call.name,
        response: kept ? { ok: true } : { ok: false, note: 'Nothing was kept.' },
        scheduling: 'SILENT',
      });
      return;
    }
    if (call.name === TOOL.lessonDone) {
      const lesson = this.#lesson;
      if (!lesson) {
        this.#reply({ id: call.id, name: call.name, response: { ok: true } });
        return;
      }
      this.#lesson = undefined;
      this.#o.lessonDone(lesson.id);
      this.#reply({
        id: call.id,
        name: call.name,
        response: { ok: true, note: 'The question about it opens now; wait for it.' },
      });
      return;
    }
    this.#reply(fail(call, `Unknown tool ${call.name}.`));
  }

  /** look_up runs in the background: the model keeps talking and uses the result when idle. */
  #lookUp(call: ToolCall) {
    const topic = typeof call.args.topic === 'string' ? call.args.topic.trim() : '';
    if (!topic || !this.#o.lookUp) {
      this.#reply({
        ...fail(call, topic ? 'Searching is not available.' : 'topic is empty'),
        scheduling: 'WHEN_IDLE',
      });
      return;
    }
    this.#o.lookUp(topic).then(
      (found) =>
        this.#reply({
          id: call.id,
          name: call.name,
          response:
            found.length > 0
              ? { found: found.map((s) => `${s.source}: ${s.text.slice(0, 600)}`) }
              : {
                  found: [],
                  note: 'Nothing about this in the notes: say so, and answer only if you are sure.',
                },
          scheduling: 'WHEN_IDLE',
        }),
      () => this.#reply({ ...fail(call, 'The search failed.'), scheduling: 'WHEN_IDLE' }),
    );
  }

  #submit(call: ToolCall) {
    const question = this.#question;
    if (!question) {
      this.#reply(fail(call, 'No question is open right now.'));
      return;
    }
    if (this.#notAskedYet === question.challenge.id) {
      this.#reply(
        fail(
          call,
          'A new question just opened; the player was answering the last one. Ask the new question first.',
        ),
      );
      return;
    }
    const parsed = toolAnswer(call.args, question.challenge.view, question.removed);
    if (!parsed.ok) {
      this.#reply(fail(call, parsed.problem));
      return;
    }
    if (this.#grading) {
      this.#reply(fail(call, 'An answer is already being graded.'));
      return;
    }
    const challengeId = question.challenge.id;
    const timer = this.#t.setTimeout(() => {
      if (this.#grading?.callId !== call.id) return;
      this.#grading = undefined;
      // If the player then uses the buttons, the companion reacts to that answer.
      this.#answeredByVoice.delete(challengeId);
      this.#reply(fail(call, 'The game did not answer. Ask the player to use the buttons.'));
    }, this.#o.feedbackTimeoutMs ?? 5000);
    this.#grading = { callId: call.id, challengeId, timer };
    this.#answeredByVoice.add(challengeId);
    this.#o.log?.(`live: answer ${answerText(parsed.answer, question.challenge.view)}`);
    this.#o.answer(challengeId, parsed.answer);
  }

  // ─── Session ────────────────────────────────────────────────────────────────

  /** The model answered something: no stall. */
  #replied() {
    if (this.#stallTimer !== undefined) this.#t.clearTimeout(this.#stallTimer);
    this.#stallTimer = undefined;
  }

  /**
   * Live models sometimes hear the player and then never answer. When the player's words came
   * in and nothing comes back for a few seconds, pass the words on as a note (once per stall).
   */
  #watchForStall() {
    this.#replied();
    this.#stallTimer = this.#t.setTimeout(() => {
      this.#stallTimer = undefined;
      if (!this.#link || this.#grading) return;
      const heard = this.#heardSinceTurn.trim();
      if (!heard) return;
      this.#o.log?.('live: no reply, nudging the model');
      const question = this.#question;
      const id = question?.challenge.id;
      if (question && id && !this.#reminded.has(id) && !this.#answeredByVoice.has(id)) {
        this.#remindToSubmit();
        if (this.#reminded.has(id)) return;
      }
      this.#heardSinceTurn = '';
      this.#link.sendText(
        this.#inLanguage(`[GAME] The player said: "${heard.slice(0, 200)}". Answer them now.`),
      );
    }, this.#o.stallMs ?? 5_000);
  }

  /**
   * Models sometimes say "got it, submitting…" and forget the tool call. When the player's words
   * clearly name an answer and the turn ended without submit_answer, remind the model once. The
   * model still decides (the player may have been asking, not answering).
   */
  #remindToSubmit() {
    const heard = this.#heardSinceTurn.trim();
    this.#heardSinceTurn = '';
    const question = this.#question;
    if (!heard || !question || this.#grading || !this.#link) return;
    const id = question.challenge.id;
    if (this.#answeredByVoice.has(id) || this.#reminded.has(id)) return;
    if (!canAnswerByVoice(question.challenge.view.kind)) return;
    const match = matchSpokenAnswer(heard, question.challenge.view, {
      removedChoices: question.removed,
    });
    if (!match.ok) return;
    this.#reminded.add(id);
    this.#o.log?.('live: reminding the model to submit');
    this.#link.sendText(
      `[GAME] The player said: "${heard.slice(0, 200)}". If that was their answer, call submit_answer now without saying anything first. If it was not an answer, carry on.`,
    );
  }

  /** Sends a note to the model, opening a session when `open` (or one is already open). */
  /** "Quiz me on what I got wrong": the game opens a remembered mistake again. */
  #retryMistake(call: ToolCall) {
    if (this.#question) {
      this.#reply(fail(call, 'A question is already open: ask that one.'));
      return;
    }
    const mistakes = this.#o.memory?.data.mistakes ?? [];
    if (!this.#o.request || mistakes.length === 0) {
      this.#reply(fail(call, 'No old mistakes to retry: say so happily and offer quiz_me.'));
      return;
    }
    const about = typeof call.args.about === 'string' ? call.args.about.toLowerCase() : '';
    const words = about.split(/\s+/).filter((w) => w.length > 2);
    const matching = words.length
      ? mistakes.find((m) => words.some((w) => m.question.toLowerCase().includes(w)))
      : undefined;
    // The oldest one first: it has waited longest.
    const chosen = matching ?? mistakes[0];
    if (!chosen) return;
    this.#o.request('question', chosen.question);
    // The game asks nothing when the question is not in this pack (another pack, or edited):
    // then forget that mistake and say so, instead of waiting for nothing.
    if (this.#retryTimer !== undefined) this.#t.clearTimeout(this.#retryTimer);
    this.#retryTimer = this.#t.setTimeout(() => {
      this.#retryTimer = undefined;
      if (this.#question) return;
      this.#o.memory?.right(chosen.question);
      this.#say(
        '[GAME] That old question is not in the pack being studied now, so it cannot be asked again. Say so in one short sentence and offer a new question (quiz_me).',
      );
    }, 4_000);
    this.#reply({
      id: call.id,
      name: call.name,
      response: {
        ok: true,
        note: 'The game opens that question again now: wait for it, then ask it like any question, with a cheerful "let’s try this one again".',
      },
    });
  }

  #say(raw: string, open = false) {
    // Muted: nothing goes to the model (and no session is opened).
    if (this.#muted) return;
    this.#touch();
    // Something new from the game: the companion may speak again.
    this.#hushed = false;
    // Every game note repeats the language: one misheard word once made the companion carry on
    // in Spanish.
    const text = this.#inLanguage(raw);
    if (this.#link) {
      if (!this.#linkReady) this.#unconfirmed.push(text);
      this.#link.sendText(text);
      return;
    }
    if (!open && !this.#connecting) return;
    this.#pending.push(text);
    this.#ensureLink(open);
  }

  /** Cuts the companion's voice now and keeps it quiet (see #hushed); the model is told why. */
  #hush(note: string) {
    this.#o.media?.onInterrupted?.();
    this.#freshTurn = true;
    this.#setState({ phase: 'ready', said: '' });
    if (this.#link) this.#link.sendText(this.#inLanguage(note));
    this.#hushed = true;
  }

  /** A game note with the language repeated at its end. */
  #inLanguage(text: string): string {
    return text.startsWith('[GAME]')
      ? `${text} (Speak ${languageName(this.#prompt.language)}.)`
      : text;
  }

  #reply(result: ToolResult) {
    this.#link?.sendToolResults([result]);
  }

  #ensureLink(force: boolean) {
    if (this.#link || this.#connecting) return;
    if (!force && this.#t.now() - this.#failedAt < (this.#o.retryAfterMs ?? 15_000)) return;
    this.#connecting = true;
    this.#setState({ phase: 'connecting', error: undefined });
    const events: LinkEvents = {
      onReady: () => {
        this.#linkReady = true;
        this.#unconfirmed = [];
        this.#retried = false;
        this.#setState({ phase: 'ready' });
      },
      onAudio: (data, rate) => {
        this.#replied();
        if (this.#hushed) return;
        if (this.#state.phase !== 'talking') this.#setState({ phase: 'talking' });
        this.#o.media?.onAudio?.(data, rate);
      },
      onInputText: (text) => {
        // The player talks to it again: it may answer out loud (unless muted, or this is the
        // end of their "be quiet").
        if (!this.#muted && this.#t.now() >= this.#quietUntil) this.#hushed = false;
        // Once per sentence (its later pieces repeat what was heard so far).
        if (!isQuietCommand(this.#heardSinceTurn) && isQuietCommand(this.#heardSinceTurn + text)) {
          this.#o.log?.('live: told to be quiet');
          this.#hush(
            '[GAME] The player asked you to be quiet. Say nothing now and stay quiet until the next game note.',
          );
          this.#quietUntil = this.#t.now() + 3_000;
        }
        this.#heardAt = this.#t.now();
        this.#touch();
        this.#heardSinceTurn += text;
        this.#watchForStall();
        const heard = this.#state.phase === 'talking' ? text : this.#state.heard + text;
        this.#setState({ heard: heard.slice(-200) });
      },
      onOutputText: (text) => {
        if (this.#hushed) return;
        // The words can arrive before the first audio: a new turn starts a new caption.
        const said = this.#freshTurn ? text : this.#state.said + text;
        this.#freshTurn = false;
        this.#setState({ said: said.slice(-300) });
      },
      onToolCall: (call) => {
        this.#replied();
        this.#onToolCall(call);
      },
      onInterrupted: () => {
        this.#o.media?.onInterrupted?.();
        this.#freshTurn = true;
        this.#setState({ phase: 'ready' });
      },
      onTurnComplete: () => {
        this.#notAskedYet = undefined;
        this.#lastTurnAt = this.#t.now();
        this.#freshTurn = true;
        this.#touch();
        this.#remindToSubmit();
        this.#setState({ phase: 'ready', heard: '' });
      },
      onResumable: (handle) => {
        this.#resume = { handle, at: this.#t.now() };
      },
      onClose: (reason, error) => {
        if (this.#link !== link && link !== undefined) return;
        this.#link = undefined;
        this.#connecting = false;
        this.#clearGrading();
        this.#clearHinting();
        const neverReady = !this.#linkReady;
        this.#linkReady = false;
        // It failed before it was set up (a hung or refused connection): try once more at once,
        // with the same notes, before showing an error.
        if (error && neverReady && !this.#retried && !this.#disposed) {
          this.#retried = true;
          // Maybe the old conversation cannot be resumed: start a fresh one.
          this.#resume = undefined;
          this.#o.log?.(`live: setup failed (${reason}), trying again`);
          this.#pending = [...this.#unconfirmed, ...this.#pending];
          this.#unconfirmed = [];
          this.#ensureLink(true);
          return;
        }
        this.#unconfirmed = [];
        if (error) {
          this.#failedAt = this.#t.now();
          this.#o.log?.(`live: session ended: ${reason}`);
        }
        this.#setState(error ? { phase: 'error', error: reason } : { phase: 'off' });
        // Ended on its own (the service's time limit) while a question or lesson is open: go on
        // at once, so the player's answer is still heard (the resume handle keeps the talk).
        if (!error && !neverReady && !this.#disposed && this.busy) {
          this.#o.log?.(`live: session ended (${reason}) with a question open, reconnecting`);
          this.#ensureLink(true);
        }
      },
    };
    let link: LiveLink | undefined;
    const resume = this.#freshResume();
    // A fresh session knows nothing: tell it again about the question or lesson still open.
    const openNote = this.#openNote ? this.#inLanguage(this.#openNote) : undefined;
    if (!resume && this.busy && openNote && !this.#pending.includes(openNote)) {
      this.#pending.unshift(openNote);
    }
    Promise.resolve()
      .then(() =>
        this.#o.connect(
          { ...this.#prompt, memory: this.#o.memory?.promptLines() ?? [] },
          events,
          resume,
        ),
      )
      .then(
        (opened) => {
          link = opened;
          this.#connecting = false;
          if (this.#disposed || this.#state.phase === 'error') {
            opened.close();
            return;
          }
          this.#link = opened;
          this.#linkReady = false;
          for (const text of this.#pending.splice(0)) {
            this.#unconfirmed.push(text);
            opened.sendText(text);
          }
          for (const chunk of this.#pendingAudio.splice(0)) opened.sendAudio(chunk);
        },
        (error: unknown) => {
          this.#connecting = false;
          this.#pending = [];
          this.#pendingAudio = [];
          this.#failedAt = this.#t.now();
          const reason = error instanceof Error ? error.message : String(error);
          this.#o.log?.(`live: could not connect: ${reason}`);
          this.#setState({ phase: 'error', error: reason });
        },
      );
  }

  /** Something happened: push back the quiet-close. */
  #touch() {
    if (this.#idleTimer !== undefined) this.#t.clearTimeout(this.#idleTimer);
    this.#idleTimer = this.#t.setTimeout(() => {
      this.#idleTimer = undefined;
      if (this.busy || this.#grading) {
        this.#touch();
        return;
      }
      this.#link?.close();
    }, this.#idleMs());
  }

  /** The resume handle, while it is still good (handles last a while after a session ends). */
  #freshResume(): string | undefined {
    const resume = this.#resume;
    if (!resume || this.#t.now() - resume.at > RESUME_FOR_MS) return undefined;
    return resume.handle;
  }

  #idleMs(): number {
    return this.#gamePlaying
      ? (this.#o.playingIdleCloseMs ?? 240_000)
      : (this.#o.idleCloseMs ?? 90_000);
  }

  /**
   * A game moment: the companion may say one short line, only when a session is already open
   * (a reaction never opens one), nothing else is going on, and not too often.
   */
  #onMoment(moment: MomentMessage) {
    if (moment.name === 'play.started') this.#gamePlaying = true;
    if (moment.name === 'play.stopped') this.#gamePlaying = false;
    if (!this.#o.reactToGame) return;
    const note = reactionNote(moment);
    if (!note) return;
    if (this.#reactTimer !== undefined) this.#t.clearTimeout(this.#reactTimer);
    // A death or a bench usually opens a question in the same moment: wait a little, and react
    // only if nothing came.
    const wait = moment.name === 'player.died' || moment.name === 'player.rested' ? 1_500 : 300;
    this.#reactTimer = this.#t.setTimeout(() => {
      this.#reactTimer = undefined;
      const now = this.#t.now();
      const quiet =
        this.#link !== undefined &&
        this.#state.phase === 'ready' &&
        !this.#question &&
        !this.#lesson &&
        !this.#grading &&
        now - this.#lastTurnAt > 3_000 &&
        now - this.#reactedAt > (this.#o.reactEveryMs ?? 45_000);
      if (!quiet) return;
      this.#reactedAt = now;
      this.#o.log?.(`live: react to ${moment.name}`);
      this.#say(note);
    }, wait);
  }

  #clearGrading() {
    if (this.#grading) {
      this.#t.clearTimeout(this.#grading.timer);
      // The session ended before the grade came: react to it like a button answer.
      this.#answeredByVoice.delete(this.#grading.challengeId);
    }
    this.#grading = undefined;
  }

  #clearHinting() {
    if (this.#hinting) this.#t.clearTimeout(this.#hinting.timer);
    this.#hinting = undefined;
  }

  #setState(change: {
    phase?: LivePhase;
    heard?: string;
    said?: string;
    error?: string | undefined;
    muted?: boolean;
  }) {
    const { error, ...rest } = { ...this.#state, ...change };
    const next: LiveState = error === undefined ? rest : { ...rest, error };
    this.#state = next;
    this.#o.onState?.(next);
  }
}

function fail(call: ToolCall, error: string): ToolResult {
  return { id: call.id, name: call.name, response: { error } };
}

function reasonNote(reason: string): string {
  switch (reason) {
    case 'player.died':
      return ' because the player just died in the game (be kind about it)';
    case 'player.rested':
      return ' at a bench';
    case 'boss.started':
      return ' just before a boss fight';
    case 'area.entered':
      return ' as the player entered a new area';
    case 'player.asked':
      return ' because the player asked for one';
    case 'warm-up':
      return ' as a warm-up before playing';
    case 'study-break':
      return ' during a study break';
    default:
      return '';
  }
}

/** The game's grade, for the model. */
function gradeReport(
  feedback: FeedbackMessage,
  question: OpenQuestion | undefined,
): Record<string, unknown> {
  const view = question?.challenge.view;
  return {
    correct: feedback.correct,
    ...(view ? { rightAnswer: answerText(feedback.correctAnswer, view) } : {}),
    explanation: feedback.explanation,
    ...(feedback.rewards.length
      ? { rewards: feedback.rewards.map((r) => `${r.amount} ${r.name}`).join(', ') }
      : {}),
    ...(feedback.learnMore ? { lessonPart: feedback.learnMore.body.slice(0, 1500) } : {}),
  };
}
