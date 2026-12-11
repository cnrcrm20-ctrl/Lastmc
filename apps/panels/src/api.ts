/** Panel HTTP katmanı: hata zarflarını tek yerde çözer, CSRF başlığını ekler. */
import { installDemoApi } from './demo';

// github.io / ?demo=1 → fetch'i localStorage tabanlı demo API'ye yönlendir.
installDemoApi();

export class PanelApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function csrfToken(): string {
  const match = document.cookie.match(/(?:^|;\s*)lastmc_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1] ?? '') : '';
}

async function handle<T>(res: Response): Promise<T> {
  const text = await res.text();
  let body: { ok?: boolean; data?: T; error?: { code?: string; message?: string } } | null = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new PanelApiError(res.status, 'invalid_response', 'Sunucu geçersiz yanıt döndü');
  }
  if (!res.ok || !body?.ok) {
    throw new PanelApiError(res.status, body?.error?.code ?? 'http_error', body?.error?.message ?? 'İşlem başarısız');
  }
  return body.data as T;
}

export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(path, { credentials: 'same-origin', headers: { accept: 'application/json' } });
  return handle<T>(res);
}

export async function apiSend<T>(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'x-csrf-token': csrfToken(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return handle<T>(res);
}

export async function apiUpload<T>(path: string, file: File): Promise<T> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'x-csrf-token': csrfToken() },
    body: form,
  });
  return handle<T>(res);
}
