/**
 * What the companion remembers about the player between sessions: short notes it chose to save
 * (the remember tool: "finds the heart questions hard", "loves sharks") and the questions they
 * got wrong, until they answer them right. Plain JSON, kept by the app on the player's device
 * (a file in the desktop app, localStorage in the web demo); it reaches the model only as part
 * of the live prompt, while live voice is on.
 */

export interface RememberedMistake {
  question: string;
  rightAnswer: string;
  /** The day it was missed (YYYY-MM-DD). */
  day: string;
}

export interface MemoryData {
  notes: { text: string; day: string }[];
  mistakes: RememberedMistake[];
}

export const MEMORY_LIMITS = { notes: 20, mistakes: 15, noteLength: 160 } as const;

const empty = (): MemoryData => ({ notes: [], mistakes: [] });

const clean = (text: unknown, max: number) =>
  typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** Reads saved memory, dropping anything malformed (a hand-edited or old file never breaks it). */
export function parseMemory(raw: unknown): MemoryData {
  const data = empty();
  if (!raw || typeof raw !== 'object') return data;
  const { notes, mistakes } = raw as { notes?: unknown; mistakes?: unknown };
  if (Array.isArray(notes)) {
    for (const n of notes) {
      const text = clean((n as { text?: unknown })?.text, MEMORY_LIMITS.noteLength);
      if (text) data.notes.push({ text, day: clean((n as { day?: unknown }).day, 10) });
    }
  }
  if (Array.isArray(mistakes)) {
    for (const m of mistakes) {
      const item = m as Partial<Record<keyof RememberedMistake, unknown>>;
      const question = clean(item?.question, 300);
      if (!question) continue;
      data.mistakes.push({
        question,
        rightAnswer: clean(item.rightAnswer, 200),
        day: clean(item.day, 10),
      });
    }
  }
  data.notes = data.notes.slice(-MEMORY_LIMITS.notes);
  data.mistakes = data.mistakes.slice(-MEMORY_LIMITS.mistakes);
  return data;
}

const sameText = (a: string, b: string) =>
  a
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim() ===
  b
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * The memory in use. Changes call `onChange` with the new data, for the app to save. `load`
 * replaces it (the saved file arrives after the conductor is made).
 */
export class CompanionMemory {
  #data: MemoryData;
  readonly #onChange: (data: MemoryData) => void;
  readonly #today: () => string;

  constructor(
    data: MemoryData = empty(),
    onChange: (data: MemoryData) => void = () => {},
    today: () => string = () => new Date().toISOString().slice(0, 10),
  ) {
    this.#data = parseMemory(data);
    this.#onChange = onChange;
    this.#today = today;
  }

  get data(): MemoryData {
    return this.#data;
  }

  load(raw: unknown): void {
    this.#data = parseMemory(raw);
  }

  /** A note the companion chose to keep. The same note again only moves it to the end. */
  note(text: string): boolean {
    const clipped = clean(text, MEMORY_LIMITS.noteLength);
    if (!clipped) return false;
    const notes = this.#data.notes.filter((n) => !sameText(n.text, clipped));
    notes.push({ text: clipped, day: this.#today() });
    this.#save({ ...this.#data, notes: notes.slice(-MEMORY_LIMITS.notes) });
    return true;
  }

  mistake(question: string, rightAnswer: string): void {
    const q = clean(question, 300);
    if (!q) return;
    const mistakes = this.#data.mistakes.filter((m) => !sameText(m.question, q));
    mistakes.push({ question: q, rightAnswer: clean(rightAnswer, 200), day: this.#today() });
    this.#save({ ...this.#data, mistakes: mistakes.slice(-MEMORY_LIMITS.mistakes) });
  }

  /** Answered right: no longer a mistake to bring up. */
  right(question: string): void {
    const q = clean(question, 300);
    const mistakes = this.#data.mistakes.filter((m) => !sameText(m.question, q));
    if (mistakes.length !== this.#data.mistakes.length) this.#save({ ...this.#data, mistakes });
  }

  forget(): void {
    this.#save(empty());
  }

  /** For the system instruction: what it remembers, or nothing when it remembers nothing. */
  promptLines(): string[] {
    const { notes, mistakes } = this.#data;
    if (notes.length === 0 && mistakes.length === 0) return [];
    const lines = ['What you remember about this player from earlier sessions:'];
    for (const n of notes.slice(-12)) lines.push(`- ${n.text}`);
    if (mistakes.length > 0) {
      lines.push('Questions they got wrong before (not yet answered right since):');
      for (const m of mistakes.slice(-6)) {
        lines.push(`- "${m.question}" (right answer: ${m.rightAnswer || 'unknown'})`);
      }
    }
    lines.push(
      'Use this like a friend would: now and then, briefly ("last time the heart one was tricky, want to try one like it?"). Never read the list out, never mention it more than once in a while.',
    );
    return lines;
  }

  #save(data: MemoryData) {
    this.#data = data;
    this.#onChange(data);
  }
}
