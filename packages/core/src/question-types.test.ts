import type { Question } from '@game-learning/content';
import { describe, expect, it } from 'vitest';
import { Engine, MemoryProgressStore } from './engine.ts';
import { correctAnswer, isCorrect, normalizeText, textMatches, toView } from './grading.ts';
import { DeathRecovery } from './mechanics.ts';

const base = { factIds: ['f1'], explanation: '', difficulty: 1 };

describe('typed answers', () => {
  const q: Question = { ...base, id: 't', type: 'typed', prompt: '?', answers: ['الخلية', 'خلية'] };

  it('accepts the answer with spelling variants, vowel marks and small typos', () => {
    for (const given of ['الخلية', 'خليه', 'الخَلِيَّة', ' الخلية. ', 'الخلبة']) {
      expect(isCorrect(q, { kind: 'text', value: given }), given).toBe(true);
    }
  });

  it('rejects other words and empty answers', () => {
    expect(isCorrect(q, { kind: 'text', value: 'العظم' })).toBe(false);
    expect(isCorrect(q, { kind: 'text', value: '' })).toBe(false);
  });

  it('handles English articles and case', () => {
    expect(textMatches('The Sun', 'sun')).toBe(true);
    expect(textMatches('Jupitr', 'Jupiter')).toBe(true);
    expect(textMatches('Mars', 'Jupiter')).toBe(false);
  });

  it('normalizes hamza forms and alef maqsura', () => {
    expect(normalizeText('أَرْض إلى')).toBe(normalizeText('ارض الي'));
  });
});

describe('ordering', () => {
  const q: Question = {
    ...base,
    id: 'o',
    type: 'ordering',
    prompt: 'Order the planets from the Sun',
    items: ['Mercury', 'Venus', 'Earth', 'Mars'],
  };

  it('shows the items shuffled, never already in order', () => {
    const view = toView(q, () => 0.999); // a random that would keep the order
    expect(view.kind).toBe('ordering');
    if (view.kind !== 'ordering') return;
    expect(view.items).not.toEqual(q.items);
    expect([...view.items].sort()).toEqual([...q.items].sort());
  });

  it('is right only in the exact order', () => {
    expect(isCorrect(q, { kind: 'order', items: ['Mercury', 'Venus', 'Earth', 'Mars'] })).toBe(
      true,
    );
    expect(isCorrect(q, { kind: 'order', items: ['Venus', 'Mercury', 'Earth', 'Mars'] })).toBe(
      false,
    );
    expect(correctAnswer(q)).toEqual({ kind: 'order', items: q.items });
  });
});

describe('matching', () => {
  const q: Question = {
    ...base,
    id: 'm',
    type: 'matching',
    prompt: 'Match',
    pairs: [
      { left: 'Earth', right: 'our home' },
      { left: 'Mars', right: 'the red planet' },
      { left: 'Jupiter', right: 'the biggest planet' },
    ],
  };

  it('keeps the left side in order and shuffles the right side', () => {
    const view = toView(q, () => 0.5);
    if (view.kind !== 'matching') throw new Error('wrong kind');
    expect(view.left).toEqual(['Earth', 'Mars', 'Jupiter']);
    expect(view.right).not.toEqual(['our home', 'the red planet', 'the biggest planet']);
  });

  it('is right when every left item gets its partner', () => {
    const right = ['our home', 'the red planet', 'the biggest planet'];
    expect(isCorrect(q, { kind: 'pairs', right })).toBe(true);
    expect(isCorrect(q, { kind: 'pairs', right: [right[1], right[0], right[2]] as string[] })).toBe(
      false,
    );
  });
});

describe('engine and surfaces', () => {
  it('asks only kinds the in-game screen can show', async () => {
    const questions: Question[] = [
      { ...base, id: 'typed', type: 'typed', prompt: 'Name it', answers: ['Sun'] },
      { ...base, id: 'tf', type: 'true-false', prompt: 'True?', answer: true },
    ];
    const engine = new Engine({
      random: () => 0,
      pack: { id: 'p', title: 'P', language: 'en' },
      questions,
      store: new MemoryProgressStore(),
      mechanics: [new DeathRecovery({ cooldownMs: 0 })],
      rewards: { xpForCorrect: 10, effects: [] },
    });
    engine.gameConnected({
      type: 'hello',
      protocol: '1',
      role: 'game',
      token: 't',
      integration: { id: 'g', name: 'G', version: '0' },
      game: { id: 'g', name: 'G' },
      capabilities: {
        events: ['player.died'],
        effects: [],
        surface: { kind: 'in-game', input: ['controller'] }, // no questionKinds: basic only
      },
    });
    for (let i = 0; i < 3; i++) {
      const out = engine.handleGameEvent('g', {
        type: 'event',
        id: `e${i}`,
        name: 'player.died',
        at: new Date().toISOString(),
      });
      const challenge = out.find((o) => o.message.type === 'challenge')?.message;
      expect(challenge?.type === 'challenge' && challenge.view.kind).toBe('true-false');
      if (challenge?.type === 'challenge') engine.handleDismiss(challenge.id);
    }
  });

  it('a surface that cannot draw the pack language does not get the questions', () => {
    const hello = (languages?: string[]) => ({
      type: 'hello' as const,
      protocol: '1',
      role: 'game' as const,
      token: 't',
      integration: { id: 'g', name: 'G', version: '0' },
      game: { id: 'g', name: 'G' },
      capabilities: {
        events: ['player.died'],
        effects: [],
        surface: {
          kind: 'in-game' as const,
          input: ['keyboard' as const],
          ...(languages ? { languages } : {}),
        },
      },
    });
    const engine = (language: string) =>
      new Engine({
        pack: { id: 'p', title: 'P', language },
        questions: [{ ...base, id: 'tf', type: 'true-false', prompt: 'True?', answer: true }],
        store: new MemoryProgressStore(),
        mechanics: [],
        rewards: { xpForCorrect: 10, effects: [] },
      });
    expect(engine('ar').showsChallenges(hello(['en', 'fr']))).toBe(false);
    expect(engine('en-GB').showsChallenges(hello(['en', 'fr']))).toBe(true);
    expect(engine('ar').showsChallenges(hello())).toBe(true); // no list: any language
  });
});
