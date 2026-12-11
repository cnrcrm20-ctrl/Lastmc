import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { FileStore } from '../../apps/api/src/store/file';
import { SettingsService } from '../../apps/api/src/services/settings';

const logger = { info() {}, warn() {}, error() {}, debug() {} } as never;
let service: SettingsService;

beforeEach(async () => {
  const store = new FileStore(mkdtempSync(join(tmpdir(), 'lastmc-ranks-')));
  await store.init();
  service = new SettingsService(store, { publicMediaBase: '/media' } as never, logger);
});

describe('SettingsService — rütbe ve mağaza', () => {
  it('rütbeleri kaydeder ve önceliğe göre sıralar', async () => {
    const saved = await service.saveRanks({
      ranks: [
        { id: 'vip', name: 'VIP', color: '#ff5c1a', priority: 10, permissions: ['kit.vip'], active: true },
        { id: 'mvp', name: 'MVP', color: '#ffb020', priority: 30, permissions: [], active: true },
      ],
    });
    expect(saved.map((r) => r.id)).toEqual(['mvp', 'vip']);
    await expect(service.getRanks()).resolves.toHaveLength(2);
  });

  it('geçersiz rengi reddeder', async () => {
    await expect(
      service.saveRanks({ ranks: [{ id: 'x', name: 'X', color: 'turuncu', priority: 1, permissions: [], active: true }] }),
    ).rejects.toThrow(/color/i);
  });

  it('mağaza ürününde olmayan rütbe bağlantısını temizler', async () => {
    await service.saveRanks({ ranks: [{ id: 'vip', name: 'VIP', color: '#ff5c1a', priority: 1, permissions: [], active: true }] });
    const items = await service.saveStoreItems({
      items: [
        { id: 'vip-30', name: 'VIP 30 gün', description: '', price: 99, currency: 'TRY', rankId: 'vip', durationDays: 30, active: true },
        { id: 'ghost', name: 'Hayalet', description: '', price: 5, currency: 'token', rankId: 'yok', durationDays: null, active: true },
      ],
    });
    expect(items.find((i) => i.id === 'vip-30')?.rankId).toBe('vip');
    expect(items.find((i) => i.id === 'ghost')?.rankId).toBeNull();
  });
});
