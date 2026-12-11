/**
 * Launcher güncelleme istemcisi.
 *
 * Akış: manifest getir → sürüm/semver karşılaştır → indir (temp) →
 * SHA256 doğrula → Ed25519 imza doğrula → kurulumu başlat.
 * Mevcut kurulum, indirme + doğrulama bitmeden ASLA değiştirilmez.
 * Hatalı güncellemede önceki kuruluma dönüş için installer yedeği tutulur.
 */
import { UpdateManifestSchema, updateSignatureFields, type UpdateManifest } from '@lastmc/contracts';
import { canonicalPayload, sha256, verifyEd25519 } from '@lastmc/shared/node';

export interface VersionParts {
  major: number;
  minor: number;
  patch: number;
}

export function parseVersion(version: string): VersionParts | null {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

/** a < b ⇒ negatif, a == b ⇒ 0, a > b ⇒ pozitif. Geçersiz sürüm 0 kabul edilir. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a) ?? { major: 0, minor: 0, patch: 0 };
  const pb = parseVersion(b) ?? { major: 0, minor: 0, patch: 0 };
  return pa.major - pb.major || pa.minor - pb.minor || pa.patch - pb.patch;
}

export type UpdateDecision =
  | { kind: 'up_to_date' }
  | { kind: 'optional'; manifest: UpdateManifest }
  | { kind: 'mandatory'; manifest: UpdateManifest; reason: string };

export interface UpdateCheckOptions {
  currentVersion: string;
  publicKey: string;
  fetchManifest: () => Promise<unknown>;
}

export class UpdateError extends Error {
  readonly code: 'manifest_invalid' | 'signature_invalid' | 'hash_mismatch' | 'download_failed' | 'not_available';
  constructor(code: UpdateError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * Manifestin imzasını imzalanmış alanlar üzerinden doğrular.
 * SHA256 sadece bütünlük sağlar; yayıncı kimliği Ed25519 imzasıyla kanıtlanır.
 */
export function verifyManifestSignature(manifest: UpdateManifest, publicKeyB64: string): boolean {
  const fields = updateSignatureFields({
    version: manifest.version,
    minimum_supported_version: manifest.minimum_supported_version,
    mandatory: manifest.mandatory,
    sha256: manifest.windows.sha256,
    published_at: manifest.published_at,
  });
  const payload = canonicalPayload(fields);
  return verifyEd25519(payload, manifest.windows.signature, publicKeyB64);
}

export async function checkForUpdate(options: UpdateCheckOptions): Promise<UpdateDecision> {
  let raw: unknown;
  try {
    raw = await options.fetchManifest();
  } catch {
    throw new UpdateError('not_available', 'Güncelleme sunucusuna ulaşılamadı');
  }

  const parsed = UpdateManifestSchema.safeParse(raw);
  if (!parsed.success) throw new UpdateError('manifest_invalid', 'Güncelleme manifesti geçersiz');
  const manifest = parsed.data;

  if (options.publicKey && !verifyManifestSignature(manifest, options.publicKey)) {
    throw new UpdateError('signature_invalid', 'Güncelleme imzası doğrulanamadı');
  }

  const current = options.currentVersion;
  if (compareVersions(current, manifest.version) >= 0) return { kind: 'up_to_date' };

  if (compareVersions(current, manifest.minimum_supported_version) < 0 || manifest.mandatory) {
    return {
      kind: 'mandatory',
      manifest,
      reason: manifest.mandatory
        ? 'Bu sürüm zorunlu güncelleme içeriyor'
        : 'Mevcut sürüm artık desteklenmiyor',
    };
  }

  return { kind: 'optional', manifest };
}

export interface DownloadResult {
  filePath: string;
  sha256: string;
  bytes: number;
}

export interface DownloadOptions {
  url: string;
  filePath: string;
  /** Parça boyutu (byte). */
  chunkSize?: number;
  onProgress?: (received: number, total: number) => void;
}

/** Sağlam indirme: yarım kalan dosya .part olarak tutulur, tamamlanınca taşınır. */
export async function downloadToFile(options: DownloadOptions): Promise<DownloadResult> {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const crypto = await import('node:crypto');

  const tmpPath = `${options.filePath}.part`;
  await fs.promises.mkdir(path.dirname(options.filePath), { recursive: true });

  const res = await fetch(options.url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new UpdateError('download_failed', `İndirme başarısız (HTTP ${res.status})`);

  const total = Number(res.headers.get('content-length') ?? 0);
  const hash = crypto.createHash('sha256');
  const handle = await fs.promises.open(tmpPath, 'w');
  let received = 0;

  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      const buf = Buffer.from(chunk);
      hash.update(buf);
      await handle.write(buf);
      received += buf.length;
      options.onProgress?.(received, total);
    }
  } catch (err) {
    await handle.close();
    await fs.promises.rm(tmpPath, { force: true });
    throw new UpdateError('download_failed', `İndirme hatası: ${(err as Error).message}`);
  }
  await handle.close();

  await fs.promises.rename(tmpPath, options.filePath);
  return { filePath: options.filePath, sha256: hash.digest('hex'), bytes: received };
}

export function verifyHash(expectedHex: string, actualHex: string): boolean {
  return expectedHex.toLowerCase() === actualHex.toLowerCase();
}

export { sha256 };
