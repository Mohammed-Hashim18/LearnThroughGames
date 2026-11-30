import type { Answer, ChallengeView } from '@game-learning/protocol';

/**
 * Streamer mode: viewers in the streamer's Twitch chat vote on the question on screen by typing
 * 1-4 (or !1, A-D). This file is the pure part: reading IRC lines, reading votes, counting them
 * and keeping the chat's score for the session. No network here (the hub owns the connection),
 * so it is easy to test and runs anywhere.
 */

/** One IRC line, split into its parts (IRCv3 tags included). */
export interface IrcMessage {
  tags: Record<string, string>;
  /** "nick!user@host" or a server name; undefined when the line has none. */
  prefix?: string;
  command: string;
  params: string[];
}

/** Reads one IRC line ("@tags :prefix COMMAND params :trailing"); undefined when it is not one. */
export function parseIrcLine(raw: string): IrcMessage | undefined {
  let line = raw.replace(/[\r\n]+$/, '');
  if (!line.trim()) return undefined;
  const tags: Record<string, string> = {};
  if (line.startsWith('@')) {
    const space = line.indexOf(' ');
    if (space < 0) return undefined;
    for (const pair of line.slice(1, space).split(';')) {
      if (!pair) continue;
      const eq = pair.indexOf('=');
      const key = eq < 0 ? pair : pair.slice(0, eq);
      tags[key] = eq < 0 ? '' : unescapeTag(pair.slice(eq + 1));
    }
    line = line.slice(space + 1).trimStart();
  }
  let prefix: string | undefined;
  if (line.startsWith(':')) {
    const space = line.indexOf(' ');
    if (space < 0) return undefined;
    prefix = line.slice(1, space);
    line = line.slice(space + 1).trimStart();
  }
  const params: string[] = [];
  let command = '';
  while (line.length > 0) {
    if (line.startsWith(':') && command) {
      params.push(line.slice(1));
      break;
    }
    const space = line.indexOf(' ');
    const word = space < 0 ? line : line.slice(0, space);
    if (!command) command = word.toUpperCase();
    else params.push(word);
    line = space < 0 ? '' : line.slice(space + 1).trimStart();
  }
  if (!command) return undefined;
  return { tags, ...(prefix !== undefined ? { prefix } : {}), command, params };
}

/** IRCv3 tag values escape ; space \ CR LF (https://ircv3.net/specs/extensions/message-tags). */
function unescapeTag(value: string): string {
  return value.replace(/\\(.?)/g, (_, c: string) => {
    if (c === ':') return ';';
    if (c === 's') return ' ';
    if (c === 'r') return '\r';
    if (c === 'n') return '\n';
    return c; // "\\" → "\", an unknown escape → the character, a lone "\" at the end → ""
  });
}

/** A chat message from one viewer. */
export interface ChatLine {
  /** Stable per viewer (the Twitch user id when the tags have it, else the login name). */
  user: string;
  /** Name to show (display-name tag, else the login name). */
  name: string;
  text: string;
  /** Channel without "#", lowercase. */
  channel: string;
}

/** A PRIVMSG as a chat line; undefined for anything else. */
export function chatLineFromIrc(message: IrcMessage): ChatLine | undefined {
  if (message.command !== 'PRIVMSG' || message.params.length < 2) return undefined;
  const login = (message.prefix ?? '').split('!')[0]?.toLowerCase() ?? '';
  const user = message.tags['user-id'] || login;
  if (!user) return undefined;
  let text = message.params[1] ?? '';
  // "/me waves" arrives as a CTCP ACTION.
  const ctcp = String.fromCharCode(1);
  if (text.startsWith(`${ctcp}ACTION `)) text = text.slice(8).split(ctcp)[0] ?? '';
  return {
    user,
    name: message.tags['display-name']?.trim() || login || user,
    text,
    channel: (message.params[0] ?? '').replace(/^#/, '').toLowerCase(),
  };
}

/**
 * A Twitch channel name from what the streamer typed: "Name", "#name" or a channel link.
 * Empty when it is not a valid name (4-25 letters, digits or _).
 */
export function channelName(input: string): string {
  let name = input.trim();
  const link = /twitch\.tv\/([^/?#\s]+)/i.exec(name);
  if (link) name = link[1] ?? '';
  name = name.replace(/^[#@]/, '').toLowerCase();
  return /^[a-z0-9_]{3,25}$/.test(name) ? name : '';
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/**
 * The choice a chat message votes for (0-based), or undefined when it is not a vote.
 * Votes: "2", "!2", "B", "!b", Arabic-Indic digits ("٢"); the whole message must be the vote
 * (so "I have 2 cats" is not one). True/false questions also take "true"/"false"/"t"/"f".
 */
export function parseVote(text: string, choices: number): number | undefined {
  let vote = text
    .trim()
    .replace(/[​-‏؜﻿]/g, '')
    .replace(/^!\s*/, '')
    .replace(/[.!)]+$/, '')
    .toLowerCase();
  vote = vote.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
  vote = vote.replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)));
  let index: number | undefined;
  if (choices === 2 && ['true', 't', 'صح'].includes(vote)) index = 0;
  else if (choices === 2 && ['false', 'f', 'خطأ', 'خطا'].includes(vote)) index = 1;
  else if (/^[1-9]$/.test(vote)) index = Number(vote) - 1;
  else if (/^[a-i]$/.test(vote)) index = vote.charCodeAt(0) - 97;
  return index !== undefined && index < choices ? index : undefined;
}

/** How many choices chat can vote on for a question; 0 when chat cannot vote on its kind. */
export function votableChoices(view: ChallengeView): number {
  if (view.kind === 'multiple-choice') return view.choices.length;
  if (view.kind === 'true-false') return 2;
  return 0;
}

/** The choice index an answer means (true = 0, false = 1); undefined for other kinds. */
export function answerChoice(answer: Answer): number | undefined {
  if (answer.kind === 'choice') return answer.index;
  if (answer.kind === 'boolean') return answer.value ? 0 : 1;
  return undefined;
}

/** The answer for a choice index, in the question's kind. */
export function choiceAnswer(view: ChallengeView, index: number): Answer | undefined {
  if (view.kind === 'multiple-choice') return { kind: 'choice', index };
  if (view.kind === 'true-false') return { kind: 'boolean', value: index === 0 };
  return undefined;
}

/** How a round ended for chat. */
export interface ChatRoundResult {
  /** The choice most viewers voted for; undefined when nobody voted. */
  majority: number | undefined;
  /** Chat's majority was the right answer. */
  right: boolean;
}

export interface Chatter {
  name: string;
  right: number;
}

/**
 * Votes for the question on screen and chat's score for the session (kept in memory only).
 * Each viewer's first vote per question counts; later messages do not change it.
 */
export class ChatVotes {
  #round: { id: string; choices: number; votes: Map<string, number>; order: number[] } | undefined;
  #rounds = 0;
  #right = 0;
  #chatters = new Map<string, Chatter>();

  /** A new question: votes start from zero. `choices` = 0 means chat cannot vote on it. */
  start(challengeId: string, choices: number): void {
    this.#round =
      choices > 0 ? { id: challengeId, choices, votes: new Map(), order: [] } : undefined;
  }

  /** The question being voted on, if any. */
  get challengeId(): string | undefined {
    return this.#round?.id;
  }

  /** Reads a chat line; true when it was counted as a (first) vote. */
  vote(line: Pick<ChatLine, 'user' | 'name' | 'text'>): boolean {
    const round = this.#round;
    if (!round || round.votes.has(line.user)) return false;
    const index = parseVote(line.text, round.choices);
    if (index === undefined) return false;
    round.votes.set(line.user, index);
    round.order.push(index);
    const chatter = this.#chatters.get(line.user);
    if (chatter) chatter.name = line.name;
    else this.#chatters.set(line.user, { name: line.name, right: 0 });
    return true;
  }

  /** Votes per choice, and how many viewers voted. */
  tally(): { counts: number[]; voters: number } {
    const round = this.#round;
    if (!round) return { counts: [], voters: 0 };
    const counts = Array.from({ length: round.choices }, () => 0);
    for (const index of round.votes.values()) counts[index] = (counts[index] ?? 0) + 1;
    return { counts, voters: round.votes.size };
  }

  /** The choice with the most votes; a tie goes to the one that got there first. */
  majority(): number | undefined {
    const round = this.#round;
    if (!round || round.order.length === 0) return undefined;
    const counts = new Map<number, number>();
    let best: number | undefined;
    let bestCount = 0;
    for (const index of round.order) {
      const count = (counts.get(index) ?? 0) + 1;
      counts.set(index, count);
      if (count > bestCount) {
        best = index;
        bestCount = count;
      }
    }
    return best;
  }

  /**
   * The answer is known: scores the round and closes it. Rounds nobody voted in do not count
   * for the score. Undefined when there was no round for this question.
   */
  settle(challengeId: string, correct: number | undefined): ChatRoundResult | undefined {
    const round = this.#round;
    if (!round || round.id !== challengeId) return undefined;
    const majority = this.majority();
    const right = majority !== undefined && majority === correct;
    if (round.votes.size > 0) {
      this.#rounds++;
      if (right) this.#right++;
      for (const [user, index] of round.votes) {
        const chatter = this.#chatters.get(user);
        if (chatter && index === correct) chatter.right++;
      }
    }
    this.#round = undefined;
    return { majority, right };
  }

  /** Closes the round without scoring it (e.g. the question was put off). */
  cancel(): void {
    this.#round = undefined;
  }

  /** Chat's score this session: rounds where the majority was right, of rounds with votes. */
  get score(): { right: number; rounds: number } {
    return { right: this.#right, rounds: this.#rounds };
  }

  /** Viewers with the most right answers this session (at least one right). */
  top(n = 3): Chatter[] {
    return [...this.#chatters.values()]
      .filter((c) => c.right > 0)
      .sort((a, b) => b.right - a.right)
      .slice(0, n)
      .map((c) => ({ ...c }));
  }
}
