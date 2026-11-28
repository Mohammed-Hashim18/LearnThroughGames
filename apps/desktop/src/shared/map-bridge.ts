import type { KnowledgeMap } from '@game-learning/core';

/**
 * Knowledge map window ⇄ main process. The main process builds the map (core's pure
 * buildKnowledgeMap) from the pack and the saved progress; the window only draws it.
 */
export interface MapStatus {
  /** UI language. */
  language: string;
  /** The pack's title. */
  title: string;
  map: KnowledgeMap;
  /** The area being practised (its next questions come first), or null. */
  practising: { areaId: string; title: string } | null;
  /** Accessibility settings. */
  highContrast: boolean;
  reduceMotion: boolean;
  /** ISO time the map was made ("next review: now" when earlier). */
  now: string;
}

export const MAP_IPC = {
  status: 'gl-map:status',
  practise: 'gl-map:practise',
  stop: 'gl-map:stop',
} as const;

/** window.gameLearningMap in the knowledge map window. */
export interface MapBridge {
  status(): Promise<MapStatus>;
  /** "Practise this area": its facts come first at the next questions. */
  practise(areaId: string): Promise<MapStatus>;
  stop(): Promise<MapStatus>;
}
