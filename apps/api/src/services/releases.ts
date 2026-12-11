/**
 * Release yönetimi.
 * Kural: manifest yalnızca `published` + imzası geçerli kayıtlardan üretilir.
 * Taslak (draft) sürümler kullanıcılara hiçbir şekilde görünmez.
 */
import {
  ReleaseRecordSchema,
  UpdateManifestSchema,
  updateSignatureFields,
  type ReleaseRecord,
  type UpdateManifest,
} from '@lastmc/contracts';
import { nowIso, type Logger } from '@lastmc/shared';
import { canonicalPayload, sha256File, verifyEd25519 } from '@lastmc/shared/node';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ApiEnv } from '../env';
import type { DocumentStore } from '../store';

export class ReleaseService {
  constructor(
    private readonly store: DocumentStore,
    private readonly env: ApiEnv,
    private readonly log: Logger,
  ) {}

  async list(): Promise<ReleaseRecord[]> {
    return this.store.listReleases();
  }

  async get(version: string): Promise<ReleaseRecord | null> {
    return this.store.getRelease(version);
  }

  /** Launcher'a sunulan manifest: en yüksek sürümlü, yayınlanmış ve imzası doğrulanmış kayıt. */
  async currentManifest(): Promise<UpdateManifest | null> {
    const releases = (await this.store.listReleases()).filter((r) => r.status === 'published');
    if (releases.length === 0) return null;
    const sorted = releases.sort((a, b) => (a.published_at < b.published_at ? 1 : -1));
    for (const record of sorted) {
      const manifest = this.toManifest(record);
      if (this.verify(manifest)) return manifest;
      this.log.error('Yayınlanmış sürümün imzası geçersiz, atlandı', { version: record.version });
    }
    return null;
  }

  toManifest(record: ReleaseRecord): UpdateManifest {
    return {
      schemaVersion: 1,
      version: record.version,
      minimum_supported_version: record.minimum_supported_version,
      mandatory: record.mandatory,
      release_notes: record.release_notes,
      published_at: record.published_at,
      windows: record.windows,
    };
  }

  verify(manifest: UpdateManifest): boolean {
    if (!this.env.updatePublicKey) return false;
    const payload = canonicalPayload(
      updateSignatureFields({
        version: manifest.version,
        minimum_supported_version: manifest.minimum_supported_version,
        mandatory: manifest.mandatory,
        sha256: manifest.windows.sha256,
        published_at: manifest.published_at,
      }),
    );
    return verifyEd25519(payload, manifest.windows.signature, this.env.updatePublicKey);
  }

  /** Taslak oluşturur. Yayınlanmadan manifest'te görünmez. */
  async createDraft(input: unknown): Promise<ReleaseRecord> {
    const now = nowIso();
    const parsed = ReleaseRecordSchema.safeParse({
      ...(input as object),
      status: 'draft',
      created_at: now,
      published_at: now,
    });
    if (!parsed.success) {
      const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      throw Object.assign(new Error(detail), { code: 'validation_failed' });
    }
    const record = parsed.data;
    const existing = await this.store.getRelease(record.version);
    if (existing && existing.status === 'published') {
      throw Object.assign(new Error(`${record.version} zaten yayınlanmış`), { code: 'conflict' });
    }
    await this.store.putRelease(record);
    return record;
  }

  /**
   * Yayınlama:
   *  1) dosya diskte var mı,  2) SHA256 kayıtla uyuşuyor mu,
   *  3) imza public key ile geçerli mi. Üçü de tamamsa manifest'e girer.
   */
  async publish(version: string): Promise<ReleaseRecord> {
    const record = await this.store.getRelease(version);
    if (!record) throw Object.assign(new Error('Sürüm bulunamadı'), { code: 'not_found' });
    if (record.status === 'published') return record;

    if (!this.env.updatePublicKey) {
      throw Object.assign(new Error('Sunucuda UPDATE_PUBLIC_KEY tanımlı değil; imza doğrulanamaz'), {
        code: 'conflict',
      });
    }

    const filePath = join(this.env.uploadDir, 'releases', record.file_name);
    if (!existsSync(filePath)) {
      throw Object.assign(new Error(`Yüklenen dosya bulunamadı: ${record.file_name}`), { code: 'conflict' });
    }
    const digest = await sha256File(filePath);
    if (digest.toLowerCase() !== record.windows.sha256.toLowerCase()) {
      throw Object.assign(new Error('Dosya SHA256 değeri kayıtla uyuşmuyor, yayınlanmadı'), { code: 'conflict' });
    }

    const manifest = this.toManifest(record);
    if (!this.verify(manifest)) {
      throw Object.assign(new Error('Dijital imza doğrulanamadı, yayınlanmadı'), { code: 'conflict' });
    }

    const published: ReleaseRecord = { ...record, status: 'published' };
    await this.store.putRelease(published);
    return published;
  }

  /** Geri alma: sürümü yayından çeker (dosya silinmez, kayıt korunur). */
  async revoke(version: string): Promise<ReleaseRecord> {
    const record = await this.store.getRelease(version);
    if (!record) throw Object.assign(new Error('Sürüm bulunamadı'), { code: 'not_found' });
    const revoked: ReleaseRecord = { ...record, status: 'revoked' };
    await this.store.putRelease(revoked);
    return revoked;
  }

  validateManifestShape(manifest: unknown) {
    return UpdateManifestSchema.safeParse(manifest);
  }
}
