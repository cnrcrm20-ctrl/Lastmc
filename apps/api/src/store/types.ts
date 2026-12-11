/** Depolama katmanı sözleşmesi — MySQL (üretim) ve dosya (yalnızca yerel önizleme). */
import type { ReleaseRecord } from '@lastmc/contracts';

export type DocKey =
  | 'settings'
  | 'versions'
  | 'announcements'
  | 'resourcePack'
  | 'credentials'
  | 'customerDb'
  /** Mağaza/rütbe modülleri — işletme verisi (Supabase). */
  | 'ranks'
  | 'storeItems';

export interface StoredDoc<T> {
  value: T;
  revision: number;
  updatedAt: string;
}

export interface AuditRecord {
  at: string;
  scope: 'owner' | 'customer' | 'system';
  action: string;
  detail: string;
  ip?: string;
}

export interface DocumentStore {
  readonly driver: 'supabase' | 'mysql' | 'file';
  readonly tablePrefix: string;
  init(): Promise<void>;
  getDoc<T>(key: DocKey): Promise<StoredDoc<T> | null>;
  putDoc(key: DocKey, value: unknown): Promise<StoredDoc<unknown>>;
  listReleases(): Promise<ReleaseRecord[]>;
  getRelease(version: string): Promise<ReleaseRecord | null>;
  putRelease(record: ReleaseRecord): Promise<void>;
  appendAudit(record: AuditRecord): Promise<void>;
  countAudit(): Promise<number>;
  close(): Promise<void>;
  /** Migration planı (dry run) ve uygulama. */
  planMigrations(): Promise<{ applied: string[]; pending: string[]; statements: string[] }>;
  applyMigrations(): Promise<{ applied: string[] }>;
}
