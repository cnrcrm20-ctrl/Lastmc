import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupabaseStore } from '../../apps/api/src/store/supabase';

/** PostgREST çağrılarını taklit ederek depo eşlemesini doğrular (ağ yok). */
function mockFetch(routes: Array<{ match: (url: string, init?: RequestInit) => boolean; body?: unknown; headers?: Record<string, string>; status?: number }>) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const route = routes.find((r) => r.match(url, init));
    if (!route) return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    const body = route.body === undefined ? '' : JSON.stringify(route.body);
    return new Response(body, { status: route.status ?? 200, headers: { 'content-type': 'application/json', ...(route.headers ?? {}) } });
  });
}

const cfg = { url: 'https://demo.supabase.co', serviceKey: 'service-role-secret', tablePrefix: 'lastmc_' };

afterEach(() => vi.unstubAllGlobals());

describe('SupabaseStore', () => {
  it('getDoc satırı StoredDoc’a çevirir', async () => {
    const fetchMock = mockFetch([
      { match: (u) => u.includes('/lastmc_documents?doc_key=eq.settings'), body: [{ body: { status: 'active' }, revision: 4, updated_at: '2026-12-11T10:00:00Z' }] },
    ]);
    vi.stubGlobal('fetch', fetchMock);
    const store = new SupabaseStore(cfg);
    const doc = await store.getDoc('settings');
    expect(doc).toEqual({ value: { status: 'active' }, revision: 4, updatedAt: '2026-12-11T10:00:00.000Z' });
  });

  it('putDoc revizyonu artırır ve service_role başlığını gönderir', async () => {
    const fetchMock = mockFetch([
      { match: (u, i) => u.includes('doc_key=eq.versions') && (i?.method ?? 'GET') === 'GET', body: [{ body: [], revision: 2, updated_at: '2026-12-11T10:00:00Z' }] },
      { match: (u, i) => u.includes('/lastmc_documents?on_conflict=doc_key') && i?.method === 'POST', status: 201 },
    ]);
    vi.stubGlobal('fetch', fetchMock);
    const store = new SupabaseStore(cfg);
    const stored = await store.putDoc('versions', [{ id: '1.21.11' }]);
    expect(stored.revision).toBe(3);

    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(post).toBeTruthy();
    const headers = post?.[1]?.headers as Record<string, string>;
    expect(headers.apikey).toBe('service-role-secret');
    const sent = JSON.parse(String(post?.[1]?.body)) as Array<{ revision: number }>;
    expect(sent[0]?.revision).toBe(3);
  });

  it('countAudit content-range başlığını okur', async () => {
    vi.stubGlobal('fetch', mockFetch([{ match: (u, i) => u.includes('/lastmc_audit') && i?.method === 'HEAD', headers: { 'content-range': '0-0/42' } }]));
    const store = new SupabaseStore(cfg);
    await expect(store.countAudit()).resolves.toBe(42);
  });

  it('planMigrations uygulanmışları atlar', async () => {
    vi.stubGlobal('fetch', mockFetch([{ match: (u) => u.includes('/lastmc_migrations?select=id'), body: [{ id: '001_documents' }] }]));
    const store = new SupabaseStore(cfg);
    const plan = await store.planMigrations();
    expect(plan.applied).toEqual(['001_documents']);
    expect(plan.pending).not.toContain('001_documents');
    expect(plan.pending).toContain('002_releases');
  });

  it('init tablo yoksa anlaşılır hata verir', async () => {
    vi.stubGlobal('fetch', mockFetch([
      { match: (u) => u.includes('/lastmc_documents'), status: 404, body: { message: 'relation does not exist' } },
    ]));
    const store = new SupabaseStore(cfg);
    await expect(store.init()).rejects.toThrow(/supabase\/schema\.sql/);
  });
});
