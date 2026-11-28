import type { ChallengeView } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import {
  answerChoice,
  ChatVotes,
  channelName,
  chatLineFromIrc,
  choiceAnswer,
  parseIrcLine,
  parseVote,
  votableChoices,
} from './chat-votes.ts';

/** A raw IRC line as a chat line (undefined when it is not one). */
function chat(raw: string) {
  const m = parseIrcLine(raw);
  return m && chatLineFromIrc(m);
}

describe('parseIrcLine', () => {
  it('reads a Twitch PRIVMSG with tags', () => {
    const line =
      '@badge-info=;badges=;color=#FF0000;display-name=Cool_Viewer;emotes=;id=abc;mod=0;user-id=12345 :cool_viewer!cool_viewer@cool_viewer.tmi.twitch.tv PRIVMSG #somechannel :!2\r\n';
    const m = parseIrcLine(line);
    expect(m?.command).toBe('PRIVMSG');
    expect(m?.prefix).toBe('cool_viewer!cool_viewer@cool_viewer.tmi.twitch.tv');
    expect(m?.params).toEqual(['#somechannel', '!2']);
    expect(m?.tags['display-name']).toBe('Cool_Viewer');
    expect(m?.tags.badges).toBe('');
    expect(m && chatLineFromIrc(m)).toEqual({
      user: '12345',
      name: 'Cool_Viewer',
      text: '!2',
      channel: 'somechannel',
    });
  });

  it('unescapes tag values', () => {
    const m = parseIrcLine('@display-name=a\\sb\\:c\\\\d;flag :x PRIVMSG #c :hi');
    expect(m?.tags['display-name']).toBe('a b;c\\d');
    expect(m?.tags.flag).toBe('');
  });

  it('reads PING, numeric replies and a trailing part with colons and spaces', () => {
    expect(parseIrcLine('PING :tmi.twitch.tv')).toEqual({
      tags: {},
      command: 'PING',
      params: ['tmi.twitch.tv'],
    });
    const welcome = parseIrcLine(':tmi.twitch.tv 001 justinfan123 :Welcome, GLHF!');
    expect(welcome?.command).toBe('001');
    expect(welcome?.params).toEqual(['justinfan123', 'Welcome, GLHF!']);
    const m = parseIrcLine(':u!u@u PRIVMSG #c :a: b :c');
    expect(m?.params[1]).toBe('a: b :c');
  });

  it('ignores empty or broken lines', () => {
    expect(parseIrcLine('')).toBeUndefined();
    expect(parseIrcLine('\r\n')).toBeUndefined();
    expect(parseIrcLine('@only-tags')).toBeUndefined();
    expect(parseIrcLine(':only-prefix')).toBeUndefined();
  });

  it('uses the login name without tags, and reads /me messages', () => {
    const line = chat(':Viewer!viewer@x PRIVMSG #Chan :\u0001ACTION 3\u0001');
    expect(line).toEqual({ user: 'viewer', name: 'viewer', text: '3', channel: 'chan' });
    expect(chat(':tmi.twitch.tv NOTICE #c :hello')).toBeUndefined();
  });
});

describe('parseVote', () => {
  it('reads numbers, !numbers and letters', () => {
    expect(parseVote('1', 4)).toBe(0);
    expect(parseVote(' !3 ', 4)).toBe(2);
    expect(parseVote('! 4', 4)).toBe(3);
    expect(parseVote('B', 4)).toBe(1);
    expect(parseVote('!d', 4)).toBe(3);
    expect(parseVote('2!', 4)).toBe(1);
  });

  it('reads Arabic-Indic digits', () => {
    expect(parseVote('٢', 4)).toBe(1);
    expect(parseVote('!۳', 4)).toBe(2);
  });

  it('refuses choices that do not exist and ordinary messages', () => {
    expect(parseVote('5', 4)).toBeUndefined();
    expect(parseVote('e', 4)).toBeUndefined();
    expect(parseVote('0', 4)).toBeUndefined();
    expect(parseVote('I have 2 cats', 4)).toBeUndefined();
    expect(parseVote('12', 4)).toBeUndefined();
    expect(parseVote('', 4)).toBeUndefined();
  });

  it('takes true/false words only for two-choice questions', () => {
    expect(parseVote('true', 2)).toBe(0);
    expect(parseVote('F', 2)).toBe(1);
    expect(parseVote('صح', 2)).toBe(0);
    expect(parseVote('true', 4)).toBeUndefined();
    expect(parseVote('3', 2)).toBeUndefined();
  });
});

describe('channelName', () => {
  it('accepts names, #names and links', () => {
    expect(channelName('SomeStreamer')).toBe('somestreamer');
    expect(channelName(' #some_streamer ')).toBe('some_streamer');
    expect(channelName('https://www.twitch.tv/Some_Streamer?x=1')).toBe('some_streamer');
  });
  it('refuses what cannot be a channel', () => {
    expect(channelName('')).toBe('');
    expect(channelName('two words')).toBe('');
    expect(channelName('a'.repeat(26))).toBe('');
  });
});

describe('question kinds', () => {
  it('maps choices to answers both ways', () => {
    const mc: ChallengeView = { kind: 'multiple-choice', prompt: 'p', choices: ['a', 'b', 'c'] };
    const tf: ChallengeView = { kind: 'true-false', prompt: 'p' };
    expect(votableChoices(mc)).toBe(3);
    expect(votableChoices(tf)).toBe(2);
    expect(votableChoices({ kind: 'typed', prompt: 'p' })).toBe(0);
    expect(choiceAnswer(mc, 2)).toEqual({ kind: 'choice', index: 2 });
    expect(choiceAnswer(tf, 1)).toEqual({ kind: 'boolean', value: false });
    expect(answerChoice({ kind: 'boolean', value: true })).toBe(0);
    expect(answerChoice({ kind: 'choice', index: 3 })).toBe(3);
    expect(answerChoice({ kind: 'text', value: 'x' })).toBeUndefined();
  });
});

describe('ChatVotes', () => {
  const v = (user: string, text: string) => ({ user, name: user.toUpperCase(), text });

  it('counts the first vote per viewer per question', () => {
    const votes = new ChatVotes();
    votes.start('q1', 4);
    expect(votes.vote(v('a', '1'))).toBe(true);
    expect(votes.vote(v('a', '2'))).toBe(false); // changed their mind: too late
    expect(votes.vote(v('b', '!2'))).toBe(true);
    expect(votes.vote(v('c', 'hello'))).toBe(false);
    expect(votes.vote(v('c', 'B'))).toBe(true);
    expect(votes.tally()).toEqual({ counts: [1, 2, 0, 0], voters: 3 });
    expect(votes.majority()).toBe(1);
  });

  it('breaks a tie in favour of the choice that got there first', () => {
    const votes = new ChatVotes();
    votes.start('q1', 3);
    votes.vote(v('a', '3'));
    votes.vote(v('b', '1'));
    votes.vote(v('c', '1'));
    votes.vote(v('d', '3'));
    expect(votes.majority()).toBe(0);
  });

  it('keeps the session score and the top chatters', () => {
    const votes = new ChatVotes();
    votes.start('q1', 4);
    votes.vote(v('a', '1'));
    votes.vote(v('b', '1'));
    votes.vote(v('c', '2'));
    expect(votes.settle('q1', 0)).toEqual({ majority: 0, right: true });

    votes.start('q2', 2);
    votes.vote(v('c', 'true'));
    votes.vote(v('a', 'false'));
    votes.vote(v('d', 'false'));
    expect(votes.settle('q2', 0)).toEqual({ majority: 1, right: false });

    // Nobody voted: not counted.
    votes.start('q3', 4);
    expect(votes.settle('q3', 1)).toEqual({ majority: undefined, right: false });

    expect(votes.score).toEqual({ right: 1, rounds: 2 });
    expect(votes.top()).toEqual([
      { name: 'A', right: 1 },
      { name: 'B', right: 1 },
      { name: 'C', right: 1 },
    ]);
    expect(votes.top(1)).toHaveLength(1);
  });

  it('ignores votes without a round, settling another question, and unvotable kinds', () => {
    const votes = new ChatVotes();
    expect(votes.vote(v('a', '1'))).toBe(false);
    votes.start('q1', 0);
    expect(votes.challengeId).toBeUndefined();
    votes.start('q2', 4);
    expect(votes.settle('other', 0)).toBeUndefined();
    expect(votes.challengeId).toBe('q2');
    votes.cancel();
    expect(votes.vote(v('a', '1'))).toBe(false);
  });
});
