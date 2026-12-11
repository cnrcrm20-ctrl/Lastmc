/**
 * LastMC Launcher — Electron ana süreç.
 * Güvenlik: contextIsolation açık, nodeIntegration kapalı, yalnızca allowlist IPC.
 */
import { app, BrowserWindow, ipcMain, nativeTheme, shell } from 'electron';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ConfigClient, LastmcApiClient, type ResolvedConfig } from '@lastmc/config-client';
import { detectJava, installResourcePack, installVersion, launchMinecraft, pickJava } from '@lastmc/mc-engine';
import { createLogger, type Logger } from '@lastmc/shared';
import { atomicWriteJson } from '@lastmc/shared/node';
import { checkForUpdate } from '@lastmc/update-client';
import os from 'node:os';

const APP_VERSION = '1.0.0';
/** Merkezi yapılandırma noktası — API adresi yalnızca burada tanımlı. */
const API_BASE_URL = process.env.LASTMC_API_URL ?? 'https://panel.lastmc.com.tr';
/** Launcher'a gömülü güncelleme doğrulama anahtarı (özel anahtar ASLA gömülmez). */
const UPDATE_PUBLIC_KEY = process.env.LASTMC_UPDATE_PUBLIC_KEY ?? '';

const isDev = !app.isPackaged;

let mainWindow: BrowserWindow | null = null;
let log: Logger;
let configClient: ConfigClient;
let api: LastmcApiClient;
let lastConfig: ResolvedConfig | null = null;

interface LocalSettings {
  nickname: string;
  versionId: string | null;
  memoryGb: number;
  javaPath: string | null;
}

const DEFAULT_LOCAL: LocalSettings = { nickname: '', versionId: null, memoryGb: 4, javaPath: null };

function userData(...parts: string[]): string {
  return join(app.getPath('userData'), ...parts);
}

function readLocalSettings(): LocalSettings {
  try {
    const raw = readFileSync(userData('settings.json'), 'utf8');
    return { ...DEFAULT_LOCAL, ...(JSON.parse(raw) as Partial<LocalSettings>) };
  } catch {
    return { ...DEFAULT_LOCAL };
  }
}

function writeLocalSettings(patch: Partial<LocalSettings>): LocalSettings {
  const next = { ...readLocalSettings(), ...patch };
  mkdirSync(dirname(userData('settings.json')), { recursive: true });
  writeFileSync(userData('settings.json'), JSON.stringify(next, null, 2), 'utf8');
  return next;
}

const FILE_CACHE = {
  async read() {
    try {
      const raw = readFileSync(userData('config-cache.json'), 'utf8');
      return JSON.parse(raw) as { config: never; fetchedAt: string };
    } catch {
      return null;
    }
  },
  async write(entry: { config: never; fetchedAt: string }) {
    await atomicWriteJson(userData('config-cache.json'), entry);
  },
  async clear() {
    try {
      writeFileSync(userData('config-cache.json'), '');
    } catch {
      /* yoksay */
    }
  },
};

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 740,
    minWidth: 940,
    minHeight: 620,
    show: false,
    frame: false,
    backgroundColor: '#08080b',
    title: 'LastMC',
    icon: join(__dirname, '../../build/icon.ico'),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
      devTools: isDev,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Dış bağlantılar yalnızca https ve varsayılan tarayıcıda.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });

  const devUrl = process.env.LASTMC_RENDERER_URL;
  if (isDev && devUrl) void mainWindow.loadURL(devUrl);
  else void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
}

function send(channel: string, payload: unknown): void {
  mainWindow?.webContents.send(channel, payload);
}

async function loadConfig(force = false): Promise<ResolvedConfig> {
  if (!force && lastConfig) return lastConfig;
  const resolved = await configClient.resolve();
  lastConfig = resolved;
  log.info('Config çözüldü', { state: resolved.state, blocked: resolved.playBlocked });
  return resolved;
}

let launchInProgress = false;

function registerIpc(): void {
  ipcMain.handle('app:info', () => ({
    version: APP_VERSION,
    platform: process.platform,
    arch: process.arch,
    apiBaseUrl: API_BASE_URL,
  }));

  ipcMain.on('window:minimize', () => mainWindow?.minimize());
  ipcMain.on('window:close', () => mainWindow?.close());

  ipcMain.handle('system:memory', () => {
    const totalMb = Math.round(os.totalmem() / 1024 / 1024);
    return { totalMb, freeMb: Math.round(os.freemem() / 1024 / 1024) };
  });

  ipcMain.handle('settings:get', () => readLocalSettings());
  ipcMain.handle('settings:set', (_event, patch: Partial<LocalSettings>) => writeLocalSettings(patch ?? {}));

  ipcMain.handle('config:get', async (_event, force: boolean) => {
    const resolved = await loadConfig(Boolean(force));
    return resolved;
  });

  ipcMain.handle('java:detect', async (_event, versionId: string) => {
    const settings = readLocalSettings();
    const result = await pickJava(versionId, settings.javaPath);
    return { required: result.required, java: result.java, available: result.available };
  });

  ipcMain.handle('links:open', async (_event, url: string) => {
    if (!/^https:\/\//i.test(url)) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('update:check', async () => {
    try {
      const manifestUrl = lastConfig?.config?.update.manifestUrl;
      const decision = await checkForUpdate({
        currentVersion: APP_VERSION,
        publicKey: UPDATE_PUBLIC_KEY,
        fetchManifest: () => (manifestUrl ? fetch(manifestUrl).then((r) => r.json()) : api.getUpdateManifest()),
      });
      return { ok: true, decision };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  ipcMain.handle('launch:start', async (_event, request: { nickname: string; versionId: string; memoryGb: number }) => {
    if (launchInProgress) return { ok: false, error: 'Başlatma zaten sürüyor' };
    launchInProgress = true;
    try {
      const resolved = await loadConfig();
      if (!resolved.config) return { ok: false, error: resolved.message };
      if (resolved.playBlocked) return { ok: false, error: resolved.message };

      // Sunucu tarafı yetki: kill switch + nickname doğrulama + min sürüm
      const authorization = await api
        .authorizeLaunch({ nickname: request.nickname, version: request.versionId, launcherVersion: APP_VERSION })
        .catch(() => null);

      if (authorization && !authorization.allowed) {
        return { ok: false, error: authorization.message };
      }

      const rootDir = userData('minecraft');
      mkdirSync(rootDir, { recursive: true });

      const version = await import('@lastmc/mc-engine').then((m) => m.fetchVersionJson(request.versionId));
      const startedAt = Date.now();
      send('launch:progress', { stage: 'checking', percent: 1, filesDone: 0, filesTotal: 0, bytesReceived: 0, bytesTotal: 0, bytesPerSecond: 0, message: 'Dosyalar kontrol ediliyor' });

      await installVersion({
        rootDir,
        version,
        log,
        onProgress: (update) => send('launch:progress', update),
      });

      const pack = resolved.config.resourcePack;
      if (pack) {
        send('launch:progress', {
          stage: 'resourcepack',
          percent: 97,
          filesDone: 0,
          filesTotal: 0,
          bytesReceived: 0,
          bytesTotal: 0,
          bytesPerSecond: 0,
          message: 'Kaynak paketi kontrol ediliyor',
        });
        const gameDir = join(rootDir, 'instances', request.versionId);
        const packResult = await installResourcePack({
          spec: { url: pack.url, fileName: pack.fileName, sha256: pack.sha256, version: pack.version },
          cacheDir: userData('cache', 'resourcepacks'),
          gameDir,
          log,
        });
        if (!packResult.installed) log.warn('Kaynak paketi kurulamadı', { message: packResult.message });
      }

      const { result } = await launchMinecraft({
        rootDir,
        versionId: request.versionId,
        nickname: request.nickname,
        maxMemoryMb: request.memoryGb * 1024,
        server: resolved.config.server,
        javaPath: readLocalSettings().javaPath,
        log,
      });

      send('launch:progress', {
        stage: 'done',
        percent: 100,
        filesDone: 0,
        filesTotal: 0,
        bytesReceived: 0,
        bytesTotal: 0,
        bytesPerSecond: 0,
        message: `Oyun başlatıldı (${Math.round((Date.now() - startedAt) / 1000)} sn)`,
      });

      return { ok: true, result };
    } catch (err) {
      log.error('Başlatma hatası', { error: (err as Error).message });
      return { ok: false, error: (err as Error).message };
    } finally {
      launchInProgress = false;
    }
  });
}

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    log = createLogger({
      level: isDev ? 'DEBUG' : 'INFO',
      scope: 'launcher',
      sink: (line) => {
        try {
          mkdirSync(userData('logs'), { recursive: true });
          const file = userData('logs', `launcher-${new Date().toISOString().slice(0, 10)}.log`);
          writeFileSync(file, `${line}\n`, { flag: 'a' });
        } catch {
          /* log yazılamazsa uygulama durmaz */
        }
      },
    });

    nativeTheme.themeSource = 'dark';
    api = new LastmcApiClient({ baseUrl: API_BASE_URL });
    configClient = new ConfigClient({
      fetcher: () => api.getConfig(),
      cache: FILE_CACHE as never,
      defaultTtlHours: 24,
    });

    registerIpc();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

void detectJava;
void existsSync;
