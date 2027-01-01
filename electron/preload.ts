import { contextBridge, ipcRenderer } from 'electron';
import type { PluginBridge, PluginState } from '../shared/plugins';

contextBridge.exposeInMainWorld('javShelfDesktop', {
  isElectron: true,
  plugins: {
    state: () => ipcRenderer.invoke('plugins:state'),
    storageInfo: () => ipcRenderer.invoke('plugins:storage-info'),
    moveStorage: (directory) => ipcRenderer.invoke('plugins:move-storage', directory),
    listModels: (input) => ipcRenderer.invoke('ai:list-models', input),
    gpuInfo: () => ipcRenderer.invoke('ai:gpu'),
    translate: (movieId, service, includePlot) => ipcRenderer.invoke('ai:translate', movieId, service, includePlot),
    pickFiles: (kind) => ipcRenderer.invoke('plugins:pick-files', kind),
    run: (action) => ipcRenderer.invoke('plugins:run', action),
    subscribe: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, state: PluginState) => callback(state);
      ipcRenderer.on('plugins:changed', listener);
      return () => { ipcRenderer.removeListener('plugins:changed', listener); };
    },
  } satisfies PluginBridge,
  pickFolder: () => ipcRenderer.invoke('jav-shelf:pick-folder') as Promise<string | null>,
  pickExecutable: () => ipcRenderer.invoke('jav-shelf:pick-executable') as Promise<string | null>,
  relaunchApp: () => ipcRenderer.invoke('jav-shelf:relaunch') as Promise<void>,
  setTitleBarTheme: (theme: { color: string; symbolColor: string; backgroundColor?: string }) =>
    ipcRenderer.invoke('jav-shelf:set-titlebar-theme', theme) as Promise<void>,
  openExternal: (url: string) =>
    ipcRenderer.invoke('jav-shelf:open-external', url) as Promise<{ ok: boolean }>,
});
