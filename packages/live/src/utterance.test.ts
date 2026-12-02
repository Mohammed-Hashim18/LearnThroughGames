import { describe, expect, it } from 'vitest';
import { UtteranceDetector } from './utterance.ts';

describe('UtteranceDetector', () => {
  const tone = (ms: number, level = 0.3) =>
    new Int16Array((16 * ms) | 0).map((_, i) => (i % 2 ? 1 : -1) * level * 0x7fff);
  const quiet = (ms: number) => new Int16Array((16 * ms) | 0);

  it('reports a sentence after a quiet moment', () => {
    const got: Int16Array[] = [];
    let starts = 0;
    const d = new UtteranceDetector(
      (p) => got.push(p),
      { silenceMs: 300 },
      () => starts++,
    );
    for (let i = 0; i < 5; i++) d.push(quiet(40));
    for (let i = 0; i < 10; i++) d.push(tone(40));
    expect(starts).toBe(1);
    for (let i = 0; i < 7; i++) d.push(quiet(40));
    expect(got).toHaveLength(0);
    d.push(quiet(40));
    expect(got).toHaveLength(1);
    // Includes the speech and a bit of audio before it.
    expect(got[0]?.length).toBeGreaterThan(16 * 400);
  });

  it('reports the start of a long sentence early, and can hand over what it heard', () => {
    const early: Int16Array[] = [];
    const got: Int16Array[] = [];
    const d = new UtteranceDetector(
      (p) => got.push(p),
      { silenceMs: 300, earlyMs: 400 },
      undefined,
      (p) => early.push(p),
    );
    for (let i = 0; i < 12; i++) d.push(tone(40));
    expect(early).toHaveLength(1);
    expect(early[0]?.length).toBeGreaterThanOrEqual(16 * 400);
    const all = d.takeAll();
    expect(all.length).toBe(16 * 480);
    for (let i = 0; i < 10; i++) d.push(quiet(40));
    expect(got).toHaveLength(0); // handed over: not reported again
  });

  it('ignores short clicks', () => {
    const got: Int16Array[] = [];
    const d = new UtteranceDetector((p) => got.push(p), { silenceMs: 200, minSpeechMs: 200 });
    d.push(tone(40));
    for (let i = 0; i < 10; i++) d.push(quiet(40));
    expect(got).toHaveLength(0);
  });
});

describe('UtteranceDetector adaptive', () => {
  const tone = (level: number, ms: number) =>
    new Int16Array((16000 * ms) / 1000).fill(Math.round(level * 0x7fff));
  it('hears a quiet microphone once it has learned the room', () => {
    const heard: Int16Array[] = [];
    const d = new UtteranceDetector((pcm) => heard.push(pcm), { adaptive: true, silenceMs: 200 });
    for (let i = 0; i < 50; i++) d.push(tone(0.002, 40));
    expect(d.threshold).toBeLessThan(0.02);
    for (let i = 0; i < 20; i++) d.push(tone(0.012, 40));
    for (let i = 0; i < 10; i++) d.push(tone(0.002, 40));
    expect(heard).toHaveLength(1);
  });
});
