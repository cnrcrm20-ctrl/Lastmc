/**
 * Java tespiti ve sürüm eşleştirmesi.
 * Her Minecraft sürümü aynı Java'yı istemez; yanlış Java ile oyun açılmaz.
 */
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export interface JavaInfo {
  path: string;
  version: string;
  major: number;
  source: 'env' | 'path' | 'common' | 'runtime';
}

/** Minecraft sürümü → gerekli minimum Java ana sürümü. */
export function requiredJavaMajor(minecraftVersion: string): number {
  const parts = minecraftVersion.split('.').map((p) => Number(p) || 0);
  const minor = parts[1] ?? 0;
  const patch = parts[2] ?? 0;
  if (minor >= 21) return 21;
  if (minor === 20) return patch >= 5 ? 21 : 17;
  if (minor === 19 || minor === 18) return 17;
  if (minor === 17) return 16;
  return 8;
}

async function probe(path: string, source: JavaInfo['source']): Promise<JavaInfo | null> {
  try {
    const { stderr, stdout } = await run(path, ['-XshowSettings:properties', '-version'], { timeout: 8000 });
    const text = `${stderr}\n${stdout}`;
    const match = /java\.specification\.version\s*=\s*([\d.]+)/.exec(text) ?? /version "([\d._]+)"/.exec(text);
    if (!match) return null;
    const raw = match[1] ?? '';
    const major = raw.startsWith('1.') ? Number(raw.split('.')[1]) : Number(raw.split('.')[0]);
    if (!Number.isFinite(major)) return null;
    return { path, version: raw, major, source };
  } catch {
    return null;
  }
}

function commonCandidates(): string[] {
  const list: string[] = [];
  if (process.platform === 'win32') {
    for (const base of ['C:\\Program Files\\Java', 'C:\\Program Files\\Eclipse Adoptium', 'C:\\Program Files\\Microsoft']) {
      try {
        for (const dir of readdirSync(base)) {
          const candidate = join(base, dir, 'bin', 'java.exe');
          if (existsSync(candidate)) list.push(candidate);
        }
      } catch {
        /* dizin yok */
      }
    }
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) {
      const runtimeRoot = join(localAppData, 'Packages', 'Microsoft.4297127D64EC6_8wekyb3d8bbwe', 'LocalCache', 'Local', 'runtime');
      try {
        for (const dir of readdirSync(runtimeRoot)) {
          for (const inner of readdirSync(join(runtimeRoot, dir))) {
            const candidate = join(runtimeRoot, dir, inner, 'bin', 'java.exe');
            if (existsSync(candidate)) list.push(candidate);
          }
        }
      } catch {
        /* runtime yok */
      }
    }
  } else {
    for (const candidate of ['/usr/bin/java', '/usr/local/bin/java', '/opt/java/bin/java']) {
      if (existsSync(candidate)) list.push(candidate);
    }
  }
  return list;
}

/** Sistemdeki Java'ları bulur (öncelik: açık yol > JAVA_HOME > PATH > yaygın dizinler). */
export async function detectJava(preferredPath?: string | null): Promise<JavaInfo[]> {
  const found: JavaInfo[] = [];
  const seen = new Set<string>();

  const push = (info: JavaInfo | null) => {
    if (!info) return;
    const key = `${info.path}#${info.version}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push(info);
  };

  if (preferredPath && existsSync(preferredPath)) {
    push(await probe(preferredPath, 'env'));
  }

  const javaHome = process.env.JAVA_HOME;
  if (javaHome) {
    const candidate = join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
    if (existsSync(candidate)) push(await probe(candidate, 'env'));
  }

  push(await probe(process.platform === 'win32' ? 'java.exe' : 'java', 'path'));

  for (const candidate of commonCandidates().slice(0, 12)) {
    push(await probe(candidate, 'common'));
  }

  return found;
}

export async function pickJava(
  minecraftVersion: string,
  preferredPath?: string | null,
): Promise<{ java: JavaInfo | null; required: number; available: JavaInfo[] }> {
  const required = requiredJavaMajor(minecraftVersion);
  const available = await detectJava(preferredPath);
  const suitable = available
    .filter((j) => j.major >= required)
    .sort((a, b) => a.major - b.major);
  return { java: suitable[0] ?? null, required, available };
}
