/**
 * GitHub Pages sitesi üretir:  site/
 *   index.html                  → giriş sayfası (owner linki YOK)
 *   preview/                    → launcher arayüzü (demo)
 *   panel/                      → müşteri paneli
 *   <OWNER_SLUG>/               → sahip paneli (indexlenmez, hiçbir yerde linklenmez)
 */
import { createHash } from 'node:crypto';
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

const DL = 'https://github.com/cnrcrm20-ctrl/Lastmc/releases/download/windows-latest/LastMC-Setup.exe';
const APK = 'https://github.com/cnrcrm20-ctrl/Lastmc/releases/download/android-latest/LastMC-Mobil.apk';

// Kök adres: şifre kapısı → doğruysa müşteri paneline gider.
// Not: Bu kapı istemci tarafında çalışır (statik site). Gerçek doğrulama API sunucusunda.
const customerPassword = process.env.CUSTOMER_PANEL_PASSWORD || 'j7HZ3GRQ10TwjW0_2';
const customerHash = createHash('sha256').update(customerPassword, 'utf8').digest('hex');

const gate = `<!doctype html>
<html lang="tr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="robots" content="noindex, nofollow, noarchive" />
    <meta name="color-scheme" content="dark" />
    <title>LastMC · Giriş</title>
    <style>
      :root { --bg:#08090b; --ink:#f6f1eb; --muted:#a89e94; --dim:#6f665e; --line:rgba(255,255,255,.09); --ember:#ff5c1a; }
      * { box-sizing: border-box; }
      body {
        margin:0; min-height:100dvh; display:grid; place-items:center; padding:24px; color:var(--ink);
        font-family:'Segoe UI',system-ui,-apple-system,sans-serif;
        background:
          radial-gradient(820px 520px at 82% -12%, rgba(255,92,26,.18), transparent 62%),
          radial-gradient(700px 480px at -10% 110%, rgba(211,42,18,.12), transparent 60%),
          linear-gradient(165deg,#0c0d11,#08090b 60%);
      }
      .card {
        width:min(400px,100%); padding:30px 26px 24px; border:1px solid var(--line); border-radius:22px;
        background:linear-gradient(170deg, rgba(26,25,31,.98), rgba(12,12,16,.98));
        box-shadow:0 50px 110px -50px #000, inset 0 1px 0 rgba(255,255,255,.06);
        animation:rise .35s cubic-bezier(.2,.9,.2,1) both;
      }
      @keyframes rise { from{opacity:0;transform:translateY(10px)} to{opacity:1;transform:none} }
      .brand { display:flex; align-items:center; gap:12px; margin-bottom:22px; }
      .brand img { width:44px; height:44px; object-fit:contain; }
      .brand strong { display:block; font-size:15px; letter-spacing:.18em; }
      .brand small { display:block; font-size:9px; letter-spacing:.24em; color:var(--ember); margin-top:2px; }
      h1 { font-size:19px; margin:0 0 6px; letter-spacing:-.01em; }
      p.lead { color:var(--muted); font-size:12.5px; line-height:1.55; margin:0 0 18px; }
      label { display:block; font-size:10px; letter-spacing:.18em; text-transform:uppercase; color:#8d847a; margin-bottom:7px; }
      input {
        width:100%; height:46px; padding:0 14px; border-radius:12px; border:1px solid var(--line);
        background:rgba(9,10,12,.9); color:var(--ink); font-size:15px; font-family:ui-monospace,Consolas,monospace;
        letter-spacing:.02em; outline:none; transition:border-color .15s, box-shadow .15s;
      }
      input:focus { border-color:rgba(255,92,26,.6); box-shadow:0 0 0 4px rgba(255,92,26,.1); }
      button {
        width:100%; height:48px; margin-top:14px; border:0; border-radius:12px; cursor:pointer;
        color:#fff; font-size:14px; font-weight:700; letter-spacing:.06em;
        background:linear-gradient(140deg,#ff8a3d,#f64a11 48%,#c2200d);
        box-shadow:0 18px 40px -22px rgba(255,92,26,.95), inset 0 1px 0 rgba(255,255,255,.3);
        transition:filter .15s, transform .15s;
      }
      button:hover { filter:brightness(1.07); }
      button:active { transform:translateY(1px); }
      button[disabled] { opacity:.6; cursor:default; }
      .err { margin-top:12px; font-size:12px; color:#ff9c96; min-height:16px; }
      .hint { margin-top:16px; font-size:10.5px; color:var(--dim); line-height:1.6; }
      .ok { color:#94e0b1; }
    </style>
  </head>
  <body>
    <form class="card" id="form" autocomplete="off">
      <div class="brand">
        <img src="./preview/lastmc-fox.png" alt="" />
        <div><strong>LASTMC</strong><small>SUNUCU PANELİ</small></div>
      </div>
      <h1>Panel girişi</h1>
      <p class="lead">Devam etmek için panel şifresini gir.</p>
      <label for="pw">Şifre</label>
      <input id="pw" type="password" name="pw" inputmode="text" autofocus placeholder="••••••••" />
      <button type="submit" id="btn">Giriş yap</button>
      <div class="err" id="err" role="alert"></div>
      <p class="hint">Şifreyi sunucu sahibinden al. Bu sayfa yalnızca yönlendirme içindir; asıl doğrulama panel sunucusunda yapılır.</p>
      <p class="hint"><a href="./mobil/" style="color:#ff8a52;text-decoration:none">Telefondan mı bakıyorsun? Mobil uygulamaya geç →</a></p>
    </form>
    <script>
      var HASH = '${customerHash}';
      var form = document.getElementById('form');
      var input = document.getElementById('pw');
      var err = document.getElementById('err');
      var btn = document.getElementById('btn');

      async function sha256(text) {
        var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      }

      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        err.textContent = '';
        var value = input.value;
        if (!value) { err.textContent = 'Şifre boş olamaz'; return; }
        btn.disabled = true;
        try {
          var hash = await sha256(value);
          if (hash === HASH) {
            try { sessionStorage.setItem('lastmc.gate', '1'); } catch (_) {}
            err.className = 'err ok';
            err.textContent = 'Doğru — panele yönlendiriliyorsun…';
            location.href = './panel/';
          } else {
            err.textContent = 'Şifre hatalı';
            input.select();
          }
        } catch (_) {
          err.textContent = 'Tarayıcı şifrelemeyi desteklemiyor';
        } finally {
          btn.disabled = false;
        }
      });
    </script>
  </body>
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
      a.btn-alt {
        margin-top:10px; background:none; border:1px solid #2b2422; color:#c9bdb1;
        box-shadow:none; font-weight:600; letter-spacing:.02em;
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
      <a class="btn btn-alt" href="../apk/">Android APK indir</a>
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

// Mobil uygulama (PWA): telefon için hafif arayüz
const mobilSrc = join(root, 'site-src', 'mobil');
if (existsSync(mobilSrc)) {
  cpSync(mobilSrc, join(site, 'mobil'), { recursive: true });
} else {
  console.warn('[site] site-src/mobil bulunamadı — mobil sayfa atlandı');
}

const apkPage = download
  .split(DL).join(APK)
  .replace('LastMC indiriliyor…', 'LastMC Mobil indiriliyor…')
  .replace('Windows kurulum dosyası (≈126 MB)', 'Android APK (≈0,5 MB)')
  .replace('SmartScreen uyarısı görürsen “Daha fazla bilgi → Yine de çalıştır”.', 'Kurulumda “bilinmeyen kaynak” uyarısı çıkarsa izin ver.')
  .replace('<a class="btn btn-alt" href="../apk/">Android APK indir</a>', '<a class="btn btn-alt" href="../indir/">Windows kurulumu</a>');

mkdirSync(join(site, 'apk'), { recursive: true });
writeFileSync(join(site, 'apk', 'index.html'), apkPage);

mkdirSync(join(site, 'indir'), { recursive: true });
writeFileSync(join(site, 'indir', 'index.html'), download);
writeFileSync(join(site, 'index.html'), gate);
writeFileSync(
  join(site, '404.html'),
  '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Sayfa bulunamadı</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#08090b;color:#a89e94;font-family:system-ui,sans-serif;font-size:13px;text-align:center"><div><strong style="letter-spacing:.3em;color:#f3ede6">LASTMC</strong><p>Bu adreste bir sayfa yok.</p></div></body></html>',
);

console.log(`[site] hazır → site/ (owner: /${ownerSlug}/)`);
