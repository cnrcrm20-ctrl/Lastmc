import type { PanelScope } from '@lastmc/contracts';
import { AppError } from '@lastmc/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext } from './context';
import { CSRF_COOKIE, SESSION_COOKIE, type Session } from '../services/auth';

export function ok<T>(reply: FastifyReply, data: T, status = 200) {
  return reply.code(status).send({ ok: true, data });
}

export function fail(reply: FastifyReply, error: AppError) {
  return reply.code(error.status).send({
    ok: false,
    error: { code: error.code, message: error.userMessage ?? error.message, details: error.details },
  });
}

export function clientIp(req: FastifyRequest): string {
  return req.ip || 'bilinmiyor';
}

export function readSession(ctx: AppContext, req: FastifyRequest, scope: PanelScope): Session | null {
  const token = req.cookies?.[SESSION_COOKIE[scope]];
  const session = ctx.auth.getSession(token);
  if (!session || session.scope !== scope) return null;
  return session;
}

/** Oturum + (state-changing isteklerde) CSRF doğrulaması. */
export function requireScope(ctx: AppContext, req: FastifyRequest, scope: PanelScope): Session {
  if (scope === 'owner' && ctx.env.ownerIpAllowlist.length > 0) {
    const ip = clientIp(req);
    if (!ctx.env.ownerIpAllowlist.includes(ip)) {
      throw new AppError('forbidden', 'Owner paneline bu IP adresinden erişilemez');
    }
  }

  const session = readSession(ctx, req, scope);
  if (!session) {
    // Diğer panelin oturumu varsa "yetki yok", hiç oturum yoksa "giriş yapılmamış".
    const other = readSession(ctx, req, scope === 'owner' ? 'customer' : 'owner');
    throw other
      ? new AppError('forbidden', 'Bu işlem için yetkiniz yok')
      : new AppError('unauthorized', 'Oturum bulunamadı veya süresi doldu');
  }

  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const header = req.headers['x-csrf-token'];
    const provided = Array.isArray(header) ? header[0] : header;
    if (!provided || provided !== session.csrf) {
      throw new AppError('forbidden', 'CSRF doğrulaması başarısız');
    }
  }
  return session;
}

export function clearSessionCookies(reply: FastifyReply, scope: PanelScope) {
  reply.clearCookie(SESSION_COOKIE[scope], { path: '/' });
  reply.clearCookie(CSRF_COOKIE, { path: '/' });
}
