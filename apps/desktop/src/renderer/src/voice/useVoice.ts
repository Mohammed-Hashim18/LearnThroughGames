import { canAnswerByVoice, matchSpokenAnswer } from '@game-learning/core/voice';
import type { Answer, ChallengeMessage } from '@game-learning/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceConfig, VoiceDownload } from '../../../shared/bridge.ts';
import { hush, unhush } from './quiet.ts';
import { audioGraph, Recognizer, recordSpeech } from './recognizer.ts';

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
      device(): string | undefined;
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
    const next = new Recognizer(config.model, config.device);
    recognizer.current = next;
    if (!config.testSeam) next.warm().catch(() => {});
    audioGraph().catch(() => {});
    return () => {
      next.dispose();
      if (recognizer.current === next) recognizer.current = undefined;
    };
  }, [config.enabled, config.model, config.device, config.testSeam]);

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
        recognizer.current ??= new Recognizer(config.model, config.device);
        return recognizer.current.transcribe(Float32Array.from(samples), language);
      },
      warm: () => {
        recognizer.current ??= new Recognizer(config.model, config.device);
        return recognizer.current.warm();
      },
      device: () => recognizer.current?.device,
    };
    return () => {
      delete window.glVoiceTest;
    };
  }, [config.testSeam, config.model, config.device]);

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
        // The question being read aloud stops first: the microphone must hear only the player.
        await hush();
        const pressed = performance.now();
        setState((s) => ({ ...s, phase: 'listening', heard: undefined, language }));
        // Head start: at the first short pause, recognition starts on what was said so far.
        // If the player says nothing more, that result is the answer, so most of the
        // recognising is done while the app waits to be sure they finished.
        let early: { at: number; text: Promise<string> } | undefined;
        const take = recordSpeech({
          onPause: (soFar) => {
            if (early && early.at === take.lastSpeech()) return;
            const previous = early?.text;
            const at = take.lastSpeech();
            // One recognition at a time: a newer pause waits for the one before.
            const text = Promise.resolve(previous)
              .then(() => engine.transcribe(soFar, language))
              .then((r) => r.text);
            text.catch(() => {});
            early = { at, text };
          },
        });
        recording.current = take;
        const { samples, speech } = await take.done.finally(() => {
          recording.current = undefined;
        });
        const ended = performance.now();
        if (!speech) {
          setState((s) => ({ ...s, phase: 'missed', heard: undefined }));
          return;
        }
        setState((s) => ({ ...s, phase: 'thinking' }));
        const head = early as { at: number; text: Promise<string> } | undefined;
        if (head && head.at === take.lastSpeech()) transcript = await head.text;
        else {
          await head?.text.catch(() => {});
          transcript = (await engine.transcribe(samples, language)).text;
        }
        const ms = (t: number) => Math.round(t);
        console.info(
          `voice: heard "${transcript}" (${(samples.length / 16_000).toFixed(1)} s of audio; ` +
            `recording ${ms(ended - pressed)} ms, then recognised in ${ms(performance.now() - ended)} ms, ` +
            `${engine.device ?? '?'})`,
        );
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
      unhush();
      busy.current = false;
    }
  }, [config.enabled, target, send]);

  return { state, listen };
}
