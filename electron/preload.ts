import { contextBridge, ipcRenderer } from 'electron';

export interface JavDbSessionStatus {
  available: boolean;
  loggedIn: boolean;
  hasSession: boolean;
  cookieCount: number;
  windowOpen: boolean;
}

contextBridge.exposeInMainWorld('javShelfDesktop', {
  isElectron: true,
  pickFolder: () => ipcRenderer.invoke('jav-shelf:pick-folder') as Promise<string | null>,
  pickExecutable: () => ipcRenderer.invoke('jav-shelf:pick-executable') as Promise<string | null>,
  relaunchApp: () => ipcRenderer.invoke('jav-shelf:relaunch') as Promise<void>,
  openJavDbLogin: () => ipcRenderer.invoke('jav-shelf:javdb-login') as Promise<JavDbSessionStatus>,
  getJavDbSessionStatus: () => ipcRenderer.invoke('jav-shelf:javdb-status') as Promise<JavDbSessionStatus>,
  clearJavDbSession: () => ipcRenderer.invoke('jav-shelf:javdb-logout') as Promise<JavDbSessionStatus>,
  setTitleBarTheme: (theme: { color: string; symbolColor: string; backgroundColor?: string }) =>
    ipcRenderer.invoke('jav-shelf:set-titlebar-theme', theme) as Promise<void>,
  openExternal: (url: string) =>
    ipcRenderer.invoke('jav-shelf:open-external', url) as Promise<{ ok: boolean }>,
});
