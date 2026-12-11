import { AppError } from '@lastmc/shared';
import { safeFileName, sha256File } from '@lastmc/shared/node';
import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { AppContext } from '../context';
import { clientIp, ok, readSession } from '../helpers';

const IMAGE_TYPES: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

/** Magic byte kontrolü — uzantı/MIME sahtekarlığını engeller. */
function looksLikeImage(buffer: Buffer): boolean {
  if (buffer.length < 12) return false;
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return true;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true;
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }
  return false;
}

/** Akış üzerinden SHA256 hesaplayan transform. */
function hashingTransform(): { stream: Transform; digest: () => string } {
  const hash = createHash('sha256');
  const stream = new Transform({
    transform(chunk, _enc, cb) {
      hash.update(chunk as Buffer);
      cb(null, chunk);
    },
  });
  return { stream, digest: () => hash.digest('hex') };
}

function panelSession(req: Parameters<typeof readSession>[1], ctx: AppContext, ownerOnly = false) {
  const owner = readSession(ctx, req, 'owner');
  if (owner) return owner;
  if (ownerOnly) throw new AppError('forbidden', 'Bu işlem için owner oturumu gerekir');
  const customer = readSession(ctx, req, 'customer');
  if (!customer) throw new AppError('unauthorized', 'Oturum bulunamadı');
  return customer;
}

function assertCsrf(req: Parameters<typeof readSession>[1], session: { csrf: string }) {
  const header = req.headers['x-csrf-token'];
  const provided = Array.isArray(header) ? header[0] : header;
  if (!provided || provided !== session.csrf) throw new AppError('forbidden', 'CSRF doğrulaması başarısız');
}

export async function uploadRoutes(app: FastifyInstance, ctx: AppContext) {
  const mediaDir = join(ctx.env.uploadDir, 'media');
  const releaseDir = join(ctx.env.uploadDir, 'releases');
  await mkdir(mediaDir, { recursive: true });
  await mkdir(releaseDir, { recursive: true });

  app.post('/api/v1/admin/uploads', async (req, reply) => {
    const session = panelSession(req, ctx);
    assertCsrf(req, session);

    const file = await req.file();
    if (!file) throw new AppError('bad_request', 'Dosya bulunamadı');
    const ext = IMAGE_TYPES[file.mimetype];
    if (!ext) throw new AppError('bad_request', 'Yalnızca PNG, JPEG veya WEBP yükleyebilirsiniz');

    const baseName = safeFileName(file.filename.replace(/\.[^.]+$/, '')) || 'gorsel';
    const tmpPath = join(mediaDir, `.tmp-${Date.now()}-${baseName}`);
    const checksum = hashingTransform();

    await pipeline(file.file, checksum.stream, createWriteStream(tmpPath));
    if (file.file.truncated) {
      await rm(tmpPath, { force: true });
      throw new AppError('bad_request', `Dosya ${ctx.env.maxUploadMb} MB sınırını aştı`);
    }

    const handle = await import('node:fs/promises').then((fs) => fs.open(tmpPath, 'r'));
    const head = Buffer.alloc(16);
    await handle.read(head, 0, 16, 0);
    await handle.close();
    if (!looksLikeImage(head)) {
      await rm(tmpPath, { force: true });
      throw new AppError('bad_request', 'Dosya geçerli bir görsel değil');
    }

    const digest = checksum.digest();
    const finalName = `${digest.slice(0, 12)}-${baseName}${ext}`;
    const finalPath = join(mediaDir, finalName);
    await rm(finalPath, { force: true });
    await pipeline(createReadStream(tmpPath), createWriteStream(finalPath));
    await rm(tmpPath, { force: true });

    const size = (await stat(finalPath)).size;
    await ctx.audit.record(session.scope, 'media.upload', { file: finalName, size }, clientIp(req));
    ctx.log.info('Görsel yüklendi', { file: finalName, size });

    return ok(reply, {
      url: `${ctx.env.publicMediaBase.replace(/\/$/, '')}/${finalName}`,
      fileName: finalName,
      size,
      sha256: digest,
      width: null,
      height: null,
    });
  });

  app.post('/api/v1/admin/releases/upload', async (req, reply) => {
    const session = panelSession(req, ctx, true);
    assertCsrf(req, session);

    const file = await req.file();
    if (!file) throw new AppError('bad_request', 'Dosya bulunamadı');
    if (!/\.(exe|msi|zip)$/i.test(file.filename)) {
      throw new AppError('bad_request', 'Yalnızca .exe, .msi veya .zip kabul edilir');
    }

    const fileName = safeFileName(file.filename);
    const finalPath = join(releaseDir, fileName);
    const checksum = hashingTransform();

    await pipeline(file.file, checksum.stream, createWriteStream(finalPath));
    if (file.file.truncated) {
      await rm(finalPath, { force: true });
      throw new AppError('bad_request', `Dosya ${ctx.env.maxUploadMb} MB sınırını aştı`);
    }

    const computed = checksum.digest();
    const verified = await sha256File(finalPath);
    if (computed !== verified) {
      await rm(finalPath, { force: true });
      throw new AppError('storage_error', 'Dosya yazımı doğrulanamadı');
    }

    const size = (await stat(finalPath)).size;
    await ctx.audit.record(session.scope, 'release.upload', { fileName, computed, size }, clientIp(req));

    return ok(reply, {
      fileName,
      sha256: computed,
      size,
      url: `${ctx.env.publicMediaBase.replace(/\/$/, '')}/releases/${fileName}`,
    });
  });
}
