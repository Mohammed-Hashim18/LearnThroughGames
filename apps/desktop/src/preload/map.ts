import { contextBridge, ipcRenderer } from 'electron';
import { MAP_IPC, type MapBridge } from '../shared/map-bridge.ts';

const bridge: MapBridge = {
  status: () => ipcRenderer.invoke(MAP_IPC.status),
  practise: (areaId) => ipcRenderer.invoke(MAP_IPC.practise, areaId),
  stop: () => ipcRenderer.invoke(MAP_IPC.stop),
  onChanged: (listener) => {
    const handler = (_e: unknown, status: Parameters<typeof listener>[0]) => listener(status);
    ipcRenderer.on(MAP_IPC.changed, handler);
    return () => ipcRenderer.off(MAP_IPC.changed, handler);
  },
};

contextBridge.exposeInMainWorld('gameLearningMap', bridge);
