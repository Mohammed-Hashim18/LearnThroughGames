import type { Answer, ChallengeMessage, HubToClient } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { type ConductorOptions, isQuietCommand, LiveConductor } from './conductor.ts';
import type { LinkEvents, LiveLink, ToolResult } from './link.ts';
import { CompanionMemory } from './memory.ts';
import type { PromptOptions } from './prompt.ts';

class FakeTimers {
  t = 0;
  #next = 1;
  readonly tasks = new Map<number, { at: number; fn: () => void }>();
  setTimeout = (fn: () => void, ms: number) => {
    const id = this.#next++;
    this.tasks.set(id, { at: this.t + ms, fn });
    return id;
  };
  clearTimeout = (id: unknown) => void this.tasks.delete(id as number);
  now = () => this.t;
  advance(ms: number) {
    this.t += ms;
    for (const [id, task] of [...this.tasks].sort((a, b) => a[1].at - b[1].at)) {
      if (task.at <= this.t && this.tasks.has(id)) {
        this.tasks.delete(id);
        task.fn();
      }
    }
  }
}

class FakeLink implements LiveLink {
  texts: string[] = [];
  results: ToolResult[] = [];
  audio: string[] = [];
  closed = false;
  constructor(readonly events: LinkEvents) {}
  sendAudio(data: string) {
    this.audio.push(data);
  }
  sendText(text: string) {
    this.texts.push(text);
  }
  sendToolResults(results: ToolResult[]) {
    this.results.push(...results);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.events.onClose?.('done', false);
  }
}

const challenge = (over: Partial<ChallengeMessage> = {}): ChallengeMessage => ({
  type: 'challenge',
  id: 'q1',
  reason: 'player.died',
  language: 'ar',
  view: {
    kind: 'multiple-choice',
    prompt: 'Which organ pumps blood?',
    choices: ['Lungs', 'Heart', 'Liver'],
  },
  offer: [],
  ...over,
});

const feedback = (correct: boolean, id = 'q1'): HubToClient => ({
  type: 'feedback',
  challengeId: id,
  correct,
  correctAnswer: { kind: 'choice', index: 1 },
  explanation: 'The heart is a muscle that pumps blood.',
  rewards: correct ? [{ kind: 'xp', name: 'xp', amount: 10 }] : [],
});

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(over: Partial<ConductorOptions> = {}) {
  const timers = new FakeTimers();
  const links: FakeLink[] = [];
  const prompts: PromptOptions[] = [];
  const resumes: (string | undefined)[] = [];
  const answers: [string, Answer][] = [];
  const hints: string[] = [];
  const lessonsDone: string[] = [];
  const conductor = new LiveConductor({
    connect: (prompt, events, resume) => {
      prompts.push(prompt);
      resumes.push(resume);
      const link = new FakeLink(events);
      links.push(link);
      return link;
    },
    answer: (id, a) => answers.push([id, a]),
    hint: (id) => hints.push(id),
    lessonDone: (id) => lessonsDone.push(id),
    teachLessons: true,
    speakFacts: false,
    keepPlaying: false,
    timers,
    ...over,
  });
  return { conductor, timers, links, prompts, resumes, answers, hints, lessonsDone };
}

describe('LiveConductor', () => {
  it('opens a session when a question arrives and asks the model to read it', async () => {
    const { conductor, links, prompts } = setup();
    conductor.hub({
      type: 'state',
      games: [{ integrationId: 'hk', gameName: 'Hollow Knight', effects: [], playing: true }],
      xp: 0,
      streak: 0,
      pack: { id: 'p', title: 'Amazing animals', questions: 3 },
    });
    expect(links).toHaveLength(0); // nothing to talk about yet
    conductor.hub(challenge());
    await flush();
    expect(links).toHaveLength(1);
    expect(prompts[0]).toMatchObject({
      language: 'ar',
      gameName: 'Hollow Knight',
      packTitle: 'Amazing animals',
    });
    const note = links[0]?.texts[0] ?? '';
    expect(note).toContain('[GAME]');
    expect(note).toContain('Which organ pumps blood?');
    expect(note).toContain('2. Heart');
    expect(note).toContain('died');
  });

  it('hands a spoken answer to the hub and reports the grade back as the tool result', async () => {
    const { conductor, links, answers } = setup();
    conductor.hub(challenge());
    await flush();
    const link = links[0] as FakeLink;
    link.events.onToolCall?.({ id: 'c1', name: 'submit_answer', args: { choice: 2 } });
    expect(answers).toEqual([['q1', { kind: 'choice', index: 1 }]]);
    expect(link.results).toHaveLength(0); // waits for the engine
    conductor.hub(feedback(true));
    expect(link.results).toEqual([
      {
        id: 'c1',
        name: 'submit_answer',
        response: expect.objectContaining({
          correct: true,
          rightAnswer: '2. Heart',
          rewards: '10 xp',
        }),
      },
    ]);
    // Not told a second time as a note.
    expect(link.texts).toHaveLength(1);
  });

  it('refuses answers that do not fit, without bothering the hub', async () => {
    const { conductor, links, answers } = setup();
    conductor.hub(challenge());
    await flush();
    const link = links[0] as FakeLink;
    link.events.onToolCall?.({ id: 'c1', name: 'submit_answer', args: { choice: 7 } });
    expect(answers).toHaveLength(0);
    expect(link.results[0]?.response).toEqual({ error: 'choice must be a number from 1 to 3' });
  });

  it('refuses to answer when no question is open', async () => {
    const { conductor, links, answers } = setup();
    conductor.talk();
    await flush();
    links[0]?.events.onToolCall?.({ id: 'c1', name: 'submit_answer', args: { choice: 1 } });
    expect(answers).toHaveLength(0);
    expect(links[0]?.results[0]?.response).toEqual({ error: 'No question is open right now.' });
  });

  it('tells the model when the game never graded the answer', async () => {
    const { conductor, links, timers } = setup({ feedbackTimeoutMs: 1000 });
    conductor.hub(challenge());
    await flush();
    links[0]?.events.onToolCall?.({ id: 'c1', name: 'submit_answer', args: { choice: 2 } });
    timers.advance(1001);
    expect(links[0]?.results[0]?.response).toMatchObject({
      error: expect.stringContaining('did not answer'),
    });
  });

  it('tells the model about an answer given with the buttons', async () => {
    const { conductor, links } = setup();
    conductor.hub(challenge());
    await flush();
    conductor.hub(feedback(false));
    expect(links[0]?.texts[1]).toContain('answered on screen and was wrong');
    expect(links[0]?.texts[1]).toContain('2. Heart');
  });

  it('gets a hint from the hub for the model', async () => {
    const { conductor, links, hints } = setup();
    conductor.hub(challenge({ hints: 2 }));
    await flush();
    links[0]?.events.onToolCall?.({ id: 'h1', name: 'get_hint', args: {} });
    expect(hints).toEqual(['q1']);
    conductor.hub({ type: 'hint', challengeId: 'q1', removeChoices: [0], remaining: 1 });
    expect(links[0]?.results[0]?.response).toMatchObject({
      removedWrongChoices: ['1. Lungs'],
      hintsLeft: 1,
    });
    // The removed choice can no longer be picked.
    links[0]?.events.onToolCall?.({ id: 'c1', name: 'submit_answer', args: { choice: 1 } });
    expect(links[0]?.results[1]?.response).toMatchObject({
      error: expect.stringContaining('removed'),
    });
  });

  it('does not ask the hub for hints the question does not have', async () => {
    const { conductor, links, hints } = setup();
    conductor.hub(challenge());
    await flush();
    links[0]?.events.onToolCall?.({ id: 'h1', name: 'get_hint', args: {} });
    expect(hints).toHaveLength(0);
    expect(links[0]?.results[0]?.response).toEqual({ error: 'This question has no hints.' });
  });

  it('teaches a lesson and moves on when the player is ready', async () => {
    const { conductor, links, lessonsDone } = setup();
    conductor.hub({
      type: 'lesson',
      id: 'L1',
      reason: 'player.rested',
      language: 'en',
      title: 'The heart',
      body: 'The heart pumps blood.',
    });
    await flush();
    expect(links[0]?.texts[0]).toContain('Teach this short lesson');
    expect(conductor.busy).toBe(true);
    links[0]?.events.onToolCall?.({ id: 'd1', name: 'lesson_done', args: {} });
    expect(lessonsDone).toEqual(['L1']);
    expect(conductor.busy).toBe(false);
  });

  it('leaves lessons to the screen when teaching is off', async () => {
    const { conductor, links } = setup({ teachLessons: false });
    conductor.hub({
      type: 'lesson',
      id: 'L1',
      reason: 'player.rested',
      language: 'en',
      title: 'T',
      body: 'B',
    });
    await flush();
    expect(links).toHaveLength(0);
  });

  it('says facts only when asked to and a session is already open', async () => {
    const fact: HubToClient = {
      type: 'fact',
      id: 'f',
      language: 'en',
      text: 'Octopuses have three hearts.',
    };
    const off = setup();
    off.conductor.talk();
    await flush();
    off.conductor.hub(fact);
    expect(off.links[0]?.texts).toHaveLength(0);
    const on = setup({ speakFacts: true });
    on.conductor.hub(fact);
    await flush();
    expect(on.links).toHaveLength(0); // never opens a session just for a fact
    on.conductor.talk();
    await flush();
    on.conductor.hub(fact);
    expect(on.links[0]?.texts[0]).toContain('three hearts');
  });

  it('asks ordering and matching questions out loud too, and hands the answer over', async () => {
    const { conductor, links, answers } = setup();
    conductor.hub(
      challenge({
        view: { kind: 'ordering', prompt: 'From the Sun', items: ['Earth', 'Mercury', 'Venus'] },
      }),
    );
    await flush();
    const link = links[0] as FakeLink;
    expect(link.texts[0]).toContain('Items to put in order');
    expect(conductor.busy).toBe(true);
    link.events.onToolCall?.({
      id: 'o',
      name: 'submit_answer',
      args: { order: ['mercury', 'venus', 'the earth'] },
    });
    expect(answers.at(-1)).toEqual(['q1', { kind: 'order', items: ['Mercury', 'Venus', 'Earth'] }]);
  });

  it('closes a quiet session and opens a new one for the next question', async () => {
    const { conductor, links, timers } = setup({ idleCloseMs: 1000 });
    conductor.hub(challenge());
    await flush();
    conductor.hub(feedback(true));
    timers.advance(1001);
    expect(links[0]?.closed).toBe(true);
    expect(conductor.state.phase).toBe('off');
    conductor.hub(challenge({ id: 'q2' }));
    await flush();
    expect(links).toHaveLength(2);
  });

  it('keeps the session while a question is open', async () => {
    const { conductor, links, timers } = setup({ idleCloseMs: 1000 });
    conductor.hub(challenge());
    await flush();
    timers.advance(5000);
    expect(links[0]?.closed).toBe(false);
  });

  it('wants the microphone while a question is open and shortly after the companion talks', async () => {
    const { conductor, links, timers } = setup({ followUpMs: 2000 });
    expect(conductor.wantsMic()).toBe(false);
    conductor.hub(challenge());
    await flush();
    expect(conductor.wantsMic()).toBe(true);
    conductor.hub(feedback(true));
    links[0]?.events.onTurnComplete?.();
    expect(conductor.wantsMic()).toBe(true); // "wait, why?"
    timers.advance(2001);
    expect(conductor.wantsMic()).toBe(false);
  });

  it('shows an error when it cannot connect, and tries again for the next question', async () => {
    let fail = true;
    const links: FakeLink[] = [];
    const { conductor } = setup({
      connect: (_p, events) => {
        if (fail) throw new Error('no key');
        const link = new FakeLink(events);
        links.push(link);
        return link;
      },
    });
    conductor.hub(challenge());
    await flush();
    expect(conductor.state).toMatchObject({ phase: 'error', error: 'no key' });
    fail = false;
    conductor.hub(challenge({ id: 'q2' }));
    await flush();
    expect(links).toHaveLength(1);
    expect(links[0]?.texts[0]).toContain('Which organ');
  });

  it('passes audio and interruptions to the screen', async () => {
    const audio: string[] = [];
    let interrupted = 0;
    const { conductor, links } = setup({
      media: { onAudio: (d) => audio.push(d), onInterrupted: () => interrupted++ },
    });
    conductor.hub(challenge());
    await flush();
    links[0]?.events.onAudio?.('AAAA', 24000);
    expect(conductor.state.phase).toBe('talking');
    links[0]?.events.onInterrupted?.();
    expect(audio).toEqual(['AAAA']);
    expect(interrupted).toBe(1);
    conductor.sendAudio('BBBB');
    expect(links[0]?.audio).toEqual(['BBBB']);
  });
});

describe('LiveConductor captions', () => {
  it('starts a new caption each turn, even when words come before the audio', async () => {
    const timers = new FakeTimers();
    let link: FakeLink | undefined;
    const conductor = new LiveConductor({
      connect: (_p, events) => {
        link = new FakeLink(events);
        return link;
      },
      answer: () => {},
      hint: () => {},
      lessonDone: () => {},
      teachLessons: false,
      speakFacts: false,
      keepPlaying: false,
      timers,
    });
    conductor.talk();
    await flush();
    link?.events.onOutputText?.('Oh no, ');
    link?.events.onAudio?.('AA', 24000);
    link?.events.onOutputText?.('tough break!');
    expect(conductor.state.said).toBe('Oh no, tough break!');
    link?.events.onTurnComplete?.();
    link?.events.onOutputText?.('Right!');
    expect(conductor.state.said).toBe('Right!');
  });
});

describe('LiveConductor reminders', () => {
  it('reminds the model once when the player named an answer and nothing was submitted', async () => {
    const { conductor, links, answers } = setup();
    conductor.hub(challenge());
    await flush();
    const link = links[0] as FakeLink;
    link.events.onInputText?.('My answer is the first one.');
    link.events.onOutputText?.('Right, submitting Lungs now.');
    link.events.onTurnComplete?.();
    expect(link.texts.at(-1)).toContain('call submit_answer now');
    expect(answers).toHaveLength(0);
    // Not again for the same question.
    link.events.onInputText?.('the first one');
    link.events.onTurnComplete?.();
    expect(link.texts.filter((t) => t.includes('call submit_answer now'))).toHaveLength(1);
  });

  it('does not remind when the answer was submitted or the player only asked something', async () => {
    const { conductor, links } = setup();
    conductor.hub(challenge());
    await flush();
    const link = links[0] as FakeLink;
    link.events.onInputText?.('why does it matter?');
    link.events.onTurnComplete?.();
    link.events.onInputText?.('the heart');
    link.events.onToolCall?.({ id: 'c', name: 'submit_answer', args: { choice: 2 } });
    link.events.onTurnComplete?.();
    expect(link.texts.some((t) => t.includes('call submit_answer now'))).toBe(false);
  });
});

describe('LiveConductor wake word', () => {
  it('opens a session when called and passes on what came after the wake word', async () => {
    const { conductor, links } = setup();
    conductor.called('why is the sky blue');
    await flush();
    expect(links).toHaveLength(1);
    expect(links[0]?.texts[0]).toContain('"why is the sky blue"');
    conductor.called('');
    expect(links[0]?.texts[1]).toContain('"yes?"');
  });
});

describe('LiveConductor language', () => {
  it('speaks the pack language before any question arrives', async () => {
    const { conductor, prompts } = setup({ language: 'ar' });
    conductor.called('');
    await flush();
    expect(prompts[0]?.language).toBe('ar');
  });
});

describe('LiveConductor voice call', () => {
  it('sends the call audio once the session is up, in microphone-size chunks', async () => {
    let release: (() => void) | undefined;
    const links: FakeLink[] = [];
    const { conductor } = setup({
      connect: (_p, events) =>
        new Promise((resolve) => {
          release = () => {
            const link = new FakeLink(events);
            links.push(link);
            resolve(link);
          };
        }),
    });
    conductor.callWithVoice(new Int16Array(640 * 3));
    conductor.sendAudio('MORE'); // the microphone goes on while it connects
    await flush();
    release?.();
    await flush();
    expect(links[0]?.audio).toHaveLength(4);
    expect(links[0]?.audio[3]).toBe('MORE');
  });
});

describe('LiveConductor voice menu', () => {
  it('looks things up in the background and gives the result when idle', async () => {
    const topics: string[] = [];
    const { conductor, links } = setup({
      lookUp: async (topic) => {
        topics.push(topic);
        return [{ source: 'Water cycle', text: 'Rain falls when drops join.' }];
      },
    });
    conductor.talk();
    await flush();
    links[0]?.events.onToolCall?.({ id: 'l1', name: 'look_up', args: { topic: 'rain' } });
    await flush();
    expect(topics).toEqual(['rain']);
    expect(links[0]?.results[0]).toEqual({
      id: 'l1',
      name: 'look_up',
      response: { found: ['Water cycle: Rain falls when drops join.'] },
      scheduling: 'WHEN_IDLE',
    });
  });

  it('says plainly when the notes have nothing', async () => {
    const { conductor, links } = setup({ lookUp: async () => [] });
    conductor.talk();
    await flush();
    links[0]?.events.onToolCall?.({ id: 'l1', name: 'look_up', args: { topic: 'football' } });
    await flush();
    expect(links[0]?.results[0]?.response).toMatchObject({
      found: [],
      note: expect.stringContaining('Nothing'),
    });
  });

  it('asks the hub for a question on "quiz me", not while one is open', async () => {
    const asked: string[] = [];
    const { conductor, links } = setup({ request: (what) => asked.push(what) });
    conductor.talk();
    await flush();
    links[0]?.events.onToolCall?.({ id: 'q1', name: 'quiz_me', args: {} });
    expect(asked).toEqual(['question']);
    conductor.hub(challenge());
    links[0]?.events.onToolCall?.({ id: 'q2', name: 'quiz_me', args: {} });
    expect(asked).toEqual(['question']);
    expect(links[0]?.results[1]?.response).toMatchObject({
      error: expect.stringContaining('already open'),
    });
  });

  it('re-teaches the last lesson, or asks for a new one and teaches it even with bench lessons off', async () => {
    const asked: string[] = [];
    const { conductor, links } = setup({
      teachLessons: false,
      request: (what) => asked.push(what),
    });
    conductor.talk();
    await flush();
    const link = links[0] as FakeLink;
    link.events.onToolCall?.({ id: 't1', name: 'teach_me', args: {} });
    expect(asked).toEqual(['lesson']);
    conductor.hub({
      type: 'lesson',
      id: 'L1',
      reason: 'player.asked',
      language: 'en',
      title: 'The heart',
      body: 'It pumps blood.',
    });
    expect(link.texts.at(-1)).toContain('Teach this short lesson');
    link.events.onToolCall?.({ id: 't2', name: 'teach_me', args: { again: true } });
    expect(link.results.at(-1)?.response).toMatchObject({
      lesson: expect.stringContaining('It pumps blood.'),
    });
  });

  it('tells progress and goes over this session’s mistakes', async () => {
    const { conductor, links } = setup();
    conductor.hub({
      type: 'state',
      games: [],
      xp: 120,
      streak: 3,
      today: { answered: 4, goal: 10 },
    });
    conductor.hub(challenge());
    await flush();
    conductor.hub(feedback(false));
    conductor.hub(challenge({ id: 'q2' }));
    conductor.hub(feedback(true, 'q2'));
    const link = links[0] as FakeLink;
    link.events.onToolCall?.({ id: 'p', name: 'my_progress', args: {} });
    expect(link.results.at(-1)?.response).toMatchObject({
      xp: 120,
      streak: 3,
      today: '4 of 10 questions',
      thisSession: { answered: 2, right: 1, wrong: 1 },
    });
    link.events.onToolCall?.({ id: 'm', name: 'my_mistakes', args: {} });
    expect(link.results.at(-1)?.response).toEqual({
      mistakes: [
        {
          question: 'Which organ pumps blood?',
          rightAnswer: '2. Heart',
          explanation: 'The heart is a muscle that pumps blood.',
        },
      ],
    });
  });
});

describe('LiveConductor stalls', () => {
  it('nudges the model when the player spoke and nothing came back', async () => {
    const { conductor, links, timers } = setup({ stallMs: 1000 });
    conductor.hub(challenge());
    await flush();
    const link = links[0] as FakeLink;
    link.events.onInputText?.('My answer is the first one.');
    timers.advance(999);
    expect(link.texts).toHaveLength(1);
    timers.advance(2);
    // It named an answer: the submit reminder.
    expect(link.texts.at(-1)).toContain('call submit_answer now');
  });

  it('passes misheard words on for the model to make sense of', async () => {
    const { conductor, links, timers } = setup({ stallMs: 1000 });
    conductor.hub(challenge());
    await flush();
    const link = links[0] as FakeLink;
    link.events.onInputText?.('My end is the first one.');
    timers.advance(1001);
    expect(link.texts.at(-1)).toContain('"My end is the first one.". Answer them now.');
  });

  it('passes on other words, and not when the model answered', async () => {
    const { conductor, links, timers } = setup({ stallMs: 1000 });
    conductor.talk();
    await flush();
    const link = links[0] as FakeLink;
    link.events.onInputText?.('why is the sky blue');
    timers.advance(1001);
    expect(link.texts.at(-1)).toContain('"why is the sky blue". Answer them now.');
    link.events.onInputText?.('and the sea?');
    link.events.onAudio?.('AA', 24000);
    timers.advance(2000);
    expect(link.texts.filter((t) => t.includes('Answer them now'))).toHaveLength(1);
  });
});

describe('LiveConductor memory', () => {
  it('puts what it remembers in the prompt and keeps notes the model saves, silently', async () => {
    const memory = new CompanionMemory();
    memory.note('Loves sharks');
    const { conductor, links, prompts } = setup({ memory });
    conductor.hub(challenge());
    await flush();
    expect(prompts[0]?.memory?.join(' ')).toContain('Loves sharks');
    const link = links[0] as FakeLink;
    link.events.onToolCall?.({
      id: 'r',
      name: 'remember',
      args: { note: 'Mixes up lungs and heart' },
    });
    expect(memory.data.notes.map((n) => n.text)).toContain('Mixes up lungs and heart');
    expect(link.results.at(-1)).toMatchObject({
      id: 'r',
      response: { ok: true },
      scheduling: 'SILENT',
    });
  });

  it('remembers wrong answers until they are answered right, and lists earlier ones', async () => {
    const memory = new CompanionMemory();
    memory.mistake('What do plants need?', 'Sunlight');
    const { conductor, links } = setup({ memory });
    conductor.hub(challenge());
    await flush();
    conductor.hub(feedback(false));
    expect(memory.data.mistakes.map((m) => m.question)).toEqual([
      'What do plants need?',
      'Which organ pumps blood?',
    ]);
    const link = links[0] as FakeLink;
    link.events.onToolCall?.({ id: 'm', name: 'my_mistakes', args: {} });
    const response = link.results.at(-1)?.response as {
      mistakes: unknown[];
      fromEarlierSessions?: { question: string }[];
    };
    expect(response.mistakes).toHaveLength(1);
    expect(response.fromEarlierSessions?.map((m) => m.question)).toEqual(['What do plants need?']);
    conductor.hub(challenge({ id: 'q2' }));
    conductor.hub(feedback(true, 'q2'));
    expect(memory.data.mistakes.map((m) => m.question)).toEqual(['What do plants need?']);
  });

  it('says nothing was kept when memory is off', async () => {
    const { conductor, links } = setup();
    conductor.hub(challenge());
    await flush();
    const link = links[0] as FakeLink;
    link.events.onToolCall?.({ id: 'r', name: 'remember', args: { note: 'x' } });
    expect(link.results.at(-1)).toMatchObject({ response: { ok: false } });
  });
});

describe('LiveConductor retry mistakes', () => {
  it('asks the hub for a remembered mistake again, the matching one when named', async () => {
    const memory = new CompanionMemory();
    memory.mistake('Which planet has rings?', 'Saturn');
    memory.mistake('Which animal is the biggest?', 'The blue whale');
    const requests: [string, string | undefined][] = [];
    const { conductor, links } = setup({
      memory,
      request: (what, prompt) => requests.push([what, prompt]),
    });
    conductor.hub(challenge());
    await flush();
    conductor.hub(feedback(true));
    const link = links[0] as FakeLink;
    link.events.onToolCall?.({ id: 'a', name: 'retry_mistake', args: {} });
    link.events.onToolCall?.({ id: 'b', name: 'retry_mistake', args: { about: 'the whale one' } });
    expect(requests).toEqual([
      ['question', 'Which planet has rings?'],
      ['question', 'Which animal is the biggest?'],
    ]);
    expect(link.results.at(-1)).toMatchObject({ id: 'b', response: { ok: true } });
  });

  it('forgets a mistake the game cannot ask again (not in this pack) and says so', async () => {
    const memory = new CompanionMemory();
    memory.mistake('A question from another pack?', 'Yes');
    const { conductor, links, timers } = setup({ memory, request: () => {} });
    conductor.hub(challenge());
    await flush();
    conductor.hub(feedback(true));
    const link = links[0] as FakeLink;
    link.events.onToolCall?.({ id: 'a', name: 'retry_mistake', args: {} });
    timers.advance(4_000);
    expect(memory.data.mistakes).toHaveLength(0);
    expect(link.texts.at(-1)).toContain('not in the pack');
  });

  it('says so when there is nothing to retry', async () => {
    const { conductor, links } = setup({ memory: new CompanionMemory(), request: () => {} });
    conductor.hub(challenge());
    await flush();
    conductor.hub(feedback(true));
    const link = links[0] as FakeLink;
    link.events.onToolCall?.({ id: 'a', name: 'retry_mistake', args: {} });
    expect(link.results.at(-1)).toMatchObject({
      response: { error: expect.stringContaining('No old mistakes') },
    });
  });
});

describe('LiveConductor game moments', () => {
  const playingState = (playing: boolean): HubToClient => ({
    type: 'state',
    games: [{ integrationId: 'hk', gameName: 'Hollow Knight', effects: [], playing }],
    xp: 0,
    streak: 0,
  });

  async function openSession(over: Partial<ConductorOptions> = {}) {
    const ctx = setup({ reactToGame: true, ...over });
    ctx.conductor.hub(playingState(true));
    ctx.conductor.hub(challenge());
    await flush();
    const link = ctx.links[0] as FakeLink;
    link.events.onReady?.();
    ctx.conductor.hub(feedback(true));
    link.events.onTurnComplete?.();
    ctx.timers.advance(5_000);
    return { ...ctx, link };
  }

  it('says one short line at a boss or a new area while a session is open, not too often', async () => {
    const { conductor, link, timers } = await openSession();
    const before = link.texts.length;
    conductor.hub({ type: 'moment', name: 'boss.started', data: { enemy: 'False_Knight' } });
    timers.advance(400);
    expect(link.texts.slice(before).join()).toContain('boss fight is starting (False Knight)');
    conductor.hub({ type: 'moment', name: 'area.entered', data: { area: 'Greenpath' } });
    timers.advance(400);
    expect(link.texts.slice(before)).toHaveLength(1); // too soon after the last one
    timers.advance(45_000);
    conductor.hub({ type: 'moment', name: 'area.entered', data: { area: 'Greenpath' } });
    timers.advance(400);
    expect(link.texts.at(-1)).toContain('Greenpath');
  });

  it('never opens a session to react, and lets a death pass when a question came', async () => {
    const { conductor, links, timers } = setup({ reactToGame: true });
    conductor.hub({ type: 'moment', name: 'boss.started' });
    timers.advance(1_000);
    await flush();
    expect(links).toHaveLength(0);
    const open = await openSession();
    const before = open.link.texts.length;
    open.conductor.hub({ type: 'moment', name: 'player.died' });
    open.conductor.hub(challenge({ id: 'q2' }));
    open.timers.advance(2_000);
    expect(open.link.texts.slice(before).join()).not.toContain('no question this time');
  });

  it('stays quiet when reactions are off', async () => {
    const { conductor, link, timers } = await openSession({ reactToGame: false });
    const before = link.texts.length;
    conductor.hub({ type: 'moment', name: 'boss.started' });
    timers.advance(1_000);
    expect(link.texts.length).toBe(before);
  });

  it('keeps the session open longer while a game is being played', async () => {
    const { link, timers, conductor } = await openSession();
    timers.advance(120_000);
    expect(link.closed).toBe(false);
    conductor.hub(playingState(false));
    conductor.hub({ type: 'moment', name: 'play.stopped' });
    timers.advance(240_000);
    expect(link.closed).toBe(true);
  });
});

describe('LiveConductor failed setup', () => {
  it('tries once more with the same notes when a session fails before it is set up', async () => {
    const { conductor, links } = setup();
    conductor.hub(challenge());
    await flush();
    const first = links[0] as FakeLink;
    first.events.onClose?.('The voice service did not answer in time.', true);
    await flush();
    expect(links).toHaveLength(2);
    expect((links[1] as FakeLink).texts.join()).toContain('Which organ pumps blood?');
    expect(conductor.state.phase).toBe('connecting');
    // A second failure shows the error.
    (links[1] as FakeLink).events.onClose?.('refused', true);
    await flush();
    expect(links).toHaveLength(2);
    expect(conductor.state.phase).toBe('error');
  });
});

describe('LiveConductor resumption', () => {
  it('goes on with the last conversation in the next session, for a while', async () => {
    const { conductor, links, resumes, timers } = setup({ idleCloseMs: 1000 });
    conductor.hub(challenge());
    await flush();
    const first = links[0] as FakeLink;
    first.events.onReady?.();
    first.events.onResumable?.('handle-1');
    conductor.hub(feedback(true));
    first.close();
    conductor.hub(challenge({ id: 'q2' }));
    await flush();
    expect(resumes).toEqual([undefined, 'handle-1']);
    (links[1] as FakeLink).close();
    timers.advance(2 * 60 * 60_000);
    conductor.hub(challenge({ id: 'q3' }));
    await flush();
    expect(resumes.at(-1)).toBeUndefined(); // too old
  });

  it('drops the handle when a resumed session fails to start', async () => {
    const { conductor, links, resumes } = setup();
    conductor.hub(challenge());
    await flush();
    (links[0] as FakeLink).events.onReady?.();
    (links[0] as FakeLink).events.onResumable?.('old');
    conductor.hub(feedback(true));
    (links[0] as FakeLink).close();
    conductor.hub(challenge({ id: 'q2' }));
    await flush();
    expect(resumes.at(-1)).toBe('old');
    (links[1] as FakeLink).events.onClose?.('bad handle', true);
    await flush();
    expect(resumes.at(-1)).toBeUndefined();
  });
});

describe('isQuietCommand', () => {
  it('hears "be quiet" in English and Arabic, not ordinary words', () => {
    expect(isQuietCommand('Okay, shut up please')).toBe(true);
    expect(isQuietCommand('can you be quiet')).toBe(true);
    expect(isQuietCommand('اسكت شوي')).toBe(true);
    expect(isQuietCommand('كفى')).toBe(true);
    expect(isQuietCommand('the answer is the heart')).toBe(false);
    expect(isQuietCommand('خلاص فهمت')).toBe(false);
  });
});

describe('LiveConductor: closed questions and dropped sessions', () => {
  const state = (open?: { challengeId?: string; lessonId?: string }): HubToClient => ({
    type: 'state',
    games: [],
    xp: 0,
    streak: 0,
    ...(open ? { open } : {}),
  });

  it('stops waiting for a question the hub closed ("Later", or nobody answered)', async () => {
    const { conductor } = setup();
    conductor.hub(challenge());
    await flush();
    expect(conductor.busy).toBe(true);
    conductor.hub(state({ challengeId: 'q1' }));
    expect(conductor.busy).toBe(true);
    // An older hub sends no "open": nothing changes.
    conductor.hub(state());
    expect(conductor.busy).toBe(true);
    conductor.hub(state({}));
    expect(conductor.busy).toBe(false);
  });

  it('stops talking when told to be quiet, and stays muted while muted', async () => {
    const played: string[] = [];
    const { conductor, links } = setup({
      media: { onAudio: (d) => played.push(d), onInterrupted: () => {} },
    });
    conductor.hub(challenge());
    await flush();
    const link = links[0];
    link?.events.onReady?.();
    link?.events.onInputText?.('اسكت');
    link?.events.onAudio?.('a1', 24000);
    expect(played).toEqual([]);
    expect(link?.texts.filter((t) => t.includes('be quiet'))).toHaveLength(1);
    link?.events.onInputText?.(' شوي');
    expect(link?.texts.filter((t) => t.includes('be quiet'))).toHaveLength(1);

    conductor.setMuted(true);
    expect(conductor.state.muted).toBe(true);
    expect(conductor.wantsMic()).toBe(false);
    const sent = link?.texts.length ?? 0;
    conductor.hub(feedback(true));
    expect(link?.texts.length).toBe(sent);
    conductor.setMuted(false);
    link?.events.onAudio?.('a2', 24000);
    expect(played).toEqual(['a2']);
  });

  it('goes quiet at once when the player presses "Later"', async () => {
    const played: string[] = [];
    let stopped = 0;
    const { conductor, links } = setup({
      media: { onAudio: (d) => played.push(d), onInterrupted: () => stopped++ },
    });
    conductor.hub(challenge());
    await flush();
    const link = links[0];
    link?.events.onReady?.();
    link?.events.onAudio?.('a1', 24000);
    conductor.hub(state({}));
    expect(stopped).toBe(1);
    expect(link?.texts.at(-1)).toContain('Later');
    // The rest of what it was saying, and a reply to the note, stay silent…
    link?.events.onAudio?.('a2', 24000);
    link?.events.onOutputText?.('Okay!');
    link?.events.onTurnComplete?.();
    link?.events.onAudio?.('a3', 24000);
    expect(played).toEqual(['a1']);
    expect(conductor.state.said).toBe('');
    // …until the player talks to it again.
    link?.events.onInputText?.('hey');
    link?.events.onAudio?.('a4', 24000);
    expect(played).toEqual(['a1', 'a4']);
  });

  it('reconnects at once when the session ends on its own with a question open', async () => {
    const { conductor, links } = setup();
    conductor.hub(challenge());
    await flush();
    links[0]?.events.onReady?.();
    links[0]?.close(); // the service's time limit (a clean close)
    await flush();
    expect(links).toHaveLength(2);
  });

  it('tells a fresh session about the question still open', async () => {
    const { conductor, links } = setup();
    conductor.hub(challenge());
    await flush();
    links[0]?.events.onReady?.();
    links[0]?.close();
    await flush();
    expect(links[1]?.texts.some((t) => t.includes('Which organ pumps blood?'))).toBe(true);
  });

  it('does not reconnect after a quiet close with nothing open', async () => {
    const { conductor, links } = setup();
    conductor.hub(challenge());
    await flush();
    links[0]?.events.onReady?.();
    conductor.hub(feedback(true));
    links[0]?.close();
    await flush();
    expect(links).toHaveLength(1);
  });

  it('does not grade words said for the last question against a new one', async () => {
    const { conductor, links, answers, timers } = setup();
    conductor.hub(challenge());
    await flush();
    const link = links[0] as FakeLink;
    link.events.onReady?.();
    link.events.onInputText?.('the second');
    timers.advance(1_000);
    conductor.hub(feedback(false));
    conductor.hub(challenge({ id: 'q2' }));
    link.events.onToolCall?.({ id: 'a', name: 'submit_answer', args: { choice: 2 } });
    expect(answers).toHaveLength(0);
    // Once it has asked the new question, answers count.
    link.events.onTurnComplete?.();
    link.events.onToolCall?.({ id: 'b', name: 'submit_answer', args: { choice: 2 } });
    expect(answers.map(([id]) => id)).toEqual(['q2']);
  });
});
