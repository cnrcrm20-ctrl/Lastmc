/**
 * API istemcisi — launcher'ın backend ile tek temas noktası.
 * Launcher hiçbir koşulda MySQL'e bağlanmaz; yalnızca bu HTTP katmanını kullanır.
 */
import type { LaunchAuthorization } from './index';

export interface ApiClientOptions {
  baseUrl: string;
  /** İstek zaman aşımı (ms). */
  timeoutMs?: number;
  userAgent?: string;
  fetchImpl?: typeof fetch;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export class LastmcApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: { accept: 'application/json', ...(init?.headers ?? {}) },
      });
      const text = await res.text();
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        throw new ApiError(res.status, 'invalid_response', 'Sunucu geçersiz yanıt döndürdü');
      }
      const envelope = body as { ok?: boolean; data?: unknown; error?: { code?: string; message?: string } } | null;
      if (!res.ok || !envelope?.ok) {
        throw new ApiError(
          res.status,
          envelope?.error?.code ?? 'http_error',
          envelope?.error?.message ?? `İstek başarısız (${res.status})`,
        );
      }
      return envelope.data as T;
    } finally {
      clearTimeout(timer);
    }
  }

  getConfig(): Promise<unknown> {
    return this.request('/api/v1/config');
  }

  getUpdateManifest(): Promise<unknown> {
    return this.request('/api/v1/update/manifest?platform=win32&arch=x64');
  }

  authorizeLaunch(input: { nickname: string; version: string; launcherVersion: string }): Promise<LaunchAuthorization> {
    return this.request('/api/v1/launch/authorize', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
  }

  health(): Promise<{ ok: boolean; version: string }> {
    return this.request('/api/v1/health');
  }
}
