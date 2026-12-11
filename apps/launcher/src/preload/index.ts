/**
 * Preload — renderer'a yalnızca allowlist edilmiş, dar bir API açar.
 * Node.js'e doğrudan erişim yoktur.
 */
import { contextBridge, ipcRenderer } from 'electron';

const api = {
  appInfo: () => ipcRenderer.invoke('app:info'),
  minimize: () => ipcRenderer.send('window:minimize'),
  close: () => ipcRenderer.send('window:close'),
  memory: () => ipcRenderer.invoke('system:memory'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke('settings:set', patch),
  getConfig: (force = false) => ipcRenderer.invoke('config:get', force),
  detectJava: (versionId: string) => ipcRenderer.invoke('java:detect', versionId),
  openLink: (url: string) => ipcRenderer.invoke('links:open', url),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  launch: (request: { nickname: string; versionId: string; memoryGb: number }) =>
    ipcRenderer.invoke('launch:start', request),
  onProgress: (handler: (update: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => handler(payload);
    ipcRenderer.on('launch:progress', listener);
    return () => ipcRenderer.removeListener('launch:progress', listener);
  },
};

contextBridge.exposeInMainWorld('lastmc', api);

export type LastmcBridge = typeof api;
