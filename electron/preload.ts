import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('javShelfDesktop', {
  isElectron: true,
  pickFolder: () => ipcRenderer.invoke('jav-shelf:pick-folder') as Promise<string | null>,
  pickExecutable: () => ipcRenderer.invoke('jav-shelf:pick-executable') as Promise<string | null>,
  relaunchApp: () => ipcRenderer.invoke('jav-shelf:relaunch') as Promise<void>,
  setTitleBarTheme: (theme: { color: string; symbolColor: string; backgroundColor?: string }) =>
    ipcRenderer.invoke('jav-shelf:set-titlebar-theme', theme) as Promise<void>,
  openExternal: (url: string) =>
    ipcRenderer.invoke('jav-shelf:open-external', url) as Promise<{ ok: boolean }>,
});
