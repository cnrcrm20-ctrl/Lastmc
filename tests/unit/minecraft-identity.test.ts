import { describe, expect, it } from 'vitest';
import { isValidNickname, offlineUuid } from '@lastmc/mc-engine';
import { requiredJavaMajor } from '@lastmc/mc-engine';

describe('nickname doğrulama', () => {
  it('geçerli nicknameleri kabul eder', () => {
    for (const name of ['Can', 'oyuncu_1', 'ABCDEFGHIJKLMNOP', 'a_b_c']) {
      expect(isValidNickname(name), name).toBe(true);
    }
  });

  it('geçersiz nicknameleri reddeder', () => {
    for (const name of ['ab', 'a'.repeat(17), 'boşluk var', 'türkçe_ç', 'emoji🙂', 'tire-li', '']) {
      expect(isValidNickname(name), name).toBe(false);
    }
  });
});

describe('offline UUID', () => {
  it('deterministiktir ve v3 biçimindedir', () => {
    const a = offlineUuid('Oyuncu');
    const b = offlineUuid('Oyuncu');
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('farklı nickname farklı UUID üretir', () => {
    expect(offlineUuid('Ali')).not.toBe(offlineUuid('Veli'));
  });
});

describe('Java gereksinimi', () => {
  it('sürüme göre doğru Java ana sürümünü döner', () => {
    expect(requiredJavaMajor('1.21.11')).toBe(21);
    expect(requiredJavaMajor('1.21.4')).toBe(21);
    expect(requiredJavaMajor('1.20.4')).toBe(17);
    expect(requiredJavaMajor('1.20.6')).toBe(21);
    expect(requiredJavaMajor('1.18.2')).toBe(17);
    expect(requiredJavaMajor('1.17.1')).toBe(16);
    expect(requiredJavaMajor('1.16.5')).toBe(8);
    expect(requiredJavaMajor('1.8.9')).toBe(8);
  });
});
