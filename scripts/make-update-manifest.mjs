#!/usr/bin/env node
/**
 * GitHub Release üzerinden uzaktan güncelleme manifesti üretir.
 *
 * Girdiler (env):
 *   VERSION          örn. 2.0.5 (zorunlu)
 *   EXE_PATH         apps/launcher/release/LastMC-Setup-2.0.5.exe (zorunlu)
 *   DOWNLOAD_URL     https://github.com/<owner>/<repo>/releases/download/v2.0.5/LastMC-Setup-2.0.5.exe
 *   MIN_SUPPORTED    eski istemcileri engellemek için minimum sürüm (varsayılan: VERSION)
 *   MANDATORY        true|false (varsayılan false)
 *   RELEASE_NOTES    kısa not (varsayılan: sürüm notu)
 *   SIGNING_KEY_FILE Ed25519 özel anahtarı (PEM). Yoksa imzasız üretilir (uyarı basar).
 *
 * Çıktı: update.json (release'e eklenir; launcher bunu okuyup kendini günceller)
 */
import { createHash, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const version = process.env.VERSION?.replace(/^v/, '');
const exePath = process.env.EXE_PATH;
if (!version || !exePath) {
  console.error('[update] VERSION ve EXE_PATH zorunlu');
  process.exit(1);
}

const file = readFileSync(exePath);
const sha256 = createHash('sha256').update(file).digest('hex');
const publishedAt = new Date().toISOString();
const minimum = process.env.MIN_SUPPORTED ?? version;
const mandatory = (process.env.MANDATORY ?? 'false').toLowerCase() === 'true';
const url = process.env.DOWNLOAD_URL ?? '';
const notes = process.env.RELEASE_NOTES ?? `LastMC ${version} — otomatik güncelleme.`;

/** Launcher'ın doğruladığı alan sırası: mandatory, minimum_supported_version, published_at, sha256, version */
const canonical = JSON.stringify({
  mandatory,
  minimum_supported_version: minimum,
  published_at: publishedAt,
  sha256,
  version,
});

let signature = '';
const keyFile = process.env.SIGNING_KEY_FILE;
if (keyFile) {
  signature = sign(null, Buffer.from(canonical, 'utf8'), readFileSync(keyFile)).toString('base64');
} else {
  console.warn('[update] SIGNING_KEY_FILE yok — manifest İMZASIZ üretildi');
}

const manifest = {
  schemaVersion: 1,
  version,
  minimum_supported_version: minimum,
  mandatory,
  release_notes: notes,
  published_at: publishedAt,
  wedges: undefined,
  windows: {
    url,
    sha256,
    size: file.length,
    signature,
    signature_algorithm: 'ed25519',
  },
};

delete manifest.wedges;
writeFileSync('update.json', `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`[update] update.json yazıldı · v${version} · sha256=${sha256.slice(0, 16)}… · imza=${signature ? 'var' : 'yok'}`);
