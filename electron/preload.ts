import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('javShelfDesktop', {
  isElectron: true,
  pickFolder: () => ipcRenderer.invoke('jav-shelf:pick-folder') as Promise<string | null>,
  pickExecutable: () => ipcRenderer.invoke('jav-shelf:pick-executable') as Promise<string | null>,
  relaunchApp: () => ipcRenderer.invoke('jav-shelf:relaunch') as Promise<void>,
});
