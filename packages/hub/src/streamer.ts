import {
  answerChoice,
  ChatVotes,
  channelName,
  choiceAnswer,
  votableChoices,
} from '@game-learning/core';
import type {
  AnswerMessage,
  ChallengeMessage,
  ChatVotesMessage,
  HubToClient,
} from '@game-learning/protocol';
import { type ChatSource, type ChatStatus, TwitchChat } from './twitch-chat.ts';

/** Streamer mode settings (see settings.ts). */
export interface StreamerOptions {
  enabled: boolean;
  /** Twitch channel: a name, "#name" or a channel link. */
  channel: string;
  /** Chat's majority is sent as the answer when the time runs out (if the player did not answer). */
  chatDecides: boolean;
  /** Show the 3 viewers with the most right answers. */
  topChatters: boolean;
  /** With "chat decides" and no answer time limit: seconds chat has to vote. */
  voteSeconds: number;
  /** Tests: where the Twitch IRC WebSocket is (default: Twitch). */
  ircUrl?: string;
}

export interface StreamerChatDeps {
  /** Sends a message to every screen. */
  send(message: HubToClient): void;
  /** Gives an answer for the player ("chat decides"). */
  answer(message: AnswerMessage): void;
  /** Opens the chat of a channel (default: Twitch). */
  source?: (channel: string) => ChatSource;
  log?: (message: string) => void;
}

/** At most this often a vote update goes to the screens (busy chats send many votes). */
const UPDATE_MS = 250;

/**
 * Streamer mode: the streamer's Twitch chat votes on each question (multiple choice and
 * true/false). It follows the questions and answers the hub sends to screens, counts votes
 * (ChatVotes, in core) and sends "chat.votes" updates. Nothing is stored: scores live for the
 * session only. With "chat decides", chat's majority is answered when the time runs out.
 */
export class StreamerChat {
  readonly #deps: StreamerChatDeps;
  readonly #log: (message: string) => void;
  #options: StreamerOptions;
  #channel = '';
  #source: ChatSource | undefined;
  #status: ChatStatus = 'offline';
  #votes = new ChatVotes();
  #challenge: ChallengeMessage | undefined;
  #decideTimer: ReturnType<typeof setTimeout> | undefined;
  #updateTimer: ReturnType<typeof setTimeout> | undefined;
  #decided = false;

  constructor(options: StreamerOptions, deps: StreamerChatDeps) {
    this.#deps = deps;
    this.#log = deps.log ?? (() => {});
    this.#options = options;
    this.#connect();
  }

  /** The channel being read ('' when off). */
  get channel(): string {
    return this.#channel;
  }

  /** New settings: (re)connects or disconnects as needed. Chat's score stays. */
  update(options: StreamerOptions): void {
    const before = { channel: this.#wanted(), ircUrl: this.#options.ircUrl };
    this.#options = options;
    if (this.#wanted() !== before.channel || options.ircUrl !== before.ircUrl) this.#connect();
    if (!options.chatDecides) clearTimeout(this.#decideTimer);
  }

  stop(): void {
    this.#disconnect();
  }

  /** Every message the hub sends to screens: questions open a vote, feedback closes it. */
  observe(message: HubToClient): void {
    if (!this.#source) return;
    if (message.type === 'challenge') this.#open(message);
    else if (message.type === 'feedback') this.#settle(message.challengeId, message.correctAnswer);
  }

  /** The channel to read, '' when streamer mode is off or the name is not valid. */
  #wanted(): string {
    return this.#options.enabled ? channelName(this.#options.channel) : '';
  }

  #connect() {
    this.#disconnect();
    const channel = this.#wanted();
    if (!channel) {
      if (this.#options.enabled) this.#log('streamer: no valid Twitch channel name; chat is off');
      return;
    }
    this.#channel = channel;
    const source =
      this.#deps.source?.(channel) ??
      new TwitchChat({
        channel,
        log: this.#log,
        ...(this.#options.ircUrl ? { url: this.#options.ircUrl } : {}),
      });
    this.#source = source;
    this.#log(`streamer: chat votes from twitch.tv/${channel}`);
    source.start({
      line: (line) => {
        if (source !== this.#source) return;
        if (this.#votes.vote(line)) this.#scheduleUpdate();
      },
      status: (status) => {
        if (source !== this.#source) return;
        this.#status = status;
        if (this.#votes.challengeId) this.#scheduleUpdate();
      },
    });
  }

  #disconnect() {
    clearTimeout(this.#decideTimer);
    this.#cancelUpdate();
    this.#source?.stop();
    this.#source = undefined;
    this.#channel = '';
    this.#status = 'offline';
    this.#votes.cancel();
    this.#challenge = undefined;
  }

  #open(challenge: ChallengeMessage) {
    clearTimeout(this.#decideTimer);
    this.#cancelUpdate();
    const choices = votableChoices(challenge.view);
    this.#votes.start(challenge.id, choices);
    this.#challenge = choices > 0 ? challenge : undefined;
    this.#decided = false;
    if (!this.#challenge) return;
    if (this.#options.chatDecides) {
      // The engine's own time-out comes one second later (its grace), so chat answers first.
      const ms = this.#decideSeconds(challenge) * 1000;
      this.#decideTimer = setTimeout(() => this.#decide(challenge), ms);
      this.#decideTimer.unref?.();
    }
    this.#send();
  }

  #decideSeconds(challenge: ChallengeMessage): number {
    return challenge.timeLimitSeconds ?? this.#options.voteSeconds;
  }

  /** Time is up and the player did not answer: send chat's majority (if chat voted). */
  #decide(challenge: ChallengeMessage) {
    if (this.#votes.challengeId !== challenge.id) return;
    const majority = this.#votes.majority();
    const answer = majority === undefined ? undefined : choiceAnswer(challenge.view, majority);
    if (!answer) return;
    this.#decided = true;
    this.#log(`streamer: chat decides: choice ${(majority ?? 0) + 1}`);
    this.#deps.answer({ type: 'answer', challengeId: challenge.id, answer });
  }

  #settle(challengeId: string, correctAnswer: Parameters<typeof answerChoice>[0]) {
    if (this.#votes.challengeId !== challengeId) return;
    clearTimeout(this.#decideTimer);
    this.#cancelUpdate();
    const tally = this.#votes.tally();
    const result = this.#votes.settle(challengeId, answerChoice(correctAnswer));
    if (!result) return;
    this.#send(tally, {
      ...(result.majority !== undefined ? { majority: result.majority } : {}),
      right: result.right,
      ...(this.#decided ? { decided: true } : {}),
    });
    this.#challenge = undefined;
  }

  #cancelUpdate() {
    clearTimeout(this.#updateTimer);
    this.#updateTimer = undefined;
  }

  #scheduleUpdate() {
    if (this.#updateTimer) return;
    this.#updateTimer = setTimeout(() => {
      this.#updateTimer = undefined;
      this.#send();
    }, UPDATE_MS);
    this.#updateTimer.unref?.();
  }

  #send(tally = this.#votes.tally(), result?: ChatVotesMessage['result']) {
    const challenge = this.#challenge;
    if (!challenge) return;
    const decides = this.#options.chatDecides;
    this.#deps.send({
      type: 'chat.votes',
      challengeId: challenge.id,
      channel: this.#channel,
      status: this.#status,
      counts: tally.counts,
      voters: tally.voters,
      decides,
      ...(decides ? { decideSeconds: this.#decideSeconds(challenge) } : {}),
      ...(result ? { result } : {}),
      score: this.#votes.score,
      ...(this.#options.topChatters
        ? { top: this.#votes.top(3).map((c) => ({ name: c.name.slice(0, 64), right: c.right })) }
        : {}),
    });
  }
}
