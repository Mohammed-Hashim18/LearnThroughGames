import { canAnswerByVoice, matchSpokenAnswer } from '@game-learning/core/voice';
import type { Answer, ChallengeMessage } from '@game-learning/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceConfig, VoiceDownload } from '../../../shared/bridge.ts';
import { Recognizer, recordSpeech } from './recognizer.ts';

/** The question voice answers go to, with the choices a hint removed. */
export interface VoiceTarget {
  challenge: ChallengeMessage;
  removedChoices: number[];
}

export type VoicePhase =
  | 'idle'
  | 'loading'
  | 'listening'
  | 'thinking'
  | 'heard'
  | 'missed'
  | 'error';

export interface VoiceState {
  phase: VoicePhase;
  /** What the recogniser heard (shown to the player). */
  heard?: string | undefined;
  /** Model download in progress (first use only). */
  download?: VoiceDownload | undefined;
  language: string;
}

/** How long "heard …" / "didn't catch that" stays. */
const RESULT_MS = 4_000;

declare global {
  interface Window {
    /** Tests only (GL_VOICE_TEST=1): stands in for the microphone, or runs the real model. */
    glVoiceTest?: {
      say(transcript: string): void;
      transcribe(samples: number[], language: string): Promise<{ text: string; ms: number }>;
      warm(): Promise<number>;
    };
  }
}

/**
 * Voice answers: push to talk (mic button or hotkey), record until the player stops talking,
 * recognise on this PC, match the words to an answer, and send it like a click would. When
 * unsure, nothing is sent and the player is asked to try again.
 */
export function useVoice(
  config: VoiceConfig,
  target: { current: VoiceTarget | undefined },
  send: (challengeId: string, answer: Answer) => void,
  onDownload: (listener: (download: VoiceDownload) => void) => () => void,
) {
  const [state, setState] = useState<VoiceState>({ phase: 'idle', language: 'en' });
  const recognizer = useRef<Recognizer | undefined>(undefined);
  const recording = useRef<{ stop: () => void } | undefined>(undefined);
  const busy = useRef(false);
  const fakeTranscripts = useRef<string[]>([]);

  // One recogniser per model; loaded in the background as soon as voice answers are on, so the
  // first answer is quick (the first time, this downloads the model once).
  useEffect(() => {
    if (!config.enabled) return;
    const next = new Recognizer(config.model);
    recognizer.current = next;
    if (!config.testSeam) next.warm().catch(() => {});
    return () => {
      next.dispose();
      if (recognizer.current === next) recognizer.current = undefined;
    };
  }, [config.enabled, config.model, config.testSeam]);

  useEffect(
    () =>
      onDownload((download) => {
        const finished = download.total > 0 && download.received >= download.total;
        setState((s) =>
          finished ? { ...s, download: undefined } : { ...s, download: { ...download } },
        );
      }),
    [onDownload],
  );

  useEffect(() => {
    if (!config.testSeam) return;
    window.glVoiceTest = {
      say: (transcript) => fakeTranscripts.current.push(transcript),
      transcribe: (samples, language) => {
        recognizer.current ??= new Recognizer(config.model);
        return recognizer.current.transcribe(Float32Array.from(samples), language);
      },
      warm: () => {
        recognizer.current ??= new Recognizer(config.model);
        return recognizer.current.warm();
      },
    };
    return () => {
      delete window.glVoiceTest;
    };
  }, [config.testSeam, config.model]);

  // Results go away after a while.
  useEffect(() => {
    if (state.phase !== 'heard' && state.phase !== 'missed' && state.phase !== 'error') return;
    const timer = setTimeout(() => setState((s) => ({ ...s, phase: 'idle' })), RESULT_MS);
    return () => clearTimeout(timer);
  }, [state.phase]);

  const listen = useCallback(async () => {
    // Pressing again while listening stops early.
    if (recording.current) return recording.current.stop();
    const question = target.current;
    if (!config.enabled || busy.current || !question) return;
    if (!canAnswerByVoice(question.challenge.view.kind)) return;
    const language = question.challenge.language;
    busy.current = true;
    try {
      let transcript = fakeTranscripts.current.shift();
      if (transcript === undefined) {
        const engine = recognizer.current;
        if (!engine) return;
        if (!engine.ready) setState((s) => ({ ...s, phase: 'loading', language }));
        await engine.warm();
        setState((s) => ({ ...s, phase: 'listening', heard: undefined, language }));
        const take = recordSpeech();
        recording.current = take;
        const { samples, speech } = await take.done.finally(() => {
          recording.current = undefined;
        });
        if (!speech) {
          setState((s) => ({ ...s, phase: 'missed', heard: undefined }));
          return;
        }
        setState((s) => ({ ...s, phase: 'thinking' }));
        transcript = (await engine.transcribe(samples, language)).text;
      }
      // The question may have been answered another way meanwhile.
      if (target.current?.challenge.id !== question.challenge.id) {
        setState((s) => ({ ...s, phase: 'idle' }));
        return;
      }
      const result = matchSpokenAnswer(transcript, question.challenge.view, {
        removedChoices: target.current.removedChoices,
      });
      if (result.ok) send(question.challenge.id, result.answer);
      setState((s) => ({
        ...s,
        phase: result.ok ? 'heard' : 'missed',
        heard: transcript.trim() || undefined,
        language,
      }));
    } catch (error) {
      console.warn('voice answer failed', error);
      setState((s) => ({ ...s, phase: 'error', language }));
    } finally {
      busy.current = false;
    }
  }, [config.enabled, target, send]);

  return { state, listen };
}
