import { contextBridge, ipcRenderer } from 'electron';
import {
  MAKE_PACK_IPC,
  type MakePackBridge,
  type MakePackProgress,
} from '../shared/make-pack-bridge.ts';

const bridge: MakePackBridge = {
  status: () => ipcRenderer.invoke(MAKE_PACK_IPC.status),
  chooseFile: () => ipcRenderer.invoke(MAKE_PACK_IPC.chooseFile),
  saveKey: (key) => ipcRenderer.invoke(MAKE_PACK_IPC.saveKey, key),
  clearKey: () => ipcRenderer.invoke(MAKE_PACK_IPC.clearKey),
  start: (request) => ipcRenderer.invoke(MAKE_PACK_IPC.start, request),
  cancel: () => ipcRenderer.invoke(MAKE_PACK_IPC.cancel),
  study: (dir) => ipcRenderer.invoke(MAKE_PACK_IPC.study, dir),
  openFolder: (dir) => ipcRenderer.invoke(MAKE_PACK_IPC.openFolder, dir),
  getKeyPage: () => ipcRenderer.invoke(MAKE_PACK_IPC.getKeyPage),
  copyPrompt: (request) => ipcRenderer.invoke(MAKE_PACK_IPC.copyPrompt, request),
  copyReviewPrompt: (request) => ipcRenderer.invoke(MAKE_PACK_IPC.copyReviewPrompt, request),
  checkReview: (review, answer, language) =>
    ipcRenderer.invoke(MAKE_PACK_IPC.checkReview, review, answer, language),
  checkAnswer: (answer, language) =>
    ipcRenderer.invoke(MAKE_PACK_IPC.checkAnswer, answer, language),
  translateSources: () => ipcRenderer.invoke(MAKE_PACK_IPC.translateSources),
  translateCopy: (dir, part) => ipcRenderer.invoke(MAKE_PACK_IPC.translateCopy, dir, part),
  translateCheck: (dir, answers) => ipcRenderer.invoke(MAKE_PACK_IPC.translateCheck, dir, answers),
  translateMake: (dir, answers) => ipcRenderer.invoke(MAKE_PACK_IPC.translateMake, dir, answers),
  onProgress: (listener) => {
    const handler = (_e: unknown, progress: MakePackProgress) => listener(progress);
    ipcRenderer.on(MAKE_PACK_IPC.progress, handler);
    return () => ipcRenderer.removeListener(MAKE_PACK_IPC.progress, handler);
  },
};

contextBridge.exposeInMainWorld('gameLearningMakePack', bridge);
