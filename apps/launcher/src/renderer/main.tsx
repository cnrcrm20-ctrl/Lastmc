import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

/**
 * Siyah ekran güvenliği: React çökerse veya paket yüklenmezse kullanıcı
 * boş pencere yerine ne olduğunu görsün.
 */
function fatal(message: string) {
  const root = document.getElementById('root');
  if (!root) return;
  root.innerHTML = `
    <div style="min-height:100vh;display:grid;place-items:center;background:#08090b;color:#f6f1eb;font-family:'Segoe UI',system-ui,sans-serif;text-align:center;padding:24px">
      <div style="max-width:440px">
        <div style="letter-spacing:.34em;font-weight:800;font-size:13px">LASTMC</div>
        <p style="color:#a89e94;font-size:13px;line-height:1.6;margin-top:10px">
          Arayüz başlatılırken bir hata oluştu.<br>Uygulamayı kapatıp yeniden açmayı dene.
        </p>
        <pre style="color:#6f665e;font-size:10.5px;white-space:pre-wrap;word-break:break-word;margin-top:12px">${message
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .slice(0, 400)}</pre>
      </div>
    </div>`;
}

window.addEventListener('error', (event) => {
  console.error('[renderer] hata', event.error ?? event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  console.error('[renderer] yakalanmamış promise', event.reason);
});

const root = document.getElementById('root')!;
const container = document.createElement('div');
container.id = 'lastmc-ui';
root.appendChild(container);

try {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
} catch (err) {
  fatal(err instanceof Error ? err.message : String(err));
}

// 8 saniye içinde hiçbir şey çizilmediyse görünür mesaj göster.
setTimeout(() => {
  const ui = document.getElementById('lastmc-ui');
  if (ui && ui.childElementCount === 0) {
    fatal('Arayüz zamanında yüklenmedi (boş pencere).');
  }
}, 8000);
