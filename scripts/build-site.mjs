/**
 * GitHub Pages sitesi üretir:  site/
 *   index.html                  → giriş sayfası (owner linki YOK)
 *   preview/                    → launcher arayüzü (demo)
 *   panel/                      → müşteri paneli
 *   <OWNER_SLUG>/               → sahip paneli (indexlenmez, hiçbir yerde linklenmez)
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const site = join(root, 'site');
const ownerSlug = (process.env.OWNER_PANEL_SLUG || 'yonetim-9f4c2a').replace(/[^a-z0-9-]/gi, '');

const sources = [
  { from: 'apps/launcher/dist/renderer', to: 'preview' },
  { from: 'apps/panels/dist/customer', to: 'panel' },
  { from: 'apps/panels/dist/owner', to: ownerSlug },
];

rmSync(site, { recursive: true, force: true });
mkdirSync(site, { recursive: true });

for (const { from, to } of sources) {
  const src = join(root, from);
  if (!existsSync(src)) {
    console.error(`[site] build eksik: ${from}`);
    process.exit(1);
  }
  const dest = join(site, to);
  cpSync(src, dest, { recursive: true });

  // Vite çoklu giriş kullanıyor: owner.html / customer.html → index.html
  if (!existsSync(join(dest, 'index.html'))) {
    const entry = ['owner.html', 'customer.html'].map((f) => join(dest, f)).find((f) => existsSync(f));
    if (!entry) {
      console.error(`[site] index.html bulunamadı: ${dest}`);
      process.exit(1);
    }
    cpSync(entry, join(dest, 'index.html'));
    rmSync(entry);
  }
}

// Sahip paneli: arama motorlarına kapalı.
const ownerIndex = join(site, ownerSlug, 'index.html');
const basePath = (process.env.SITE_BASE || '/Lastmc/').replace(/\/*$/, '/');
let ownerHtml = readFileSync(ownerIndex, 'utf8')
  .replace('</title>', '</title>\n    <meta name="robots" content="noindex, nofollow, noarchive" />')
  .replace('<head>', `<head>\n    <base href="${basePath}${ownerSlug}/" />`);

// Siyah ekran yerine anlaşılır mesaj: paket yüklenemezse kullanıcı ne olduğunu görsün.
ownerHtml = ownerHtml.replace(
  '<div id="root"></div>',
  `<div id="root"></div>
    <noscript><p style="color:#f3ede6;font-family:system-ui;padding:24px">Bu panel için JavaScript gerekli.</p></noscript>
    <script>
      setTimeout(function () {
        var root = document.getElementById('root');
        if (root && root.children.length === 0) {
          root.innerHTML = '<div style="min-height:100vh;display:grid;place-items:center;background:#08090b;color:#f3ede6;font-family:system-ui;text-align:center;padding:24px"><div><strong style="letter-spacing:.3em;font-size:13px">LASTMC</strong><p style="color:#a89e94;font-size:13px;margin-top:10px">Panel yüklenemedi. Sayfayı yenileyin.<br><a href="" style="color:#ff9a4d">Yenile</a></p></div></div>';
        }
      }, 6000);
    </script>`,
);
writeFileSync(ownerIndex, ownerHtml);

writeFileSync(join(site, '.nojekyll'), '');

const DL = 'https://github.com/cnrcrm20-ctrl/Lastmc/releases/latest/download/LastMC-Setup.exe';

// Kök adres bilinçli olarak boş: hiçbir panele yönlendirme yok.
const index = `<!doctype html>
<html lang="tr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow, noarchive" />
    <title></title>
    <style>
      html,body{margin:0;height:100%;background:#08090b;color:#6f665e;font-family:'Segoe UI',system-ui,sans-serif}
      body{display:grid;place-items:center;font-size:12px;letter-spacing:.18em;text-transform:uppercase}
    </style>
  </head>
  <body><span>LastMC</span></body>
</html>
`;

// Tek tıkla indirme sayfası: açılır açılmaz dosya inmeye başlar.
const download = `<!doctype html>
<html lang="tr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="dark" />
    <meta name="robots" content="noindex" />
    <title>LastMC indiriliyor…</title>
    <style>
      :root { --bg:#0a0a0b; --ink:#f3ede6; --muted:#a89e94; --dim:#6f665e; --ember:#ff5c1a; --line:#262220; }
      * { box-sizing: border-box; }
      body {
        margin:0; min-height:100dvh; color:var(--ink); display:grid; place-items:center; padding:26px 18px;
        font-family:'Segoe UI',system-ui,-apple-system,sans-serif; text-align:center;
        background:
          radial-gradient(760px 460px at 80% -12%, rgba(255,92,26,.16), transparent 62%),
          var(--bg);
      }
      .box { width:min(430px,100%); }
      img { width:64px; height:64px; object-fit:contain; margin:0 auto 12px; }
      h1 { font-size:22px; margin:0 0 8px; letter-spacing:-.01em; }
      p { color:var(--muted); font-size:13px; line-height:1.6; margin:0 0 18px; }
      .bar { height:3px; background:#221e1b; border-radius:99px; overflow:hidden; margin-bottom:20px; }
      .bar span { display:block; width:38%; height:100%; background:linear-gradient(90deg,transparent,#ff5c1a,transparent); animation:sweep 1.1s ease-in-out infinite; }
      @keyframes sweep { from{transform:translateX(-110%)} to{transform:translateX(320%)} }
      a.btn {
        display:inline-flex; align-items:center; justify-content:center; gap:8px;
        min-height:50px; padding:0 26px; border-radius:12px; text-decoration:none; font-weight:700; letter-spacing:.04em;
        color:#fff; background:linear-gradient(135deg,#ff7a2f,#f5460f 45%,#bf1f0e);
        box-shadow:0 16px 40px -18px rgba(255,92,26,.9);
      }
      small { display:block; margin-top:16px; color:var(--dim); font-size:11px; line-height:1.6; }
      code { color:#ffc7a8; }
    </style>
  </head>
  <body>
    <div class="box">
      <img src="../preview/lastmc-fox.png" alt="" />
      <h1>LastMC indiriliyor…</h1>
      <p>İndirme birkaç saniye içinde başlar. Başlamazsa aşağıdaki tuşa bas.</p>
      <div class="bar"><span></span></div>
      <a class="btn" id="dl" href="${DL}" download>Tekrar başlat</a>
      <small>
        Windows kurulum dosyası (≈126 MB). SmartScreen uyarısı görürsen “Daha fazla bilgi → Yine de çalıştır”.
        SHA256: <a href="https://github.com/cnrcrm20-ctrl/Lastmc/releases" style="color:#a89e94">yayın sayfası</a>.
      </small>
    </div>
    <script>
      setTimeout(function () {
        var a = document.createElement('a');
        a.href = document.getElementById('dl').getAttribute('href');
        a.rel = 'noreferrer';
        document.body.appendChild(a);
        a.click();
      }, 220);
    </script>
  </body>
</html>
`;

mkdirSync(join(site, 'indir'), { recursive: true });
writeFileSync(join(site, 'indir', 'index.html'), download);
writeFileSync(join(site, 'index.html'), index);
writeFileSync(
  join(site, '404.html'),
  '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Sayfa bulunamadı</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#08090b;color:#a89e94;font-family:system-ui,sans-serif;font-size:13px;text-align:center"><div><strong style="letter-spacing:.3em;color:#f3ede6">LASTMC</strong><p>Bu adreste bir sayfa yok.</p></div></body></html>',
);

console.log(`[site] hazır → site/ (owner: /${ownerSlug}/)`);
