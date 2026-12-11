/** Offline-mode kimlik: nickname doğrulama + deterministik offline UUID. */
import { createHash } from 'node:crypto';

export const NICKNAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;

export function isValidNickname(nickname: string): boolean {
  return NICKNAME_PATTERN.test(nickname);
}

/** Minecraft'ın offline oyuncular için kullandığı UUID (MD5, v3 biçimi). */
export function offlineUuid(nickname: string): string {
  const hash = createHash('md5').update(`OfflinePlayer:${nickname}`, 'utf8').digest();
  hash[6] = (hash[6]! & 0x0f) | 0x30; // sürüm 3
  hash[8] = (hash[8]! & 0x3f) | 0x80; // varyant
  const hex = hash.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Metin olarak UUID (ıssız tireli) — bazı sürümler bu biçimi bekler.
 */
export function offlineUuidCompact(nickname: string): string {
  return offlineUuid(nickname).replace(/-/g, '');
}
