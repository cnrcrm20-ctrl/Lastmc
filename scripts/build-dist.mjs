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
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JavaScriptObfuscator from 'javascript-obfuscator';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let sevenZip = null;
try {
  sevenZip = require('7zip-bin').path7za;
  // Paket yöneticisi bazen çalıştırma iznini düşürür.
  chmodSync(sevenZip, 0o755);
} catch {
  sevenZip = null;
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = pkg.version;

const args = process.argv.slice(2);
import { randomBytes } from 'node:crypto';
const passwordArg = args.find((a) => a.startsWith('--password='));
// Parola ASLA konsola yazılmaz; yalnızca PAROLA.txt dosyasına yazılır.
const password = passwordArg
  ? passwordArg.slice('--password='.length)
  : randomBytes(9).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 14);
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
const bundlePath = join(serverDir, 'core.cjs');
console.log('[dist] API paketleniyor…');
execFileSync(
  'npx',
  [
    'esbuild',
    'apps/api/src/index.ts',
    '--bundle',
    '--platform=node',
    '--target=node20',
    '--format=cjs',
    '--minify',
    '--legal-comments=none',
    '--log-level=warning',
    `--outfile=${bundlePath}`,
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
    sourceType: 'script',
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


// 2b) Şifreli çekirdek: kod diskte okunabilir biçimde durmaz.
//     core.dat = AES-256-GCM(gövde) ; anahtar yalnızca yükleyicinin içinde, parçalı.
import { createCipheriv, randomBytes as rnd } from 'node:crypto';

const payloadPath = join(serverDir, 'core.dat');
const loaderPath = join(serverDir, 'server.mjs');

const plain = readFileSync(bundlePath);
const key = rnd(32);
const iv = rnd(12);
const cipher = createCipheriv('aes-256-gcm', key, iv);
const body = Buffer.concat([cipher.update(plain), cipher.final()]);
const tag = cipher.getAuthTag();
writeFileSync(payloadPath, Buffer.concat([iv, tag, body]));

const nMixed = [...key].map((b, i) => (b ^ ((0x5a + i * 7) & 0xff)) & 0xff);
const keyInstall = `const _p=[${nMixed.join(',')}];const _k=Buffer.from(_p.map((v,i)=>(v^((0x5a+i*7)&0xff))&0xff));`;

writeFileSync(
  loaderPath,
  `import { readFileSync } from 'node:fs';
import { createDecipheriv } from 'node:crypto';
import { createRequire } from 'node:module';
import { runInThisContext } from 'node:vm';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const blob = readFileSync(join(base, 'core.dat'));
${keyInstall}
const decipher = createDecipheriv('aes-256-gcm', _k, blob.subarray(0, 12));
decipher.setAuthTag(blob.subarray(12, 28));
let source;
try {
  source = Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]).toString('utf8');
} catch {
  console.error('Uygulama dosyaları bozuk görünüyor. Paketi yeniden çıkartın.');
  process.exit(1);
}
const mod = { exports: {} };
runInThisContext('(function(exports,require,module,__filename,__dirname){' + source + String.fromCharCode(10) + '})', {
  filename: join(base, 'core.cjs'),
})(mod.exports, require, mod, join(base, 'core.cjs'), base);
`,
);

rmSync(bundlePath, { force: true });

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

// 5) Arşiv: AES-256 (7z). Parola dosyaya yazılır, ekrana basılmaz.
const archivePath = join(outRoot, `LastMC-Server-${version}.7z`);
const zipPath = join(outRoot, `LastMC-Server-${version}.zip`);
rmSync(archivePath, { force: true });
rmSync(zipPath, { force: true });

if (sevenZip) {
  console.log('[dist] AES-256 arşiv oluşturuluyor…');
  execFileSync(
    sevenZip,
    ['a', '-t7z', `-p${password}`, '-mhe=on', '-mx=9', '-bd', archivePath, `LastMC-Server-${version}`],
    { cwd: outRoot, stdio: 'inherit' },
  );
} else {
  console.warn('[dist] 7zip-bin yok — ZipCrypto ile üretiliyor (daha zayıf). npm i 7zip-bin');
  execFileSync('zip', ['-r', '-q', '-9', '-P', password, zipPath, `LastMC-Server-${version}`], { cwd: outRoot, stdio: 'inherit' });
}

const artifact = sevenZip ? archivePath : zipPath;
const size = execFileSync('stat', ['-c', '%s', artifact]).toString().trim();

// Parola ayrı dosyada, yalnızca sahibi okuyabilir
const passFile = join(outRoot, 'PAROLA.txt');
writeFileSync(passFile, `${password}\n`);
chmodSync(passFile, 0o600);

// Açık (şifresiz) klasör bırakılmaz: teslim edilen tek şey arşivdir.
if (!args.includes('--keep-plain')) {
  rmSync(appDir, { recursive: true, force: true });
}

console.log(`\n[dist] HAZIR`);
console.log(`  arşiv   : ${artifact}`);
console.log(`  boyut   : ${(Number(size) / 1024 / 1024).toFixed(2)} MB`);
console.log(`  parola  : ${passFile}  (ekrana basılmadı)`);
console.log(`  şifreleme: ${sevenZip ? 'AES-256 (7z, dosya adları dahil)' : 'ZipCrypto (zayıf)'}`);
