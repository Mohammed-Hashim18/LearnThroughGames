import { contextBridge, ipcRenderer } from 'electron';
import { MAP_IPC, type MapBridge } from '../shared/map-bridge.ts';

const bridge: MapBridge = {
  status: () => ipcRenderer.invoke(MAP_IPC.status),
  practise: (areaId) => ipcRenderer.invoke(MAP_IPC.practise, areaId),
  stop: () => ipcRenderer.invoke(MAP_IPC.stop),
};

contextBridge.exposeInMainWorld('gameLearningMap', bridge);
