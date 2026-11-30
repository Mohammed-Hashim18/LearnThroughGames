import { contextBridge, ipcRenderer } from 'electron';
import type { AskBridge } from '../shared/ask-bridge.ts';
import {
  type DailyMessage,
  HOME_IPC,
  type HomeBridge,
  type HomeStatus,
} from '../shared/home-bridge.ts';

const bridge: HomeBridge = {
  status: () => ipcRenderer.invoke(HOME_IPC.status),
  act: (action, value) => ipcRenderer.invoke(HOME_IPC.act, action, value),
  checkStatus: () => ipcRenderer.invoke(HOME_IPC.checkStatus),
  checkQuestions: () => ipcRenderer.invoke(HOME_IPC.checkQuestions),
  checkSubmit: (answers) => ipcRenderer.invoke(HOME_IPC.checkSubmit, answers),
  onChanged: (listener) => {
    const handler = (_e: unknown, status: HomeStatus) => listener(status);
    ipcRenderer.on(HOME_IPC.changed, handler);
    return () => ipcRenderer.removeListener(HOME_IPC.changed, handler);
  },
  dailyAsk: () => ipcRenderer.invoke(HOME_IPC.dailyAsk),
  dailyAnswer: (id, answer) => ipcRenderer.invoke(HOME_IPC.dailyAnswer, id, answer),
  onDaily: (listener) => {
    const handler = (_e: unknown, message: DailyMessage) => listener(message);
    ipcRenderer.on(HOME_IPC.daily, handler);
    return () => ipcRenderer.removeListener(HOME_IPC.daily, handler);
  },
  side: (box) => ipcRenderer.send(HOME_IPC.side, box),
};

contextBridge.exposeInMainWorld('gameLearningHome', bridge);

// "Ask the companion" (the search runs in the main process). The channel names are written out
// (see ASK_IPC) so this preload shares no code chunk with the other windows' preloads.
const ask: AskBridge = {
  ask: (question) => ipcRenderer.invoke('gl-ask:ask', question),
  copyPrompt: (question) => ipcRenderer.invoke('gl-ask:copy-prompt', question),
};
contextBridge.exposeInMainWorld('gameLearningAsk', ask);
