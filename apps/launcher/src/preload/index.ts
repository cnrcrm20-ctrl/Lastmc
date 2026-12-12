/**
 * Preload — renderer'a yalnızca allowlist edilmiş, dar bir API açar.
 * Node.js'e doğrudan erişim yoktur.
 */
import { contextBridge, ipcRenderer } from 'electron';

const api = {
  // Uygulama / pencere
  appInfo: () => ipcRenderer.invoke('app:info'),
  minimize: () => ipcRenderer.send('window:minimize'),
  close: () => ipcRenderer.send('window:close'),

  // Sistem
  memory: () => ipcRenderer.invoke('system:memory'),
  serverStatus: (fresh = false) => ipcRenderer.invoke('server:status', fresh),
  javaList: () => ipcRenderer.invoke('java:list'),
  detectJava: (versionId: string) => ipcRenderer.invoke('java:detect', versionId),
  installJava: (versionId: string) => ipcRenderer.invoke('java:install', versionId),
  openPath: (which: 'logs' | 'game' | 'userData') => ipcRenderer.invoke('app:openPath', which),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
  openLink: (url: string) => ipcRenderer.invoke('links:open', url),

  // Ayarlar / config
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke('settings:set', patch),
  getConfig: (force = false) => ipcRenderer.invoke('config:get', force),

  // Oyun
  launch: (request: { nickname: string; versionId: string; memoryGb: number }) =>
    ipcRenderer.invoke('launch:start', request),
  cancelLaunch: () => ipcRenderer.invoke('launch:cancel'),

  // Güncelleme
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: (manifest: unknown) => ipcRenderer.invoke('update:download', manifest),
  installUpdate: (path: string) => ipcRenderer.invoke('update:install', path),

  // Olaylar
  onProgress: (handler: (update: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => handler(payload);
    ipcRenderer.on('launch:progress', listener);
    return () => ipcRenderer.removeListener('launch:progress', listener);
  },
  onUpdateProgress: (handler: (update: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => handler(payload);
    ipcRenderer.on('update:progress', listener);
    return () => ipcRenderer.removeListener('update:progress', listener);
  },
  onUpdatePrompt: (handler: (payload: { mandatory: boolean }) => void) => {
    const listener = (_event: unknown, payload: { mandatory: boolean }) => handler(payload);
    ipcRenderer.on('update:prompt', listener);
    return () => ipcRenderer.removeListener('update:prompt', listener);
  },
  onGameExit: (handler: () => void) => {
    const listener = () => handler();
    ipcRenderer.on('launch:game-exit', listener);
    return () => ipcRenderer.removeListener('launch:game-exit', listener);
  },
};

contextBridge.exposeInMainWorld('lastmc', api);

export type LastmcBridge = typeof api;
