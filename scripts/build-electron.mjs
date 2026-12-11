/**
 * Electron main + preload paketleyici (esbuild).
 * Renderer Vite tarafından ayrıca build edilir.
 */
import { build } from 'esbuild';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const launcher = join(here, '..', 'apps', 'launcher');
const outdir = join(launcher, 'dist-electron');

rmSync(outdir, { recursive: true, force: true });

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  minify: process.env.NODE_ENV === 'production',
  sourcemap: false,
  external: ['electron'],
  logLevel: 'info',
};

await build({
  ...common,
  entryPoints: [join(launcher, 'src/main/index.ts')],
  outfile: join(outdir, 'main.cjs'),
});

await build({
  ...common,
  entryPoints: [join(launcher, 'src/preload/index.ts')],
  outfile: join(outdir, 'preload.cjs'),
});

console.log('[build-electron] main.cjs + preload.cjs hazır');
