/**
 * LastMC backend giriş noktası.
 * Launcher bu sunucuyla HTTP üzerinden konuşur; MySQL'e asla doğrudan bağlanmaz.
 */
import { createLogger } from '@lastmc/shared';
import { loadEnv } from './env';
import { createApp } from './http/app';
import type { AppContext } from './http/context';
import { AuditService } from './services/audit';
import { AuthService } from './services/auth';
import { CustomerDbService } from './services/customer-db';
import { ReleaseService } from './services/releases';
import { SettingsService } from './services/settings';
import { createStore } from './store';

const APP_VERSION = '1.0.0';

async function main() {
  const env = loadEnv();
  const log = createLogger({
    level: env.nodeEnv === 'production' ? 'INFO' : 'DEBUG',
    scope: 'api',
  });

  const store = createStore(env);
  try {
    await store.init();
    log.info('Depo hazır', { driver: store.driver });
  } catch (err) {
    log.error('Depo başlatılamadı — panel kurulum ekranını gösterecek', { error: (err as Error).message });
  }

  const auth = new AuthService(env, store);
  try {
    await auth.init();
  } catch (err) {
    log.error('Kimlik bilgileri yüklenemedi', { error: (err as Error).message });
  }

  const ctx: AppContext = {
    env,
    log,
    store,
    auth,
    settings: new SettingsService(store, env, log.child('settings')),
    releases: new ReleaseService(store, env, log.child('releases')),
    audit: new AuditService(store, log.child('audit')),
    customerDb: new CustomerDbService(store, env, log.child('customerdb')),
    version: APP_VERSION,
    startedAt: Date.now(),
  };

  const app = await createApp(ctx);

  const shutdown = async (signal: string) => {
    log.info('Kapatma isteği alındı', { signal });
    try {
      await app.close();
      await store.close();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => log.error('Yakalanmamış promise hatası', { error: String(reason) }));

  await app.listen({ port: env.port, host: '0.0.0.0' });
  log.info('API dinliyor', {
    port: env.port,
    publicOrigin: env.publicOrigin,
    storage: store.driver,
    cookieSecure: env.cookieSecure,
  });
  if (store.driver === 'file') {
    log.warn('DİKKAT: dosya deposu etkin (yalnızca yerel önizleme). Üretimde STORAGE_DRIVER=mysql kullanın.');
  }
  if (!env.ownerPassword && !auth.isConfigured('owner')) {
    log.warn('OWNER_PASSWORD tanımlı değil — owner paneline giriş yapılamaz.');
  }
}

main().catch((err) => {
  console.error('Sunucu başlatılamadı:', err);
  process.exit(1);
});
