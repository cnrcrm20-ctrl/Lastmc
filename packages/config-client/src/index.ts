/**
 * Uzak yapılandırma istemcisi.
 *
 * Ağ hatası ile "launcher devre dışı" durumu ASLA karıştırılmaz:
 *  - fresh          : sunucudan taze config alındı
 *  - cache_valid    : ağ hatası, önbellek geçerli (TTL içinde)
 *  - cache_expired  : ağ hatası, önbellek TTL dışı (uyarı ile kullanılır)
 *  - config_invalid : sunucu geçersiz config döndürdü (çökme yok, önbellek varsa o kullanılır)
 *  - bundled        : ağ/önbellek yok, launcher'ın içindeki varsayılanlar kullanılıyor
 *  - unavailable    : ne ağ ne önbellek var (bundled yoksa)
 *  - disabled       : sunucu GERÇEKTEN disabled dedi (kill switch)
 *
 * Bu modül hiçbir Electron API'si kullanmaz; farklı bir teknolojiye taşınabilir.
 */
import { LaunchConfigSchema, type LaunchConfig } from '@lastmc/contracts';

export type ConfigState =
  | 'bundled'
  | 'fresh'
  | 'cache_valid'
  | 'cache_expired'
  | 'config_invalid'
  | 'unavailable'
  | 'disabled';

export interface ConfigCacheEntry {
  config: LaunchConfig;
  fetchedAt: string;
}

/** Önbellek deposu — launcher'da dosya, testte bellek. */
export interface ConfigCacheStore {
  read(): Promise<ConfigCacheEntry | null>;
  write(entry: ConfigCacheEntry): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryCacheStore implements ConfigCacheStore {
  private entry: ConfigCacheEntry | null = null;
  async read() {
    return this.entry;
  }
  async write(entry: ConfigCacheEntry) {
    this.entry = entry;
  }
  async clear() {
    this.entry = null;
  }
}

export interface ResolvedConfig {
  /** Yapılandırmanın elde edilme yolu. */
  state: ConfigState;
  /** Kullanılabilir config (yoksa null). */
  config: LaunchConfig | null;
  /** Önbellekteki yaş (saat), taze veride 0. */
  ageHours: number | null;
  /** Kullanıcıya gösterilecek kısa durum metni. */
  message: string;
  /** Kill switch nedeniyle oyun başlatma kapalı mı. */
  playBlocked: boolean;
}

export interface ConfigClientOptions {
  /** Config'i döndüren fonksiyon (HTTP katmanı dışarıdan enjekte edilir). */
  fetcher: () => Promise<unknown>;
  cache: ConfigCacheStore;
  /** Önbellek geçerlilik süresi (saat). Sunucu config'i bunu ezebilir. */
  defaultTtlHours?: number;
  /** Ağ ve önbellek yoksa kullanılacak gömülü yapılandırma (çevrimdışı mod). */
  defaults?: LaunchConfig;
  now?: () => Date;
}

export class ConfigClient {
  private readonly fetcher: () => Promise<unknown>;
  private readonly cache: ConfigCacheStore;
  private readonly defaultTtlHours: number;
  private readonly now: () => Date;
  private readonly options: ConfigClientOptions;

  constructor(options: ConfigClientOptions) {
    this.options = options;
    this.fetcher = options.fetcher;
    this.cache = options.cache;
    this.defaultTtlHours = options.defaultTtlHours ?? 24;
    this.now = options.now ?? (() => new Date());
  }

  private ageHoursOf(entry: ConfigCacheEntry): number {
    const fetched = new Date(entry.fetchedAt).getTime();
    if (!Number.isFinite(fetched)) return Number.POSITIVE_INFINITY;
    return Math.max(0, (this.now().getTime() - fetched) / 3_600_000);
  }

  private ttlOf(config: LaunchConfig | null): number {
    const ttl = config?.cache?.ttlHours;
    return typeof ttl === 'number' && ttl > 0 ? ttl : this.defaultTtlHours;
  }

  private static blocked(config: LaunchConfig | null): boolean {
    return config?.status === 'disabled';
  }

  private static messageFor(state: ConfigState, config: LaunchConfig | null, ageHours: number | null): string {
    switch (state) {
      case 'fresh':
        return 'Yapılandırma güncellendi.';
      case 'cache_valid':
        return `Sunucuya ulaşılamadı, son yapılandırma kullanılıyor (${Math.round(ageHours ?? 0)} saat önce alındı).`;
      case 'cache_expired':
        return 'Sunucuya ulaşılamadı ve yerel yapılandırma süresi doldu. Launcher yine de açılıyor; sorun sürerse yöneticiye bildirin.';
      case 'config_invalid':
        return 'Sunucudan geçersiz yapılandırma alındı; son geçerli yapılandırma kullanılıyor.';
      case 'bundled':
        return 'Çevrimdışı varsayılan yapılandırma kullanılıyor; sunucuya bağlanınca güncellenecek.';
      case 'unavailable':
        return 'Yapılandırma alınamadı ve yerel kopya yok. İnternet bağlantınızı kontrol edin.';
      case 'disabled':
        return config?.notice?.message || 'Launcher geçici olarak devre dışı bırakıldı.';
    }
  }

  /**
   * Config'i çözer. Asla throw etmez: bozuk config uygulamayı çökertmez.
   */
  async resolve(): Promise<ResolvedConfig> {
    const cached = await this.cache.read();

    let raw: unknown;
    try {
      raw = await this.fetcher();
    } catch {
      return this.fromCache(cached, 'network');
    }

    const parsed = LaunchConfigSchema.safeParse(raw);
    if (!parsed.success) {
      const fallback = await this.fromCache(cached, 'invalid');
      if (fallback.config) return fallback;
      return {
        state: 'config_invalid',
        config: null,
        ageHours: null,
        message: ConfigClient.messageFor('config_invalid', null, null),
        playBlocked: true,
      };
    }

    const config = parsed.data;
    const entry: ConfigCacheEntry = { config, fetchedAt: this.now().toISOString() };
    try {
      await this.cache.write(entry);
    } catch {
      /* önbellek yazılamasa bile taze config kullanılabilir */
    }

    const state: ConfigState = config.status === 'disabled' ? 'disabled' : 'fresh';
    return {
      state,
      config,
      ageHours: 0,
      message: ConfigClient.messageFor(state, config, 0),
      playBlocked: ConfigClient.blocked(config),
    };
  }

  private async fromCache(
    cached: ConfigCacheEntry | null,
    reason: 'network' | 'invalid',
  ): Promise<ResolvedConfig> {
    if (!cached) {
      // Gömülü varsayılan varsa uygulama "devre dışı" görünmez; çevrimdışı mod.
      if (this.options.defaults) {
        return {
          state: 'bundled',
          config: this.options.defaults,
          ageHours: null,
          message: ConfigClient.messageFor('bundled', this.options.defaults, null),
          playBlocked: ConfigClient.blocked(this.options.defaults),
        };
      }
      const state: ConfigState = reason === 'invalid' ? 'config_invalid' : 'unavailable';
      return {
        state,
        config: null,
        ageHours: null,
        message: ConfigClient.messageFor(state, null, null),
        playBlocked: true,
      };
    }

    const age = this.ageHoursOf(cached);
    const withinTtl = age <= this.ttlOf(cached.config);
    // Geçersiz config ile ağ hatası ayrı raporlanır; ikisinde de önbellek devreye girer.
    const state: ConfigState =
      reason === 'invalid' ? 'config_invalid' : withinTtl ? 'cache_valid' : 'cache_expired';
    return {
      state,
      config: cached.config,
      ageHours: age,
      message:
        reason === 'invalid'
          ? 'Sunucudan geçersiz yapılandırma alındı; son geçerli yapılandırma kullanılıyor.'
          : ConfigClient.messageFor(state, cached.config, age),
      playBlocked: ConfigClient.blocked(cached.config),
    };
  }
}

/** Launcher başlatma yetkisi (nickname doğrulama + kill switch) sonucu. */
export interface LaunchAuthorization {
  allowed: boolean;
  reason: 'ok' | 'disabled' | 'maintenance' | 'nickname_rejected' | 'network_error' | 'customer_db_unavailable' | 'update_required';
  message: string;
  /** Sunucu tarafı nickname doğrulaması yapıldı mı. */
  nicknameVerified?: boolean;
}

export { LastmcApiClient, ApiError, type ApiClientOptions } from './api';

export { LAUNCHER_DEFAULT_CONFIG } from './defaults';
