#!/usr/bin/env node
/** Mobil arayüzü (site-src/mobil) Android varlıklarına kopyalar. */
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'site-src', 'mobil');
const dest = join(root, 'android', 'app', 'src', 'main', 'assets');

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });
console.log('[android] arayüz varlıkları kopyalandı → android/app/src/main/assets');
