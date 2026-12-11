import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createLogger } from '@lastmc/shared';
import { FileStore } from '../../apps/api/src/store/file';
import { SettingsService } from '../../apps/api/src/services/settings';
import type { ApiEnv } from '../../apps/api/src/env';

const dir = mkdtempSync(join(tmpdir(), 'lastmc-test-'));
const env = {
  publicMediaBase: '/media',
  nodeEnv: 'test',
} as unknown as ApiEnv;

const log = createLogger({ level: 'ERROR', scope: 'test' });

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('SettingsService', () => {
  it('boş depoda varsayılanlarla geçerli launcher config üretir', async () => {
    const store = new FileStore(dir);
    await store.init();
    const service = new SettingsService(store, env, log);
    const config = await service.buildLaunchConfig();
    expect(config.schemaVersion).toBe(1);
    expect(config.server.host).toBe('oyna.lastmc.com.tr');
    expect(config.versions.length).toBeGreaterThan(0);
    expect(config.defaultVersion).toBe('1.21.11');
  });

  it('customer paneli status/maintenance gibi alanları değiştiremez', async () => {
    const store = new FileStore(dir);
    await store.init();
    const service = new SettingsService(store, env, log);
    const result = await service.saveSettings({ status: 'disabled', maintenance: true }, 'customer');
    expect(result.changed).toHaveLength(0);
    const settings = await service.getSettings();
    expect(settings.status).toBe('active');
    expect(settings.maintenance).toBe(false);
  });

  it('owner paneli kill switch durumunu değiştirebilir ve config yansıtır', async () => {
    const store = new FileStore(dir);
    await store.init();
    const service = new SettingsService(store, env, log);
    await service.saveSettings({ status: 'disabled', notice: { title: 'Bakım', message: 'Kısa bir bakım', severity: 'critical' } }, 'owner');
    const config = await service.buildLaunchConfig();
    expect(config.status).toBe('disabled');
    expect(config.notice?.title).toBe('Bakım');
  });

  it('aktif sürüm kalmadan kayıt yapılamaz', async () => {
    const store = new FileStore(dir);
    await store.init();
    const service = new SettingsService(store, env, log);
    await expect(
      service.saveVersions([{ id: '1.21.11', label: '1.21.11', active: false, recommended: false }]),
    ).rejects.toThrow();
  });

  it('varsayılan sürüm silinirse ilk aktif sürüme düşer', async () => {
    const store = new FileStore(dir);
    await store.init();
    const service = new SettingsService(store, env, log);
    await service.saveVersions([
      { id: '1.20.4', label: '1.20.4', active: true, recommended: false },
      { id: '1.16.5', label: '1.16.5', active: true, recommended: false },
    ]);
    const config = await service.buildLaunchConfig();
    expect(config.defaultVersion).toBe('1.20.4');
  });

  it('yayında olmayan ve süresi geçmiş duyurular launcher configine girmez', async () => {
    const store = new FileStore(dir);
    await store.init();
    const service = new SettingsService(store, env, log);
    await service.saveAnnouncement({ id: 'a1', title: 'Yayında', description: '', imageUrl: null, published: true, startsAt: null, endsAt: null });
    await service.saveAnnouncement({ id: 'a2', title: 'Taslak', description: '', imageUrl: null, published: false, startsAt: null, endsAt: null });
    await service.saveAnnouncement({
      id: 'a3',
      title: 'Geçmiş',
      description: '',
      imageUrl: null,
      published: true,
      startsAt: null,
      endsAt: new Date(Date.now() - 86_400_000).toISOString(),
    });
    const config = await service.buildLaunchConfig();
    expect(config.announcements.map((a) => a.id)).toEqual(['a1']);
  });

  it('bozuk kayıtlı ayar çökme yerine varsayılana döner', async () => {
    const store = new FileStore(dir);
    await store.init();
    await store.putDoc('settings', { status: 'bozuk', server: null });
    const service = new SettingsService(store, env, log);
    const settings = await service.getSettings();
    expect(settings.status).toBe('active');
    const config = await service.buildLaunchConfig();
    expect(config.server.port).toBe(25565);
  });
});
