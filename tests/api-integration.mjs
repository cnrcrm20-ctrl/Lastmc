/**
 * API entegrasyon testi.
 *
 * Sunucuyu gerçekten ayağa kaldırır, HTTP üzerinden akışları dener:
 * giriş, CSRF, ayar kaydı, kill switch, müşteri yetki sınırı, duyuru, sürüm,
 * kaynak paketi doğrulaması, setup durumu.
 *
 * Kullanım:
 *   STORAGE_DRIVER=file node tests/api-integration.mjs
 *   STORAGE_DRIVER=mysql MYSQL_HOST=127.0.0.1 ... node tests/api-integration.mjs
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = Number(process.env.TEST_PORT ?? 8099);
const BASE = `http://127.0.0.1:${PORT}`;
const OWNER = 'test-owner-1234';
const CUSTOMER = 'test-customer-1234';
const uploadDir = mkdtempSync(join(tmpdir(), 'lastmc-api-'));

let passed = 0;
let failed = 0;

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function cookieJar() {
  let cookies = {};
  let csrf = '';
  return {
    get header() {
      return Object.entries(cookies)
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
    },
    get csrf() {
      return csrf;
    },
    store(headers) {
      const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [headers.get('set-cookie') ?? ''];
      for (const raw of list) {
        const [pair] = String(raw).split(';');
        const idx = pair.indexOf('=');
        if (idx < 0) continue;
        const name = pair.slice(0, idx);
        const value = pair.slice(idx + 1);
        cookies[name] = value;
        if (name === 'lastmc_csrf') csrf = decodeURIComponent(value);
      }
    },
  };
}

async function call(jar, path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      accept: 'application/json',
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(jar?.header ? { cookie: jar.header } : {}),
      ...(options.csrf === false ? {} : { 'x-csrf-token': jar?.csrf ?? '' }),
      ...(options.headers ?? {}),
    },
  });
  jar?.store(res.headers);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  return { status: res.status, body };
}

const server = spawn(process.execPath, ['--import', 'tsx', 'apps/api/src/index.ts'], {
  env: {
    ...process.env,
    NODE_ENV: 'test',
    PORT: String(PORT),
    STORAGE_DRIVER: process.env.STORAGE_DRIVER ?? 'file',
    OWNER_PASSWORD: OWNER,
    CUSTOMER_PASSWORD: CUSTOMER,
    COOKIE_SECURE: 'false',
    UPLOAD_DIR: uploadDir,
    MYSQL_TABLE_PREFIX: process.env.MYSQL_TABLE_PREFIX ?? 'lastmc_test_',
    PUBLIC_ORIGIN: BASE,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

const serverLogs = [];
server.stdout.on('data', (d) => serverLogs.push(d.toString()));
server.stderr.on('data', (d) => serverLogs.push(d.toString()));

async function waitForHealth(timeoutMs = 25000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/v1/health`);
      if (res.ok) return true;
    } catch {
      /* bekle */
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

try {
  const up = await waitForHealth();
  if (!up) {
    console.error(serverLogs.join(''));
    throw new Error('Sunucu ayağa kalkmadı');
  }

  console.log('\n[genel]');
  const health = await call(null, '/api/v1/health');
  check('health 200', health.status === 200);
  const config0 = await call(null, '/api/v1/config');
  check('config varsayılan sürümleri döner', config0.body?.data?.versions?.length === 5, JSON.stringify(config0.body).slice(0, 120));

  console.log('\n[migration / setup]');
  const owner = cookieJar();
  const ownerLogin = await call(owner, '/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ panel: 'owner', password: OWNER }),
  });
  check('owner girişi', ownerLogin.status === 200, ownerLogin.body?.error?.message);
  const setup = await call(owner, '/api/v1/setup/status');
  check('setup durumu okunur', setup.status === 200 && Boolean(setup.body?.data?.schema));
  const dryRun = await call(owner, '/api/v1/setup/migrate', { method: 'POST', body: JSON.stringify({ confirm: false }) });
  check('migration dry-run çalışır', dryRun.status === 200 && Array.isArray(dryRun.body?.data?.statements));
  const migrate = await call(owner, '/api/v1/setup/migrate', { method: 'POST', body: JSON.stringify({ confirm: true }) });
  if ((process.env.STORAGE_DRIVER ?? 'file') === 'file') {
    check('dosya deposunda SQL migration reddedilir', migrate.status === 409);
  } else {
    check('migration uygulanır', migrate.status === 200, JSON.stringify(migrate.body).slice(0, 160));
  }

  console.log('\n[güvenlik]');
  const noCsrf = await call(owner, '/api/v1/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ maintenance: true }),
    csrf: false,
    headers: { 'x-csrf-token': '' },
  });
  check('CSRF olmadan yazma reddedilir', noCsrf.status === 403, `status=${noCsrf.status}`);
  const wrongPassword = await call(null, '/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ panel: 'owner', password: 'yanlis' }),
  });
  check('yanlış şifre 401', wrongPassword.status === 401);

  console.log('\n[kill switch]');
  const disable = await call(owner, '/api/v1/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ status: 'disabled', notice: { title: 'Bakım', message: 'Kısa bakım', severity: 'critical' } }),
  });
  check('status disabled kaydedilir', disable.status === 200 && disable.body?.data?.settings?.status === 'disabled');
  const configDisabled = await call(null, '/api/v1/config');
  check('launcher config disabled görür', configDisabled.body?.data?.status === 'disabled');
  const authorize = await call(null, '/api/v1/launch/authorize', {
    method: 'POST',
    body: JSON.stringify({ nickname: 'Oyuncu_1', version: '1.21.11', launcherVersion: '1.0.0' }),
  });
  check('başlatma izni reddedilir', authorize.body?.data?.allowed === false && authorize.body?.data?.reason === 'disabled');

  await call(owner, '/api/v1/admin/settings', { method: 'PUT', body: JSON.stringify({ status: 'active', notice: null }) });
  const authorize2 = await call(null, '/api/v1/launch/authorize', {
    method: 'POST',
    body: JSON.stringify({ nickname: 'Oyuncu_1', version: '1.21.11', launcherVersion: '1.0.0' }),
  });
  check('aktifken başlatma izni verilir', authorize2.body?.data?.allowed === true);
  const badNick = await call(null, '/api/v1/launch/authorize', {
    method: 'POST',
    body: JSON.stringify({ nickname: 'ab', version: '1.21.11', launcherVersion: '1.0.0' }),
  });
  check('geçersiz nickname reddedilir', badNick.status === 422);

  console.log('\n[sürümler]');
  const versions = await call(owner, '/api/v1/admin/versions', {
    method: 'PUT',
    body: JSON.stringify({
      versions: [
        { id: '1.21.11', label: '1.21.11', active: true, recommended: true },
        { id: '1.16.5', label: '1.16.5', active: false, recommended: false },
      ],
    }),
  });
  check('sürüm listesi kaydedilir', versions.status === 200);
  const cfgV = await call(null, '/api/v1/config');
  check('pasif sürüm launcher listesinde yok', cfgV.body?.data?.versions?.length === 1);
  const badVersions = await call(owner, '/api/v1/admin/versions', {
    method: 'PUT',
    body: JSON.stringify({ versions: [{ id: '1.21.11', label: '1.21.11', active: false, recommended: false }] }),
  });
  check('aktif sürüm yoksa reddedilir', badVersions.status === 422);

  console.log('\n[duyurular]');
  const ann = await call(owner, '/api/v1/admin/announcements', {
    method: 'POST',
    body: JSON.stringify({ title: 'Test duyuru', description: 'açıklama', imageUrl: null, published: true, startsAt: null, endsAt: null }),
  });
  check('duyuru oluşturulur', ann.status === 200 && Boolean(ann.body?.data?.announcement?.id));
  const annId = ann.body?.data?.announcement?.id;
  const cfgA = await call(null, '/api/v1/config');
  check('duyuru configte görünür', cfgA.body?.data?.announcements?.some((a) => a.id === annId));
  const del = await call(owner, `/api/v1/admin/announcements/${annId}`, { method: 'DELETE' });
  check('duyuru silinir', del.status === 200);

  console.log('\n[kaynak paketi]');
  const badPack = await call(owner, '/api/v1/admin/resource-pack', {
    method: 'PUT',
    body: JSON.stringify({
      pack: { url: 'https://x/y.zip', fileName: 'y.zip', sha256: 'kisa', version: '1', active: true, description: '', updatedAt: new Date().toISOString() },
    }),
  });
  check('geçersiz SHA256 reddedilir', badPack.status === 422);
  const goodPack = await call(owner, '/api/v1/admin/resource-pack', {
    method: 'PUT',
    body: JSON.stringify({
      pack: {
        url: 'https://cdn.example.com/pack.zip',
        fileName: 'pack.zip',
        sha256: 'a'.repeat(64),
        version: '1.0',
        active: true,
        description: 'test',
        updatedAt: new Date().toISOString(),
      },
    }),
  });
  check('geçerli kaynak paketi kaydedilir', goodPack.status === 200);
  const cfgP = await call(null, '/api/v1/config');
  check('config kaynak paketini taşır', cfgP.body?.data?.resourcePack?.fileName === 'pack.zip');

  console.log('\n[müşteri paneli sınırları]');
  const customer = cookieJar();
  const customerLogin = await call(customer, '/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ panel: 'customer', password: CUSTOMER }),
  });
  check('müşteri girişi', customerLogin.status === 200);
  const customerStatus = await call(customer, '/api/v1/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ status: 'disabled' }),
  });
  check('müşteri durumu değiştiremez', customerStatus.status === 200 && customerStatus.body?.data?.changed?.length === 0);
  const cfgAfter = await call(null, '/api/v1/config');
  check('müşteri kill switch açamadı', cfgAfter.body?.data?.status === 'active');
  const customerReleases = await call(customer, '/api/v1/admin/releases');
  check('müşteri release listesine erişemez', customerReleases.status === 403, `status=${customerReleases.status}`);
  const customerPublish = await call(customer, '/api/v1/admin/releases/9.9.9/publish', { method: 'POST' });
  check('müşteri yayınlayamaz', customerPublish.status === 403 || customerPublish.status === 401);

  console.log('\n[oturum]');
  await call(owner, '/api/v1/auth/logout', { method: 'POST', body: JSON.stringify({ panel: 'owner' }) });
  const afterLogout = await call(owner, '/api/v1/admin/overview');
  check('çıkış sonrası oturum geçersiz', afterLogout.status === 401);
} catch (err) {
  failed += 1;
  console.error('\nTest hatası:', err.message);
  console.error(serverLogs.slice(-25).join(''));
} finally {
  server.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 400));
  rmSync(uploadDir, { recursive: true, force: true });
}

console.log(`\nSonuç: ${passed} geçti, ${failed} başarısız`);
process.exit(failed === 0 ? 0 : 1);
