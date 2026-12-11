/**
 * Renderer ↔ (Electron main | önizleme köprüsü).
 * Tarayıcıda (window.lastmc yoksa) ÖNİZLEME köprüsü devreye girer: aynı arayüz,
 * gerçek API'den gelen config + sahte motor. Üretimde kullanılmaz.
 */
import type { LaunchConfig, UpdateManifest } from '@lastmc/contracts';

export interface ProgressUpdate {
  stage: string;
  percent: number;
  filesDone: number;
  filesTotal: number;
  bytesReceived: number;
  bytesTotal: number;
  bytesPerSecond: number;
  message: string;
}

export interface ResolvedConfig {
  state: 'fresh' | 'cache_valid' | 'cache_expired' | 'config_invalid' | 'unavailable' | 'disabled';
  config: LaunchConfig | null;
  ageHours: number | null;
  message: string;
  playBlocked: boolean;
}

export interface LocalSettings {
  nickname: string;
  versionId: string | null;
  memoryGb: number;
  javaPath: string | null;
}

export interface ServerStatus {
  online: boolean;
  address: string;
  port: number;
  latencyMs: number | null;
  players: { online: number; max: number } | null;
  version: string | null;
  motd: string | null;
  srv: boolean;
  error?: string;
  cached?: boolean;
}

export interface JavaEntry {
  path: string;
  version: string;
  major: number;
  source: string;
}

export interface UpdateCheckResult {
  ok: boolean;
  decision?: { kind: 'up_to_date' | 'optional' | 'mandatory'; manifest?: UpdateManifest; reason?: string };
  manifest?: UpdateManifest | null;
  error?: string;
}

export interface Bridge {
  preview: boolean;
  appInfo(): Promise<{ version: string; platform: string; arch: string; apiBaseUrl: string }>;
  minimize(): void;
  close(): void;
  memory(): Promise<{ totalMb: number; freeMb: number }>;
  getSettings(): Promise<LocalSettings>;
  saveSettings(patch: Partial<LocalSettings>): Promise<LocalSettings>;
  getConfig(force?: boolean): Promise<ResolvedConfig>;
  detectJava(versionId: string): Promise<{ required: number; java: { major: number; version: string } | null; available: JavaEntry[] }>;
  javaList(): Promise<{ available: JavaEntry[]; selected: string | null }>;
  serverStatus(fresh?: boolean): Promise<ServerStatus>;
  openPath(which: 'logs' | 'game' | 'userData'): Promise<{ ok: boolean; error?: string }>;
  clearCache(): Promise<{ ok: boolean }>;
  openLink(url: string): Promise<boolean>;
  checkUpdate(): Promise<UpdateCheckResult>;
  downloadUpdate(manifest: UpdateManifest): Promise<{ ok: boolean; path?: string; size?: number; error?: string }>;
  installUpdate(path: string): Promise<{ ok: boolean; error?: string }>;
  launch(request: { nickname: string; versionId: string; memoryGb: number }): Promise<{ ok: boolean; error?: string }>;
  cancelLaunch(): Promise<{ ok: boolean }>;
  onProgress(handler: (update: ProgressUpdate) => void): () => void;
  onUpdateProgress(handler: (update: { received: number; total: number; bytesPerSecond: number }) => void): () => void;
  onGameExit(handler: () => void): () => void;
}

declare global {
  interface Window {
    lastmc?: Omit<Bridge, 'preview'>;
  }
}

const FALLBACK_CONFIG: LaunchConfig = {
  schemaVersion: 1,
  revision: 12,
  status: 'active',
  maintenance: false,
  notice: null,
  server: { host: 'oyna.lastmc.com.tr', port: 25565 },
  versions: [
    { id: '1.21.11', label: '1.21.11', active: true, recommended: true },
    { id: '1.21.4', label: '1.21.4', active: true, recommended: false },
    { id: '1.20.4', label: '1.20.4', active: true, recommended: false },
    { id: '1.18.2', label: '1.18.2', active: true, recommended: false },
    { id: '1.16.5', label: '1.16.5', active: true, recommended: false },
  ],
  defaultVersion: '1.21.11',
  memory: { options: [2, 3, 4, 5, 6, 7, 8], default: 4 },
  links: { discord: 'https://discord.gg/vAnTS8nqD', website: null },
  announcements: [
    {
      id: 'demo-1',
      title: 'Gens PvP Sezon 4',
      description:
        'Yeni harita, sıfırlanmış ekonomi ve seviye ödülleri. Sunucuya girişte Gens PvP kaynak paketi otomatik kurulur.',
      imageUrl: './hero.jpg',
      published: true,
      startsAt: null,
      endsAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'demo-2',
      title: '2v2 Turnuva · Pazar 21:00',
      description: 'Ödül havuzu 5.000 token. Kayıt Discord üzerinden alınır.',
      imageUrl: null,
      published: true,
      startsAt: null,
      endsAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'demo-3',
      title: 'ViaVersion güncellendi',
      description: '1.21.11 istemcileri artık ek plugin olmadan bağlanabiliyor.',
      imageUrl: null,
      published: true,
      startsAt: null,
      endsAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ],
  resourcePack: {
    url: 'https://cdn.lastmc.com.tr/pack/genspvp.zip',
    fileName: 'genspvp-pack.zip',
    sha256: 'a'.repeat(64),
    version: '4.2',
    active: true,
    description: 'Gens PvP sunucu kaynak paketi',
    updatedAt: new Date().toISOString(),
  },
  branding: { logoUrl: null, heroUrl: null },
  update: { manifestUrl: null },
  cache: { ttlHours: 24 },
  updatedAt: new Date().toISOString(),
};

const PREVIEW_SETTINGS: LocalSettings = { nickname: '', versionId: '1.21.11', memoryGb: 4, javaPath: null };

/** Son kullanılan nickname tarayıcıda hatırlanır (gerçek launcher'da electron-store). */
const NICK_KEY = 'lastmc.preview.nickname';
const readNick = (): string => {
  try {
    return localStorage.getItem(NICK_KEY) ?? '';
  } catch {
    return '';
  }
};
const writeNick = (value: string) => {
  try {
    if (value) localStorage.setItem(NICK_KEY, value);
    else localStorage.removeItem(NICK_KEY);
  } catch {
    /* gizli mod */
  }
};

function createPreviewBridge(): Bridge {
  const progressListeners = new Set<(update: ProgressUpdate) => void>();
  const updateListeners = new Set<(u: { received: number; total: number; bytesPerSecond: number }) => void>();
  const exitListeners = new Set<() => void>();
  let settings = { ...PREVIEW_SETTINGS, nickname: readNick() };
  let cancelled = false;

  const emit = (update: ProgressUpdate) => progressListeners.forEach((l) => l(update));

  const apiGet = async <T,>(path: string): Promise<T | null> => {
    try {
      const res = await fetch(path, { headers: { accept: 'application/json' } });
      if (!res.ok) return null;
      const body = (await res.json()) as { ok?: boolean; data?: T };
      return body?.ok && body.data ? body.data : null;
    } catch {
      return null;
    }
  };

  const fakeLaunch = async (request: { nickname: string; versionId: string; memoryGb: number }) => {
    if (!/^[A-Za-z0-9_]{3,16}$/.test(request.nickname)) {
      return { ok: false, error: 'Nickname 3-16 karakter olmalı (harf, rakam, alt çizgi)' };
    }
    cancelled = false;
    const total = 512 * 1024 * 1024;
    const filesTotal = 1386;
    const startedAt = Date.now();
    let received = 0;

    const tick = () => {
      if (cancelled) {
        emit({ stage: 'error', percent: 0, filesDone: 0, filesTotal, bytesReceived: received, bytesTotal: total, bytesPerSecond: 0, message: 'İndirme iptal edildi' });
        return;
      }
      const elapsed = (Date.now() - startedAt) / 1000;
      // Gerçekçi dalgalanan hız (önizleme)
      const speed = 11.2 * 1024 * 1024 + Math.sin(elapsed * 0.9) * 3.1 * 1024 * 1024;
      received = Math.min(total, received + speed * 0.25);
      const progress = received / total;
      const stage =
        progress < 0.06
          ? 'checking'
          : progress < 0.82
            ? 'downloading'
            : progress < 0.92
              ? 'verifying'
              : 'resourcepack';
      emit({
        stage,
        percent: Math.min(99, progress * 96),
        filesDone: Math.round(progress * filesTotal),
        filesTotal,
        bytesReceived: received,
        bytesTotal: total,
        bytesPerSecond: speed,
        message:
          stage === 'checking'
            ? 'Dosyalar kontrol ediliyor'
            : stage === 'downloading'
              ? 'Kütüphaneler ve assetler indiriliyor'
              : stage === 'verifying'
                ? 'Dosya bütünlüğü doğrulanıyor'
                : 'Kaynak paketi kuruluyor',
      });
      if (received < total) {
        setTimeout(tick, 250);
      } else {
        emit({
          stage: 'done',
          percent: 100,
          filesDone: filesTotal,
          filesTotal,
          bytesReceived: total,
          bytesTotal: total,
          bytesPerSecond: 0,
          message: 'Önizleme: gerçek launcher oyunu başlatır',
        });
      }
    };
    setTimeout(tick, 300);
    return { ok: true };
  };

  return {
    preview: true,
    appInfo: async () => ({ version: '1.0.0 (önizleme)', platform: 'web', arch: 'browser', apiBaseUrl: '—' }),
    minimize: () => undefined,
    close: () => undefined,
    memory: async () => ({ totalMb: 16384, freeMb: 9340 }),
    getSettings: async () => settings,
    saveSettings: async (patch) => {
      settings = { ...settings, ...patch };
      if (typeof patch.nickname === 'string') writeNick(patch.nickname);
      return settings;
    },

    /** Gerçek API config'i varsa onu kullanır; yoksa demo veri. */
    getConfig: async () => {
      const live = await apiGet<LaunchConfig>('/api/v1/config');
      const config = live ?? FALLBACK_CONFIG;
      const blocked = config.status === 'disabled';
      return {
        state: blocked ? 'disabled' : live ? 'fresh' : 'cache_valid',
        config,
        ageHours: live ? 0 : 3,
        message: blocked
          ? config.notice?.message || 'Launcher devre dışı'
          : live
            ? 'Canlı yapılandırma'
            : 'Sunucuya ulaşılamadı — örnek veri gösteriliyor',
        playBlocked: blocked,
      };
    },

    detectJava: async (versionId: string) => ({
      required: versionId.startsWith('1.21') ? 21 : 17,
      java: { major: 21, version: '21.0.4' },
      available: [],
    }),

    javaList: async () => ({
      available: [
        { path: 'C:\\Program Files\\Java\\jdk-21\\bin\\java.exe', version: '21.0.4', major: 21, source: 'common' },
        { path: 'C:\\Program Files\\Java\\jdk-17\\bin\\java.exe', version: '17.0.11', major: 17, source: 'common' },
      ],
      selected: settings.javaPath,
    }),

    /** Önizlemede gerçek SLP sorgusu API üzerinden yapılır. */
    serverStatus: async (fresh = false) => {
      const live = await apiGet<ServerStatus>(`/api/v1/server/status${fresh ? '?fresh=1' : ''}`);
      if (live) return live;
      const cfg = (await apiGet<LaunchConfig>('/api/v1/config')) ?? FALLBACK_CONFIG;
      return {
        online: false,
        address: cfg.server.host,
        port: cfg.server.port,
        latencyMs: null,
        players: null,
        version: null,
        motd: null,
        srv: false,
        error: 'Sunucuya ulaşılamadı (önizleme)',
      };
    },

    openPath: async () => ({ ok: true }),
    clearCache: async () => ({ ok: true }),
    openLink: async (url: string) => {
      window.open(url, '_blank', 'noopener,noreferrer');
      return true;
    },

    checkUpdate: async () => {
      const live = await apiGet<UpdateManifest>('/api/v1/update/manifest');
      if (live) return { ok: true, manifest: live, decision: { kind: 'optional', manifest: live } };
      return { ok: true, decision: { kind: 'up_to_date' }, manifest: null };
    },

    downloadUpdate: async (manifest: UpdateManifest) => {
      const total = manifest.windows.size || 78_000_000;
      let received = 0;
      const startedAt = Date.now();
      await new Promise<void>((resolve) => {
        const tick = () => {
          received = Math.min(total, received + 9 * 1024 * 1024);
          updateListeners.forEach((l) =>
            l({ received, total, bytesPerSecond: received / Math.max((Date.now() - startedAt) / 1000, 0.01) }),
          );
          if (received >= total) resolve();
          else setTimeout(tick, 200);
        };
        tick();
      });
      return { ok: true, path: '(önizleme) LastMC-Setup.exe', size: total };
    },

    installUpdate: async () => ({ ok: true }),

    launch: fakeLaunch,
    cancelLaunch: async () => {
      cancelled = true;
      return { ok: true };
    },

    onProgress: (handler) => {
      progressListeners.add(handler);
      return () => progressListeners.delete(handler);
    },
    onUpdateProgress: (handler) => {
      updateListeners.add(handler);
      return () => updateListeners.delete(handler);
    },
    onGameExit: (handler) => {
      exitListeners.add(handler);
      return () => exitListeners.delete(handler);
    },
  };
}

export function getBridge(): Bridge {
  if (typeof window !== 'undefined' && window.lastmc) {
    return { preview: false, ...window.lastmc };
  }
  return createPreviewBridge();
}
