/**
 * Renderer ↔ (Electron main | önizleme köprüsü).
 * Tarayıcıda (window.lastmc yoksa) ÖNİZLEME köprüsü devreye girer: aynı arayüz,
 * sahte motor. Üretimde asla kullanılmaz; yalnızca tasarım doğrulaması içindir.
 */
import type { LaunchConfig } from '@lastmc/contracts';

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

export interface Bridge {
  preview: boolean;
  appInfo(): Promise<{ version: string; platform: string; arch: string; apiBaseUrl: string }>;
  minimize(): void;
  close(): void;
  memory(): Promise<{ totalMb: number; freeMb: number }>;
  getSettings(): Promise<LocalSettings>;
  saveSettings(patch: Partial<LocalSettings>): Promise<LocalSettings>;
  getConfig(force?: boolean): Promise<ResolvedConfig>;
  detectJava(versionId: string): Promise<{ required: number; java: { major: number; version: string } | null; available: unknown[] }>;
  openLink(url: string): Promise<boolean>;
  checkUpdate(): Promise<{ ok: boolean; decision?: unknown; error?: string }>;
  launch(request: { nickname: string; versionId: string; memoryGb: number }): Promise<{ ok: boolean; error?: string }>;
  onProgress(handler: (update: ProgressUpdate) => void): () => void;
}

declare global {
  interface Window {
    lastmc?: Omit<Bridge, 'preview'>;
  }
}

const PREVIEW_CONFIG: LaunchConfig = {
  schemaVersion: 1,
  revision: 12,
  status: 'active',
  maintenance: false,
  notice: { title: 'Yeni sezon başladı', message: 'Gens PvP sezonu 4 açıldı. İyi oyunlar!', severity: 'info' },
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
      id: 'a1',
      title: 'Gens PvP Sezon 4',
      description: 'Yeni harita, yeni seviye ödülleri ve sıfırlanmış ekonomi. Sunucuya girişte kaynak paketi otomatik kurulur.',
      imageUrl: './hero.jpg',
      published: true,
      startsAt: null,
      endsAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'a2',
      title: 'Turnuva: 2v2 Pazar 21:00',
      description: 'Ödül havuzu 5.000 token. Katılım için Discord üzerinden kayıt olun.',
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

const PREVIEW_SETTINGS: LocalSettings = { nickname: 'Oyuncu', versionId: '1.21.11', memoryGb: 4, javaPath: null };

function createPreviewBridge(): Bridge {
  const listeners = new Set<(update: ProgressUpdate) => void>();
  let settings = { ...PREVIEW_SETTINGS };

  const emit = (update: ProgressUpdate) => listeners.forEach((l) => l(update));

  const fakeLaunch = async (request: { nickname: string; versionId: string; memoryGb: number }) => {
    if (!/^[A-Za-z0-9_]{3,16}$/.test(request.nickname)) {
      return { ok: false, error: 'Nickname 3-16 karakter olmalı (harf, rakam, alt çizgi)' };
    }
    let received = 0;
    const total = 486 * 1024 * 1024;
    let filesDone = 0;
    const filesTotal = 1284;
    const startedAt = Date.now();
    const step = () => {
      const elapsed = (Date.now() - startedAt) / 1000;
      const speed = 9.5 * 1024 * 1024 + Math.sin(elapsed) * 1.4 * 1024 * 1024;
      received = Math.min(total, received + speed * 0.28);
      filesDone = Math.min(filesTotal, Math.round((received / total) * filesTotal));
      const percent = Math.min(99, (received / total) * 96);
      emit({
        stage: 'downloading',
        percent,
        filesDone,
        filesTotal,
        bytesReceived: received,
        bytesTotal: total,
        bytesPerSecond: speed,
        message: 'Kütüphaneler ve assetler indiriliyor',
      });
      if (received < total) setTimeout(step, 280);
      else {
        emit({
          stage: 'done',
          percent: 100,
          filesDone: filesTotal,
          filesTotal,
          bytesReceived: total,
          bytesTotal: total,
          bytesPerSecond: 0,
          message: 'Önizleme tamamlandı — gerçek launcher oyunu başlatır',
        });
      }
    };
    setTimeout(step, 260);
    return { ok: true };
  };

  return {
    preview: true,
    appInfo: async () => ({
      version: '1.0.0 (önizleme)',
      platform: 'preview',
      arch: 'web',
      apiBaseUrl: '—',
    }),
    minimize: () => undefined,
    close: () => undefined,
    memory: async () => ({ totalMb: 16384, freeMb: 9340 }),
    getSettings: async () => settings,
    saveSettings: async (patch) => {
      settings = { ...settings, ...patch };
      return settings;
    },
    /**
     * Önizleme, çalıştığı sunucunun GERÇEK config'ini kullanır (varsa).
     * Böylece kill switch / duyuru / sürüm değişiklikleri anında görülebilir.
     * Config alınamazsa örnek veriye düşer.
     */
    getConfig: async () => {
      try {
        const res = await fetch('/api/v1/config', { headers: { accept: 'application/json' } });
        if (res.ok) {
          const body = (await res.json()) as { ok?: boolean; data?: LaunchConfig };
          if (body?.ok && body.data) {
            const blocked = body.data.status === 'disabled';
            return {
              state: blocked ? 'disabled' : 'fresh',
              config: body.data,
              ageHours: 0,
              message: blocked ? 'Launcher devre dışı' : 'Canlı yapılandırma',
              playBlocked: blocked,
            };
          }
        }
      } catch {
        /* sunucu yok → örnek veri */
      }
      return {
        state: 'fresh',
        config: PREVIEW_CONFIG,
        ageHours: 0,
        message: 'Önizleme verisi',
        playBlocked: false,
      };
    },
    detectJava: async (versionId: string) => ({
      required: versionId.startsWith('1.21') ? 21 : 17,
      java: { major: 21, version: '21.0.4' },
      available: [],
    }),
    openLink: async () => true,
    checkUpdate: async () => ({ ok: true, decision: { kind: 'up_to_date' } }),
    launch: fakeLaunch,
    onProgress: (handler) => {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
  };
}

export function getBridge(): Bridge {
  if (typeof window !== 'undefined' && window.lastmc) {
    return { preview: false, ...window.lastmc };
  }
  return createPreviewBridge();
}
