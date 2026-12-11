import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getBridge, type LocalSettings, type ProgressUpdate, type ResolvedConfig } from './bridge';

const NICKNAME_RE = /^[A-Za-z0-9_]{3,16}$/;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** i;
  return `${value >= 100 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

function statusLabel(state: ResolvedConfig['state'] | undefined): { text: string; tone: string } {
  switch (state) {
    case 'fresh':
      return { text: 'SUNUCU HAZIR', tone: 'ok' };
    case 'cache_valid':
    case 'cache_expired':
      return { text: 'ÇEVRİMDIŞI ÖNBELLEK', tone: 'warn' };
    case 'disabled':
      return { text: 'DEVRE DIŞI', tone: 'bad' };
    case 'config_invalid':
      return { text: 'YAPILANDIRMA HATASI', tone: 'bad' };
    case 'unavailable':
      return { text: 'BAĞLANTI YOK', tone: 'bad' };
    default:
      return { text: 'BAĞLANIYOR', tone: 'muted' };
  }
}

export function App() {
  const bridge = useMemo(() => getBridge(), []);
  const [config, setConfig] = useState<ResolvedConfig | null>(null);
  const [settings, setSettings] = useState<LocalSettings>({ nickname: '', versionId: null, memoryGb: 4, javaPath: null });
  const [memory, setMemory] = useState({ totalMb: 8192, freeMb: 4096 });
  const [nickname, setNickname] = useState('');
  const [versionId, setVersionId] = useState<string>('');
  const [memoryGb, setMemoryGb] = useState(4);
  const [progress, setProgress] = useState<ProgressUpdate | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [java, setJava] = useState<{ required: number; major: number | null } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const messageTimer = useRef<number | null>(null);

  const flash = useCallback((kind: 'ok' | 'err' | 'info', text: string) => {
    setMessage({ kind, text });
    if (messageTimer.current) window.clearTimeout(messageTimer.current);
    messageTimer.current = window.setTimeout(() => setMessage(null), 6000);
  }, []);

  useEffect(() => {
    void (async () => {
      const [resolved, local, mem] = await Promise.all([
        bridge.getConfig(),
        bridge.getSettings(),
        bridge.memory(),
      ]);
      setConfig(resolved);
      setSettings(local);
      setMemory(mem);

      const cfg = resolved.config;
      setNickname(local.nickname ?? '');
      const version =
        (local.versionId && cfg?.versions.some((v) => v.id === local.versionId) ? local.versionId : null) ??
        cfg?.defaultVersion ??
        cfg?.versions[0]?.id ??
        '';
      setVersionId(version);
      setMemoryGb(local.memoryGb ?? cfg?.memory.default ?? 4);

      if (resolved.playBlocked) flash('err', resolved.message);
      else if (resolved.state !== 'fresh') flash('info', resolved.message);
    })();
  }, [bridge, flash]);

  useEffect(() => {
    if (!versionId) return;
    void bridge.detectJava(versionId).then((res) => setJava({ required: res.required, major: res.java?.major ?? null }));
  }, [bridge, versionId]);

  useEffect(() => bridge.onProgress((update) => {
    setProgress(update);
    if (update.stage === 'done') {
      setBusy(false);
      flash('ok', update.message);
    }
  }), [bridge, flash]);

  const configData = config?.config;
  const status = statusLabel(config?.state);
  const blocked = Boolean(config?.playBlocked);
  const nicknameValid = NICKNAME_RE.test(nickname);
  const ramOptions = configData?.memory.options ?? [2, 3, 4, 5, 6, 7, 8];
  const maxSafeGb = Math.max(2, Math.floor((memory.totalMb / 1024) * 0.6));
  const ramWarning = memoryGb > maxSafeGb;
  const javaMissing = java !== null && java.major !== null && java.major < java.required;

  const persist = (patch: Partial<LocalSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    void bridge.saveSettings(patch);
  };

  const start = async () => {
    if (blocked) {
      flash('err', config?.message ?? 'Launcher devre dışı');
      return;
    }
    if (!nicknameValid) {
      flash('err', 'Nickname 3-16 karakter olmalı (harf, rakam, alt çizgi)');
      return;
    }
    if (!versionId) {
      flash('err', 'Sürüm seçin');
      return;
    }
    if (ramWarning) {
      flash('info', `Sistemde ${Math.round(memory.totalMb / 1024)} GB RAM var; ${memoryGb} GB yüksek olabilir`);
    }
    persist({ nickname, versionId, memoryGb });
    setBusy(true);
    setMessage(null);
    setProgress({
      stage: 'checking',
      percent: 0,
      filesDone: 0,
      filesTotal: 0,
      bytesReceived: 0,
      bytesTotal: 0,
      bytesPerSecond: 0,
      message: 'Başlatılıyor',
    });
    const result = await bridge.launch({ nickname, versionId, memoryGb });
    if (!result.ok) {
      setBusy(false);
      setProgress(null);
      flash('err', result.error ?? 'Başlatma başarısız');
    }
  };

  const refresh = async () => {
    setRefreshing(true);
    try {
      const resolved = await bridge.getConfig(true);
      setConfig(resolved);
      flash(resolved.playBlocked ? 'err' : 'ok', resolved.message);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="app">
      <div className="ambient" aria-hidden />
      <header className="titlebar">
        <div className="titlebar-brand">
          <img src="./lastmc-fox.png" alt="" />
          <span>LASTMC</span>
          {bridge.preview && <em className="preview-badge">ÖNİZLEME</em>}
        </div>
        <div className="titlebar-actions">
          <span className={`status-pill status-${status.tone}`}>{status.text}</span>
          <button className="win-btn" onClick={() => void refresh()} title="Yenile" disabled={refreshing}>
            ⟳
          </button>
          <button className="win-btn" onClick={() => bridge.minimize()} title="Küçült">
            —
          </button>
          <button className="win-btn win-close" onClick={() => bridge.close()} title="Kapat">
            ✕
          </button>
        </div>
      </header>

      <main className="shell">
        <section className="hero">
          <div className="hero-art" aria-hidden />
          <div className="hero-content">
            <img className="hero-logo" src={configData?.branding.logoUrl ?? './lastmc-logo.png'} alt="LastMC" />
            <p className="hero-sub">
              Gens PvP · Paper 1.21.11 · ViaVersion / ViaBackwards
            </p>
            <div className="hero-chips">
              <button
                className="chip chip-server"
                onClick={() => void navigator.clipboard?.writeText(`${configData?.server.host}:${configData?.server.port}`)}
                title="Sunucu adresini kopyala"
              >
                <span className="dot" />
                {configData ? `${configData.server.host}:${configData.server.port}` : 'sunucu yükleniyor'}
              </button>
              {configData?.links.discord && (
                <button className="chip" onClick={() => void bridge.openLink(configData.links.discord!)}>
                  Discord
                </button>
              )}
              {configData?.links.website && (
                <button className="chip" onClick={() => void bridge.openLink(configData.links.website!)}>
                  Website
                </button>
              )}
            </div>
          </div>

          <div className="hero-news">
            <div className="news-toggle">
              Duyurular <span>{configData?.announcements.length ?? 0}</span>
            </div>
            {(
              <div className="news-list">
                {(configData?.announcements ?? []).slice(0, 3).map((a) => (
                  <article className="news-card" key={a.id}>
                    {a.imageUrl && <img src={a.imageUrl} alt="" />}
                    <div>
                      <strong>{a.title}</strong>
                      <p>{a.description}</p>
                    </div>
                  </article>
                ))}
                {(configData?.announcements.length ?? 0) === 0 && (
                  <p className="muted small">Şu an duyuru yok.</p>
                )}
              </div>
            )}
          </div>
        </section>

        {configData?.notice && configData.notice.title && (
          <div className={`notice notice-${configData.notice.severity}`}>
            <strong>{configData.notice.title}</strong>
            <span>{configData.notice.message}</span>
          </div>
        )}
        {blocked && (
          <div className="notice notice-critical">
            <strong>Launcher devre dışı</strong>
            <span>{config?.message}</span>
          </div>
        )}

        <section className="panel">
          <div className="play-grid">
            <div className="field">
              <label htmlFor="nickname">Nickname</label>
              <div className={`input-wrap ${nickname && !nicknameValid ? 'is-invalid' : ''}`}>
                <input
                  id="nickname"
                  value={nickname}
                  maxLength={16}
                  placeholder="Nicknamein"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={busy}
                  onChange={(e) => setNickname(e.target.value.replace(/[^A-Za-z0-9_]/g, ''))}
                  onBlur={() => persist({ nickname })}
                />
                <span className="input-hint">{nickname.length}/16</span>
              </div>
              {nickname && !nicknameValid && <small className="error-text">3-16 karakter, harf/rakam/alt çizgi</small>}
            </div>

            <div className="field">
              <label>Minecraft sürümü</label>
              <div className="choice-row">
                {(configData?.versions ?? []).map((v) => (
                  <button
                    key={v.id}
                    className={`choice ${versionId === v.id ? 'is-active' : ''}`}
                    disabled={busy}
                    onClick={() => {
                      setVersionId(v.id);
                      persist({ versionId: v.id });
                    }}
                  >
                    {v.label}
                    {v.recommended && <em>önerilen</em>}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>
                RAM <span className="muted small">· sistemde {Math.round(memory.totalMb / 1024)} GB</span>
              </label>
              <div className="choice-row">
                {ramOptions.map((gb) => (
                  <button
                    key={gb}
                    className={`choice choice-ram ${memoryGb === gb ? 'is-active' : ''} ${gb > maxSafeGb ? 'is-risky' : ''}`}
                    disabled={busy}
                    onClick={() => {
                      setMemoryGb(gb);
                      persist({ memoryGb: gb });
                    }}
                  >
                    {gb} GB
                  </button>
                ))}
              </div>
              {ramWarning && (
                <small className="warn-text">
                  Bu bilgisayar için yüksek olabilir. Önerilen üst sınır: {maxSafeGb} GB
                </small>
              )}
            </div>

            <div className="field">
              <label>Java</label>
              <div className="java-line">
                {java === null ? (
                  <span className="muted small">kontrol ediliyor…</span>
                ) : javaMissing ? (
                  <>
                    <span className="badge badge-bad">Java {java.required} gerekli</span>
                    <span className="muted small">bulunan: Java {java.major}</span>
                  </>
                ) : java.major === null ? (
                  <span className="badge badge-bad">Java bulunamadı</span>
                ) : (
                  <span className="badge badge-ok">Java {java.major} hazır</span>
                )}
              </div>
            </div>
          </div>

          <div className="play-zone">
            {busy || (progress && progress.stage !== 'done') ? (
              <div className="progress-block">
                <div className="progress-head">
                  <span>{progress?.message ?? 'Hazırlanıyor'}</span>
                  <strong>{Math.floor(progress?.percent ?? 0)}%</strong>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${Math.min(100, progress?.percent ?? 0)}%` }} />
                </div>
                <div className="progress-stats">
                  <span>
                    {progress?.filesDone ?? 0}/{progress?.filesTotal ?? 0} dosya
                  </span>
                  <span>
                    {formatBytes(progress?.bytesReceived ?? 0)} / {formatBytes(progress?.bytesTotal ?? 0)}
                  </span>
                  <span>{formatBytes(progress?.bytesPerSecond ?? 0)}/sn</span>
                </div>
              </div>
            ) : null}

            <button
              className={`play-button ${busy ? 'is-busy' : ''}`}
              onClick={() => void start()}
              disabled={busy || blocked || !configData}
            >
              <span className="play-glint" aria-hidden />
              {busy ? 'BAŞLATILIYOR…' : blocked ? 'DEVRE DIŞI' : 'OYNA'}
            </button>

            {message && <div className={`toast toast-${message.kind}`}>{message.text}</div>}
          </div>
        </section>

        <footer className="foot">
          <span>
            v{bridge.preview ? 'önizleme' : '1.0.0'} · {configData ? `${configData.versions.length} sürüm` : '—'}
          </span>
          <span className="muted small">
            {config?.state === 'fresh'
              ? 'Yapılandırma güncel'
              : config?.ageHours
                ? `Önbellek ${Math.round(config.ageHours)} saat önce`
                : ''}
          </span>
        </footer>
      </main>
    </div>
  );
}
