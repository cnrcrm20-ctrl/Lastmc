import { AppError } from '@lastmc/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { MySqlStore } from '../../store';
import type { AppContext } from '../context';
import { clientIp, ok, requireScope } from '../helpers';

const DbTestSchema = z.object({
  host: z.string().min(1).max(255),
  port: z.number().int().min(1).max(65535),
  user: z.string().min(1).max(64),
  password: z.string().max(200),
  database: z.string().min(1).max(64),
});

export async function setupRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/v1/setup/status', async (_req, reply) => {
    let applied: string[] = [];
    let pending: string[] = [];
    let reachable = true;
    let error: string | null = null;
    try {
      const plan = await ctx.store.planMigrations();
      applied = plan.applied;
      pending = plan.pending;
    } catch (err) {
      reachable = false;
      error = (err as Error).message;
    }

    return ok(reply, {
      storageDriver: ctx.store.driver,
      devStorage: ctx.store.driver === 'file',
      supabase: {
        url: ctx.env.supabase.url,
        prefix: ctx.env.supabase.tablePrefix,
        configured: Boolean(ctx.env.supabase.url && ctx.env.supabase.serviceKey),
      },
      mysql: {
        host: `${ctx.env.mysql.host}:${ctx.env.mysql.port}`,
        database: ctx.env.mysql.database,
        prefix: ctx.env.mysql.tablePrefix,
      },
      reachable,
      error,
      schema: { applied, pending },
      credentials: {
        ownerConfigured: ctx.auth.isConfigured('owner'),
        customerConfigured: ctx.auth.isConfigured('customer'),
      },
      updateKeyConfigured: Boolean(ctx.env.updatePublicKey),
    });
  });

  /** Gerçek bağlantı testi — parola yanıtta geri dönmez. */
  app.post('/api/v1/setup/db-test', async (req, reply) => {
    requireScope(ctx, req, 'owner');
    const parsed = DbTestSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError('validation_failed', 'Bağlantı bilgileri geçersiz');
    const result = await MySqlStore.testConnection({
      ...parsed.data,
      tablePrefix: ctx.env.mysql.tablePrefix,
      connectionLimit: ctx.env.mysql.connectionLimit,
      connectTimeoutMs: 8000,
    });
    await ctx.audit.record('owner', 'setup.db_test', { ok: result.ok }, clientIp(req));
    return ok(reply, result);
  });

  /** Şema doğrulama: önce dry-run, sonra onayla. */
  app.post('/api/v1/setup/migrate', async (req, reply) => {
    const session = requireScope(ctx, req, 'owner');
    const body = (req.body ?? {}) as { confirm?: boolean };
    const plan = await ctx.store.planMigrations();
    if (!body.confirm) {
      return ok(reply, { dryRun: true, pending: plan.pending, statements: plan.statements });
    }
    if (plan.pending.length === 0) return ok(reply, { dryRun: false, applied: [] });
    if (ctx.store.driver === 'file') {
      throw new AppError('conflict', 'Dosya deposunda SQL migration çalıştırılmaz (geliştirme önizlemesi)');
    }
    const result = await ctx.store.applyMigrations();
    await ctx.audit.record(session.scope, 'setup.migrate', { applied: result.applied }, clientIp(req));
    return ok(reply, { dryRun: false, applied: result.applied });
  });
}
