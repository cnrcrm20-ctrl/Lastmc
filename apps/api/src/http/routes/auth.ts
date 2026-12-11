import { ChangePasswordInputSchema, LoginInputSchema } from '@lastmc/contracts';
import { AppError } from '@lastmc/shared';
import type { FastifyInstance } from 'fastify';
import { CSRF_COOKIE, SESSION_COOKIE } from '../../services/auth';
import { clientIp, ok, requireScope } from '../helpers';
import type { AppContext } from '../context';

export async function authRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post('/api/v1/auth/login', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const parsed = LoginInputSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError('validation_failed', 'Giriş verisi geçersiz');
    const { panel, password } = parsed.data;

    if (!ctx.auth.isConfigured(panel)) {
      throw new AppError('conflict', 'Bu panel için şifre tanımlanmamış (sunucu .env)');
    }
    const session = await ctx.auth.login(panel, password);
    if (!session) {
      await ctx.audit.record(panel, 'auth.login_failed', {}, clientIp(req));
      throw new AppError('unauthorized', 'Şifre hatalı');
    }

    reply.setCookie(SESSION_COOKIE[panel], session.token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: ctx.env.cookieSecure,
      path: '/',
      maxAge: Math.floor((session.expiresAt - Date.now()) / 1000),
    });
    reply.setCookie(CSRF_COOKIE, session.csrf, {
      httpOnly: false,
      sameSite: 'strict',
      secure: ctx.env.cookieSecure,
      path: '/',
      maxAge: Math.floor((session.expiresAt - Date.now()) / 1000),
    });

    await ctx.audit.record(panel, 'auth.login', { ip: clientIp(req) }, clientIp(req));
    return ok(reply, { scope: panel, csrfToken: session.csrf, expiresAt: new Date(session.expiresAt).toISOString() });
  });

  app.post('/api/v1/auth/logout', async (req, reply) => {
    const panel = (req.body as { panel?: string } | null)?.panel === 'customer' ? 'customer' : 'owner';
    const token = req.cookies?.[SESSION_COOKIE[panel]];
    ctx.auth.logout(token);
    reply.clearCookie(SESSION_COOKIE[panel], { path: '/' });
    reply.clearCookie(CSRF_COOKIE, { path: '/' });
    return ok(reply, { loggedOut: true });
  });

  app.get('/api/v1/auth/me', async (req, reply) => {
    const query = req.query as { panel?: string } | undefined;
    const panel = query?.panel === 'customer' ? 'customer' : 'owner';
    const session = (() => {
      try {
        return requireScope(ctx, req, panel);
      } catch {
        return null;
      }
    })();

    return ok(reply, {
      scope: panel,
      authenticated: Boolean(session),
      configured: ctx.auth.isConfigured(panel),
      storageDriver: ctx.store.driver,
      version: ctx.version,
    });
  });

  app.post('/api/v1/auth/password', async (req, reply) => {
    const parsed = ChangePasswordInputSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError('validation_failed', 'Şifre verisi geçersiz');
    const { panel, currentPassword, newPassword } = parsed.data;
    const session = requireScope(ctx, req, panel);
    const changed = await ctx.auth.changePassword(panel, currentPassword, newPassword);
    if (!changed) throw new AppError('unauthorized', 'Mevcut şifre hatalı');
    await ctx.audit.record(panel, 'auth.password_changed', {}, clientIp(req));
    reply.clearCookie(SESSION_COOKIE[session.scope], { path: '/' });
    return ok(reply, { changed: true });
  });
}
