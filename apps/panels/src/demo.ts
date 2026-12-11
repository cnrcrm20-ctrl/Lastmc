/**
 * GitHub Pages DEMO katmanı.
 *
 * Pages yalnızca statik dosya sunar; gerçek API/MySQL orada çalışmaz. Bu modül
 * panelin `fetch` çağrılarını yakalar ve aynı JSON sözleşmelerini localStorage
 * üzerinde taklit eder. Amaç: panelin tamamını telefondan gezebilmek.
 *
 * Gerçek kullanım: `npm start` (API + MySQL). Demo modu yalnızca
 * github.io / ?demo=1 adreslerinde devreye girer ve arayüzde DEMO etiketi görünür.
 */

const STORE_KEY = 'lastmc.demo.v1';
const SESSION_KEY = 'lastmc.demo.session';

interface DemoState {
  settings: Record<string, unknown>;
  versions: Array<Record<string, unknown>>;
  announcements: Array<Record<string, unknown>>;
  resourcePack: Record<string, unknown> | null;
  releases: Array<Record<string, unknown>>;
  customerDb: Record<string, unknown>;
  setupApplied: string[];
  ranks: Array<Record<string, unknown>>;
  storeItems: Array<Record<string, unknown>>;
}

const now = () => new Date().toISOString();

function seed(): DemoState {
  return {
    settings: {
      status: 'active',
      maintenance: false,
      notice: null,
      server: { host: 'oyna.lastmc.com.tr', port: 25565 },
      memory: { options: [2, 3, 4, 5, 6, 7, 8], default: 4 },
      links: { discord: 'https://discord.gg/vAnTS8nqD', website: null },
      branding: { logoUrl: null, heroUrl: null },
      defaultVersion: '1.21.11',
      cache: { ttlHours: 24 },
      update: { manifestUrl: null },
    },
    versions: [
      { id: '1.21.11', label: '1.21.11', active: true, recommended: true },
      { id: '1.21.4', label: '1.21.4', active: true, recommended: false },
      { id: '1.20.4', label: '1.20.4', active: true, recommended: false },
      { id: '1.18.2', label: '1.18.2', active: true, recommended: false },
      { id: '1.16.5', label: '1.16.5', active: true, recommended: false },
    ],
    announcements: [
      {
        id: 'demo-sezon-4',
        title: 'Gens PvP Sezon 4',
        description:
          'Yeni harita, sıfırlanmış ekonomi ve seviye ödülleri. Sunucuya girişte Gens PvP kaynak paketi otomatik kurulur.',
        imageUrl: null,
        published: true,
        startsAt: null,
        endsAt: null,
        createdAt: now(),
        updatedAt: now(),
      },
      {
        id: 'demo-turnuva',
        title: '2v2 Turnuva · Pazar 21:00',
        description: 'Ödül havuzu 5.000 token. Kayıt Discord üzerinden alınır.',
        imageUrl: null,
        published: true,
        startsAt: null,
        endsAt: null,
        createdAt: now(),
        updatedAt: now(),
      },
      {
        id: 'demo-viaversion',
        title: 'ViaVersion güncellendi',
        description: '1.21.11 istemcileri artık ek plugin olmadan bağlanabiliyor.',
        imageUrl: null,
        published: true,
        startsAt: null,
        endsAt: null,
        createdAt: now(),
        updatedAt: now(),
      },
    ],
    resourcePack: {
      url: 'https://cdn.lastmc.com.tr/pack/genspvp.zip',
      fileName: 'genspvp-pack.zip',
      sha256: 'a'.repeat(64),
      version: '4.2',
      active: true,
      description: 'Gens PvP sunucu kaynak paketi',
      updatedAt: now(),
    },
    releases: [],
    customerDb: {
      enabled: false,
      host: '',
      port: 3306,
      database: '',
      user: '',
      password: '',
      ssl: false,
      verifyNickname: false,
      table: '',
      nicknameColumn: '',
      onUnavailable: 'continue',
      hasPassword: false,
    },
    setupApplied: ['001_documents', '002_releases', '003_audit', '004_media'],
    ranks: [
      { id: 'vip', name: 'VIP', color: '#ff5c1a', priority: 10, permissions: ['gens.pvp', 'kit.vip'], active: true },
      { id: 'mvp', name: 'MVP', color: '#ffb020', priority: 20, permissions: ['gens.pvp', 'kit.mvp', 'fly'], active: true },
    ],
    storeItems: [
      { id: 'vip-30', name: 'VIP 30 gün', description: 'VIP rütbesi, 30 gün', price: 99, currency: 'TRY', rankId: 'vip', durationDays: 30, active: true },
    ],
  };
}

function load(): DemoState {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return { ...seed(), ...(JSON.parse(raw) as DemoState) };
  } catch {
    /* bozuk kayıt */
  }
  const state = seed();
  save(state);
  return state;
}

function save(state: DemoState) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    /* kota */
  }
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify({ ok: status < 400, data, ...(status >= 400 ? { error: { code: 'demo', message: String(data) } } : {}) }), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const fail = (status: number, message: string) =>
  new Response(JSON.stringify({ ok: false, error: { code: 'demo', message } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function overview(state: DemoState, panel: 'owner' | 'customer') {
  const editable =
    panel === 'owner'
      ? ['status', 'maintenance', 'notice', 'server', 'memory', 'links', 'branding', 'defaultVersion', 'cache', 'update']
      : ['server', 'versions', 'announcements', 'links', 'branding', 'defaultVersion', 'memory', 'resourcePack'];
  return {
    panel,
    settings: state.settings,
    versions: state.versions,
    announcements: state.announcements,
    resourcePack: state.resourcePack,
    customerDb: state.customerDb,
    releases: state.releases,
    capabilities: {
      editableSettings: editable,
      canManageReleases: panel === 'owner',
      canChangeStatus: panel === 'owner',
      canManageCustomerDb: panel === 'customer' || panel === 'owner',
    },
    environment: {
      version: 'demo · github pages',
      storageDriver: 'demo (localStorage)',
      devStorage: true,
      dbReachable: false,
      schemaPending: [],
      updateKeyConfigured: false,
      publicOrigin: location.origin,
      serverTime: now(),
    },
  };
}

function setupStatus(state: DemoState) {
  return {
    storageDriver: 'demo (localStorage)',
    devStorage: true,
    mysql: { host: 'demo', database: 'lastmc', prefix: 'lastmc_' },
    reachable: false,
    error: 'GitHub Pages statik — gerçek MySQL bağlantısı yok',
    schema: { applied: state.setupApplied, pending: [] },
    credentials: { ownerConfigured: true, customerConfigured: true },
    updateKeyConfigured: false,
  };
}

const MIGRATIONS = ['001_documents', '002_releases', '003_audit', '004_media'];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function route(input: RequestInfo | URL, init?: RequestInit): Promise<Response | null> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
  const path = url.replace(/^https?:\/\/[^/]+/, '').replace(/^.*?(\/api\/)/, '$1');
  if (!path.startsWith('/api/')) return null;

  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const body = typeof init?.body === 'string' ? (JSON.parse(init.body || '{}') as Record<string, unknown>) : {};
  const state = load();
  await sleep(90);

  // Kimlik
  if (path === '/api/v1/auth/login' && method === 'POST') {
    const panel = body.panel === 'customer' ? 'customer' : 'owner';
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 4) return fail(401, 'Demo: en az 4 karakterlik bir şifre yazın');
    localStorage.setItem(SESSION_KEY, panel);
    return json({ scope: panel, authenticated: true, configured: true, storageDriver: 'demo', version: 'demo' });
  }
  if (path === '/api/v1/auth/logout') {
    localStorage.removeItem(SESSION_KEY);
    return json({ ok: true });
  }
  if (path.startsWith('/api/v1/auth/me')) {
    const panel = localStorage.getItem(SESSION_KEY);
    return json({
      scope: panel ?? 'owner',
      authenticated: Boolean(panel),
      configured: true,
      storageDriver: 'demo (localStorage)',
      version: 'demo',
    });
  }

  if (path.startsWith('/api/v1/admin/overview')) {
    const panel = localStorage.getItem(SESSION_KEY);
    if (!panel) return fail(401, 'Giriş gerekli (demo)');
    return json(overview(state, panel === 'customer' ? 'customer' : 'owner'));
  }

  if (!localStorage.getItem(SESSION_KEY)) return fail(401, 'Giriş gerekli (demo)');

  if (path === '/api/v1/admin/settings' && method === 'PUT') {
    const patch = (body.settings ?? body) as Record<string, unknown>;
    state.settings = { ...state.settings, ...patch };
    save(state);
    return json({ settings: state.settings, changed: Object.keys(patch) });
  }

  if (path === '/api/v1/admin/ranks' && method === 'PUT') {
    state.ranks = (body.ranks as Array<Record<string, unknown>>) ?? state.ranks;
    save(state);
    return json({ ranks: state.ranks });
  }
  if (path === '/api/v1/admin/store' && method === 'PUT') {
    state.storeItems = (body.items as Array<Record<string, unknown>>) ?? state.storeItems;
    save(state);
    return json({ storeItems: state.storeItems });
  }

  if (path === '/api/v1/admin/versions' && method === 'PUT') {
    state.versions = (body.versions as Array<Record<string, unknown>>) ?? state.versions;
    save(state);
    return json({ versions: state.versions });
  }

  if (path === '/api/v1/admin/announcements' && method === 'POST') {
    const announcement = {
      id: `demo-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: now(),
      updatedAt: now(),
      published: true,
      startsAt: null,
      endsAt: null,
      ...(body.announcement as Record<string, unknown> | undefined),
      ...body,
    };
    state.announcements = [announcement, ...state.announcements];
    save(state);
    return json({ announcement });
  }

  const annMatch = path.match(/^\/api\/v1\/admin\/announcements\/([^/]+)$/);
  if (annMatch) {
    const id = decodeURIComponent(annMatch[1]!);
    state.announcements = state.announcements.filter((a) => a.id !== id);
    save(state);
    return json({ ok: true });
  }

  if (path === '/api/v1/admin/resource-pack' && method === 'PUT') {
    state.resourcePack = (body.pack as Record<string, unknown> | null) ?? null;
    save(state);
    return json({ resourcePack: state.resourcePack });
  }

  if (path === '/api/v1/admin/customer-db' && method === 'PUT') {
    state.customerDb = { ...state.customerDb, ...body, hasPassword: Boolean(body.password) };
    save(state);
    return json({ customerDb: state.customerDb });
  }
  if (path === '/api/v1/admin/customer-db/test') {
    return json({ ok: false, error: 'Demo modunda gerçek MySQL bağlantısı kurulamaz', serverVersion: undefined });
  }

  if (path === '/api/v1/admin/releases' && method === 'POST') {
    const release = { status: 'draft', createdAt: now(), ...body };
    state.releases = [release, ...state.releases];
    save(state);
    return json({ release });
  }
  const relMatch = path.match(/^\/api\/v1\/admin\/releases\/([^/]+)\/(publish|revoke)$/);
  if (relMatch) {
    const version = decodeURIComponent(relMatch[1]!);
    const action = relMatch[2];
    state.releases = state.releases.map((r) =>
      r.version === version ? { ...r, status: action === 'publish' ? 'published' : 'revoked' } : r,
    );
    save(state);
    return json({ release: state.releases.find((r) => r.version === version) });
  }

  if (path === '/api/v1/admin/uploads' || path === '/api/v1/admin/releases/upload') {
    const file = init?.body instanceof FormData ? (init.body.get('file') as File | null) : null;
    if (!file) return fail(400, 'Dosya yok');
    const sha256 = await crypto.subtle
      .digest('SHA-256', await file.arrayBuffer())
      .then((buf) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join(''))
      .catch(() => 'demo'.repeat(16));
    if (path.endsWith('releases/upload')) return json({ fileName: file.name, sha256, size: file.size });
    return json({ url: URL.createObjectURL(file) });
  }

  if (path === '/api/v1/setup/status') return json(setupStatus(state));
  if (path === '/api/v1/setup/migrate') {
    if (body.confirm === true) {
      state.setupApplied = MIGRATIONS;
      save(state);
      return json({ applied: MIGRATIONS });
    }
    return json({ dryRun: true, pending: MIGRATIONS, statements: MIGRATIONS.map((m) => `-- ${m}`) });
  }

  return fail(404, `Demo modunda uç yok: ${method} ${path}`);
}

export function isDemoMode(): boolean {
  if (typeof location === 'undefined') return false;
  if (location.hostname.endsWith('github.io')) return true;
  return new URLSearchParams(location.search).get('demo') === '1';
}

export function installDemoApi(): boolean {
  if (!isDemoMode()) return false;
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const handled = await route(input, init);
    return handled ?? original(input, init);
  };
  return true;
}

export const DEMO = isDemoMode();
