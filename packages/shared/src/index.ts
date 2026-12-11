/**
 * @lastmc/shared — platformdan bağımsız yardımcı katman.
 * Loglama, hata tipleri, kriptografi ve dosya yardımcıları burada.
 * Hiçbir Electron/HTTP bağımlılığı yoktur (teknoloji değişiminde taşınabilir).
 */

export type LogLevel = 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR';

const LEVEL_ORDER: Record<LogLevel, number> = { DEBUG: 10, INFO: 20, WARNING: 30, ERROR: 40 };

/** Loglarda asla açık görünmemesi gereken anahtarlar. */
const SECRET_KEYS = [
  'password',
  'pass',
  'secret',
  'token',
  'authorization',
  'setcookie',
  'apikey',
  'api_key',
  'privatekey',
  'private_key',
  'signature',
  'session',
];

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[derin]';
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const lower = k.toLowerCase().replace(/[-_]/g, '');
      if (SECRET_KEYS.some((s) => lower.includes(s.replace(/[-_]/g, '')))) {
        out[k] = '[gizli]';
      } else {
        out[k] = redact(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export interface Logger {
  debug(msg: string, meta?: unknown): void;
  info(msg: string, meta?: unknown): void;
  warn(msg: string, meta?: unknown): void;
  error(msg: string, meta?: unknown): void;
  child(scope: string): Logger;
}

export interface LoggerOptions {
  /** Minimum seviye. */
  level?: LogLevel;
  /** Alan adı (örn. "api", "engine"). */
  scope?: string;
  /** Ek çıktı hedefi (dosya yazımı çağırana aittir). */
  sink?: (line: string) => void;
}

/** Tarihli, seviyeli, gizli bilgileri maskeleyen logger. */
export function createLogger(options: LoggerOptions = {}): Logger {
  const min = LEVEL_ORDER[options.level ?? 'INFO'];

  const emit = (level: LogLevel, scope: string, msg: string, meta?: unknown) => {
    if (LEVEL_ORDER[level] < min) return;
    const ts = new Date().toISOString();
    let line = `[${ts}] [${level}]${scope ? ` [${scope}]` : ''} ${msg}`;
    if (meta !== undefined) {
      try {
        line += ` ${JSON.stringify(redact(meta))}`;
      } catch {
        line += ' [meta serialize edilemedi]';
      }
    }
    if (level === 'ERROR') console.error(line);
    else if (level === 'WARNING') console.warn(line);
    else console.log(line);
    options.sink?.(line);
  };

  const mk = (scope: string): Logger => ({
    debug: (m, meta) => emit('DEBUG', scope, m, meta),
    info: (m, meta) => emit('INFO', scope, m, meta),
    warn: (m, meta) => emit('WARNING', scope, m, meta),
    error: (m, meta) => emit('ERROR', scope, m, meta),
    child: (s: string) => mk(scope ? `${scope}:${s}` : s),
  });

  return mk(options.scope ?? '');
}

/** Standart hata tipleri. API ve launcher aynı kodları kullanır. */
export type ErrorCode =
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'rate_limited'
  | 'validation_failed'
  | 'config_invalid'
  | 'network_error'
  | 'storage_error'
  | 'launcher_disabled'
  | 'update_required'
  | 'internal_error';

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  validation_failed: 422,
  config_invalid: 500,
  network_error: 502,
  storage_error: 503,
  launcher_disabled: 403,
  update_required: 426,
  internal_error: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;
  readonly userMessage?: string;

  constructor(code: ErrorCode, message: string, options?: { details?: unknown; userMessage?: string }) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = STATUS_BY_CODE[code] ?? 500;
    this.details = options?.details;
    this.userMessage = options?.userMessage ?? message;
  }
}

export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof Error) {
    // Servisler `code` alanıyla hata fırlatabilir (validation_failed, conflict ...).
    const code = (err as Error & { code?: string }).code;
    if (code && code in STATUS_BY_CODE) {
      return new AppError(code as ErrorCode, err.message);
    }
    return new AppError('internal_error', err.message);
  }
  return new AppError('internal_error', String(err));
}

/** Dosya/dizin yardımcıları (Node tarafında; tarayıcıda kullanılmaz). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** i;
  return `${value >= 100 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Basit eşzamanlılık sınırlayıcı (indirme kuyruğu için). */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
  onProgress?: (completed: number, total: number) => void,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  let completed = 0;
  const size = Math.max(1, Math.min(limit, items.length || 1));

  async function run(): Promise<void> {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await worker(items[index] as T, index);
      completed++;
      onProgress?.(completed, items.length);
    }
  }

  await Promise.all(Array.from({ length: size }, run));
  return results;
}
