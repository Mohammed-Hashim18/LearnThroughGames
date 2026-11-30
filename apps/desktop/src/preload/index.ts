import type { HubToClient } from '@game-learning/protocol';
import { contextBridge, ipcRenderer } from 'electron';
import type { AskBridge, AskOpen } from '../shared/ask-bridge.ts';
import {
  type DisplaySettings,
  IPC,
  type LiveConfig,
  type OverlayBridge,
  type RaceOverlay,
  type VoiceConfig,
  type VoiceDownload,
  type XpBadgeMode,
} from '../shared/bridge.ts';

const bridge: OverlayBridge & {
  onHotkey(listener: (key: number) => void): () => void;
  onXpBadge(listener: (mode: XpBadgeMode) => void): () => void;
  onToggleXpBadge(listener: () => void): () => void;
  onDisplay(listener: (display: DisplaySettings) => void): () => void;
  onVoiceConfig(listener: (config: VoiceConfig) => void): () => void;
  onVoiceHotkey(listener: () => void): () => void;
  onVoiceDownload(listener: (download: VoiceDownload) => void): () => void;
  onLiveConfig(listener: (config: LiveConfig) => void): () => void;
  onAskOpen(listener: (open: AskOpen) => void): () => void;
  onPractising(listener: (area: string | null) => void): () => void;
  onRace(listener: (race: RaceOverlay | null) => void): () => void;
  onRaceKey(listener: (slot: number) => void): () => void;
} = {
  onMessage(listener) {
    const handler = (_: unknown, message: HubToClient) => listener(message);
    ipcRenderer.on(IPC.message, handler);
    return () => ipcRenderer.off(IPC.message, handler);
  },
  onHotkey(listener) {
    const handler = (_: unknown, key: number) => listener(key);
    ipcRenderer.on(IPC.hotkey, handler);
    return () => ipcRenderer.off(IPC.hotkey, handler);
  },
  onXpBadge(listener) {
    const handler = (_: unknown, mode: XpBadgeMode) => listener(mode);
    ipcRenderer.on(IPC.xpBadge, handler);
    return () => ipcRenderer.off(IPC.xpBadge, handler);
  },
  onDisplay(listener) {
    const handler = (_: unknown, display: DisplaySettings) => listener(display);
    ipcRenderer.on(IPC.display, handler);
    return () => ipcRenderer.off(IPC.display, handler);
  },
  onToggleXpBadge(listener) {
    const handler = () => listener();
    ipcRenderer.on(IPC.toggleXpBadge, handler);
    return () => ipcRenderer.off(IPC.toggleXpBadge, handler);
  },
  onVoiceConfig(listener) {
    const handler = (_: unknown, config: VoiceConfig) => listener(config);
    ipcRenderer.on(IPC.voiceConfig, handler);
    return () => ipcRenderer.off(IPC.voiceConfig, handler);
  },
  onVoiceHotkey(listener) {
    const handler = () => listener();
    ipcRenderer.on(IPC.voiceHotkey, handler);
    return () => ipcRenderer.off(IPC.voiceHotkey, handler);
  },
  onPractising(listener) {
    const handler = (_: unknown, area: string | null) => listener(area);
    ipcRenderer.on(IPC.practising, handler);
    return () => ipcRenderer.off(IPC.practising, handler);
  },
  onVoiceDownload(listener) {
    const handler = (_: unknown, download: VoiceDownload) => listener(download);
    ipcRenderer.on(IPC.voiceDownload, handler);
    return () => ipcRenderer.off(IPC.voiceDownload, handler);
  },
  answer: (challengeId, answer, sure) =>
    ipcRenderer.send(IPC.answer, challengeId, answer, sure === true),
  onLiveConfig(listener) {
    const handler = (_: unknown, config: LiveConfig) => listener(config);
    ipcRenderer.on(IPC.liveConfig, handler);
    return () => ipcRenderer.off(IPC.liveConfig, handler);
  },
  liveToken: () => ipcRenderer.invoke(IPC.liveToken),
  livePrewarm: () => ipcRenderer.send(IPC.livePrewarm),
  liveLookUp: (topic) => ipcRenderer.invoke(IPC.liveLookUp, topic),
  liveMemory: () => ipcRenderer.invoke(IPC.liveMemory),
  saveLiveMemory: (data) => ipcRenderer.send(IPC.saveLiveMemory, data),
  request: (what, prompt) => ipcRenderer.send(IPC.request, what, prompt),
  bonus: (size, reason) => ipcRenderer.send(IPC.bonus, size, reason),
  companionVoice: (voice) => ipcRenderer.send(IPC.companionVoice, voice),
  chainStart: (systemInstruction, language) =>
    ipcRenderer.invoke(IPC.chainStart, systemInstruction, language),
  chainStep: (id, input) => ipcRenderer.invoke(IPC.chainStep, id, input),
  chainEnd: (id) => ipcRenderer.send(IPC.chainEnd, id),
  onAskOpen(listener) {
    const handler = (_: unknown, open: AskOpen) => listener(open);
    ipcRenderer.on('gl-ask:open', handler);
    return () => ipcRenderer.off('gl-ask:open', handler);
  },
  onRace(listener) {
    const handler = (_: unknown, race: RaceOverlay | null) => listener(race);
    ipcRenderer.on(IPC.race, handler);
    return () => ipcRenderer.off(IPC.race, handler);
  },
  onRaceKey(listener) {
    const handler = (_: unknown, slot: number) => listener(slot);
    ipcRenderer.on(IPC.raceKey, handler);
    return () => ipcRenderer.off(IPC.raceKey, handler);
  },
  racePlay: (card, target) => ipcRenderer.send(IPC.racePlay, card, target),
  dismiss: (challengeId) => ipcRenderer.send(IPC.dismiss, challengeId),
  lessonDone: (lessonId) => ipcRenderer.send(IPC.lessonDone, lessonId),
  skipBreak: (breakId) => ipcRenderer.send(IPC.skipBreak, breakId),
  hint: (challengeId) => ipcRenderer.send(IPC.hint, challengeId),
  setInteractive: (interactive) => ipcRenderer.send(IPC.interactive, interactive),
  setKeyboard: (on) => ipcRenderer.send(IPC.keyboard, on),
  setVoiceReady: (ready) => ipcRenderer.send(IPC.voiceReady, ready),
};

contextBridge.exposeInMainWorld('gameLearning', bridge);

// "Ask the companion" (the search runs in the main process). The channel names are written out
// (see ASK_IPC) so this preload shares no code chunk with the other windows' preloads.
const ask: AskBridge = {
  ask: (question) => ipcRenderer.invoke('gl-ask:ask', question),
  copyPrompt: (question) => ipcRenderer.invoke('gl-ask:copy-prompt', question),
};
contextBridge.exposeInMainWorld('gameLearningAsk', ask);
