/**
 * Dosya tabanlı depo — YALNIZCA yerel önizleme/geliştirme içindir.
 * Üretimde kullanılmaz (STORAGE_DRIVER=mysql zorunlu) ve panelde
 * "geliştirme deposu" uyarısı gösterilir. Veritabanı değişimi gizli yapılmaz.
 */
import type { ReleaseRecord } from '@lastmc/contracts';
import { nowIso } from '@lastmc/shared';
import { atomicWriteJson, readJsonSafe } from '@lastmc/shared/node';
import { join } from 'node:path';
import { MIGRATIONS, migrationPlan } from './migrations';
import type { AuditRecord, DocKey, DocumentStore, StoredDoc } from './types';

interface FileState {
  docs: Record<string, { value: unknown; revision: number; updatedAt: string }>;
  releases: Record<string, ReleaseRecord>;
  audit: AuditRecord[];
  migrations: string[];
}

export class FileStore implements DocumentStore {
  readonly driver = 'file' as const;
  readonly tablePrefix = 'lastmc_';
  private state: FileState = { docs: {}, releases: {}, audit: [], migrations: [] };
  private readonly path: string;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly dir: string) {
    this.path = join(dir, 'dev-store.json');
  }

  async init(): Promise<void> {
    const loaded = await readJsonSafe<FileState>(this.path);
    if (loaded) {
      this.state = {
        docs: loaded.docs ?? {},
        releases: loaded.releases ?? {},
        audit: loaded.audit ?? [],
        migrations: loaded.migrations ?? [],
      };
    }
  }

  private persist(): Promise<void> {
    const snapshot = JSON.parse(JSON.stringify(this.state)) as FileState;
    this.queue = this.queue.then(() => atomicWriteJson(this.path, snapshot)).catch(() => undefined);
    return this.queue;
  }

  async getDoc<T>(key: DocKey): Promise<StoredDoc<T> | null> {
    const doc = this.state.docs[key];
    return doc ? { value: doc.value as T, revision: doc.revision, updatedAt: doc.updatedAt } : null;
  }

  async putDoc(key: DocKey, value: unknown): Promise<StoredDoc<unknown>> {
    const prev = this.state.docs[key];
    const stored = {
      value,
      revision: (prev?.revision ?? 0) + 1,
      updatedAt: nowIso(),
    };
    this.state.docs[key] = stored;
    await this.persist();
    return stored;
  }

  async listReleases(): Promise<ReleaseRecord[]> {
    return Object.values(this.state.releases).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  }

  async getRelease(version: string): Promise<ReleaseRecord | null> {
    return this.state.releases[version] ?? null;
  }

  async putRelease(record: ReleaseRecord): Promise<void> {
    this.state.releases[record.version] = record;
    await this.persist();
  }

  async appendAudit(record: AuditRecord): Promise<void> {
    this.state.audit.push(record);
    if (this.state.audit.length > 5000) this.state.audit.splice(0, this.state.audit.length - 5000);
    await this.persist();
  }

  async countAudit(): Promise<number> {
    return this.state.audit.length;
  }

  async planMigrations() {
    const plan = migrationPlan(this.tablePrefix, this.state.migrations);
    const statements = MIGRATIONS.filter((m) => plan.pending.includes(m.id)).map(
      (m) => `-- ${m.id}: ${m.description}\n-- (dosya deposunda SQL çalıştırılmaz)`,
    );
    return { applied: plan.applied, pending: plan.pending, statements };
  }

  async applyMigrations(): Promise<{ applied: string[] }> {
    const pending = MIGRATIONS.filter((m) => !this.state.migrations.includes(m.id)).map((m) => m.id);
    this.state.migrations.push(...pending);
    await this.persist();
    return { applied: pending };
  }

  async close(): Promise<void> {
    await this.queue;
  }

  describe() {
    return { driver: 'file', host: this.path, database: 'dev-store.json', prefix: '', startedAt: nowIso() };
  }
}
