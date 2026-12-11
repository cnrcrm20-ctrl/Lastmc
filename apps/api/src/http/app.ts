import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { AppError, toAppError } from '@lastmc/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import type { AppContext } from './context';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';
import { publicRoutes } from './routes/public';
import { setupRoutes } from './routes/setup';
import { uploadRoutes } from './routes/uploads';

const LANDING = `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LastMC</title>
<style>
  :root{color-scheme:dark}
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0e;color:#e9e9ef;
       font-family:"Segoe UI",system-ui,-apple-system,sans-serif}
  main{width:min(560px,92vw);padding:28px}
  h1{margin:0 0 6px;font-size:26px;letter-spacing:.08em}
  h1 span{color:#ff6b1a}
  p{color:#9a9aa8;font-size:14px;line-height:1.6;margin:0 0 22px}
  a{display:flex;justify-content:space-between;align-items:center;gap:12px;text-decoration:none;
    color:#e9e9ef;background:#141419;border:1px solid #23232c;border-radius:14px;padding:16px 18px;margin-bottom:12px;
    transition:border-color .18s,transform .18s}
  a:hover{border-color:#ff6b1a;transform:translateY(-1px)}
  small{color:#7d7d8c}
  .tag{font-size:11px;letter-spacing:.14em;color:#ff8a3d;border:1px solid #3a2116;background:#20130d;padding:4px 8px;border-radius:999px}
</style></head>
<body><main>
  <h1>LAST<span>MC</span></h1>
  <p>LastMC yönetim altyapısı. Paneller ayrı oturumlar kullanır; biri diğerinin yetkilerine erişemez.</p>
  <a href="/panel/"><strong>Yönetim paneli</strong><small>owner</small></a>
  <a href="/customer/"><strong>Sunucu paneli</strong><small>customer</small></a>
  <a href="/preview/"><strong>Launcher önizleme</strong><span class="tag">ÖNİZLEME</span></a>
</main></body></html>`;

export async function createApp(ctx: AppContext): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    trustProxy: ctx.env.trustProxy,
    bodyLimit: 2 * 1024 * 1024,
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        // Üretimde yalnızca kendi origin; geliştirme/önizlemede iframe'e izin verilir.
        frameAncestors: ctx.env.nodeEnv === 'production' ? ["'self'"] : ['*'],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    xFrameOptions: ctx.env.nodeEnv === 'production' ? { action: 'sameorigin' } : false,
    crossOriginResourcePolicy: { policy: 'same-site' },
  });
  await app.register(cookie);
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute', allowList: [] });
  await app.register(multipart, {
    limits: { fileSize: ctx.env.maxUploadMb * 1024 * 1024, files: 1, fields: 10 },
  });

  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    if (req.url.startsWith('/api/')) reply.header('cache-control', 'no-store');
  });

  app.setErrorHandler((error, req, reply) => {
    const appError = toAppError(error);
    const status = appError.status >= 400 ? appError.status : 500;
    if (status >= 500) {
      ctx.log.error('İstek hatası', { url: req.url, method: req.method, error: (error as Error).message });
    } else {
      ctx.log.warn('İstek reddedildi', { url: req.url, method: req.method, code: appError.code });
    }
    reply.code(status).send({
      ok: false,
      error: {
        code: appError.code,
        message: appError.userMessage ?? appError.message,
        details: appError.details,
      },
    });
  });

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) {
      const err = new AppError('not_found', 'Uç nokta bulunamadı');
      return reply.code(404).send({ ok: false, error: { code: err.code, message: err.message } });
    }
    return reply.code(404).type('text/plain; charset=utf-8').send('Bulunamadı');
  });

  await app.register(async (instance) => {
    await authRoutes(instance, ctx);
    await publicRoutes(instance, ctx);
    await adminRoutes(instance, ctx);
    await setupRoutes(instance, ctx);
    await uploadRoutes(instance, ctx);
  });

  app.get('/', async (_req, reply) => reply.type('text/html; charset=utf-8').send(LANDING));

  // Panel statik dosyaları (iki ayrı panel, iki ayrı dizin)
  await app.register(fastifyStatic, {
    root: ctx.env.panelOwnerDir,
    prefix: '/panel/',
    index: [ctx.env.panelOwnerIndex],
    decorateReply: false,
    wildcard: true,
  });
  await app.register(fastifyStatic, {
    root: ctx.env.panelCustomerDir,
    prefix: '/customer/',
    index: [ctx.env.panelCustomerIndex],
    decorateReply: false,
    wildcard: true,
  });
  await app.register(fastifyStatic, {
    root: ctx.env.launcherPreviewDir,
    prefix: '/preview/',
    index: ['index.html'],
    decorateReply: false,
    wildcard: true,
  });
  await app.register(fastifyStatic, {
    root: ctx.env.uploadDir,
    prefix: '/media/',
    decorateReply: false,
    wildcard: true,
    setHeaders: (reply) => {
      reply.header('cache-control', 'public, max-age=300');
    },
  });

  return app;
}
