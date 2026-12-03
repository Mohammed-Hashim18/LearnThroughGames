import {
  CompanionMemory,
  GeminiLiveLink,
  LiveConductor,
  type LiveLink,
  LiveModels,
  type LiveState,
  openWithFallback,
  packSnippetsOf,
  pcm16ToBase64,
  searchSnippets,
  systemPrompt,
  toolDeclarations,
} from '@game-learning/live';
import { Microphone, VoicePlayer } from '@game-learning/live/browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import { judgeCode } from '../judge.ts';
import type { DemoPack } from '../packs.ts';
import type { DemoSession } from '../session.ts';
import { LIVE_SERVER } from './server.ts';

export { LIVE_SERVER };

const INSTALL_KEY = 'game-learning:demo-install';
const MEMORY_KEY = 'game-learning:demo-memory';
/** The talk button keeps the microphone open this long (talking keeps it open longer). */
const TAP_MS = 8_000;
/** Close the microphone after it has not been needed for this long. */
const MIC_IDLE_MS = 4_000;

export interface DemoLiveView extends LiveState {
  micOn: boolean;
  micProblem: boolean;
  /** The companion's voice is still playing (replies arrive faster than they play). */
  speaking: boolean;
  /** Free sessions left today for this browser, once the server said. */
  left?: number;
}

/** A random id for this browser, so the free minutes are shared fairly. */
function installId(): string {
  try {
    const saved = localStorage.getItem(INSTALL_KEY);
    if (saved && /^[\w-]{8,64}$/.test(saved)) return saved;
    const id = `web-${crypto.randomUUID()}`;
    localStorage.setItem(INSTALL_KEY, id);
    return id;
  } catch {
    return `web-${crypto.randomUUID()}`;
  }
}

function savedMemory(): unknown {
  try {
    return JSON.parse(localStorage.getItem(MEMORY_KEY) ?? 'null');
  } catch {
    return null;
  }
}

/** Forgets what the companion remembers in this browser. */
export function forgetDemoMemory(): void {
  try {
    localStorage.removeItem(MEMORY_KEY);
  } catch {
    // nothing saved
  }
}

/** Asks the Worker for a one-session Gemini Live token. */
async function liveToken(model: string): Promise<{ token: string; model: string; left?: number }> {
  const response = await fetch(`${LIVE_SERVER.replace(/\/$/, '')}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ install: installId(), model, judge: judgeCode() || undefined }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    token?: string;
    model?: string;
    error?: string;
    sessionsLeftToday?: number;
  };
  if (!response.ok || !body.token || !body.model) {
    throw new Error(body.error ?? `The voice service answered ${response.status}.`);
  }
  return {
    token: body.token,
    model: body.model,
    ...(typeof body.sessionsLeftToday === 'number' ? { left: body.sessionsLeftToday } : {}),
  };
}

/**
 * Live voice in the web demo: the same conductor as the desktop overlay, fed by the page's
 * engine session. The page asks the Worker for a short-lived token and talks to Gemini Live
 * directly; the voice never passes through our server. The microphone opens only while a
 * question or lesson is open, just after the companion talks, or after the talk button.
 */
export function useDemoLive(
  session: DemoSession | undefined,
  pack: DemoPack | undefined,
  enabled: boolean,
) {
  const [view, setView] = useState<DemoLiveView>({
    phase: 'off',
    heard: '',
    said: '',
    micOn: false,
    micProblem: false,
    speaking: false,
  });
  const conductor = useRef<LiveConductor | undefined>(undefined);
  const tapUntil = useRef(0);

  useEffect(() => {
    if (!enabled || !session || !pack) {
      setView((v) => ({ ...v, phase: 'off', heard: '', said: '', micOn: false }));
      return;
    }
    const player = new VoicePlayer();
    const memory = new CompanionMemory(undefined, (data) => {
      try {
        localStorage.setItem(MEMORY_KEY, JSON.stringify(data));
      } catch {
        // kept for this visit only
      }
    });
    memory.load(savedMemory());
    const snippets = packSnippetsOf(pack);
    const models = new LiveModels();
    const live = new LiveConductor({
      // Gemini 4 Live first; a model that does not start gives way to the next (fallback.ts).
      connect: (prompt, events, resume): Promise<LiveLink> =>
        openWithFallback(
          models,
          async (model, linkEvents) => {
            const token = await liveToken(model);
            const { left } = token;
            if (left !== undefined) setView((v) => ({ ...v, left }));
            return new GeminiLiveLink(
              {
                auth: { kind: 'token', token: token.token },
                model: token.model,
                systemInstruction: systemPrompt({ ...prompt, keepPlaying: false }),
                ...(resume ? { resumeHandle: resume } : {}),
                tools: toolDeclarations({ memory: true }),
              },
              linkEvents,
            );
          },
          events,
          (message) => console.info(message),
        ),
      answer: (id, answer) => session.answer(id, answer),
      hint: (id) => session.hint(id),
      lessonDone: (id) => session.lessonDone(id),
      request: (what, prompt) => session.request(what, prompt),
      lookUp: async (topic) => searchSnippets(snippets, topic.slice(0, 200), 3),
      memory,
      reactToGame: true,
      teachLessons: true,
      speakFacts: false,
      keepPlaying: false,
      language: pack.language,
      media: {
        onAudio: (data, rate) => player.play(data, rate),
        onInterrupted: () => player.stop(),
      },
      onState: (state) => {
        const now = Date.now();
        // While the talk window is open, talking (either side) keeps it open.
        if ((state.phase === 'talking' || state.heard) && now < tapUntil.current) {
          tapUntil.current = Math.max(tapUntil.current, now + 1_500);
        }
        setView((v) => ({ ...v, ...state, error: state.error }) as DemoLiveView);
      },
      log: (message) => console.info(message),
    });
    conductor.current = live;
    const unsubscribe = session.subscribe((message) => live.hub(message));
    // Turned on with a question already open: the companion asks that one.
    for (const message of session.catchUp()) live.hub(message);

    let mic: Microphone | undefined;
    let opening = false;
    // Turned off while the microphone was still opening (permission prompt): close it then.
    let disposed = false;
    let micProblem = false;
    let unwantedSince = 0;
    let route = false;
    const onChunk = (pcm: Int16Array) => {
      if (route) live.sendAudio(pcm16ToBase64(pcm));
    };
    const tick = () => {
      const now = Date.now();
      const want = now < tapUntil.current || live.wantsMic();
      route = want;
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
            console.warn('live voice: microphone', error);
            setView((v) => ({ ...v, micProblem: true }));
          },
        );
      }
      if (mic) {
        if (want) unwantedSince = 0;
        else if (!unwantedSince) unwantedSince = now;
        else if (now - unwantedSince > MIC_IDLE_MS) {
          mic.close();
          mic = undefined;
        }
      }
      const micOn = Boolean(mic) && want;
      const speaking = player.speaking;
      setView((v) =>
        v.micOn === micOn && v.speaking === speaking ? v : { ...v, micOn, speaking },
      );
    };
    const timer = setInterval(tick, 100);

    return () => {
      disposed = true;
      clearInterval(timer);
      unsubscribe();
      live.dispose();
      mic?.close();
      player.close();
      if (conductor.current === live) conductor.current = undefined;
    };
  }, [enabled, session, pack]);

  /** The talk button: open the microphone and a session now. */
  const talk = useCallback(() => {
    tapUntil.current = Date.now() + TAP_MS;
    conductor.current?.talk();
  }, []);

  /** M: the companion is quiet until pressed again. */
  const mute = useCallback(() => {
    const live = conductor.current;
    if (live) live.setMuted(!live.muted);
  }, []);

  return { view, talk, mute };
}
