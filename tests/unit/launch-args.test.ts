import { describe, expect, it } from 'vitest';
import { buildLaunchCommand } from '@lastmc/mc-engine';
import type { VersionJson } from '@lastmc/mc-engine';

const version = {
  id: '1.21.11',
  type: 'release',
  mainClass: 'net.minecraft.client.main.Main',
  assetIndex: { id: '21', sha1: 'x', size: 1, totalSize: 1, url: 'https://example.invalid/21.json' },
  assets: '21',
  downloads: { client: { sha1: 'x', size: 1, url: 'https://example.invalid/client.jar' } },
  libraries: [],
  javaVersion: { majorVersion: 21 },
  arguments: { game: [], jvm: [] },
} as unknown as VersionJson;

const base = {
  javaPath: 'C:/jre/bin/java.exe',
  version,
  rootDir: 'C:/game',
  nickname: 'Steve',
  maxMemoryMb: 4096,
  server: { host: 'oyna.lastmc.com.tr', port: 25565 },
};

describe('launch komutu', () => {
  it('GB cinsinden RAM değerini MB olarak kabul eder (4096)', () => {
    const { args } = buildLaunchCommand(base);
    expect(args).toContain('-Xmx4096m');
  });

  it('sunucuya otomatik bağlanma argümanlarını ekler', () => {
    const { args } = buildLaunchCommand(base);
    expect(args).toContain('--server');
    expect(args).toContain('oyna.lastmc.com.tr');
    expect(args).toContain('--port');
    expect(args).toContain('25565');
  });
});
