/**
 * LastMC Launcher — Electron ana süreç.
 * Güvenlik: contextIsolation açık, nodeIntegration kapalı, yalnızca allowlist IPC.
 */
import { app, BrowserWindow, ipcMain, nativeTheme, Notification as ElectronNotification, shell } from 'electron';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DEFAULT_UPDATE_PUBLIC_KEY } from '../shared/update-key';
import { ConfigClient, LAUNCHER_DEFAULT_CONFIG, LastmcApiClient, type ResolvedConfig } from '@lastmc/config-client';
import {
  detectJava,
  ensureJava,
  findJavaBinary,
  parseOptions,
  parsePackList,
  upsertPack,
  updateOptionsResourcePacks,
  installResourcePack,
  installVersion,
  launchMinecraft,
  pickJava,
  pingServer,
  type ServerStatus,
} from '@lastmc/mc-engine';
import { createLogger, type Logger } from '@lastmc/shared';
import { atomicWriteJson } from '@lastmc/shared/node';
import { checkForUpdate, downloadToFile, verifyHash } from '@lastmc/update-client';
import { rm } from 'node:fs/promises';
import type { ChildProcess } from 'node:child_process';
import os from 'node:os';

const APP_VERSION = '1.0.0';
/** Merkezi yapılandırma noktası — API adresi yalnızca burada tanımlı. */
const API_BASE_URL = process.env.LASTMC_API_URL ?? 'https://panel.lastmc.com.tr';
/** Launcher'a gömülü güncelleme doğrulama anahtarı (özel anahtar ASLA gömülmez). */
const notifiedVersions = new Set<string>();
const UPDATE_PUBLIC_KEY = process.env.LASTMC_UPDATE_PUBLIC_KEY || DEFAULT_UPDATE_PUBLIC_KEY;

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
    width: 1260,
    height: 780,
    minWidth: 1024,
    minHeight: 660,
    show: false,
    frame: false,
    backgroundColor: '#08090b',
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
  if (isDev && devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    // Paketlenmiş uygulamada renderer `dist/renderer` altındadır; eski sürümlerde
    // yol yanlış hesaplandığı için pencere siyah kalıyordu. Adayları sırayla dene.
    const candidates = [
      join(__dirname, '../dist/renderer/index.html'),
      join(__dirname, '../renderer/index.html'),
    ];
    const entry = candidates.find((file) => existsSync(file)) ?? candidates[0]!;
    log.info('Renderer yükleniyor', { entry });
    void mainWindow.loadFile(entry).catch((err: Error) => {
      log.error('Renderer yüklenemedi', { error: err.message, entry });
      void showLoadError(err.message);
    });
  }

  // Siyah ekran yerine anlaşılır hata sayfası.
  mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
    if (code === -3) return; // kullanıcı iptal etti
    log.error('Sayfa yüklenemedi', { code, description, url });
    void showLoadError(`${description} (${code})`);
  });
}

async function showLoadError(detail: string): Promise<void> {
  const html = `<html><body style="margin:0;height:100vh;display:grid;place-items:center;background:#08090b;color:#f6f1eb;font-family:Segoe UI,system-ui,sans-serif;text-align:center">
    <div style="max-width:420px;padding:24px">
      <div style="letter-spacing:.34em;font-weight:800;font-size:13px">LASTMC</div>
      <p style="color:#a89e94;font-size:13px;line-height:1.6">Arayüz yüklenemedi. Uygulamayı kapatıp yeniden açmayı dene.<br><small style="color:#6f665e">${detail.replace(/[<>&]/g, '')}</small></p>
    </div></body></html>`;
  await mainWindow?.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => undefined);
}

/**
 * Oyun içi LastMC arayüz paketini (ana menü arka planı, logo, buton dokuları)
 * örneğin kaynak paketlerine kurar ve options.txt'te etkinleştirir.
 * Kullanıcının diğer kaynak paketleri ve ayarları korunur.
 */
function installUiPack(rootDir: string, versionId: string): void {
  const bundled = app.isPackaged
    ? join(process.resourcesPath, 'ui', 'lastmc-ui.zip')
    : join(__dirname, '..', 'build', 'lastmc-ui.zip');
  if (!existsSync(bundled)) {
    log.warn('Arayüz paketi bulunamadı', { bundled });
    return;
  }

  const packsDir = join(rootDir, 'resourcepacks');
  mkdirSync(packsDir, { recursive: true });
  const target = join(packsDir, 'lastmc-ui.zip');
  const same = existsSync(target) && statSync(target).size === statSync(bundled).size;
  if (!same) copyFileSync(bundled, target);

  const gameDir = join(rootDir, 'instances', versionId);
  mkdirSync(gameDir, { recursive: true });
  const optionsPath = join(gameDir, 'options.txt');
  const current = existsSync(optionsPath) ? readFileSync(optionsPath, 'utf8') : '';
  const enabled = parsePackList(parseOptions(current).get('resourcePacks'));
  const nextPacks = upsertPack(enabled, 'lastmc-ui.zip', true);
  let next = updateOptionsResourcePacks(current, nextPacks);

  // pack_format farkı yüzünden "uyumsuz" sayılırsa yine de etkin kalsın.
  const incompatible = parsePackList(parseOptions(next).get('incompatibleResourcePacks'));
  const forced = upsertPack(incompatible, 'lastmc-ui.zip', true);
  const forcedLine = `incompatibleResourcePacks:${JSON.stringify(forced)}`;
  next = /^incompatibleResourcePacks:/m.test(next)
    ? next.replace(/^incompatibleResourcePacks:.*$/m, forcedLine)
    : `${next.replace(/\n?$/, '\n')}${forcedLine}\n`;
  writeFileSync(optionsPath, next);
  log.info('Arayüz paketi hazır', { path: target, copied: !same });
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
let cancelRequested = false;
let activeChild: ChildProcess | null = null;

const serverStatusCache: { at: number; data: ServerStatus } | null = null;
void serverStatusCache;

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
    let settings = readLocalSettings();
    // Launcher'ın kendi kurduğu runtime varsa onu kullan (tekrar indirme yok).
    if (!settings.javaPath) {
      const bundled = findJavaBinary(userData('runtime'));
      if (bundled) {
        settings = writeLocalSettings({ javaPath: bundled });
        log.info('Paket içi Java bulundu', { path: bundled });
      }
    }
    const result = await pickJava(versionId, settings.javaPath);
    return { required: result.required, java: result.java, available: result.available };
  });

  ipcMain.handle('java:install', async (_event, versionId: string) => {
    try {
      const result = await pickJava(versionId, readLocalSettings().javaPath);
      if (result.java) return { ok: true, path: result.java.path, major: result.java.major, alreadyInstalled: true };
      send('launch:progress', {
        stage: 'java',
        percent: 0,
        filesDone: 0,
        filesTotal: 0,
        bytesReceived: 0,
        bytesTotal: 0,
        bytesPerSecond: 0,
        message: `Java ${result.required} indiriliyor`,
      });
      const path = await ensureJava({
        required: result.required,
        runtimeDir: userData('runtime'),
        onProgress: (progress) =>
          send('launch:progress', {
            stage: 'java',
            percent: progress.total ? Math.min(95, Math.round((progress.received / progress.total) * 92)) : 5,
            filesDone: 0,
            filesTotal: 0,
            bytesReceived: progress.received,
            bytesTotal: progress.total,
            bytesPerSecond: progress.bytesPerSecond,
            message: progress.message,
          }),
        shouldAbort: () => cancelRequested,
      });
      writeLocalSettings({ javaPath: path });
      log.info('Java kuruldu', { path });
      return { ok: true, path, major: result.required, alreadyInstalled: false };
    } catch (err) {
      log.error('Java kurulumu başarısız', { error: (err as Error).message });
      return { ok: false, error: (err as Error).message };
    }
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
      const manifest = decision.kind === 'up_to_date' ? null : decision.manifest;

      // Windows bildirimi: yeni sürüm hazırsa bir kez göster, tıklanınca indir.
      if (manifest && !notifiedVersions.has(manifest.version) && ElectronNotification.isSupported()) {
        notifiedVersions.add(manifest.version);
        const zorunlu = decision.kind === 'mandatory';
        const bildirim = new ElectronNotification({
          title: zorunlu ? `LastMC ${manifest.version} güncellemesi zorunlu` : `LastMC ${manifest.version} hazır`,
          body: zorunlu
            ? 'Devam etmek için güncelle. İndirmek için tıkla.'
            : 'Yeni sürüm indirilmeye hazır. Başlatmak için tıkla.',
          silent: false,
        });
        bildirim.on('click', () => {
          mainWindow?.show();
          mainWindow?.focus();
          send('update:prompt', { mandatory: zorunlu });
        });
        bildirim.show();
        log.info('Güncelleme bildirimi gösterildi', { version: manifest.version });
      }

      return { ok: true, decision, manifest };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  ipcMain.handle('launch:cancel', () => {
    cancelRequested = true;
    if (activeChild) {
      try {
        activeChild.kill();
      } catch {
        /* zaten kapanmış */
      }
    }
    return { ok: true };
  });

  ipcMain.handle('server:status', async (_event, fresh: boolean) => {
    const server = lastConfig?.config?.server ?? { host: 'oyna.lastm.com.tr', port: 25565 };
    const status = await pingServer(server.host, server.port, { timeoutMs: 4500 });
    log.info('Sunucu durumu', { online: status.online, players: status.players, latencyMs: status.latencyMs });
    void fresh;
    return status;
  });

  ipcMain.handle('app:openPath', async (_event, which: 'logs' | 'game' | 'userData') => {
    const map = {
      logs: userData('logs'),
      game: userData('minecraft'),
      userData: app.getPath('userData'),
    } as const;
    const target = map[which] ?? map.userData;
    mkdirSync(target, { recursive: true });
    const error = await shell.openPath(target);
    return { ok: !error, error: error || undefined };
  });

  ipcMain.handle('java:list', async () => {
    let settings = readLocalSettings();
    if (!settings.javaPath) {
      const bundled = findJavaBinary(userData('runtime'));
      if (bundled) settings = writeLocalSettings({ javaPath: bundled });
    }
    const list = await detectJava(settings.javaPath);
    return { available: list, selected: settings.javaPath };
  });

  ipcMain.handle('cache:clear', async () => {
    await rm(userData('cache'), { recursive: true, force: true });
    return { ok: true };
  });

  ipcMain.handle('update:download', async (_event, manifest: { version: string; windows: { url: string; sha256: string } }) => {
    try {
      const fileName = `LastMC-Setup-${manifest.version}.exe`;
      const target = userData('updates', fileName);
      const startedAt = Date.now();
      const result = await downloadToFile({
        url: manifest.windows.url.startsWith('http') ? manifest.windows.url : `${API_BASE_URL}${manifest.windows.url}`,
        filePath: target,
        onProgress: (received, total) => {
          const elapsed = Math.max((Date.now() - startedAt) / 1000, 0.001);
          send('update:progress', { received, total, bytesPerSecond: received / elapsed });
        },
      });
      if (!verifyHash(manifest.windows.sha256, result.sha256)) {
        return { ok: false, error: 'İndirilen dosyanın SHA256 değeri manifest ile uyuşmuyor' };
      }
      return { ok: true, path: result.filePath, size: result.bytes };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  ipcMain.handle('update:install', async (_event, installerPath: string) => {
    const error = await shell.openPath(installerPath);
    if (error) return { ok: false, error };
    setTimeout(() => app.quit(), 1200);
    return { ok: true };
  });

  ipcMain.handle('launch:start', async (_event, request: { nickname: string; versionId: string; memoryGb: number }) => {
    if (launchInProgress) return { ok: false, error: 'Başlatma zaten sürüyor' };
    launchInProgress = true;
    cancelRequested = false;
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
        shouldAbort: () => cancelRequested,
        onProgress: (update) => send('launch:progress', update),
      });

      // Oyun içi arayüz (menü arka planı, logo, butonlar)
      installUiPack(rootDir, request.versionId);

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

      if (cancelRequested) return { ok: false, error: 'İptal edildi' };

      // Java yoksa otomatik kur (kullanıcıdan Java bilgisi istenmez).
      const picked = await pickJava(request.versionId, readLocalSettings().javaPath);
      let javaPath = picked.java?.path ?? null;
      if (!javaPath) {
        send('launch:progress', {
          stage: 'java',
          percent: 0,
          filesDone: 0,
          filesTotal: 0,
          bytesReceived: 0,
          bytesTotal: 0,
          bytesPerSecond: 0,
          message: `Java ${picked.required} indiriliyor`,
        });
        javaPath = await ensureJava({
          required: picked.required,
          runtimeDir: userData('runtime'),
          onProgress: (progress) =>
            send('launch:progress', {
              stage: 'java',
              percent: progress.total ? Math.min(95, Math.round((progress.received / progress.total) * 92)) : 5,
              filesDone: 0,
              filesTotal: 0,
              bytesReceived: progress.received,
              bytesTotal: progress.total,
              bytesPerSecond: progress.bytesPerSecond,
              message: progress.message,
            }),
          shouldAbort: () => cancelRequested,
        });
        writeLocalSettings({ javaPath });
      }

      const { result, child } = await launchMinecraft({
        rootDir,
        versionId: request.versionId,
        nickname: request.nickname,
        maxMemoryMb: request.memoryGb * 1024,
        server: resolved.config.server,
        javaPath,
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

      activeChild = child;
      child.on('exit', () => {
        activeChild = null;
        send('launch:game-exit', { code: 0 });
      });

      return { ok: true, result };
    } catch (err) {
      log.error('Başlatma hatası', { error: (err as Error).message });
      const message = (err as Error).name === 'AbortError' ? 'İndirme iptal edildi' : (err as Error).message;
      return { ok: false, error: message };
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
      defaults: LAUNCHER_DEFAULT_CONFIG,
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
