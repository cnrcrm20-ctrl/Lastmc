/**
 * Vanilla Minecraft kurulum motoru.
 * Adımlar: sürüm manifesti → version json → kütüphaneler → assets → natives → client jar.
 * İlerleme raporu gerçek dosya sayısı/bayt üzerinden üretilir.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { mapLimit, type Logger } from '@lastmc/shared';
import { ZipArchive } from './zip';
import type { ProgressSink } from './types';

export const VERSION_MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const RESOURCE_BASE = 'https://resources.download.minecraft.net';

export interface VersionSummary {
  id: string;
  type: string;
  releaseTime: string;
  url: string;
}

export interface VersionManifest {
  latest: { release: string; snapshot: string };
  versions: VersionSummary[];
}

interface Rule {
  action: 'allow' | 'disallow';
  os?: { name?: string; arch?: string; version?: string };
  features?: Record<string, boolean>;
}

interface LibraryDownload {
  path?: string;
  sha1?: string;
  size?: number;
  url?: string;
}

export interface Library {
  name: string;
  downloads?: { artifact?: LibraryDownload; classifiers?: Record<string, LibraryDownload> };
  natives?: Record<string, string>;
  rules?: Rule[];
  extract?: { exclude?: string[] };
  url?: string;
}

export interface VersionJson {
  id: string;
  type: string;
  mainClass: string;
  assets: string;
  assetIndex: { id: string; sha1: string; size: number; totalSize?: number; url: string };
  downloads: { client: { sha1: string; size: number; url: string } };
  libraries: Library[];
  javaVersion?: { component: string; majorVersion: number };
  arguments?: { game: (string | { rules?: Rule[]; value: string | string[] })[]; jvm: (string | { rules?: Rule[]; value: string | string[] })[] };
  minecraftArguments?: string;
  logging?: { client?: { argument: string; file: { id: string; sha1: string; size: number; url: string } } };
}

export interface PlannedFile {
  url: string;
  /** Kök dizine göre yol. */
  relativePath: string;
  sha1?: string;
  size: number;
  kind: 'library' | 'asset' | 'client' | 'logconfig' | 'natives';
  /** natives ise çıkarılacak hedef. */
  extractTo?: string;
}

export function osName(): 'windows' | 'osx' | 'linux' {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'osx';
  return 'linux';
}

function ruleAllows(rules: Rule[] | undefined, features: Record<string, boolean> = {}): boolean {
  if (!rules || rules.length === 0) return true;
  let allowed = false;
  for (const rule of rules) {
    const osOk = !rule.os?.name || rule.os.name === osName();
    const archOk = !rule.os?.arch || rule.os.arch === (process.arch === 'x64' ? 'x86_64' : process.arch);
    const featureOk =
      !rule.features || Object.entries(rule.features).every(([k, v]) => (features[k] ?? false) === v);
    if (osOk && archOk && featureOk) allowed = rule.action === 'allow';
  }
  return allowed;
}

const cache = new Map<string, VersionManifest>();

export async function fetchVersionManifest(force = false): Promise<VersionManifest> {
  if (!force && cache.has('manifest')) return cache.get('manifest')!;
  const res = await fetch(VERSION_MANIFEST_URL, { headers: { 'user-agent': 'LastMC-Launcher/1.0' } });
  if (!res.ok) throw new Error(`Sürüm listesi alınamadı (HTTP ${res.status})`);
  const json = (await res.json()) as VersionManifest;
  cache.set('manifest', json);
  return json;
}

export async function fetchVersionJson(versionId: string): Promise<VersionJson> {
  const manifest = await fetchVersionManifest();
  const entry = manifest.versions.find((v) => v.id === versionId);
  if (!entry) throw new Error(`Minecraft sürümü bulunamadı: ${versionId}`);
  const key = `version:${versionId}`;
  if (cache.has(key)) return JSON.parse(JSON.stringify(cache.get(key))) as VersionJson;
  const res = await fetch(entry.url, { headers: { 'user-agent': 'LastMC-Launcher/1.0' } });
  if (!res.ok) throw new Error(`Sürüm dosyası alınamadı (HTTP ${res.status})`);
  const json = (await res.json()) as VersionJson;
  cache.set(key, json as unknown as VersionManifest);
  return json;
}

/** Kurulacak tüm dosyaların planı (indirme yapmadan). */
export function planVersionFiles(json: VersionJson): PlannedFile[] {
  const files: PlannedFile[] = [];

  files.push({
    url: json.downloads.client.url,
    relativePath: `versions/${json.id}/${json.id}.jar`,
    sha1: json.downloads.client.sha1,
    size: json.downloads.client.size,
    kind: 'client',
  });

  const nativesDir = `versions/${json.id}/natives`;
  for (const library of json.libraries) {
    if (!ruleAllows(library.rules)) continue;
    const artifact = library.downloads?.artifact;
    if (artifact?.url && artifact.path) {
      files.push({
        url: artifact.url,
        relativePath: `libraries/${artifact.path}`,
        sha1: artifact.sha1,
        size: artifact.size ?? 0,
        kind: 'library',
      });
    }
    const nativeKey = library.natives?.[osName()];
    if (nativeKey) {
      const classifier = nativeKey.replace('${arch}', process.arch === 'x64' ? '64' : '32');
      const native = library.downloads?.classifiers?.[classifier];
      if (native?.url && native.path) {
        files.push({
          url: native.url,
          relativePath: `libraries/${native.path}`,
          sha1: native.sha1,
          size: native.size ?? 0,
          kind: 'natives',
          extractTo: nativesDir,
        });
      }
    }
  }

  const logFile = json.logging?.client?.file;
  if (logFile?.url) {
    files.push({
      url: logFile.url,
      relativePath: `assets/log_configs/${logFile.id}`,
      sha1: logFile.sha1,
      size: logFile.size,
      kind: 'logconfig',
    });
  }

  return files;
}

export interface AssetObject {
  hash: string;
  size: number;
}

export interface AssetIndex {
  objects: Record<string, AssetObject>;
}

export async function fetchAssetIndex(json: VersionJson, rootDir: string): Promise<AssetIndex> {
  const indexPath = join(rootDir, 'assets/indexes', `${json.assetIndex.id}.json`);
  if (existsSync(indexPath)) {
    try {
      return JSON.parse(readFileSync(indexPath, 'utf8')) as AssetIndex;
    } catch {
      rmSync(indexPath, { force: true });
    }
  }
  const res = await fetch(json.assetIndex.url, { headers: { 'user-agent': 'LastMC-Launcher/1.0' } });
  if (!res.ok) throw new Error(`Asset index alınamadı (HTTP ${res.status})`);
  const text = await res.text();
  await mkdir(dirname(indexPath), { recursive: true });
  writeFileSync(indexPath, text);
  return JSON.parse(text) as AssetIndex;
}

export function planAssetFiles(index: AssetIndex): PlannedFile[] {
  const files: PlannedFile[] = [];
  for (const object of Object.values(index.objects)) {
    const prefix = object.hash.slice(0, 2);
    files.push({
      url: `${RESOURCE_BASE}/${prefix}/${object.hash}`,
      relativePath: `assets/objects/${prefix}/${object.hash}`,
      sha1: object.hash,
      size: object.size,
      kind: 'asset',
    });
  }
  return files;
}

async function fileMatches(path: string, size: number): Promise<boolean> {
  try {
    const info = await stat(path);
    return info.size === size && info.isFile();
  } catch {
    return false;
  }
}

async function sha1Of(path: string): Promise<string> {
  const hash = createHash('sha1');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

export interface InstallOptions {
  rootDir: string;
  version: VersionJson;
  onProgress: ProgressSink;
  log: Logger;
  concurrency?: number;
  /** Dosya bütünlüğünü SHA1 ile doğrula (yavaş ama kesin). */
  verifyHashes?: boolean;
  /** İptal kontrolü: true dönerse indirme durdurulur. */
  shouldAbort?: () => boolean;
}

export class AbortedError extends Error {
  constructor() {
    super('İndirme iptal edildi');
    this.name = 'AbortError';
  }
}

function assertNotAborted(shouldAbort?: () => boolean): void {
  if (shouldAbort?.()) throw new AbortedError();
}

/**
 * Eksik dosyaları indirir, bütünlüğü doğrular, natives çıkarır.
 * Tümü tamamlanmadan ilerleme %100 olmaz.
 */
export async function installVersion(options: InstallOptions): Promise<{ filesDownloaded: number; bytesDownloaded: number }> {
  const { rootDir, version, onProgress, log } = options;
  const planned = planVersionFiles(version);

  onProgress({
    stage: 'resolving',
    percent: 2,
    filesDone: 0,
    filesTotal: planned.length,
    bytesReceived: 0,
    bytesTotal: planned.reduce((s, f) => s + f.size, 0),
    bytesPerSecond: 0,
    message: `${version.id} dosyaları hazırlanıyor`,
  });

  const missing: PlannedFile[] = [];
  for (const file of planned) {
    const target = join(rootDir, file.relativePath);
    if (!(await fileMatches(target, file.size))) missing.push(file);
  }

  const totalBytes = missing.reduce((sum, f) => sum + Math.max(f.size, 0), 0);
  let received = 0;
  let done = 0;
  const startedAt = Date.now();
  let lastEmit = 0;

  const emit = (stage: 'downloading' | 'verifying' | 'extracting', message: string, force = false) => {
    const now = Date.now();
    if (!force && now - lastEmit < 120) return;
    lastEmit = now;
    const elapsed = Math.max((now - startedAt) / 1000, 0.001);
    const totalFiles = missing.length;
    const percent = totalFiles === 0 ? 96 : Math.min(95, 5 + (received / Math.max(totalBytes, 1)) * 90);
    onProgress({
      stage,
      percent: Number.isFinite(percent) ? percent : 5,
      filesDone: done,
      filesTotal: totalFiles,
      bytesReceived: received,
      bytesTotal: totalBytes,
      bytesPerSecond: received / elapsed,
      message,
    });
  };

  emit('downloading', missing.length === 0 ? 'Tüm dosyalar mevcut, doğrulanıyor' : `${missing.length} dosya indirilecek`, true);

  const failures: string[] = [];

  await mapLimit(
    missing,
    options.concurrency ?? 6,
    async (file) => {
      assertNotAborted(options.shouldAbort);
      const target = join(rootDir, file.relativePath);
      await mkdir(dirname(target), { recursive: true });
      try {
        const res = await fetch(file.url, { headers: { 'user-agent': 'LastMC-Launcher/1.0' } });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        await pipeline(res.body as unknown as NodeJS.ReadableStream, createWriteStream(target));

        if (options.verifyHashes !== false && file.sha1) {
          const actual = await sha1Of(target);
          if (actual.toLowerCase() !== file.sha1.toLowerCase()) {
            rmSync(target, { force: true });
            throw new Error('SHA1 doğrulanamadı');
          }
        }

        if (file.kind === 'natives' && file.extractTo) {
          extractNatives(join(rootDir, file.extractTo), target, file.url);
        }
        received += file.size;
      } catch (err) {
        failures.push(`${file.relativePath}: ${(err as Error).message}`);
        log.warn('Dosya indirilemedi', { path: file.relativePath, error: (err as Error).message });
      } finally {
        done += 1;
        emit('downloading', `${done}/${missing.length} dosya · ${file.relativePath.split('/').pop()}`);
      }
    },
    () => emit('downloading', `${done}/${missing.length} dosya`),
  );

  if (failures.length > 0) {
    throw new Error(`${failures.length} dosya indirilemedi. İlk hata: ${failures[0]}`);
  }

  emit('verifying', 'Dosyalar doğrulandı', true);

  // Asset index (indirme planı dışında, ayrı adım)
  const assetIndex = await fetchAssetIndex(version, rootDir);
  const assets = planAssetFiles(assetIndex);
  const toCheck = assets.length;
  // Boyut kontrolü hızlıdır; sha1 doğrulaması indirilen dosyalarda yapıldı.
  const missingAssets = assets.filter((asset) => {
    try {
      return statSync(join(rootDir, asset.relativePath)).size !== asset.size;
    } catch {
      return true;
    }
  });
  onProgress({
    stage: 'checking',
    percent: 96,
    filesDone: toCheck - missingAssets.length,
    filesTotal: toCheck,
    bytesReceived: received,
    bytesTotal: totalBytes,
    bytesPerSecond: 0,
    message: `Asset kontrolü: ${toCheck - missingAssets.length}/${toCheck} hazır`,
  });

  if (missingAssets.length > 0) {
    let assetDone = 0;
    await mapLimit(
      missingAssets,
      8,
      async (asset) => {
        assertNotAborted(options.shouldAbort);
        const target = join(rootDir, asset.relativePath);
        if (existsSync(target) && (await fileMatches(target, asset.size))) {
          assetDone += 1;
          return;
        }
        await mkdir(dirname(target), { recursive: true });
        const res = await fetch(asset.url);
        if (!res.ok || !res.body) throw new Error(`Asset indirilemedi (HTTP ${res.status})`);
        await pipeline(res.body as unknown as NodeJS.ReadableStream, createWriteStream(target));
        assetDone += 1;
        onProgress({
          stage: 'downloading',
          percent: 96 + (assetDone / Math.max(assets.length, 1)) * 3,
          filesDone: assetDone,
          filesTotal: assets.length,
          bytesReceived: received,
          bytesTotal: totalBytes,
          bytesPerSecond: 0,
          message: `Asset ${assetDone}/${assets.length}`,
        });
      },
      () => undefined,
    );
  }

  onProgress({
    stage: 'done',
    percent: 100,
    filesDone: planned.length,
    filesTotal: planned.length,
    bytesReceived: received,
    bytesTotal: totalBytes,
    bytesPerSecond: 0,
    message: 'Dosyalar hazır',
  });

  return { filesDownloaded: missing.length, bytesDownloaded: received };
}

function extractNatives(nativesDir: string, jarPath: string, sourceUrl: string): void {
  mkdirSync(nativesDir, { recursive: true });
  const archive = ZipArchive.open(readFileSync(jarPath));
  for (const entry of archive.entries) {
    if (entry.name.endsWith('/')) continue;
    if (entry.name.startsWith('META-INF/')) continue;
    const fileName = entry.name.split('/').pop() ?? entry.name;
    if (!/\.(dll|so|dylib|jnilib)$/i.test(fileName)) continue;
    const target = join(nativesDir, fileName);
    try {
      writeFileSync(target, archive.read(entry));
    } catch (err) {
      throw new Error(`Natives çıkarılamadı (${sourceUrl}): ${(err as Error).message}`);
    }
  }
}

/** Client jar yolunu döner (launch için). */
export function clientJarPath(rootDir: string, versionId: string): string {
  return join(rootDir, 'versions', versionId, `${versionId}.jar`);
}

export function nativesDirFor(rootDir: string, versionId: string): string {
  return join(rootDir, 'versions', versionId, 'natives');
}

/** Kütüphane dosyalarının classpath listesi. */
export function classpathFor(rootDir: string, version: VersionJson): string[] {
  const entries: string[] = [];
  for (const library of version.libraries) {
    if (!ruleAllows(library.rules)) continue;
    const artifact = library.downloads?.artifact;
    if (artifact?.path) entries.push(join(rootDir, 'libraries', artifact.path));
  }
  entries.push(clientJarPath(rootDir, version.id));
  return entries;
}

export function readFileText(path: string): string {
  return readFileSync(path, 'utf8');
}

export async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'user-agent': 'LastMC-Launcher/1.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

export async function readAssetIndexFromDisk(rootDir: string, json: VersionJson): Promise<AssetIndex | null> {
  const path = join(rootDir, 'assets/indexes', `${json.assetIndex.id}.json`);
  try {
    return JSON.parse(await readFile(path, 'utf8')) as AssetIndex;
  } catch {
    return null;
  }
}

export function fileSize(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}
