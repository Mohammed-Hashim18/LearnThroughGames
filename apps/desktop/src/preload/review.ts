import { contextBridge, ipcRenderer } from 'electron';
import { REVIEW_IPC, type ReviewBridge } from '../shared/review-bridge.ts';

const bridge: ReviewBridge = {
  status: () => ipcRenderer.invoke(REVIEW_IPC.status),
  unlock: (pin) => ipcRenderer.invoke(REVIEW_IPC.unlock, pin),
  decide: (questionId, decision, edited) =>
    ipcRenderer.invoke(REVIEW_IPC.decide, questionId, decision, edited),
  setReviewer: (name) => ipcRenderer.invoke(REVIEW_IPC.setReviewer, name),
  exportCopy: () => ipcRenderer.invoke(REVIEW_IPC.exportCopy),
  apply: () => ipcRenderer.invoke(REVIEW_IPC.apply),
};

contextBridge.exposeInMainWorld('gameLearningReview', bridge);
