/**
 * Minecraft sürecini başlatır.
 * Argümanlar sürümün kendi json'undan üretilir (sabit kodlanmış sürüm varsayımı yok).
 * Offline-mode: nickname + deterministik offline UUID, geçersiz token.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { Logger } from '@lastmc/shared';
import {
  classpathFor,
  fetchVersionJson,
  nativesDirFor,
  osName,
  type VersionJson,
} from './minecraft';
import { offlineUuid, isValidNickname } from './nickname';
import { pickJava } from './java';
import type { LaunchRequest, LaunchResult } from './types';

interface ArgumentRule {
  rules?: { action: 'allow' | 'disallow'; os?: { name?: string; arch?: string }; features?: Record<string, boolean> }[];
  value: string | string[];
}

function ruleAllows(rules: ArgumentRule['rules']): boolean {
  if (!rules || rules.length === 0) return true;
  let allowed = false;
  for (const rule of rules) {
    const osOk = !rule.os?.name || rule.os.name === osName();
    const archOk = !rule.os?.arch || rule.os.arch === (process.arch === 'x64' ? 'x86_64' : process.arch);
    const featureOk = !rule.features || Object.entries(rule.features).every(([, v]) => v === false);
    if (osOk && archOk && featureOk) allowed = rule.action === 'allow';
  }
  return allowed;
}

function flatten(values: (string | ArgumentRule)[] | undefined, placeholders: Record<string, string>): string[] {
  if (!values) return [];
  const out: string[] = [];
  for (const item of values) {
    if (typeof item === 'string') {
      out.push(...substitute(item, placeholders));
      continue;
    }
    if (!ruleAllows(item.rules)) continue;
    const value = Array.isArray(item.value) ? item.value : [item.value];
    for (const v of value) out.push(...substitute(v, placeholders));
  }
  return out;
}

function substitute(text: string, placeholders: Record<string, string>): string[] {
  // Değer içinde boşluk varsa tek argüman olarak korunur; yoksa tek string döner.
  const replaced = text.replace(/\$\{([^}]+)\}/g, (match, key: string) => placeholders[key] ?? match);
  return [replaced];
}

export function buildLaunchCommand(options: {
  javaPath: string;
  version: VersionJson;
  rootDir: string;
  nickname: string;
  maxMemoryMb: number;
  server?: { host: string; port: number } | null;
  extraJvmArgs?: string[];
}): { args: string[]; command: string } {
  const { version, rootDir, nickname, maxMemoryMb, javaPath } = options;
  const classpath = classpathFor(rootDir, version).join(process.platform === 'win32' ? ';' : ':');
  const uuid = offlineUuid(nickname);
  const accessToken = randomBytes(16).toString('hex');

  const placeholders: Record<string, string> = {
    auth_player_name: nickname,
    version_name: version.id,
    game_directory: join(rootDir, 'instances', version.id),
    assets_root: join(rootDir, 'assets'),
    game_assets: join(rootDir, 'assets'),
    assets_index_name: version.assetIndex.id,
    auth_uuid: uuid,
    auth_access_token: accessToken,
    auth_session: `token:${accessToken}:${uuid}`,
    clientid: randomBytes(8).toString('hex'),
    auth_xuid: '0',
    user_type: 'legacy',
    version_type: version.type,
    user_properties: '{}',
    natives_directory: nativesDirFor(rootDir, version.id),
    launcher_name: 'LastMC',
    launcher_version: '1.0.0',
    classpath,
    classpath_separator: process.platform === 'win32' ? ';' : ':',
    quickPlayPath: '',
    quickPlaySingleplayer: '',
    quickPlayMultiplayer: options.server ? `${options.server.host}:${options.server.port}` : '',
    quickPlayRealms: '',
    resolution_width: '1280',
    resolution_height: '720',
  };

  const jvmArgs = version.arguments?.jvm
    ? flatten(version.arguments.jvm as ArgumentRule[] | string[], placeholders)
    : ['-Djava.library.path=${natives_directory}', '-cp', '${classpath}'];

  const memoryArgs = [`-Xms${Math.min(1024, maxMemoryMb * 512)}m`, `-Xmx${maxMemoryMb}m`];
  const extra = options.extraJvmArgs ?? [];

  // Log4j yapılandırması (varsa)
  const logConfig = version.logging?.client;
  if (logConfig) {
    try {
      logConfig.argument; // varlığı kontrol
    } catch {
      /* yoksay */
    }
  }

  let gameArgs: string[];
  if (version.arguments?.game) {
    gameArgs = flatten(version.arguments.game as ArgumentRule[] | string[], placeholders);
  } else if (version.minecraftArguments) {
    gameArgs = version.minecraftArguments.split(/\s+/).flatMap((token) => substitute(token, placeholders));
  } else {
    gameArgs = [];
  }

  // Sunucuya otomatik bağlan (sürüm destekliyorsa ve --server verilmemişse)
  if (options.server && !gameArgs.includes('--server')) {
    gameArgs.push('--server', options.server.host, '--port', String(options.server.port));
  }

  const args = [...memoryArgs, ...jvmArgs, ...extra, version.mainClass, ...gameArgs];
  return { args, command: `${javaPath} ${args.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' ')}` };
}

export interface StartOptions extends LaunchRequest {
  log: Logger;
}

export async function launchMinecraft(options: StartOptions): Promise<{ result: LaunchResult; child: ChildProcess }> {
  if (!isValidNickname(options.nickname)) throw new Error('Geçersiz nickname');
  if (!Number.isFinite(options.maxMemoryMb) || options.maxMemoryMb < 512 || options.maxMemoryMb > 32768) {
    throw new Error('Geçersiz RAM değeri (512 MB – 32 GB arası olmalı)');
  }

  const version = await fetchVersionJson(options.versionId);
  const { java, required, available } = await pickJava(options.versionId, options.javaPath);
  if (!java) {
    const detail = available.length
      ? `Bulunanlar: ${available.map((j) => `Java ${j.major}`).join(', ')}`
      : 'Sistemde Java bulunamadı';
    throw new Error(`Bu sürüm için Java ${required} gerekli. ${detail}`);
  }

  const gameDir = join(options.rootDir, 'instances', options.versionId);
  mkdirSync(gameDir, { recursive: true });
  mkdirSync(join(gameDir, 'resourcepacks'), { recursive: true });

  const { args, command } = buildLaunchCommand({
    javaPath: java.path,
    version,
    rootDir: options.rootDir,
    nickname: options.nickname,
    maxMemoryMb: options.maxMemoryMb,
    server: options.server,
    extraJvmArgs: options.extraJvmArgs,
  });

  const logsDir = join(options.rootDir, 'logs');
  mkdirSync(logsDir, { recursive: true });
  const logPath = join(logsDir, `game-${new Date().toISOString().replace(/[:.]/g, '-')}.log`);
  const logStream = createWriteStream(logPath, { flags: 'a' });

  options.log.info('Minecraft başlatılıyor', {
    version: options.versionId,
    java: java.version,
    memoryMb: options.maxMemoryMb,
    nickname: options.nickname,
  });

  const child = spawn(java.path, args, {
    cwd: gameDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: false,
  });

  child.stdout?.on('data', (chunk: Buffer) => logStream.write(chunk));
  child.stderr?.on('data', (chunk: Buffer) => logStream.write(chunk));
  child.on('exit', (code) => {
    logStream.write(`\n[lastmc] süreç kapandı: ${code}\n`);
    logStream.end();
    options.log.info('Minecraft kapandı', { code });
  });
  child.on('error', (err) => {
    logStream.write(`\n[lastmc] hata: ${err.message}\n`);
    logStream.end();
    options.log.error('Minecraft başlatma hatası', { error: err.message });
  });

  if (!existsSync(join(gameDir, 'options.txt'))) {
    // İlk açılışta Minecraft kendi oluşturur; dokunmuyoruz.
  }

  return {
    child,
    result: { pid: child.pid ?? null, command, gameDir, logPath },
  };
}
