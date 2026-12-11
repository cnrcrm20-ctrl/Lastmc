/**
 * Renderer smoke testi (jsdom): build edilmiş panel ve launcher renderer'ının
 * import aşamasında çökmediğini ve DOM'a içerik bastığını doğrular.
 * Tarayıcı/Electron olmadan çalışır; gerçek görsel test yerine geçmez.
 */
import { JSDOM } from 'jsdom';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const targets = [
  { name: 'panel-owner', dir: 'apps/panels/dist/owner', url: 'http://localhost:8080/panel/' },
  { name: 'panel-customer', dir: 'apps/panels/dist/customer', url: 'http://localhost:8080/customer/' },
  { name: 'launcher-renderer', dir: 'apps/launcher/dist/renderer', url: 'http://localhost:8080/preview/' },
];

function bundleOf(dir) {
  const assets = join(dir, 'assets');
  const files = readdirSync(assets).filter((f) => f.endsWith('.js'));
  if (files.length === 0) throw new Error(`JS bundle bulunamadı: ${assets}`);
  return join(assets, files[0]);
}

let failed = 0;

for (const target of targets) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: target.url,
    pretendToBeVisual: true,
  });

  const g = globalThis;
  g.window = dom.window;
  g.document = dom.window.document;
  try {
    Object.defineProperty(g, 'navigator', { value: dom.window.navigator, configurable: true });
  } catch {
    /* node 22'de navigator salt-okunur olabilir */
  }
  g.HTMLElement = dom.window.HTMLElement;
  g.Node = dom.window.Node;
  g.getComputedStyle = dom.window.getComputedStyle;
  g.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  g.cancelAnimationFrame = (id) => clearTimeout(id);
  g.matchMedia = () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined });
  // jsdom penceresindeki eksik global'leri (MutationObserver vb.) aktar.
  for (const key of Object.getOwnPropertyNames(dom.window)) {
    if (key in g) continue;
    try {
      Object.defineProperty(g, key, { value: dom.window[key], configurable: true, writable: true });
    } catch {
      /* bazıları tanımlanamaz */
    }
  }
  g.IS_REACT_ACT_ENVIRONMENT = false;
  g.localStorage = dom.window.localStorage;
  if (!dom.window.fetch) dom.window.fetch = () => Promise.reject(new Error('fetch yok'));

  const errors = [];
  dom.window.addEventListener('error', (e) => errors.push(String(e.message)));

  try {
    const modulePath = pathToFileURL(resolve(bundleOf(target.dir))).href;
    await import(modulePath);
    await new Promise((r) => setTimeout(r, target.name === 'launcher-renderer' ? 1500 : 400));
    const root = dom.window.document.getElementById('root');
    const text = (root?.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text) throw new Error('DOM boş kaldı (render olmadı)');
    if (errors.length) throw new Error(`window error: ${errors[0]}`);
    if (target.name === 'launcher-renderer' && !/OYNA|GÜNCELLE|DEVRE DIŞI|nickname/i.test(text)) {
      throw new Error(`launcher ana ekranı beklendiği gibi değil: ${text.slice(0, 120)}`);
    }
    console.log(`✓ ${target.name}: ${text.slice(0, 90)}…`);
  } catch (err) {
    failed += 1;
    console.error(`✗ ${target.name}: ${err.message}`);
  }
}

if (failed > 0) {
  console.error(`\n${failed} renderer smoke testi başarısız.`);
  process.exit(1);
}
console.log('\nTüm renderer smoke testleri geçti.');
// Embers canvas'ı jsdom'da sonsuz rAF zamanlayıcısı bırakır; süreci açıkça kapat.
process.exit(0);
