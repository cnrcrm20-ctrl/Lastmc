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
const ownerHtml = readFileSync(ownerIndex, 'utf8').replace(
  '</title>',
  '</title>\n    <meta name="robots" content="noindex, nofollow, noarchive" />',
);
writeFileSync(ownerIndex, ownerHtml);

writeFileSync(join(site, '.nojekyll'), '');

const landing = `<!doctype html>
<html lang="tr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="dark" />
    <meta name="robots" content="noindex" />
    <title>LastMC — Gens PvP</title>
    <style>
      :root { --bg:#0a0a0b; --panel:#141210; --line:#262220; --ink:#f3ede6; --muted:#a89e94; --dim:#6f665e; --ember:#ff5c1a; --ember2:#ff9040; }
      * { box-sizing: border-box; }
      body {
        margin:0; min-height:100dvh; color:var(--ink);
        font-family:'Segoe UI',system-ui,-apple-system,sans-serif;
        background:
          radial-gradient(900px 520px at 80% -10%, rgba(255,92,26,.16), transparent 60%),
          radial-gradient(700px 420px at -10% 110%, rgba(207,36,25,.10), transparent 60%),
          var(--bg);
        display:flex; align-items:center; justify-content:center; padding:28px 18px;
      }
      .wrap { width:min(960px,100%); }
      .brand { display:flex; align-items:center; gap:12px; margin-bottom:6px; }
      .brand img { width:44px; height:44px; object-fit:contain; }
      .word { font-size:16px; font-weight:800; letter-spacing:.32em; }
      .word span { color:var(--ember); }
      .tag { font-family:ui-monospace,Consolas,monospace; font-size:10px; letter-spacing:.22em; color:var(--ember2); margin:0 0 22px 56px; }
      h1 { font-size:clamp(26px,5vw,42px); line-height:1.05; margin:0 0 10px; letter-spacing:-.02em; }
      h1 em { font-style:normal; color:var(--ember2); }
      p.lead { color:var(--muted); max-width:52ch; margin:0 0 26px; }
      .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)); gap:12px; }
      a.card {
        display:grid; gap:6px; padding:18px; text-decoration:none; color:inherit;
        border:1px solid var(--line); border-radius:14px; background:linear-gradient(180deg,#171412,#100e0d);
        transition:border-color .15s, transform .15s;
      }
      a.card:hover { border-color:#463c34; transform:translateY(-2px); }
      a.card b { font-size:15px; }
      a.card small { color:var(--dim); font-size:11.5px; line-height:1.5; }
      a.card .k { font-family:ui-monospace,Consolas,monospace; font-size:9.5px; letter-spacing:.18em; text-transform:uppercase; color:var(--ember2); }
      .note { margin-top:22px; padding:12px 14px; border-left:2px solid var(--ember); background:rgba(255,92,26,.06); border-radius:8px; font-size:12px; color:var(--muted); }
      .note code { color:#ffc7a8; }
      footer { margin-top:26px; font-size:11px; color:var(--dim); display:flex; gap:14px; flex-wrap:wrap; }
      footer a { color:var(--muted); }
    </style>
  </head>
  <body>
    <div class="wrap">
      <div class="brand"><img src="./preview/lastmc-fox.png" alt="" /><div class="word">LAST<span>MC</span></div></div>
      <p class="tag">GENS PVP · PAPER 1.21.11</p>
      <h1>Sunucuya <em>tek tıkla</em> gir.</h1>
      <p class="lead">Launcher ve paneller burada canlı önizleme olarak çalışır. Gerçek oyun, gerçek MySQL ve şifreli giriş
      kendi sunucunuzda (Windows + API) çalışır; bu sayfa statik bir demo.</p>

      <div class="grid">
        <a class="card" href="./preview/">
          <span class="k">launcher</span>
          <b>Launcher önizlemesi</b>
          <small>Ana ekran, duyurular, ayarlar, alt hesaplar, indirme akışı. Tarayıcıda birebir aynı arayüz.</small>
        </a>
        <a class="card" href="./panel/">
          <span class="k">panel</span>
          <b>Sunucu paneli</b>
          <small>Sürümler, duyurular, kaynak paketi, sunucu adresi, kendi MySQL bağlantısı.</small>
        </a>
        <a class="card" href="https://github.com/cnrcrm20-ctrl/Lastmc/releases/download/v1.0.0/LastMC-Setup-1.0.0.exe">
          <span class="k">windows</span>
          <b>Launcher indir (.exe)</b>
          <small>Windows kurulum dosyası (126 MB). SHA256: <span style="word-break:break-all">yayın sayfasındaki SHA256SUMS.txt</span></small>
        </a>
      </div>

      <div class="note">
        Demo girişi: herhangi bir şifre (en az 4 karakter). Bu sayfada gerçek API yok; değişiklikler yalnızca
        tarayıcınızda saklanır. Sunucuya bağlanmak için launcher'ı <code>.exe</code> olarak çalıştırın.
      </div>

      <footer>
        <span>© LastMC</span>
        <a href="https://discord.gg/vAnTS8nqD">Discord</a>
        <a href="https://github.com/cnrcrm20-ctrl/Lastmc">Kaynak deposu</a>
      </footer>
    </div>
  </body>
</html>
`;

writeFileSync(join(site, 'index.html'), landing);
writeFileSync(join(site, '404.html'), landing.replace('<meta name="robots" content="noindex" />', '<meta name="robots" content="noindex" /><meta http-equiv="refresh" content="0;url=./" />'));

console.log(`[site] hazır → site/ (owner: /${ownerSlug}/)`);
