import { contextBridge, ipcRenderer } from 'electron';
import { SETTINGS_IPC, type SettingsBridge } from '../shared/settings-bridge.ts';

const bridge: SettingsBridge = {
  status: () => ipcRenderer.invoke(SETTINGS_IPC.status),
  unlock: (pin) => ipcRenderer.invoke(SETTINGS_IPC.unlock, pin),
  setPin: (pin) => ipcRenderer.invoke(SETTINGS_IPC.setPin, pin),
  clearPin: () => ipcRenderer.invoke(SETTINGS_IPC.clearPin),
  load: (game) => ipcRenderer.invoke(SETTINGS_IPC.load, game),
  save: (values, removeKeys, game) =>
    ipcRenderer.invoke(SETTINGS_IPC.save, values, removeKeys, game),
  clearGame: (game) => ipcRenderer.invoke(SETTINGS_IPC.clearGame, game),
  choosePack: () => ipcRenderer.invoke(SETTINGS_IPC.choosePack),
  switchProfile: (id) => ipcRenderer.invoke(SETTINGS_IPC.switchProfile, id),
  createProfile: (name) => ipcRenderer.invoke(SETTINGS_IPC.createProfile, name),
  renameProfile: (id, name) => ipcRenderer.invoke(SETTINGS_IPC.renameProfile, id, name),
  saveTemplate: (name, values) => ipcRenderer.invoke(SETTINGS_IPC.saveTemplate, name, values),
  exportTemplate: (id) => ipcRenderer.invoke(SETTINGS_IPC.exportTemplate, id),
  importTemplate: () => ipcRenderer.invoke(SETTINGS_IPC.importTemplate),
  liveKeys: () => ipcRenderer.invoke(SETTINGS_IPC.liveKeys),
  saveLiveKey: (kind, key) => ipcRenderer.invoke(SETTINGS_IPC.saveLiveKey, kind, key),
  clearLiveKey: (kind) => ipcRenderer.invoke(SETTINGS_IPC.clearLiveKey, kind),
  forgetLiveMemory: () => ipcRenderer.invoke(SETTINGS_IPC.forgetLiveMemory),
  liveSessionsLeft: () => ipcRenderer.invoke(SETTINGS_IPC.liveSessionsLeft),
};

contextBridge.exposeInMainWorld('gameLearningSettings', bridge);
