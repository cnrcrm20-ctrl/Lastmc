/**
 * Supabase (PostgreSQL + PostgREST) depolama katmanı.
 *
 * Bizim tarafımızın verisi burada: ayarlar, sürümler, duyurular, kaynak paketi,
 * yayınlar, audit, medya. Müşterinin MySQL'i ayrı ve yalnızca SELECT.
 *
 * - service_role anahtarı yalnızca sunucuda; frontend'e asla gitmez.
 * - Her istek 8 saniye zaman aşımına sahip (asla asılı kalmaz).
 * - RLS açık: publishable/anon anahtar tabloları göremez.
 */
import type { ReleaseRecord } from '@lastmc/contracts';
import { nowIso } from '@lastmc/shared';
import type { ApiEnv } from '../env';
import { SUPABASE_MIGRATIONS } from './supabase-schema';
import type { AuditRecord, DocKey, DocumentStore, StoredDoc } from './types';

interface SupabaseCfg {
  url: string;
  serviceKey: string;
  tablePrefix: string;
}

type Row = Record<string, unknown>;

export class SupabaseStore implements DocumentStore {
  readonly driver = 'supabase' as const;
  readonly tablePrefix: string;
  private readonly cfg: SupabaseCfg;
  private readonly base: string;

  constructor(cfg: SupabaseCfg) {
    this.cfg = cfg;
    this.tablePrefix = cfg.tablePrefix;
    this.base = `${cfg.url.replace(/\/+$/, '')}/rest/v1`;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      apikey: this.cfg.serviceKey,
      authorization: `Bearer ${this.cfg.serviceKey}`,
      'content-type': 'application/json',
      accept: 'application/json',
      ...extra,
    };
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.base}${path}`, {
      ...init,
      headers: this.headers((init.headers as Record<string, string>) ?? {}),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Supabase ${res.status}: ${text.slice(0, 200) || res.statusText}`);
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  async init(): Promise<void> {
    if (!this.cfg.url || !this.cfg.serviceKey) {
      throw new Error('SUPABASE_URL ve SUPABASE_SERVICE_KEY zorunlu');
    }
    // Tablolar yoksa anlaşılır hata ver (sessizce dosya deposuna düşme yok).
    try {
      await this.request(`/${this.tablePrefix}documents?select=doc_key&limit=1`);
    } catch (err) {
      throw new Error(
        `Supabase tabloları hazır değil (${this.tablePrefix}*). supabase/schema.sql dosyasını SQL editöründe çalıştırın. Ayrıntı: ${(err as Error).message}`,
      );
    }
  }

  async getDoc<T>(key: DocKey): Promise<StoredDoc<T> | null> {
    const rows = await this.request<Row[]>(
      `/${this.tablePrefix}documents?doc_key=eq.${encodeURIComponent(key)}&select=body,revision,updated_at&limit=1`,
    );
    const row = rows?.[0];
    if (!row) return null;
    return {
      value: row.body as T,
      revision: Number(row.revision ?? 1),
      updatedAt: new Date(String(row.updated_at)).toISOString(),
    };
  }

  async putDoc(key: DocKey, value: unknown): Promise<StoredDoc<unknown>> {
    const existing = await this.getDoc(key).catch(() => null);
    const revision = (existing?.revision ?? 0) + 1;
    const updatedAt = nowIso();
    await this.request(`/${this.tablePrefix}documents?on_conflict=doc_key`, {
      method: 'POST',
      headers: { prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([{ doc_key: key, body: value, revision, updated_at: updatedAt }]),
    });
    return { value, revision, updatedAt };
  }

  async listReleases(): Promise<ReleaseRecord[]> {
    const rows = await this.request<Row[]>(`/${this.tablePrefix}releases?select=body&order=created_at.desc`);
    return (rows ?? []).map((r) => r.body as ReleaseRecord);
  }

  async getRelease(version: string): Promise<ReleaseRecord | null> {
    const rows = await this.request<Row[]>(
      `/${this.tablePrefix}releases?version=eq.${encodeURIComponent(version)}&select=body&limit=1`,
    );
    return (rows?.[0]?.body as ReleaseRecord | undefined) ?? null;
  }

  async putRelease(record: ReleaseRecord): Promise<void> {
    await this.request(`/${this.tablePrefix}releases?on_conflict=version`, {
      method: 'POST',
      headers: { prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([
        {
          version: record.version,
          status: record.status,
          body: record,
          created_at: record.created_at,
          updated_at: nowIso(),
        },
      ]),
    });
  }

  async appendAudit(record: AuditRecord): Promise<void> {
    await this.request(`/${this.tablePrefix}audit`, {
      method: 'POST',
      headers: { prefer: 'return=minimal' },
      body: JSON.stringify([
        {
          at: record.at,
          scope: record.scope,
          action: record.action,
          detail: record.detail.slice(0, 500),
          ip: record.ip ?? null,
        },
      ]),
    });
  }

  async countAudit(): Promise<number> {
    const res = await fetch(`${this.base}/${this.tablePrefix}audit?select=id`, {
      method: 'HEAD',
      headers: this.headers({ prefer: 'count=exact', 'range-unit': 'items', range: '0-0' }),
      signal: AbortSignal.timeout(8000),
    });
    const range = res.headers.get('content-range');
    const total = range?.split('/')[1];
    return total && total !== '*' ? Number(total) : 0;
  }

  /** Supabase'de DDL PostgREST'ten çalışmaz: plan gösterilir, uygulama tablo varlığını doğrular. */
  async planMigrations(): Promise<{ applied: string[]; pending: string[]; statements: string[] }> {
    const appliedRows = await this.request<Row[]>(`/${this.tablePrefix}migrations?select=id`).catch(() => []);
    const applied = (appliedRows ?? []).map((r) => String(r.id));
    const pending = SUPABASE_MIGRATIONS.filter((m) => !applied.includes(m.id));
    return {
      applied,
      pending: pending.map((m) => m.id),
      statements: pending.flatMap((m) => m.statements(this.tablePrefix)),
    };
  }

  async applyMigrations(): Promise<{ applied: string[] }> {
    const plan = await this.planMigrations();
    if (plan.pending.length === 0) return { applied: [] };

    // Tablolar SQL editöründe oluşturulmuş olmalı; burada yalnızca doğrular ve işaretleriz.
    for (const table of ['documents', 'releases', 'audit', 'media', 'migrations']) {
      const res = await fetch(`${this.base}/${this.tablePrefix}${table}?select=*&limit=0`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        throw new Error(
          `${this.tablePrefix}${table} tablosu yok. supabase/schema.sql dosyasını Supabase SQL editöründe çalıştırın.`,
        );
      }
    }

    await this.request(`/${this.tablePrefix}migrations?on_conflict=id`, {
      method: 'POST',
      headers: { prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(plan.pending.map((id) => ({ id, applied_at: nowIso() }))),
    });
    return { applied: plan.pending };
  }

  async close(): Promise<void> {
    /* HTTP tabanlı: kapatılacak havuz yok */
  }

  describe(): { driver: string; host: string; database: string; prefix: string; startedAt: string } {
    const host = (() => {
      try {
        return new URL(this.cfg.url).host;
      } catch {
        return this.cfg.url;
      }
    })();
    return {
      driver: 'supabase',
      host,
      database: 'postgres (supabase)',
      prefix: this.tablePrefix,
      startedAt: nowIso(),
    };
  }

  /** Kurulum ekranı için bağlantı testi — anahtar geri dönmez. */
  static async testConnection(cfg: { url: string; serviceKey: string }): Promise<{ ok: boolean; error?: string; serverVersion?: string }> {
    try {
      const res = await fetch(`${cfg.url.replace(/\/+$/, '')}/rest/v1/?select=1`, {
        headers: { apikey: cfg.serviceKey, authorization: `Bearer ${cfg.serviceKey}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return { ok: false, error: `Supabase ${res.status}` };
      return { ok: true, serverVersion: 'supabase/postgres' };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }
}

export type { SupabaseCfg };
