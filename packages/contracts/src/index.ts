/**
 * @lastmc/contracts — API sözleşmeleri.
 * Panel, backend ve farklı bir masaüstü istemcisi (Kotlin/C#/Rust) aynı şemaları kullanır.
 * Bu dosya tek doğruluk kaynağıdır: hem istek doğrulaması hem tip üretimi buradan gelir.
 */
import { z } from 'zod';

export const PANEL_SCOPES = ['owner', 'customer'] as const;
export const PanelScopeSchema = z.enum(PANEL_SCOPES);
export type PanelScope = z.infer<typeof PanelScopeSchema>;

export const LauncherStatusSchema = z.enum(['active', 'warning', 'disabled']);
export type LauncherStatus = z.infer<typeof LauncherStatusSchema>;

export const NoticeSchema = z.object({
  title: z.string().max(120),
  message: z.string().max(2000),
  severity: z.enum(['info', 'warning', 'critical']),
});
export type Notice = z.infer<typeof NoticeSchema>;

export const ServerSchema = z.object({
  host: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[a-zA-Z0-9.-]+$/, 'Sunucu adresi yalnızca harf, rakam, nokta ve tire içerebilir'),
  port: z.number().int().min(1).max(65535),
});

export const VersionEntrySchema = z.object({
  id: z
    .string()
    .min(2)
    .max(40)
    .regex(/^[0-9][0-9a-zA-Z._-]*$/, 'Sürüm kimliği sayı ile başlamalı (örn. 1.21.11)'),
  label: z.string().min(1).max(60),
  active: z.boolean(),
  recommended: z.boolean(),
});
export type VersionEntry = z.infer<typeof VersionEntrySchema>;

export const AnnouncementSchema = z.object({
  id: z.string().min(1).max(40),
  title: z.string().min(1).max(120),
  description: z.string().max(4000),
  imageUrl: z.string().max(1000).nullable(),
  published: z.boolean(),
  startsAt: z.string().max(40).nullable(),
  endsAt: z.string().max(40).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Announcement = z.infer<typeof AnnouncementSchema>;

export const SHA256_REGEX = /^[a-f0-9]{64}$/i;

export const ResourcePackSchema = z.object({
  url: z.string().min(8).max(1000),
  fileName: z.string().min(1).max(120),
  sha256: z.string().regex(SHA256_REGEX, 'SHA256 64 karakter hex olmalı'),
  version: z.string().min(1).max(40),
  active: z.boolean(),
  description: z.string().max(2000),
  updatedAt: z.string(),
});
export type ResourcePack = z.infer<typeof ResourcePackSchema>;

export const BrandingSchema = z.object({
  logoUrl: z.string().max(1000).nullable(),
  heroUrl: z.string().max(1000).nullable(),
  /** Launcher başlığında görünen sunucu adı (panelden düzenlenir). */
  serverName: z.string().max(40).nullable().optional(),
});
export type Branding = z.infer<typeof BrandingSchema>;

export const MemorySchema = z.object({
  options: z.array(z.number().int().min(1).max(64)).min(1).max(16),
  default: z.number().int().min(1).max(64),
});
export type Memory = z.infer<typeof MemorySchema>;

/** Panelden düzenlenebilen ayarlar (owner hepsini, customer alt kümesini değiştirir). */
export const SettingsSchema = z.object({
  status: LauncherStatusSchema,
  maintenance: z.boolean(),
  notice: NoticeSchema.nullable(),
  server: ServerSchema,
  memory: MemorySchema,
  links: z.object({
    discord: z.string().max(1000).nullable(),
    website: z.string().max(1000).nullable(),
  }),
  branding: BrandingSchema,
  defaultVersion: z.string().max(40).nullable(),
  cache: z.object({ ttlHours: z.number().int().min(1).max(168) }),
  update: z.object({ manifestUrl: z.string().max(1000).nullable() }),
});
export type Settings = z.infer<typeof SettingsSchema>;

/** Customer panelinin değiştirebildiği alanlar. */
export const CUSTOMER_EDITABLE_SETTINGS = [
  'server',
  'memory',
  'links',
  'branding',
  'defaultVersion',
] as const;

export const DEFAULT_SETTINGS: Settings = {
  status: 'active',
  maintenance: false,
  notice: null,
  server: { host: 'oyna.lastmc.com.tr', port: 25565 },
  memory: { options: [2, 3, 4, 5, 6, 7, 8], default: 4 },
  links: { discord: 'https://discord.gg/vAnTS8nqD', website: null },
  branding: { logoUrl: null, heroUrl: null, serverName: null },
  defaultVersion: '1.21.11',
  cache: { ttlHours: 24 },
  update: { manifestUrl: null },
};

/** Launcher'a giden genel yapılandırma (MySQL yok, sır yok). */
export const LaunchConfigSchema = z.object({
  schemaVersion: z.literal(1),
  revision: z.number().int().nonnegative(),
  status: LauncherStatusSchema,
  maintenance: z.boolean(),
  notice: NoticeSchema.nullable(),
  server: ServerSchema,
  versions: z.array(VersionEntrySchema),
  defaultVersion: z.string().nullable(),
  memory: MemorySchema,
  links: z.object({ discord: z.string().nullable(), website: z.string().nullable() }),
  announcements: z.array(AnnouncementSchema),
  resourcePack: ResourcePackSchema.nullable(),
  branding: BrandingSchema,
  update: z.object({ manifestUrl: z.string().nullable() }),
  cache: z.object({ ttlHours: z.number().int().min(1).max(168) }),
  updatedAt: z.string(),
});
export type LaunchConfig = z.infer<typeof LaunchConfigSchema>;

/** Launcher güncelleme manifesti. */
export const UpdateManifestSchema = z.object({
  schemaVersion: z.literal(1),
  version: z.string().min(1).max(40),
  minimum_supported_version: z.string().min(1).max(40),
  mandatory: z.boolean(),
  release_notes: z.string().max(8000),
  published_at: z.string().max(40),
  windows: z.object({
    url: z.string().min(8).max(1000),
    sha256: z.string().regex(SHA256_REGEX),
    signature: z.string().min(16),
    signature_algorithm: z.literal('ed25519'),
    size: z.number().int().nonnegative(),
  }),
});
export type UpdateManifest = z.infer<typeof UpdateManifestSchema>;

export const ReleaseRecordSchema = UpdateManifestSchema.extend({
  status: z.enum(['draft', 'published', 'revoked']),
  created_at: z.string(),
  file_name: z.string().max(160),
});
export type ReleaseRecord = z.infer<typeof ReleaseRecordSchema>;

/** Güncelleme imzasının kapsadığı alanlar (sunucu ve launcher aynı sırayı kullanır). */
export function updateSignatureFields(m: {
  version: string;
  minimum_supported_version: string;
  mandatory: boolean;
  sha256: string;
  published_at: string;
}) {
  return {
    version: m.version,
    minimum_supported_version: m.minimum_supported_version,
    mandatory: m.mandatory,
    sha256: m.sha256.toLowerCase(),
    published_at: m.published_at,
  };
}

// ── API zarfları ─────────────────────────────────────────────

export interface ApiOk<T> {
  ok: true;
  data: T;
}

export interface ApiErrBody {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export const LoginInputSchema = z.object({
  panel: PanelScopeSchema,
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

export const ChangePasswordInputSchema = z.object({
  panel: PanelScopeSchema,
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200),
});

export const AnnouncementInputSchema = AnnouncementSchema.omit({ createdAt: true, updatedAt: true }).extend({
  id: z.string().min(1).max(40).optional(),
});
export type AnnouncementInput = z.infer<typeof AnnouncementInputSchema>;

export const VersionsInputSchema = z.object({
  versions: z.array(VersionEntrySchema).min(1).max(30),
});

export const ResourcePackInputSchema = ResourcePackSchema;

export const UploadResultSchema = z.object({
  url: z.string(),
  fileName: z.string(),
  size: z.number().int(),
  sha256: z.string(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
});

export const AuditEntrySchema = z.object({
  at: z.string(),
  scope: PanelScopeSchema,
  action: z.string().max(80),
  detail: z.string().max(500),
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;

/** Müşterinin kendi MySQL'i (opsiyonel ek katman; asla kaynak-of-truth değil). */
export const CustomerDbConfigSchema = z.object({
  enabled: z.boolean(),
  host: z.string().max(255),
  port: z.number().int().min(1).max(65535),
  database: z.string().max(64),
  user: z.string().max(64),
  password: z.string().max(200).optional(),
  ssl: z.boolean(),
  verifyNickname: z.boolean(),
  table: z.string().max(64),
  nicknameColumn: z.string().max(64),
  onUnavailable: z.enum(['continue', 'block']),
});
export type CustomerDbConfig = z.infer<typeof CustomerDbConfigSchema>;

export const DEFAULT_CUSTOMER_DB: CustomerDbConfig = {
  enabled: false,
  host: '',
  port: 3306,
  database: '',
  user: '',
  password: '',
  ssl: false,
  verifyNickname: false,
  table: '',
  nicknameColumn: '',
  onUnavailable: 'continue',
};

export const CUSTOMER_DB_IDENTIFIER = /^[A-Za-z0-9_]{1,64}$/;
