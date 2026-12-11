/**
 * Sunucuya özel kaynak paketi yönetimi.
 *  - İndirme + SHA256 doğrulama
 *  - Yerel önbellek (aynı dosya tekrar indirilmez)
 *  - options.txt entegrasyonu (kullanıcı ayarları korunur)
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, copyFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Logger } from '@lastmc/shared';
import { parseOptions, parsePackList, updateOptionsResourcePacks, upsertPack } from './options-txt';

export interface ResourcePackSpec {
  url: string;
  fileName: string;
  sha256: string;
  version: string;
}

export interface PackResult {
  installed: boolean;
  path: string | null;
  downloaded: boolean;
  message: string;
}

async function sha256OfFile(path: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

/**
 * Paketi önbelleğe indirir ve doğrular. Doğrulanamayan dosya KULLANILMAZ.
 */
export async function ensureResourcePack(
  spec: ResourcePackSpec,
  cacheDir: string,
  log: Logger,
): Promise<{ path: string; downloaded: boolean }> {
  if (!/^https?:\/\//i.test(spec.url)) throw new Error('Kaynak paketi URL geçersiz');
  if (!/^[a-f0-9]{64}$/i.test(spec.sha256)) throw new Error('Kaynak paketi SHA256 geçersiz');

  mkdirSync(cacheDir, { recursive: true });
  const target = join(cacheDir, spec.fileName);

  if (existsSync(target)) {
    const digest = await sha256OfFile(target);
    if (digest.toLowerCase() === spec.sha256.toLowerCase()) {
      return { path: target, downloaded: false };
    }
    log.warn('Önbellekteki paket doğrulanamadı, yeniden indirilecek', { file: spec.fileName });
    rmSync(target, { force: true });
  }

  const tmp = `${target}.part`;
  await mkdir(dirname(target), { recursive: true });
  const res = await fetch(spec.url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`Kaynak paketi indirilemedi (HTTP ${res.status})`);
  await pipeline(res.body as unknown as NodeJS.ReadableStream, createWriteStream(tmp));

  const digest = await sha256OfFile(tmp);
  if (digest.toLowerCase() !== spec.sha256.toLowerCase()) {
    rmSync(tmp, { force: true });
    throw new Error('Kaynak paketi SHA256 doğrulaması başarısız — dosya kullanılmadı');
  }
  renameSync(tmp, target);
  return { path: target, downloaded: true };
}

/**
 * Paketi instance'ın resourcepacks klasörüne kurar ve options.txt'i günceller.
 * options.txt'in diğer tüm satırları korunur.
 */
export async function installResourcePack(options: {
  spec: ResourcePackSpec;
  cacheDir: string;
  gameDir: string;
  log: Logger;
}): Promise<PackResult> {
  try {
    const { path, downloaded } = await ensureResourcePack(options.spec, options.cacheDir, options.log);
    mkdirSync(join(options.gameDir, 'resourcepacks'), { recursive: true });
    const dest = join(options.gameDir, 'resourcepacks', options.spec.fileName);

    const destInfo = await stat(dest).catch(() => null);
    if (!destInfo || destInfo.size !== (await stat(path)).size) {
      await copyFile(path, dest);
    }

    const optionsPath = join(options.gameDir, 'options.txt');
    const current = existsSync(optionsPath) ? readFileSync(optionsPath, 'utf8') : '';
    const packs = parsePackList(parseOptions(current).get('resourcePacks'));
    const next = updateOptionsResourcePacks(current, upsertPack(packs, options.spec.fileName, true));
    writeFileSync(optionsPath, next);

    return {
      installed: true,
      path: dest,
      downloaded,
      message: downloaded ? 'Kaynak paketi indirildi ve kuruldu' : 'Kaynak paketi önbellekten kullanıldı',
    };
  } catch (err) {
    options.log.error('Kaynak paketi kurulamadı', { error: (err as Error).message });
    return { installed: false, path: null, downloaded: false, message: (err as Error).message };
  }
}
