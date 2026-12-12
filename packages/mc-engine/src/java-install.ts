/**
 * Otomatik Java (Temurin JRE) kurulumu.
 *
 * Launcher, sistemde uygun Java yoksa Adoptium'dan resmi JRE'yi indirip
 * `userData/runtime` altına kurar. İndirme HTTPS ve sürüm sabittir; yarıda
 * kalan indirme atılır, yarım kurulum asla kullanılmaz.
 */
import { createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';

export interface JavaInstallProgress {
  phase: 'download' | 'extract' | 'verify';
  received: number;
  total: number;
  bytesPerSecond: number;
  message: string;
}

export interface EnsureJavaOptions {
  /** Gerekli ana sürüm (8, 17, 21). */
  required: number;
  /** Kurulum kökü (ör. userData/runtime). */
  runtimeDir: string;
  onProgress?: (progress: JavaInstallProgress) => void;
  shouldAbort?: () => boolean;
}

const ADOPTIUM = 'https://api.adoptium.net/v3/binary/latest';

function runtimeUrl(major: number): string {
  const os = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x64';
  return `${ADOPTIUM}/${major}/ga/${os}/${arch}/jre/hotspot/normal/eclipse?project=tik`;
}

export function findJavaBinary(root: string): string | null {
  const name = process.platform === 'win32' ? 'java.exe' : 'java';
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop()!;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = join(dir, entry);
      let stat;
      try {
        stat = statSync(full);
      } catch {
        continue;
      }
      if (stat.isDirectory()) stack.push(full);
      else if (entry === name) return full;
    }
  }
  return null;
}

async function extract(zipPath: string, dest: string): Promise<void> {
  mkdirSync(dest, { recursive: true });
  if (process.platform === 'win32') {
    // Windows'ta ek bağımlılık yok: PowerShell Expand-Archive.
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${dest}' -Force`],
        { windowsHide: true },
      );
      child.on('error', reject);
      child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`Arşiv açılamadı (kod ${code})`))));
    });
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn('unzip', ['-q', '-o', zipPath, '-d', dest]);
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`Arşiv açılamadı (kod ${code})`))));
  });
}

/** Verilen ana sürüm için Java'yı hazırlar; yoksa indirip kurar. */
export async function ensureJava(options: EnsureJavaOptions): Promise<string> {
  const targetRoot = join(options.runtimeDir, `jre-${options.required}`);
  const existing = findJavaBinary(targetRoot);
  if (existing) return existing;

  const zipPath = join(options.runtimeDir, `jre-${options.required}.zip`);
  mkdirSync(options.runtimeDir, { recursive: true });

  const started = Date.now();
  const report = (progress: JavaInstallProgress) => options.onProgress?.(progress);

  report({ phase: 'download', received: 0, total: 0, bytesPerSecond: 0, message: `Java ${options.required} indiriliyor` });

  const response = await fetch(runtimeUrl(options.required), { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`Java indirilemedi (HTTP ${response.status})`);
  }
  const total = Number(response.headers.get('content-length') ?? 0);
  let received = 0;
  let lastEmit = 0;

  const source = Readable.fromWeb(response.body as never);
  source.on('data', (chunk: Buffer) => {
    received += chunk.length;
    const now = Date.now();
    if (now - lastEmit < 250) return;
    lastEmit = now;
    const seconds = Math.max(0.2, (now - started) / 1000);
    report({
      phase: 'download',
      received,
      total,
      bytesPerSecond: Math.round(received / seconds),
      message: `Java ${options.required} indiriliyor`,
    });
  });

  try {
    await pipeline(source, createWriteStream(zipPath));
  } catch (err) {
    rmSync(zipPath, { force: true });
    throw err;
  }

  if (options.shouldAbort?.()) {
    rmSync(zipPath, { force: true });
    throw new Error('İptal edildi');
  }

  report({ phase: 'extract', received, total, bytesPerSecond: 0, message: `Java ${options.required} kuruluyor` });
  try {
    await extract(zipPath, targetRoot);
  } catch (err) {
    rmSync(targetRoot, { recursive: true, force: true });
    throw err;
  } finally {
    rmSync(zipPath, { force: true });
  }

  const binary = findJavaBinary(targetRoot);
  if (!binary || !existsSync(binary)) {
    rmSync(targetRoot, { recursive: true, force: true });
    throw new Error('Java kurulumu doğrulanamadı');
  }

  report({ phase: 'verify', received, total, bytesPerSecond: 0, message: `Java ${options.required} hazır` });
  return binary;
}
