/**
 * Ayar/duyuru/sürüm/kaynak paketi servisleri.
 * Her okuma şema doğrulamasından geçer: bozuk veri uygulamayı çökertmez,
 * güvenli varsayılana düşer ve loglanır.
 */
import {
  AnnouncementSchema,
  CUSTOMER_EDITABLE_SETTINGS,
  DEFAULT_SETTINGS,
  LaunchConfigSchema,
  ResourcePackSchema,
  SettingsSchema,
  VersionEntrySchema,
  type Announcement,
  type LaunchConfig,
  type PanelScope,
  type ResourcePack,
  type Settings,
  type VersionEntry,
} from '@lastmc/contracts';
import { nowIso, type Logger } from '@lastmc/shared';
import type { ApiEnv } from '../env';
import type { DocumentStore } from '../store';

export interface SaveSettingsResult {
  settings: Settings;
  changed: string[];
}

export class SettingsService {
  constructor(
    private readonly store: DocumentStore,
    private readonly env: ApiEnv,
    private readonly log: Logger,
  ) {}

  private mediaUrl(url: string | null): string | null {
    if (!url) return null;
    // Mutlak URL veya kök-göreli yol olduğu gibi bırakılır; yalnızca çıplak dosya adı ön eklenir.
    if (/^https?:\/\//i.test(url) || url.startsWith('/')) return url;
    return `${this.env.publicMediaBase.replace(/\/$/, '')}/${url.replace(/^\//, '')}`;
  }

  async getSettings(): Promise<Settings> {
    const doc = await this.store.getDoc<unknown>('settings').catch(() => null);
    if (!doc) return { ...DEFAULT_SETTINGS };
    const parsed = SettingsSchema.safeParse(doc.value);
    if (!parsed.success) {
      this.log.warn('Kayıtlı ayarlar geçersiz, varsayılana dönüldü', { issues: parsed.error.issues.map((i) => i.path.join('.')) });
      return { ...DEFAULT_SETTINGS };
    }
    return parsed.data;
  }

  async saveSettings(patch: Record<string, unknown>, scope: PanelScope): Promise<SaveSettingsResult> {
    const current = await this.getSettings();
    const allowed = scope === 'owner' ? Object.keys(DEFAULT_SETTINGS) : [...CUSTOMER_EDITABLE_SETTINGS];

    const next: Record<string, unknown> = { ...current };
    const changed: string[] = [];
    for (const key of Object.keys(patch)) {
      if (!allowed.includes(key)) continue;
      if (JSON.stringify(next[key]) === JSON.stringify(patch[key])) continue;
      next[key] = patch[key];
      changed.push(key);
    }

    const parsed = SettingsSchema.safeParse(next);
    if (!parsed.success) {
      const detail = parsed.error.issues.map((i) => `${i.path.join('.') || 'ayar'}: ${i.message}`).join('; ');
      throw Object.assign(new Error(detail), { code: 'validation_failed' });
    }

    // Varsayılan sürüm aktif sürümlerden biri olmalı.
    const versions = await this.getVersions();
    const activeIds = versions.filter((v) => v.active).map((v) => v.id);
    if (parsed.data.defaultVersion && activeIds.length > 0 && !activeIds.includes(parsed.data.defaultVersion)) {
      parsed.data.defaultVersion = activeIds[0] ?? null;
    }
    if (!parsed.data.memory.options.includes(parsed.data.memory.default)) {
      parsed.data.memory.default = parsed.data.memory.options[0] ?? 4;
    }

    await this.store.putDoc('settings', parsed.data);
    return { settings: parsed.data, changed };
  }

  async getVersions(): Promise<VersionEntry[]> {
    const doc = await this.store.getDoc<unknown>('versions').catch(() => null);
    if (!doc) return DEFAULT_VERSIONS;
    const parsed = VersionEntrySchema.array().safeParse(doc.value);
    if (!parsed.success) {
      this.log.warn('Sürüm listesi geçersiz, varsayılana dönüldü');
      return DEFAULT_VERSIONS;
    }
    return parsed.data;
  }

  async saveVersions(versions: VersionEntry[]): Promise<VersionEntry[]> {
    const parsed = VersionEntrySchema.array().min(1).safeParse(versions);
    if (!parsed.success) throw Object.assign(new Error('Sürüm listesi geçersiz'), { code: 'validation_failed' });
    const seen = new Set<string>();
    for (const v of parsed.data) {
      if (seen.has(v.id)) throw Object.assign(new Error(`Sürüm tekrar ediyor: ${v.id}`), { code: 'validation_failed' });
      seen.add(v.id);
    }
    if (!parsed.data.some((v) => v.active)) {
      throw Object.assign(new Error('En az bir sürüm aktif olmalı'), { code: 'validation_failed' });
    }
    await this.store.putDoc('versions', parsed.data);

    // Varsayılan sürüm silinmiş olabilir → düzelt.
    const settings = await this.getSettings();
    const activeIds = parsed.data.filter((v) => v.active).map((v) => v.id);
    if (!settings.defaultVersion || !activeIds.includes(settings.defaultVersion)) {
      await this.store.putDoc('settings', { ...settings, defaultVersion: activeIds[0] ?? null });
    }
    return parsed.data;
  }

  async getAnnouncements(includeUnpublished = false): Promise<Announcement[]> {
    const doc = await this.store.getDoc<unknown>('announcements').catch(() => null);
    if (!doc) return [];
    const parsed = AnnouncementSchema.array().safeParse(doc.value);
    if (!parsed.success) {
      this.log.warn('Duyurular geçersiz, boş liste kullanıldı');
      return [];
    }
    const now = Date.now();
    return parsed.data
      .filter((a) => includeUnpublished || a.published)
      .filter((a) => {
        if (includeUnpublished) return true;
        const startOk = !a.startsAt || new Date(a.startsAt).getTime() <= now;
        const endOk = !a.endsAt || new Date(a.endsAt).getTime() >= now;
        return startOk && endOk;
      })
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  }

  async saveAnnouncement(input: unknown, existing?: Announcement): Promise<Announcement> {
    const now = nowIso();
    const base = {
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const parsed = AnnouncementSchema.safeParse({ ...(input as object), ...base });
    if (!parsed.success) {
      const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      throw Object.assign(new Error(detail), { code: 'validation_failed' });
    }
    const list = await this.getAnnouncements(true);
    const index = list.findIndex((a) => a.id === parsed.data.id);
    if (index >= 0) list[index] = parsed.data;
    else list.unshift(parsed.data);
    await this.store.putDoc('announcements', list);
    return parsed.data;
  }

  async deleteAnnouncement(id: string): Promise<boolean> {
    const list = await this.getAnnouncements(true);
    const next = list.filter((a) => a.id !== id);
    if (next.length === list.length) return false;
    await this.store.putDoc('announcements', next);
    return true;
  }

  async getResourcePack(): Promise<ResourcePack | null> {
    const doc = await this.store.getDoc<unknown>('resourcePack').catch(() => null);
    if (!doc) return null;
    const parsed = ResourcePackSchema.safeParse(doc.value);
    if (!parsed.success) {
      this.log.warn('Kaynak paketi kaydı geçersiz, yok sayıldı');
      return null;
    }
    return parsed.data;
  }

  async saveResourcePack(input: unknown): Promise<ResourcePack | null> {
    if (input === null) {
      await this.store.putDoc('resourcePack', null);
      return null;
    }
    const parsed = ResourcePackSchema.safeParse({ ...(input as object), updatedAt: nowIso() });
    if (!parsed.success) {
      const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      throw Object.assign(new Error(detail), { code: 'validation_failed' });
    }
    await this.store.putDoc('resourcePack', parsed.data);
    return parsed.data;
  }

  /** Launcher'a giden tek config belgesi. Sır içermez, şema ile doğrulanır. */
  async buildLaunchConfig(): Promise<LaunchConfig> {
    const settings = await this.getSettings();
    const versions = await this.getVersions();
    const announcements = (await this.getAnnouncements()).slice(0, 8);
    const pack = await this.getResourcePack();
    const activeVersions = versions.filter((v) => v.active);
    const defaultVersion =
      settings.defaultVersion && activeVersions.some((v) => v.id === settings.defaultVersion)
        ? settings.defaultVersion
        : (activeVersions[0]?.id ?? null);

    const docs = await Promise.all([
      this.store.getDoc('settings').catch(() => null),
      this.store.getDoc('versions').catch(() => null),
      this.store.getDoc('announcements').catch(() => null),
      this.store.getDoc('resourcePack').catch(() => null),
    ]);
    const revision = docs.reduce((sum, d) => sum + (d?.revision ?? 0), 0);

    const config: LaunchConfig = {
      schemaVersion: 1,
      revision,
      status: settings.status,
      maintenance: settings.maintenance,
      notice: settings.notice,
      server: settings.server,
      versions: activeVersions,
      defaultVersion,
      memory: settings.memory,
      links: { discord: settings.links.discord || null, website: settings.links.website || null },
      announcements: announcements.map((a) => ({ ...a, imageUrl: this.mediaUrl(a.imageUrl) })),
      resourcePack:
        pack && pack.active
          ? { ...pack, url: pack.url, updatedAt: pack.updatedAt }
          : null,
      branding: {
        logoUrl: this.mediaUrl(settings.branding.logoUrl),
        heroUrl: this.mediaUrl(settings.branding.heroUrl),
      },
      update: { manifestUrl: settings.update.manifestUrl },
      cache: settings.cache,
      updatedAt: nowIso(),
    };

    // Son güvenlik ağı: şema dışı bir durum launcher'a gitmesin.
    return LaunchConfigSchema.parse(config);
  }
}

export const DEFAULT_VERSIONS: VersionEntry[] = [
  { id: '1.21.11', label: '1.21.11', active: true, recommended: true },
  { id: '1.21.4', label: '1.21.4', active: true, recommended: false },
  { id: '1.20.4', label: '1.20.4', active: true, recommended: false },
  { id: '1.18.2', label: '1.18.2', active: true, recommended: false },
  { id: '1.16.5', label: '1.16.5', active: true, recommended: false },
];
