import { beforeEach, describe, expect, it } from 'vitest';
import { ConfigClient, LAUNCHER_DEFAULT_CONFIG, MemoryCacheStore } from '@lastmc/config-client';
import { DEFAULT_SETTINGS, LaunchConfigSchema, type LaunchConfig } from '@lastmc/contracts';

function makeConfig(overrides: Partial<LaunchConfig> = {}): LaunchConfig {
  return LaunchConfigSchema.parse({
    schemaVersion: 1,
    revision: 1,
    status: 'active',
    maintenance: false,
    notice: null,
    server: DEFAULT_SETTINGS.server,
    versions: [{ id: '1.21.11', label: '1.21.11', active: true, recommended: true }],
    defaultVersion: '1.21.11',
    memory: DEFAULT_SETTINGS.memory,
    links: { discord: null, website: null },
    announcements: [],
    resourcePack: null,
    branding: { logoUrl: null, heroUrl: null },
    update: { manifestUrl: null },
    cache: { ttlHours: 24 },
    updatedAt: new Date().toISOString(),
    ...overrides,
  });
}

describe('ConfigClient durum makinesi', () => {
  let cache: MemoryCacheStore;

  beforeEach(() => {
    cache = new MemoryCacheStore();
  });

  it('başarılı fetch → fresh ve önbelleğe yazılır', async () => {
    const client = new ConfigClient({ fetcher: async () => makeConfig(), cache });
    const resolved = await client.resolve();
    expect(resolved.state).toBe('fresh');
    expect(resolved.playBlocked).toBe(false);
    expect(await cache.read()).not.toBeNull();
  });

  it('ağ hatasında geçerli önbellek kullanılır (disabled değil)', async () => {
    await cache.write({ config: makeConfig(), fetchedAt: new Date().toISOString() });
    const client = new ConfigClient({
      fetcher: async () => {
        throw new Error('ağ yok');
      },
      cache,
    });
    const resolved = await client.resolve();
    expect(resolved.state).toBe('cache_valid');
    expect(resolved.playBlocked).toBe(false);
  });

  it('TTL dolmuş önbellek cache_expired olarak işaretlenir', async () => {
    const old = new Date(Date.now() - 48 * 3600_000).toISOString();
    await cache.write({ config: makeConfig(), fetchedAt: old });
    const client = new ConfigClient({
      fetcher: async () => {
        throw new Error('ağ yok');
      },
      cache,
    });
    const resolved = await client.resolve();
    expect(resolved.state).toBe('cache_expired');
    expect(resolved.ageHours).toBeGreaterThan(47);
  });

  it('ağ hatası + önbellek yok → unavailable, oyun kapalı ama çökme yok', async () => {
    const client = new ConfigClient({
      fetcher: async () => {
        throw new Error('ağ yok');
      },
      cache,
    });
    const resolved = await client.resolve();
    expect(resolved.state).toBe('unavailable');
    expect(resolved.config).toBeNull();
    expect(resolved.playBlocked).toBe(true);
  });

  it('bozuk config çökme yaratmaz, geçerli önbelleğe düşer', async () => {
    await cache.write({ config: makeConfig(), fetchedAt: new Date().toISOString() });
    const client = new ConfigClient({ fetcher: async () => ({ bozuk: true }), cache });
    const resolved = await client.resolve();
    expect(resolved.state).toBe('config_invalid');
    expect(resolved.config).not.toBeNull();
  });

  it('sunucu disabled dediğinde oyun engellenir', async () => {
    const client = new ConfigClient({ fetcher: async () => makeConfig({ status: 'disabled' }), cache });
    const resolved = await client.resolve();
    expect(resolved.state).toBe('disabled');
    expect(resolved.playBlocked).toBe(true);
  });

  it('disabled config önbellekten gelirse de oyun engellenir', async () => {
    await cache.write({ config: makeConfig({ status: 'disabled' }), fetchedAt: new Date().toISOString() });
    const client = new ConfigClient({
      fetcher: async () => {
        throw new Error('ağ yok');
      },
      cache,
    });
    const resolved = await client.resolve();
    expect(resolved.playBlocked).toBe(true);
  });
});

describe('çevrimdışı varsayılan (bundled)', () => {
  it('ağ ve önbellek yoksa gömülü config kullanılır ve oyun engellenmez', async () => {
    const client = new ConfigClient({
      fetcher: async () => {
        throw new Error('offline');
      },
      cache: new MemoryCacheStore(),
      defaults: { ...LAUNCHER_DEFAULT_CONFIG },
    });
    const resolved = await client.resolve();
    expect(resolved.state).toBe('bundled');
    expect(resolved.playBlocked).toBe(false);
    expect(resolved.config?.versions.length).toBeGreaterThan(0);
    expect(resolved.message).toContain('varsayılan');
  });
});
