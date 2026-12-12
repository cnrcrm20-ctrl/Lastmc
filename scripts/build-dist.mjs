#!/usr/bin/env node
/**
 * Müşteri (sunucu sahibi) dağıtımı üretir: okunamaz, çalışır sunucu paketi.
 *
 *  - API tek dosyaya paketlenir (esbuild) ve obfuscate edilir (javascript-obfuscator)
 *  - Panel dosyaları üretim çıktısından kopyalanır (minify edilmiş)
 *  - Kaynak kod, testler, .env, imza anahtarı ASLA dahil edilmez
 *  - Zip parola ile şifrelenir
 *
 * Kullanım: node scripts/build-dist.mjs [--password=...] [--skip-obfuscate]
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JavaScriptObfuscator from 'javascript-obfuscator';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = pkg.version;

const args = process.argv.slice(2);
const passwordArg = args.find((a) => a.startsWith('--password='));
const password = passwordArg ? passwordArg.slice('--password='.length) : `LASTMC-${Math.random().toString(36).slice(2, 8)}-${Math.random().toString(36).slice(2, 8)}`.toUpperCase();
const skipObfuscate = args.includes('--skip-obfuscate');

const outRoot = join(root, 'dist-customer');
const appDir = join(outRoot, `LastMC-Server-${version}`);
const serverDir = join(appDir, 'server');
const publicDir = join(appDir, 'public');

rmSync(appDir, { recursive: true, force: true });
mkdirSync(serverDir, { recursive: true });
mkdirSync(publicDir, { recursive: true });
mkdirSync(join(appDir, 'storage'), { recursive: true });

// 1) API paketi
const bundlePath = join(serverDir, 'server.mjs');
console.log('[dist] API paketleniyor…');
execFileSync(
  'npx',
  [
    'esbuild',
    'apps/api/src/index.ts',
    '--bundle',
    '--platform=node',
    '--target=node20',
    '--format=esm',
    '--minify',
    '--legal-comments=none',
    '--log-level=warning',
    `--outfile=${bundlePath}`,
    '--banner:js=import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);',
  ],
  { cwd: root, stdio: 'inherit' },
);

// 2) Obfuscation
if (!skipObfuscate) {
  console.log('[dist] Kod okunamaz hale getiriliyor…');
  const code = readFileSync(bundlePath, 'utf8');
  const result = JavaScriptObfuscator.obfuscate(code, {
    compact: true,
    target: 'node',
    sourceType: 'module',
    controlFlowFlattening: true,
    controlFlowFlatteningThreshold: 0.4,
    deadCodeInjection: false,
    identifierNamesGenerator: 'hexadecimal',
    renameGlobals: false,
    selfDefending: false,
    stringArray: true,
    stringArrayThreshold: 0.7,
    stringArrayEncoding: ['base64'],
    stringArrayRotate: true,
    stringArrayShuffle: true,
    splitStrings: true,
    splitStringsChunkLength: 10,
    unicodeEscapeSequence: false,
  });
  writeFileSync(bundlePath, result.getObfuscatedCode());
}

// 3) Paneller ve launcher önizlemesi
console.log('[dist] Paneller kopyalanıyor…');
for (const [from, to] of [
  ['apps/panels/dist/owner', 'owner'],
  ['apps/panels/dist/customer', 'customer'],
  ['apps/launcher/dist/renderer', 'preview'],
]) {
  const src = join(root, from);
  if (!existsSync(src)) {
    console.error(`[dist] eksik: ${from} — önce "npm run build" çalıştırın`);
    process.exit(1);
  }
  cpSync(src, join(publicDir, to), { recursive: true });
}

// 4) Başlatıcı dosyalar
writeFileSync(
  join(appDir, 'package.json'),
  `${JSON.stringify({ name: 'lastmc-server', version, private: true, type: 'module', scripts: { start: 'node --env-file=.env server/server.mjs' } }, null, 2)}\n`,
);

writeFileSync(
  join(appDir, '.env.example'),
  `# LastMC sunucu paneli — ortam ayarları
PORT=8080
PUBLIC_ORIGIN=https://panel.ornek.com
COOKIE_SECURE=true
TRUST_PROXY=true

# Depo: mysql (üretim) | file (deneme)
STORAGE_DRIVER=mysql
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_DATABASE=lastmc
MYSQL_USER=lastmc
MYSQL_PASSWORD=degistir
MYSQL_CONNECTION_LIMIT=10

# Panel parolaları (KENDİ parolalarınızı yazın)
OWNER_PASSWORD=
CUSTOMER_PASSWORD=

# Dosyalar
UPLOAD_DIR=./storage
PANEL_OWNER_DIR=./public/owner
PANEL_CUSTOMER_DIR=./public/customer
LAUNCHER_PREVIEW_DIR=./public/preview
`,
);

writeFileSync(
  join(appDir, 'start.sh'),
  `#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
[ -f .env ] || { echo ".env yok — .env.example dosyasını kopyalayıp doldurun"; exit 1; }
node --env-file=.env server/server.mjs
`,
);
writeFileSync(
  join(appDir, 'start.cmd'),
  `@echo off\r\ncd /d "%~dp0"\r\nif not exist .env (\r\n  echo .env yok - .env.example dosyasini kopyalayip doldurun\r\n  exit /b 1\r\n)\r\nnode --env-file=.env server\\server.mjs\r\n`,
);

writeFileSync(
  join(appDir, 'KURULUM.md'),
  `# LastMC Sunucu Paneli — Kurulum

Bu paket açık kaynak DEĞİLDİR; kod okunamaz biçimde paketlenmiştir.

## Gereksinimler
- Node.js 20 veya üzeri
- MySQL 8 (veya MariaDB 10.6+)

## Adımlar
1. \`.env.example\` dosyasını \`.env\` olarak kopyalayın.
2. MySQL bilgilerini ve iki panel parolasını yazın (OWNER_PASSWORD / CUSTOMER_PASSWORD).
3. \`npm start\` (Windows: \`start.cmd\`, Linux: \`./start.sh\`)
4. Açılan adresler:
   - Müşteri paneli: \`http://SUNUCU:8080/customer/\`
   - Yönetici paneli: \`http://SUNUCU:8080/panel/\`
5. İlk girişten sonra yönetici panelinden sunucu adresi, sürümler, duyurular ve kaynak paket ayarlarını yapın.

## Veritabanı
\`STORAGE_DRIVER=mysql\` iken uygulama tabloları ilk açılışta kendisi oluşturur (\`lastmc_\` öneki).
`,
);

// 5) Zip (parolalı)
const zipPath = join(outRoot, `LastMC-Server-${version}.zip`);
rmSync(zipPath, { force: true });
console.log('[dist] Zip oluşturuluyor (parolalı)…');
execFileSync('zip', ['-r', '-q', '-9', '-P', password, zipPath, `LastMC-Server-${version}`], { cwd: outRoot, stdio: 'inherit' });

const size = execFileSync('stat', ['-c', '%s', zipPath]).toString().trim();
console.log(`\n[dist] HAZIR`);
console.log(`  dosya    : ${zipPath}`);
console.log(`  boyut    : ${(Number(size) / 1024 / 1024).toFixed(2)} MB`);
console.log(`  parola   : ${password}`);
console.log(`  server   : ${(readFileSync(bundlePath).length / 1024 / 1024).toFixed(2)} MB obfuscated`);
