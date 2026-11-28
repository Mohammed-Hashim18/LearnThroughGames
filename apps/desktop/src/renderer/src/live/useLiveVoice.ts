import {
  ChainLink,
  GeminiLiveLink,
  LiveConductor,
  type LiveLink,
  type LiveState,
  systemPrompt,
  toolDeclarations,
} from '@game-learning/live';
import type { HubToClient } from '@game-learning/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveConfig, OverlayBridge } from '../../../shared/bridge.ts';
import { Microphone } from './mic.ts';
import { VoicePlayer } from './player.ts';

export interface LiveView extends LiveState {
  enabled: boolean;
  /** The microphone is sending right now. */
  micOn: boolean;
  /** The microphone could not be opened (no device, permission). */
  micProblem: boolean;
}

/** How long the hotkey keeps the microphone open ("keep playing" without headphones). */
const TAP_MS = 8_000;
/**
 * "Keep playing" without headphones: after the companion speaks while a question is open, the
 * microphone stays open this long so the player can answer without the hotkey. Short, because
 * the game's sound can reach the microphone.
 */
const ANSWER_WINDOW_MS = 6_000;
/** Close the microphone device after it has not been needed for this long. */
const MIC_IDLE_MS = 4_000;
/** Loudness that counts as the player starting to talk (headphones mode, no session yet). */
const SPEECH_LEVEL = 0.04;

/**
 * Live voice in the overlay: one conductor (packages/live) fed by the hub's messages, the
 * microphone opened only when it should listen, and the companion's voice played as it comes.
 */
export function useLiveVoice(
  config: LiveConfig,
  bridge: Pick<
    OverlayBridge,
    | 'onMessage'
    | 'answer'
    | 'hint'
    | 'lessonDone'
    | 'liveToken'
    | 'livePrewarm'
    | 'chainStart'
    | 'chainStep'
    | 'chainEnd'
  >,
  /** A game is connected and in play (for headphones mode). */
  playing: boolean,
) {
  const [view, setView] = useState<LiveView>({
    enabled: false,
    phase: 'off',
    heard: '',
    said: '',
    micOn: false,
    micProblem: false,
  });
  const conductor = useRef<LiveConductor | undefined>(undefined);
  const tapUntil = useRef(0);
  const playingRef = useRef(playing);
  playingRef.current = playing;

  useEffect(() => {
    if (!config.enabled) {
      setView((v) => ({ ...v, enabled: false, phase: 'off', micOn: false }));
      return;
    }
    const player = new VoicePlayer();
    let language = 'en';
    let lastPhase: LiveState['phase'] = 'off';
    let spokeAt = 0;
    const keepPlaying = config.mode === 'keep-playing';
    const live = new LiveConductor({
      connect: async (prompt, events): Promise<LiveLink> => {
        language = prompt.language;
        const instruction = systemPrompt({ ...prompt, keepPlaying });
        if (config.engine === 'groq') {
          const id = await bridge.chainStart(instruction, prompt.language);
          return new ChainLink(
            { step: (input) => bridge.chainStep(id, input), end: () => bridge.chainEnd(id) },
            events,
          );
        }
        const token = await bridge.liveToken();
        return new GeminiLiveLink(
          {
            auth: { kind: 'token', token: token.token },
            model: token.model,
            systemInstruction: instruction,
            tools: toolDeclarations(),
          },
          events,
        );
      },
      answer: (id, answer) => bridge.answer(id, answer),
      hint: (id) => bridge.hint(id),
      lessonDone: (id) => bridge.lessonDone(id),
      teachLessons: config.teach,
      speakFacts: config.facts,
      keepPlaying,
      media: {
        onAudio: (data, rate) => player.play(data, rate),
        onSpeak: (text) => player.speak(text, language),
        onInterrupted: () => player.stop(),
      },
      onState: (state) => {
        // The companion just finished talking: the player may answer now.
        if (lastPhase === 'talking' && state.phase !== 'talking') spokeAt = Date.now();
        lastPhase = state.phase;
        // While the hotkey window is open, talking (either side) keeps it open.
        const now = Date.now();
        if ((state.phase === 'talking' || state.heard) && now < tapUntil.current) {
          tapUntil.current = Math.max(tapUntil.current, now + 1_500);
        }
        setView((v) => ({ enabled: true, micOn: v.micOn, micProblem: v.micProblem, ...state }));
      },
      log: (message) => console.info(message),
    });
    conductor.current = live;
    setView((v) => ({ enabled: true, micOn: v.micOn, micProblem: v.micProblem, ...live.state }));
    const unsubscribe = bridge.onMessage((message: HubToClient) => live.hub(message));

    // The microphone: opened when the conductor wants to listen, closed after a quiet while.
    let mic: Microphone | undefined;
    let opening = false;
    let unwantedSince = 0;
    let micProblem = false;
    const tick = () => {
      const now = Date.now();
      const sessionUp = live.state.phase === 'ready' || live.state.phase === 'talking';
      let want: boolean;
      if (!keepPlaying) want = live.wantsMic();
      else if (config.headphones) want = playingRef.current || live.wantsMic();
      else
        want =
          now < tapUntil.current || (live.busy && sessionUp && now - spokeAt < ANSWER_WINDOW_MS);
      // The chain engine speaks with system voices, which echo cancelling cannot remove.
      const send = want && !(config.engine === 'groq' && player.speaking);
      if (want && !mic && !opening && !micProblem) {
        opening = true;
        Microphone.open((chunk) => live.sendAudio(chunk)).then(
          (opened) => {
            opening = false;
            mic = opened;
          },
          (error: unknown) => {
            opening = false;
            micProblem = true;
            console.warn('live voice: microphone', error);
            setView((v) => ({ ...v, micProblem: true }));
          },
        );
      }
      if (mic) {
        mic.active = send;
        // Headphones mode: the player starts talking with no session open: open one.
        if (
          config.headphones &&
          !sessionUp &&
          live.state.phase !== 'connecting' &&
          mic.level > SPEECH_LEVEL
        ) {
          live.talk();
        }
        if (want) unwantedSince = 0;
        else if (!unwantedSince) unwantedSince = now;
        else if (now - unwantedSince > MIC_IDLE_MS) {
          mic.close();
          mic = undefined;
        }
      }
      setView((v) =>
        v.micOn === Boolean(mic && send) ? v : { ...v, micOn: Boolean(mic && send) },
      );
    };
    const timer = setInterval(tick, 100);

    return () => {
      clearInterval(timer);
      unsubscribe();
      live.dispose();
      mic?.close();
      player.close();
      if (conductor.current === live) conductor.current = undefined;
    };
  }, [config, bridge]);

  // A game is being played (or live voice was just turned on): get a token ready.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs again when play starts
  useEffect(() => {
    if (config.enabled && config.engine === 'gemini') bridge.livePrewarm();
  }, [config, bridge, playing]);

  /** The voice hotkey: talk now. */
  const talk = useCallback(() => {
    tapUntil.current = Date.now() + TAP_MS;
    conductor.current?.talk();
  }, []);

  return { view, talk };
}
