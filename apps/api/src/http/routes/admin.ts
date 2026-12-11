import {
  AnnouncementInputSchema,
  CUSTOMER_EDITABLE_SETTINGS,
  CustomerDbConfigSchema,
  ResourcePackInputSchema,
  VersionsInputSchema,
  type PanelScope,
} from '@lastmc/contracts';
import { AppError, nowIso } from '@lastmc/shared';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { clientIp, ok, readSession, requireScope } from '../helpers';
import type { AppContext } from '../context';
import type { Session } from '../../services/auth';

/** İki panelden biriyle giriş yapılmış olmalı; hangisi olduğu döner. */
function requireAnyPanel(ctx: AppContext, req: Parameters<typeof readSession>[1]): Session {
  const owner = readSession(ctx, req, 'owner');
  const session = owner ?? readSession(ctx, req, 'customer');
  if (!session) throw new AppError('unauthorized', 'Oturum bulunamadı veya süresi doldu');

  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const header = req.headers['x-csrf-token'];
    const provided = Array.isArray(header) ? header[0] : header;
    if (!provided || provided !== session.csrf) {
      throw new AppError('forbidden', 'CSRF doğrulaması başarısız');
    }
  }
  return session;
}

function requireOwner(ctx: AppContext, req: Parameters<typeof requireScope>[1]): Session {
  return requireScope(ctx, req, 'owner');
}

export async function adminRoutes(app: FastifyInstance, ctx: AppContext) {
  // ── Panel açılış verisi ───────────────────────────────────
  app.get('/api/v1/admin/overview', async (req, reply) => {
    const session = requireAnyPanel(ctx, req);
    const [settings, versions, announcements, resourcePack, customerDb] = await Promise.all([
      ctx.settings.getSettings(),
      ctx.settings.getVersions(),
      ctx.settings.getAnnouncements(true),
      ctx.settings.getResourcePack(),
      ctx.customerDb.getConfig(),
    ]);

    let schemaPending: string[] = [];
    let dbReachable = true;
    try {
      const plan = await ctx.store.planMigrations();
      schemaPending = plan.pending;
    } catch {
      dbReachable = false;
    }

    const releases = session.scope === 'owner' ? await ctx.releases.list() : [];
    const ranks = session.scope === 'owner' ? await ctx.settings.getRanks() : [];
    const storeItems = session.scope === 'owner' ? await ctx.settings.getStoreItems() : [];

    return ok(reply, {
      panel: session.scope,
      settings,
      versions,
      announcements,
      resourcePack,
      customerDb,
      releases,
      ranks,
      storeItems,
      capabilities: {
        editableSettings: session.scope === 'owner' ? Object.keys(settings) : [...CUSTOMER_EDITABLE_SETTINGS],
        canManageReleases: session.scope === 'owner',
        canChangeStatus: session.scope === 'owner',
        canManageCustomerDb: true,
      },
      environment: {
        version: ctx.version,
        storageDriver: ctx.store.driver,
        devStorage: ctx.store.driver === 'file',
        dbReachable,
        schemaPending,
        updateKeyConfigured: Boolean(ctx.env.updatePublicKey),
        publicOrigin: ctx.env.publicOrigin,
        serverTime: nowIso(),
      },
    });
  });

  // ── Rütbeler (owner) ──────────────────────────────────────
  app.put('/api/v1/admin/ranks', async (req, reply) => {
    const session = requireOwner(ctx, req);
    const ranks = await ctx.settings.saveRanks((req.body ?? {}) as Record<string, unknown>);
    await ctx.audit.record(session.scope, 'admin.ranks', { count: ranks.length }, clientIp(req));
    return ok(reply, { ranks });
  });

  // ── Mağaza ürünleri (owner) ───────────────────────────────
  app.put('/api/v1/admin/store', async (req, reply) => {
    const session = requireOwner(ctx, req);
    const storeItems = await ctx.settings.saveStoreItems((req.body ?? {}) as Record<string, unknown>);
    await ctx.audit.record(session.scope, 'admin.store', { count: storeItems.length }, clientIp(req));
    return ok(reply, { storeItems });
  });

  // ── Ayarlar ───────────────────────────────────────────────
  app.put('/api/v1/admin/settings', async (req, reply) => {
    const session = requireAnyPanel(ctx, req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = await ctx.settings.saveSettings(body, session.scope);
    await ctx.audit.record(session.scope, 'settings.update', { changed: result.changed }, clientIp(req));
    return ok(reply, result);
  });

  // ── Sürümler ──────────────────────────────────────────────
  app.put('/api/v1/admin/versions', async (req, reply) => {
    const session = requireAnyPanel(ctx, req);
    const parsed = VersionsInputSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError('validation_failed', 'Sürüm listesi geçersiz');
    const versions = await ctx.settings.saveVersions(parsed.data.versions);
    await ctx.audit.record(session.scope, 'versions.update', { count: versions.length }, clientIp(req));
    return ok(reply, { versions });
  });

  // ── Duyurular ─────────────────────────────────────────────
  app.post('/api/v1/admin/announcements', async (req, reply) => {
    const session = requireAnyPanel(ctx, req);
    const parsed = AnnouncementInputSchema.safeParse(req.body);
    if (!parsed.success) {
      const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      throw new AppError('validation_failed', detail);
    }
    const existingList = await ctx.settings.getAnnouncements(true);
    const id = parsed.data.id ?? randomUUID();
    const existing = existingList.find((a) => a.id === id);
    const saved = await ctx.settings.saveAnnouncement({ ...parsed.data, id }, existing);
    await ctx.audit.record(session.scope, existing ? 'announcement.update' : 'announcement.create', { id }, clientIp(req));
    return ok(reply, { announcement: saved });
  });

  app.delete('/api/v1/admin/announcements/:id', async (req, reply) => {
    const session = requireAnyPanel(ctx, req);
    const { id } = req.params as { id: string };
    const deleted = await ctx.settings.deleteAnnouncement(id);
    if (!deleted) throw new AppError('not_found', 'Duyuru bulunamadı');
    await ctx.audit.record(session.scope, 'announcement.delete', { id }, clientIp(req));
    return ok(reply, { deleted: true });
  });

  // ── Kaynak paketi ─────────────────────────────────────────
  app.put('/api/v1/admin/resource-pack', async (req, reply) => {
    const session = requireAnyPanel(ctx, req);
    const body = req.body as { pack?: unknown } | null;
    const packInput = body?.pack ?? null;
    if (packInput !== null) {
      const parsed = ResourcePackInputSchema.safeParse(packInput);
      if (!parsed.success) {
        const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
        throw new AppError('validation_failed', detail);
      }
    }
    const saved = await ctx.settings.saveResourcePack(packInput);
    await ctx.audit.record(session.scope, 'resourcepack.update', { active: saved?.active ?? false }, clientIp(req));
    return ok(reply, { resourcePack: saved });
  });

  // ── Müşteri MySQL (opsiyonel ek katman) ───────────────────
  app.put('/api/v1/admin/customer-db', async (req, reply) => {
    const session = requireAnyPanel(ctx, req);
    const parsed = CustomerDbConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      throw new AppError('validation_failed', detail);
    }
    await ctx.customerDb.saveConfig(parsed.data);
    await ctx.audit.record(session.scope, 'customerdb.save', { enabled: parsed.data.enabled }, clientIp(req));
    const stored = await ctx.customerDb.getConfig();
    return ok(reply, { customerDb: stored });
  });

  app.post('/api/v1/admin/customer-db/test', async (req, reply) => {
    requireAnyPanel(ctx, req);
    const body = (req.body ?? {}) as { config?: unknown };
    const parsed = body.config ? CustomerDbConfigSchema.partial().safeParse(body.config) : null;
    const result = await ctx.customerDb.testConnection(parsed?.success ? (parsed.data as never) : undefined);
    return ok(reply, result);
  });

  // ── Release yönetimi (yalnızca owner) ─────────────────────
  app.get('/api/v1/admin/releases', async (req, reply) => {
    requireOwner(ctx, req);
    return ok(reply, { releases: await ctx.releases.list() });
  });

  app.post('/api/v1/admin/releases', async (req, reply) => {
    const session = requireOwner(ctx, req);
    const record = await ctx.releases.createDraft(req.body);
    await ctx.audit.record(session.scope, 'release.create_draft', { version: record.version }, clientIp(req));
    return ok(reply, { release: record });
  });

  app.post('/api/v1/admin/releases/:version/publish', async (req, reply) => {
    const session = requireOwner(ctx, req);
    const { version } = req.params as { version: string };
    const record = await ctx.releases.publish(version);
    await ctx.audit.record(session.scope, 'release.publish', { version }, clientIp(req));
    return ok(reply, { release: record });
  });

  app.post('/api/v1/admin/releases/:version/revoke', async (req, reply) => {
    const session = requireOwner(ctx, req);
    const { version } = req.params as { version: string };
    const record = await ctx.releases.revoke(version);
    await ctx.audit.record(session.scope, 'release.revoke', { version }, clientIp(req));
    return ok(reply, { release: record });
  });

  // ── Doğrulama yardımcıları ────────────────────────────────
  app.post('/api/v1/admin/validate/nickname', async (req, reply) => {
    requireAnyPanel(ctx, req);
    const schema = z.object({ nickname: z.string().min(1).max(32) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError('validation_failed', 'Nickname gerekli');
    const valid = /^[A-Za-z0-9_]{3,16}$/.test(parsed.data.nickname);
    return ok(reply, { valid });
  });
}

export type { PanelScope };
