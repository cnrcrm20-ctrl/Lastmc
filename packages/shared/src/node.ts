/**
 * Kriptografi ve dosya yardımcıları — Node.js runtime gerektirir.
 * API (sunucu) ve launcher (main process) tarafından paylaşılır.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  createPublicKey,
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual,
  verify as cryptoVerify,
} from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/** scrypt ile parola hash'i: scrypt$N$r$p$salt$hash (base64). */
export async function hashPassword(password: string): Promise<string> {
  if (!password || password.length < 6) throw new Error('Parola en az 6 karakter olmalı');
  const salt = randomBytes(16);
  const N = 16384;
  const r = 8;
  const p = 1;
  const derived = await scrypt(password, salt, 64, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const [, nStr, rStr, pStr, saltB64, hashB64] = parts as [string, string, string, string, string, string];
    const salt = Buffer.from(saltB64, 'base64');
    const expected = Buffer.from(hashB64, 'base64');
    const derived = await scrypt(password, salt, expected.length, {
      N: Number(nStr),
      r: Number(rStr),
      p: Number(pStr),
      maxmem: 64 * 1024 * 1024,
    });
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256');
  const file = await readFile(path);
  hash.update(file);
  return hash.digest('hex');
}

/** Sabit zamanlı string karşılaştırma (token/şifre kontrolü için). */
export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** AES-256-GCM ile simetrik şifreleme (müşteri MySQL parolası gibi alanlar). */
export function encryptSecret(plain: string, keyMaterial: string): string {
  const key = createHash('sha256').update(keyMaterial).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}

export function decryptSecret(payload: string, keyMaterial: string): string | null {
  try {
    const [version, ivB64, tagB64, dataB64] = payload.split('.');
    if (version !== 'v1' || !ivB64 || !tagB64 || !dataB64) return null;
    const key = createHash('sha256').update(keyMaterial).digest();
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** İmza payload'ı — alan sırası sabit, JSON canonical biçimi. */
export function canonicalPayload(fields: Record<string, string | number | boolean>): string {
  const keys = Object.keys(fields).sort();
  const obj: Record<string, string | number | boolean> = {};
  for (const k of keys) obj[k] = fields[k] as string | number | boolean;
  return JSON.stringify(obj);
}

/**
 * Ed25519 detached imza doğrulama.
 * SHA256 yalnızca bütünlük verir; yayıncı kimliğini bu imza kanıtlar.
 */
export function verifyEd25519(payload: string, signatureB64: string, publicKeyB64: string): boolean {
  try {
    const rawKey = Buffer.from(publicKeyB64.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), 'base64');
    if (rawKey.length !== 32) return false;
    // Node, raw 32-byte Ed25519 anahtarını SPKI olarak sarmalanmış bekler.
    const spkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');
    const keyObject = createPublicKey({
      key: Buffer.concat([spkiPrefix, rawKey]),
      format: 'der',
      type: 'spki',
    });
    return cryptoVerify(null, Buffer.from(payload, 'utf8'), keyObject, Buffer.from(signatureB64, 'base64'));
  } catch {
    return false;
  }
}

export function hmacSha256Hex(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Atomik JSON yazımı: yarım kalmış dosya config bozulmasına yol açmasın. */
export async function atomicWriteJson(path: string, data: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await rename(tmp, path);
}

export async function readJsonSafe<T>(path: string): Promise<T | null> {
  try {
    const raw = await readFile(path, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** Dosya adı temizleme (path traversal engeli). */
export function safeFileName(name: string): string {
  return name
    .replace(/[\\/]+/g, '_')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/^\.+/, '_')
    .slice(0, 120);
}
