import { contextBridge, ipcRenderer } from 'electron';
import {
  type DailyMessage,
  HOME_IPC,
  type HomeBridge,
  type HomeStatus,
} from '../shared/home-bridge.ts';

const bridge: HomeBridge = {
  status: () => ipcRenderer.invoke(HOME_IPC.status),
  act: (action, value) => ipcRenderer.invoke(HOME_IPC.act, action, value),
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
};

contextBridge.exposeInMainWorld('gameLearningHome', bridge);
