/**
 * Ortam değişkenleri — tüm gizli bilgiler yalnızca sunucu tarafında.
 * Hiçbir değer frontend'e olduğu gibi dönmez.
 */
import { resolve } from 'node:path';

export type StorageDriver = 'supabase' | 'mysql' | 'file';

export interface ApiEnv {
  nodeEnv: 'production' | 'development' | 'test';
  port: number;
  publicOrigin: string;
  trustProxy: boolean;

  storageDriver: StorageDriver;
  /** Bizim işletme verimiz (Supabase). Müşteri MySQL'i ayrıdır. */
  supabase: {
    url: string;
    serviceKey: string;
    tablePrefix: string;
  };
  mysql: {
    host: string;
    port: number;
    user: string;
    password: string;
    database: string;
    tablePrefix: string;
    connectionLimit: number;
    connectTimeoutMs: number;
  };

  ownerPassword: string;
  customerPassword: string;
  ownerIpAllowlist: string[];
  sessionTtlHours: number;
  cookieSecure: boolean;
  /** Müşteri MySQL parolası gibi alanları şifrelemek için sunucu sırrı. */
  secretKey: string;

  uploadDir: string;
  maxUploadMb: number;
  publicMediaBase: string;

  updatePublicKey: string;
  releaseUploadToken: string;

  panelOwnerDir: string;
  panelOwnerIndex: string;
  panelCustomerDir: string;
  panelCustomerIndex: string;
  launcherPreviewDir: string;
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function int(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): ApiEnv {
  const driver = (source.STORAGE_DRIVER ?? 'mysql').toLowerCase();
  if (driver !== 'supabase' && driver !== 'mysql' && driver !== 'file') {
    throw new Error(`STORAGE_DRIVER geçersiz: ${driver} (supabase|mysql|file)`);
  }

  return {
    nodeEnv: (source.NODE_ENV as ApiEnv['nodeEnv']) ?? 'development',
    port: int(source.PORT, 8080),
    publicOrigin: source.PUBLIC_ORIGIN ?? `http://localhost:${int(source.PORT, 8080)}`,
    trustProxy: bool(source.TRUST_PROXY, true),

    storageDriver: driver as StorageDriver,
    supabase: {
      url: source.SUPABASE_URL ?? '',
      serviceKey: source.SUPABASE_SERVICE_KEY ?? '',
      tablePrefix: (source.SUPABASE_TABLE_PREFIX ?? 'lastmc_').replace(/[^A-Za-z0-9_]/g, ''),
    },
    mysql: {
      host: source.MYSQL_HOST ?? '127.0.0.1',
      port: int(source.MYSQL_PORT, 3306),
      user: source.MYSQL_USER ?? 'lastmc',
      password: source.MYSQL_PASSWORD ?? '',
      database: source.MYSQL_DATABASE ?? 'lastmc',
      tablePrefix: (source.MYSQL_TABLE_PREFIX ?? 'lastmc_').replace(/[^A-Za-z0-9_]/g, ''),
      connectionLimit: int(source.MYSQL_CONNECTION_LIMIT, 10),
      connectTimeoutMs: int(source.MYSQL_CONNECT_TIMEOUT_MS, 10_000),
    },

    ownerPassword: source.OWNER_PASSWORD ?? '',
    customerPassword: source.CUSTOMER_PASSWORD ?? '',
    ownerIpAllowlist: (source.OWNER_IP_ALLOWLIST ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    sessionTtlHours: int(source.SESSION_TTL_HOURS, 12),
    cookieSecure: bool(source.COOKIE_SECURE, true),
    secretKey:
      source.LASTMC_SECRET_KEY ??
      `lastmc::${source.OWNER_PASSWORD ?? 'dev'}::${source.MYSQL_PASSWORD ?? ''}::static-salt`,

    uploadDir: resolve(source.UPLOAD_DIR ?? './storage'),
    maxUploadMb: int(source.MAX_UPLOAD_MB, 200),
    publicMediaBase: source.PUBLIC_MEDIA_BASE ?? '/media',

    updatePublicKey: source.UPDATE_PUBLIC_KEY ?? '',
    releaseUploadToken: source.RELEASE_UPLOAD_TOKEN ?? '',

    panelOwnerDir: resolve(source.PANEL_OWNER_DIR ?? 'apps/panels/dist/owner'),
    panelOwnerIndex: source.PANEL_OWNER_INDEX ?? 'owner.html',
    panelCustomerDir: resolve(source.PANEL_CUSTOMER_DIR ?? 'apps/panels/dist/customer'),
    panelCustomerIndex: source.PANEL_CUSTOMER_INDEX ?? 'customer.html',
    launcherPreviewDir: resolve(source.LAUNCHER_PREVIEW_DIR ?? 'apps/launcher/dist/renderer'),
  };
}
