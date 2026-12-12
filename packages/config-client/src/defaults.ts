/**
 * Launcher'ın çevrimdışı varsayılan yapılandırması.
 *
 * API'ye hiç ulaşılamadığında (ilk kurulum, backend bakımda, internet yok)
 * uygulamanın "boş / devre dışı" görünmemesi için kullanılır. Kill switch
 * DEĞİLDİR: `status: 'active'` ve `playBlocked` false kalır.
 */
import type { LaunchConfig } from '@lastmc/contracts';

export const LAUNCHER_DEFAULT_CONFIG: LaunchConfig = {
  schemaVersion: 1,
  revision: 0,
  status: 'active',
  maintenance: false,
  notice: null,
  server: { host: 'oyna.lastm.com.tr', port: 25565 },
  versions: [
    { id: '1.21.11', label: '1.21.11', active: true, recommended: true },
    { id: '1.21.4', label: '1.21.4', active: true, recommended: false },
    { id: '1.20.4', label: '1.20.4', active: true, recommended: false },
    { id: '1.18.2', label: '1.18.2', active: true, recommended: false },
    { id: '1.16.5', label: '1.16.5', active: true, recommended: false },
  ],
  defaultVersion: '1.21.11',
  memory: { options: [2, 3, 4, 5, 6, 7, 8], default: 4 },
  links: { discord: 'https://discord.gg/vAnTS8nqD', website: null },
  announcements: [
    {
      id: 'welcome',
      title: 'Sunucuya hoş geldin',
      description: 'Nickname yazıp OYNA demen yeterli. Sürüm ve RAM seçimi bu ekrandan yapılır.',
      imageUrl: null,
      published: true,
      startsAt: null,
      endsAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  resourcePack: null,
  branding: { logoUrl: null, heroUrl: null, serverName: null },
  update: { manifestUrl: 'https://github.com/cnrcrm20-ctrl/Lastmc/releases/download/windows-latest/update.json' },
  cache: { ttlHours: 24 },
  updatedAt: '2026-01-01T00:00:00.000Z',
};
