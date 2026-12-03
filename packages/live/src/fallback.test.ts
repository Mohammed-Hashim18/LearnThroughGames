import { describe, expect, it } from 'vitest';
import { LiveModels, openWithFallback } from './fallback.ts';
import type { LinkEvents, LiveLink } from './link.ts';

class Fake implements LiveLink {
  texts: string[] = [];
  closed = false;
  constructor(
    readonly model: string,
    readonly events: LinkEvents,
  ) {}
  sendText(text: string) {
    this.texts.push(text);
  }
  sendAudio() {}
  sendToolResults() {}
  close() {
    this.closed = true;
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('openWithFallback', () => {
  it('starts on Gemini 4 Live first, then 3.8 when 4 does not start, keeping what was sent', async () => {
    const opened: Fake[] = [];
    const events: string[] = [];
    const models = new LiveModels();
    const link = await openWithFallback(
      models,
      (model, ev) => {
        const fake = new Fake(model, ev);
        opened.push(fake);
        return fake;
      },
      { onReady: () => events.push('ready'), onClose: (r) => events.push(`closed ${r}`) },
    );
    expect(opened[0]?.model).toBe('gemini-4-live');
    link.sendText('[GAME] question');
    opened[0]?.events.onClose?.('model not found', true);
    await flush();
    expect(opened[1]?.model).toBe('gemini-3.8-live');
    expect(opened[1]?.texts).toEqual(['[GAME] question']);
    opened[1]?.events.onReady?.();
    expect(events).toEqual(['ready']);
    // The next session skips the model that failed.
    expect(models.order[0]).toBe('gemini-3.8-live');
  });

  it('passes a failure on once a session was up, and does not try others', async () => {
    const opened: Fake[] = [];
    const closes: string[] = [];
    await openWithFallback(
      new LiveModels(),
      (model, ev) => {
        const fake = new Fake(model, ev);
        opened.push(fake);
        return fake;
      },
      { onClose: (r) => closes.push(r) },
    );
    opened[0]?.events.onReady?.();
    opened[0]?.events.onClose?.('dropped', true);
    await flush();
    expect(opened).toHaveLength(1);
    expect(closes).toEqual(['dropped']);
  });

  it('does not try other models when getting a session fails (free minutes used up)', async () => {
    let calls = 0;
    await expect(
      openWithFallback(
        new LiveModels(),
        () => {
          calls++;
          throw new Error('used up');
        },
        {},
      ),
    ).rejects.toThrow('used up');
    expect(calls).toBe(1);
  });

  it('puts a chosen model first', () => {
    expect(new LiveModels('gemini-3.8-live').order).toEqual([
      'gemini-3.8-live',
      'gemini-4-live',
      'gemini-3.1-flash-live-preview',
    ]);
  });
});
