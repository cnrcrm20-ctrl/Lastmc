import { pingServer, type ServerStatus } from '@lastmc/mc-engine';
import { AppError } from '@lastmc/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok } from '../helpers';
import type { AppContext } from '../context';

const NicknameSchema = z.string().min(3).max(16).regex(/^[A-Za-z0-9_]{3,16}$/);
const AuthorizeSchema = z.object({
  nickname: NicknameSchema,
  version: z.string().min(1).max(40),
  launcherVersion: z.string().min(1).max(40),
});

const SERVER_STATUS_TTL_MS = 20_000;
let statusCache: { at: number; host: string; port: number; data: ServerStatus } | null = null;

export async function publicRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/v1/health', async (_req, reply) =>
    ok(reply, {
      ok: true,
      version: ctx.version,
      storage: ctx.store.driver,
      uptimeSeconds: Math.round((Date.now() - ctx.startedAt) / 1000),
    }),
  );

  app.get('/api/v1/config', async (_req, reply) => {
    const config = await ctx.settings.buildLaunchConfig();
    reply.header('cache-control', 'no-store');
    reply.header('etag', `W/"cfg-${config.revision}"`);
    return ok(reply, config);
  });

  app.get('/api/v1/update/manifest', async (_req, reply) => {
    const manifest = await ctx.releases.currentManifest();
    if (!manifest) throw new AppError('not_found', 'Yayınlanmış güncelleme yok');
    reply.header('cache-control', 'no-store');
    return ok(reply, manifest);
  });

  /**
   * Launcher, Minecraft'ı başlatmadan hemen önce buradan izin ister.
   * Kill switch + nickname doğrulaması + minimum sürüm kontrolü tek noktada.
   */
  /**
   * Canlı sunucu durumu (gerçek Minecraft SLP sorgusu).
   * Launcher kendi makinesinden de sorgular; bu uç önizleme/panel için.
   */
  app.get('/api/v1/server/status', async (req, reply) => {
    const settings = await ctx.settings.getSettings();
    const { host, port } = settings.server;
    const fresh = req.query && (req.query as { fresh?: string }).fresh === '1';

    if (
      !fresh &&
      statusCache &&
      statusCache.host === host &&
      statusCache.port === port &&
      Date.now() - statusCache.at < SERVER_STATUS_TTL_MS
    ) {
      return ok(reply, { ...statusCache.data, cached: true });
    }

    const data = await pingServer(host, port, { timeoutMs: 4500 });
    statusCache = { at: Date.now(), host, port, data };
    reply.header('cache-control', 'no-store');
    return ok(reply, { ...data, cached: false });
  });

  app.post('/api/v1/launch/authorize', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const parsed = AuthorizeSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('validation_failed', 'Nickname 3-16 karakter olmalı (harf, rakam, alt çizgi)', {
        userMessage: 'Geçersiz nickname',
      });
    }
    const { nickname, launcherVersion } = parsed.data;
    const settings = await ctx.settings.getSettings();

    if (settings.status === 'disabled') {
      return ok(reply, {
        allowed: false,
        reason: 'disabled',
        message: settings.notice?.message || 'Launcher yönetici tarafından devre dışı bırakıldı.',
      });
    }

    const manifest = await ctx.releases.currentManifest();
    if (manifest && manifest.minimum_supported_version) {
      const cmp = (a: string, b: string) => {
        const pa = a.split('.').map((n) => Number(n) || 0);
        const pb = b.split('.').map((n) => Number(n) || 0);
        for (let i = 0; i < 3; i++) {
          const d = (pa[i] ?? 0) - (pb[i] ?? 0);
          if (d !== 0) return d;
        }
        return 0;
      };
      if (cmp(launcherVersion, manifest.minimum_supported_version) < 0) {
        return ok(reply, {
          allowed: false,
          reason: 'update_required',
          message: 'Bu launcher sürümü artık desteklenmiyor. Lütfen güncelleyin.',
        });
      }
    }

    const dbConfig = await ctx.customerDb.getConfig();
    let nicknameVerified = false;
    if (dbConfig.enabled && dbConfig.verifyNickname) {
      const result = await ctx.customerDb.nicknameExists(nickname);
      if (result.checked) {
        if (result.error) {
          if (dbConfig.onUnavailable === 'block') {
            return ok(reply, {
              allowed: false,
              reason: 'customer_db_unavailable',
              message: 'Oyuncu doğrulama servisi şu anda yanıt vermiyor. Lütfen tekrar deneyin.',
            });
          }
        } else {
          nicknameVerified = true;
          if (!result.exists) {
            return ok(reply, {
              allowed: false,
              reason: 'nickname_rejected',
              message: 'Bu nickname kayıtlı değil.',
            });
          }
        }
      }
    }

    return ok(reply, {
      allowed: true,
      reason: settings.maintenance ? 'maintenance' : 'ok',
      message: settings.maintenance
        ? settings.notice?.message || 'Sunucu bakımda; oyun içi bağlantı sorunlu olabilir.'
        : 'Hazır',
      nicknameVerified,
      server: settings.server,
    });
  });
}
