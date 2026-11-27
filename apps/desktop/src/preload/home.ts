import { contextBridge, ipcRenderer } from 'electron';
import { HOME_IPC, type HomeBridge, type HomeStatus } from '../shared/home-bridge.ts';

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
};

contextBridge.exposeInMainWorld('gameLearningHome', bridge);
