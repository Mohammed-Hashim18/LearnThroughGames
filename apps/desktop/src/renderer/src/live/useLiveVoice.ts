import {
  CompanionMemory,
  GeminiLiveLink,
  LiveConductor,
  type LiveLink,
  LiveModels,
  type LiveState,
  matchWake,
  openWithFallback,
  pcm16ToBase64,
  pcm16ToFloat,
  systemPrompt,
  toolDeclarations,
  UtteranceDetector,
} from '@game-learning/live';
import { Microphone, VoicePlayer } from '@game-learning/live/browser';
import type { HubToClient } from '@game-learning/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveConfig, OverlayBridge } from '../../../shared/bridge.ts';
import { Recognizer } from '../voice/recognizer.ts';

export interface LiveView extends LiveState {
  enabled: boolean;
  /** The microphone is sending right now. */
  micOn: boolean;
  /** The microphone could not be opened (no device, permission). */
  micProblem: boolean;
  /** Listening on this PC for the wake word only (nothing is sent). */
  wakeListening: boolean;
  /** Our free minutes: sessions left today, when the server said. */
  left?: number;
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
/** Loudness that counts as the player starting to talk ("always" mode, no session yet). */
const SPEECH_LEVEL = 0.04;
/** After the microphone failed to open (no device, permission), try again after this long. */
const MIC_RETRY_MS = 10_000;
/** Wake word: short bits of speech, cut at a short pause (a call is a few words). */
const WAKE_VAD = { silenceMs: 700, minSpeechMs: 250, maxMs: 6_000, adaptive: true };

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
    | 'liveLookUp'
    | 'liveMemory'
    | 'saveLiveMemory'
    | 'onLiveMute'
    | 'request'
    | 'companionVoice'
  >,
  /** A game is connected and in play ("always" and wake-word modes listen only then). */
  playing: boolean,
) {
  const [view, setView] = useState<LiveView>({
    enabled: false,
    phase: 'off',
    heard: '',
    said: '',
    micOn: false,
    micProblem: false,
    wakeListening: false,
  });
  const conductor = useRef<LiveConductor | undefined>(undefined);
  const tapUntil = useRef(0);
  const playingRef = useRef(playing);
  playingRef.current = playing;

  useEffect(() => {
    if (!config.enabled) {
      setView((v) => ({ ...v, enabled: false, phase: 'off', micOn: false, wakeListening: false }));
      return;
    }
    const player = new VoicePlayer();
    let lastPhase: LiveState['phase'] = 'off';
    let spokeAt = 0;
    // Replies arrive faster than they play: the companion talks until its voice has played.
    let wasTalking = false;
    const talkingNow = () => lastPhase === 'talking' || player.speaking;
    // What the game was last told (talking, microphone open), sent only when it changes.
    let toldGame = '';
    let micOpenForLive = false;
    let toldGameAt = 0;
    const tellGame = () => {
      const voice = { speaking: talkingNow(), listening: micOpenForLive };
      const key = `${voice.speaking}/${voice.listening}`;
      // Sent when it changes, and again every 20 s while it talks or listens: games treat a
      // minute without news as quiet (a reconnected game hears it again too).
      const now = Date.now();
      if (key === toldGame && (key === 'false/false' || now - toldGameAt < 20_000)) return;
      toldGame = key;
      toldGameAt = now;
      bridge.companionVoice(voice);
    };
    const keepPlaying = config.mode === 'keep-playing';
    // What it remembers between sessions: loaded from this PC, saved back on each change.
    const memory = config.memory
      ? new CompanionMemory(undefined, (data) => bridge.saveLiveMemory(data))
      : undefined;
    if (memory) {
      bridge.liveMemory().then(
        (data) => memory.load(data),
        (error: unknown) => console.warn('live voice: memory', error),
      );
    }
    const models = new LiveModels(config.model);
    const live = new LiveConductor({
      connect: async (prompt, events, resume): Promise<LiveLink> => {
        const instruction = systemPrompt({ ...prompt, keepPlaying, dialect: config.dialect });
        // Gemini 4 Live first; a model that does not start gives way to the next (fallback.ts).
        return openWithFallback(
          models,
          async (model, linkEvents) => {
            const token = await bridge.liveToken(model);
            const left = token.sessionsLeftToday;
            if (left !== undefined) setView((v) => ({ ...v, left }));
            return new GeminiLiveLink(
              {
                auth: { kind: 'token', token: token.token },
                model: token.model,
                systemInstruction: instruction,
                ...(resume ? { resumeHandle: resume } : {}),
                ...(config.voice ? { voice: config.voice } : {}),
                tools: toolDeclarations({ memory: Boolean(memory) }),
              },
              linkEvents,
            );
          },
          events,
          (message) => console.info(message),
        );
      },
      answer: (id, answer) => bridge.answer(id, answer),
      hint: (id) => bridge.hint(id),
      lessonDone: (id) => bridge.lessonDone(id),
      lookUp: (topic) => bridge.liveLookUp(topic),
      ...(memory ? { memory } : {}),
      request: (what, prompt) => bridge.request(what, prompt),
      reactToGame: config.react,
      teachLessons: config.teach,
      speakFacts: config.facts,
      keepPlaying,
      language: config.language,
      media: {
        onAudio: (data, rate) => player.play(data, rate),
        onInterrupted: () => player.stop(),
      },
      onState: (state) => {
        lastPhase = state.phase;
        // Games draw the companion talking while its voice plays.
        tellGame();
        // While the hotkey window is open, talking (either side) keeps it open.
        const now = Date.now();
        if ((state.phase === 'talking' || state.heard) && now < tapUntil.current) {
          tapUntil.current = Math.max(tapUntil.current, now + 1_500);
        }
        setView((v) => ({ ...v, ...state, enabled: true, error: state.error }) as LiveView);
      },
      log: (message) => console.info(message),
    });
    conductor.current = live;
    // Ctrl+Shift+M: the companion is quiet until pressed again.
    const unmute = bridge.onLiveMute(() => live.setMuted(!live.muted));
    setView((v) => ({ ...v, ...live.state, enabled: true, error: live.state.error }) as LiveView);
    const unsubscribe = bridge.onMessage((message: HubToClient) => {
      // The game's talk button (Hollow Knight: right stick press) works like the hotkey.
      if (message.type === 'talk') {
        tapUntil.current = Date.now() + TAP_MS;
        live.talk();
        return;
      }
      live.hub(message);
    });

    // Wake word: speech is cut into short bits and heard on this PC (Whisper tiny); only a bit
    // that starts with the wake phrase opens a session. Nothing is sent before that.
    const wakeMode = config.listen === 'wake-word';
    // Whisper tiny is quick but weak in Arabic ("يا رفيق" came out as "يرى فيه"); base hears it.
    const wakeModel = config.language.startsWith('ar') ? 'base' : 'tiny';
    const recognizer = wakeMode ? new Recognizer(wakeModel) : undefined;
    recognizer
      ?.warm()
      .catch((error: unknown) => console.warn('live voice: wake word model', error));
    // Two looks: the first 1.5 s of a longer sentence (so the session opens while the player is
    // still talking), and the whole bit when it ends. On a match the player's own audio goes to
    // the live model, which hears it far better than the quick local transcript.
    let hearing = false;
    let pendingFull: Int16Array | undefined;
    const isCall = async (pcm: Int16Array) => {
      if (!recognizer) return false;
      const { text } = await recognizer.transcribe(pcm16ToFloat(pcm), config.language);
      const call = matchWake(text, config.wakeWords);
      if (call.matched) console.info(`live: wake word heard ("${text}")`);
      else console.debug(`live: no wake word in "${text}"`);
      return call.matched;
    };
    const answerCall = (pcm: Int16Array) => {
      tapUntil.current = Date.now() + TAP_MS;
      route = 'live';
      live.callWithVoice(pcm);
    };
    const check = (pcm: Int16Array, early: boolean) => {
      if (hearing) {
        // The sentence ended while its start is being checked: decide after that check.
        if (!early) pendingFull = pcm;
        return;
      }
      hearing = true;
      let matched = false;
      isCall(pcm)
        .then((m) => {
          matched = m;
        })
        .catch((error: unknown) => console.warn('live voice: wake word', error))
        .finally(() => {
          hearing = false;
          const full = pendingFull;
          pendingFull = undefined;
          // Everything heard so far (the sentence may still be going on).
          if (matched) answerCall(full ?? wake.takeAll());
          else if (full) check(full, false);
        });
    };
    const wake = new UtteranceDetector(
      (pcm) => check(pcm, false),
      { ...WAKE_VAD, earlyMs: 1_500 },
      undefined,
      (pcm) => check(pcm, true),
    );

    // The microphone: open while it should listen (to the session, or for the wake word) and
    // closed after a quiet while. Each chunk goes to one place.
    let mic: Microphone | undefined;
    let opening = false;
    // Turned off while the microphone was still opening: close it when it opens.
    let disposed = false;
    let unwantedSince = 0;
    let micProblem = false;
    let micProblemAt = 0;
    let route: 'live' | 'wake' | 'none' = 'none';
    const onChunk = (pcm: Int16Array) => {
      if (route === 'live') live.sendAudio(pcm16ToBase64(pcm));
      else if (route === 'wake') wake.push(pcm);
    };
    const tick = () => {
      const now = Date.now();
      // The companion just finished talking (its voice played out): the player may answer now.
      const talking = talkingNow();
      if (wasTalking && !talking) spokeAt = now;
      wasTalking = talking;
      // A headset may have been plugged in (or permission given) since: try the microphone again.
      if (micProblem && now - micProblemAt > MIC_RETRY_MS) {
        micProblem = false;
        setView((v) => ({ ...v, micProblem: false }));
      }
      const sessionUp = live.state.phase === 'ready' || live.state.phase === 'talking';
      const tapped = now < tapUntil.current;
      // Paused: while a question or lesson is open, and just after the companion speaks.
      // Keep playing: the game's sound may reach the microphone, so only right after the
      // companion asks, and while the hotkey (or wake word) window is open.
      let wantLive = keepPlaying
        ? tapped || (live.busy && sessionUp && now - spokeAt < ANSWER_WINDOW_MS)
        : tapped || live.wantsMic();
      if (config.listen === 'always' && playingRef.current) wantLive = true;
      // The wake word is heard on this PC only, so it listens whenever live voice is on (not
      // only while a game is in play: players try "hey buddy" from the main window first).
      const wantWake = wakeMode && !wantLive && !micProblem;
      route = wantLive ? 'live' : wantWake ? 'wake' : 'none';
      const want = wantLive || wantWake;
      if (want && !mic && !opening && !micProblem) {
        opening = true;
        Microphone.open(onChunk).then(
          (opened) => {
            opening = false;
            if (disposed) opened.close();
            else mic = opened;
          },
          (error: unknown) => {
            opening = false;
            micProblem = true;
            micProblemAt = Date.now();
            console.warn('live voice: microphone', error);
            setView((v) => ({ ...v, micProblem: true }));
          },
        );
      }
      if (mic) {
        // "Always": the player starts talking with no session open: open one. Not after a
        // failure (no internet, free minutes used up): the next question tries again.
        if (
          config.listen === 'always' &&
          route === 'live' &&
          !sessionUp &&
          live.state.phase !== 'connecting' &&
          live.state.phase !== 'error' &&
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
      const micOn = Boolean(mic) && route === 'live';
      const wakeListening = Boolean(mic) && route === 'wake';
      // Games show a "listening" sign and lower their sound while the microphone is open.
      micOpenForLive = micOn;
      tellGame();
      setView((v) =>
        v.micOn === micOn && v.wakeListening === wakeListening ? v : { ...v, micOn, wakeListening },
      );
    };
    const timer = setInterval(tick, 100);

    return () => {
      disposed = true;
      clearInterval(timer);
      if (toldGame !== 'false/false') bridge.companionVoice({ speaking: false, listening: false });
      unsubscribe();
      unmute();
      live.dispose();
      mic?.close();
      recognizer?.dispose();
      player.close();
      if (conductor.current === live) conductor.current = undefined;
    };
  }, [config, bridge]);

  // A game is being played (or live voice was just turned on): get a token ready.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs again when play starts
  useEffect(() => {
    if (config.enabled) bridge.livePrewarm();
  }, [config, bridge, playing]);

  /** The voice hotkey: talk now. */
  const talk = useCallback(() => {
    tapUntil.current = Date.now() + TAP_MS;
    conductor.current?.talk();
  }, []);

  return { view, talk };
}
