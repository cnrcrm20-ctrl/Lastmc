import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getBridge,
  type JavaEntry,
  type LocalSettings,
  type ProgressUpdate,
  type ResolvedConfig,
  type ServerStatus,
} from './bridge';
import type { UpdateManifest } from '@lastmc/contracts';
import { Embers } from './Embers';
import {
  IconAlert,
  IconArrow,
  IconCheck,
  IconClose,
  IconCopy,
  IconDiscord,
  IconDownload,
  IconFolder,
  IconGlobe,
  IconHome,
  IconMinus,
  IconNews,
  IconRefresh,
  IconSettings,
  IconTrash,
} from './icons';

const NICKNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const ACCOUNTS_KEY = 'lastmc.accounts.v1';

/** Alt hesaplar bu makinede saklanır (launcher'da localStorage, asar dışı). */
function readAccounts(): string[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((n): n is string => typeof n === 'string' && NICKNAME_RE.test(n)).slice(0, 6) : [];
  } catch {
    return [];
  }
}

const STAGE_ORDER = ['checking', 'downloading', 'verifying', 'resourcepack', 'launching'] as const;
const STAGE_LABEL: Record<string, string> = {
  checking: 'Dosya kontrolü',
  downloading: 'İndirme',
  verifying: 'Doğrulama',
  resourcepack: 'Kaynak paketi',
  launching: 'Başlatma',
  done: 'Tamamlandı',
  error: 'Hata',
};

function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** i;
  return `${value >= 100 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

function fmtSpeed(bytes: number): string {
  return `${fmtBytes(bytes)}/sn`;
}

type View = 'home' | 'news' | 'settings';
type Phase = 'idle' | 'running' | 'launched' | 'failed';

interface ToastState {
  id: number;
  kind: 'ok' | 'err' | 'info';
  text: string;
}

export function App() {
  const bridge = useMemo(() => getBridge(), []);

  const [booted, setBooted] = useState(false);
  const [view, setView] = useState<View>('home');
  const [config, setConfig] = useState<ResolvedConfig | null>(null);
  const [settings, setSettings] = useState<LocalSettings>({ nickname: '', versionId: null, memoryGb: 4, javaPath: null });
  const [memory, setMemory] = useState({ totalMb: 8192, freeMb: 4096 });
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [java, setJava] = useState<{ required: number; major: number | null; version: string | null } | null>(null);
  const [javaList, setJavaList] = useState<{ available: JavaEntry[]; selected: string | null }>({ available: [], selected: null });
  const [javaBusy, setJavaBusy] = useState(false);

  const [accounts, setAccounts] = useState<string[]>(readAccounts);
  const [nickname, setNickname] = useState('');
  const [versionId, setVersionId] = useState('');
  const [memoryGb, setMemoryGb] = useState(4);

  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState<ProgressUpdate | null>(null);
  const [samples, setSamples] = useState<number[]>([]);
  const [failure, setFailure] = useState<string | null>(null);

  const [update, setUpdate] = useState<{ manifest: UpdateManifest; mandatory: boolean } | null>(null);
  const [updateState, setUpdateState] = useState<'idle' | 'downloading' | 'ready' | 'installing'>('idle');
  const [updateProgress, setUpdateProgress] = useState<{ received: number; total: number; bytesPerSecond: number } | null>(null);
  const [updatePath, setUpdatePath] = useState<string | null>(null);

  const [openNews, setOpenNews] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastSeq = useRef(0);
  const toastTimer = useRef<number | null>(null);

  const flash = useCallback((kind: ToastState['kind'], text: string) => {
    const id = ++toastSeq.current;
    setToast({ id, kind, text });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 5200);
  }, []);

  // ── Başlangıç ────────────────────────────────────────────
  useEffect(() => {
    const timer = window.setTimeout(() => setBooted(true), 780);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    void (async () => {
      const [resolved, local, mem] = await Promise.all([bridge.getConfig(), bridge.getSettings(), bridge.memory()]);
      setConfig(resolved);
      setSettings(local);
      setMemory(mem);

      const cfg = resolved.config;
      setNickname(local.nickname ?? '');
      const preferred =
        local.versionId && cfg?.versions.some((v) => v.id === local.versionId) ? local.versionId : null;
      setVersionId(preferred ?? cfg?.defaultVersion ?? cfg?.versions[0]?.id ?? '');
      const cap = Math.min(8, Math.max(2, Math.floor(Math.max(2, Math.round(mem.totalMb / 1024)) * 0.55)));
      setMemoryGb(Math.min(local.memoryGb ?? cfg?.memory.default ?? 4, cap));

      if (resolved.config?.status === 'disabled') {
        setFailure(resolved.message);
      }
    })();
  }, [bridge]);

  const refreshStatus = useCallback(
    async (force = false) => {
      setStatusLoading(true);
      try {
        setStatus(await bridge.serverStatus(force));
      } finally {
        setStatusLoading(false);
      }
    },
    [bridge],
  );

  useEffect(() => {
    if (!config?.config) return;
    void refreshStatus(false);
    const timer = window.setInterval(() => void refreshStatus(false), 45_000);
    return () => window.clearInterval(timer);
  }, [config?.config, refreshStatus]);

  useEffect(() => {
    if (!versionId) return;
    void bridge.detectJava(versionId).then((res) =>
      setJava({ required: res.required, major: res.java?.major ?? null, version: res.java?.version ?? null }),
    );
  }, [bridge, versionId]);

  useEffect(() => {
    void bridge.javaList().then(setJavaList);
  }, [bridge]);

  useEffect(() => {
    void bridge.checkUpdate().then((res) => {
      if (res.ok && res.decision && res.decision.kind !== 'up_to_date' && res.decision.manifest) {
        setUpdate({ manifest: res.decision.manifest, mandatory: res.decision.kind === 'mandatory' });
      }
    });
  }, [bridge]);

  // ── İlerleme olayları ────────────────────────────────────
  useEffect(
    () =>
      bridge.onProgress((update) => {
        setProgress(update);
        if (update.stage === 'error') {
          setPhase('failed');
          setFailure(update.message);
          return;
        }
        if (update.stage === 'done') {
          setPhase('launched');
          return;
        }
        setPhase('running');
        if (update.bytesPerSecond > 0) {
          setSamples((prev) => [...prev.slice(-44), update.bytesPerSecond]);
        }
      }),
    [bridge],
  );

  useEffect(() => bridge.onGameExit(() => {
    setPhase('idle');
    setProgress(null);
    setSamples([]);
    flash('info', 'Minecraft kapandı');
  }), [bridge, flash]);

  useEffect(
    () =>
      bridge.onUpdateProgress((u) => {
        setUpdateProgress(u);
        setUpdateState('downloading');
      }),
    [bridge],
  );

  // ── Türetilmiş değerler ──────────────────────────────────
  const cfg = config?.config ?? null;
  const blocked = Boolean(config?.playBlocked);
  const nicknameValid = NICKNAME_RE.test(nickname);
  // RAM seçenekleri bu makinenin belleğinden türetilir (2 GB … min(8, ~%55)).
  const totalGb = Math.max(2, Math.round(memory.totalMb / 1024));
  const safeMaxGb = Math.min(8, Math.max(2, Math.floor(totalGb * 0.55)));
  const ramOptions = useMemo(
    () => Array.from({ length: Math.max(1, safeMaxGb - 1) }, (_, i) => i + 2),
    [safeMaxGb],
  );
  const ramRisky = memoryGb > safeMaxGb;
  const javaTooOld = java !== null && java.major !== null && java.major < java.required;
  const javaMissing = java !== null && java.major === null;
  const canPlay = Boolean(cfg) && !blocked && !update?.mandatory && nicknameValid && Boolean(versionId);
  const statusTone =
    config?.state === 'fresh'
      ? 'ok'
      : config?.state === 'disabled'
        ? 'bad'
        : config?.state === 'bundled' || config?.state === 'cache_valid'
          ? 'ok'
          : config?.state
            ? 'warn'
            : 'muted';
  // Ping atılamadıysa bu "sunucu kapalı" değil, "durum bilinmiyor" demektir.
  const statusUnknown = !status || (!status.online && Boolean(status.error));

  const installJava = async () => {
    if (!versionId || javaBusy) return;
    setJavaBusy(true);
    flash('info', `Java ${java?.required ?? 21} indiriliyor…`);
    try {
      const res = await bridge.installJava(versionId);
      if (!res.ok) {
        flash('err', res.error ?? 'Java kurulamadı');
        return;
      }
      flash('ok', res.alreadyInstalled ? 'Java zaten kurulu' : `Java ${res.major} kuruldu`);
      const detected = await bridge.detectJava(versionId);
      setJava({ required: detected.required, major: detected.java?.major ?? null, version: detected.java?.version ?? null });
      setJavaList(await bridge.javaList());
    } finally {
      setJavaBusy(false);
    }
  };

  const persist = (patch: Partial<LocalSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    void bridge.saveSettings(patch);
  };

  const useRam = (gb: number) => {
    setMemoryGb(gb);
    persist({ memoryGb: gb });
  };

  const useVersion = (id: string) => {
    setVersionId(id);
    persist({ versionId: id });
  };

  const rememberAccount = (name: string) => {
    if (!NICKNAME_RE.test(name)) return;
    const next = [name, ...accounts.filter((a) => a !== name)].slice(0, 6);
    setAccounts(next);
    try {
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next));
    } catch {
      /* kota */
    }
  };

  const forgetAccount = (name: string) => {
    const next = accounts.filter((a) => a !== name);
    setAccounts(next);
    try {
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next));
    } catch {
      /* kota */
    }
  };

  const switchAccount = (name: string) => {
    setNickname(name);
    persist({ nickname: name });
  };

  const copyAddress = async () => {
    if (!cfg) return;
    const text = `${cfg.server.host}${cfg.server.port === 25565 ? '' : `:${cfg.server.port}`}`;
    try {
      await navigator.clipboard.writeText(text);
      flash('ok', `${text} kopyalandı`);
    } catch {
      flash('info', text);
    }
  };

  const start = async () => {
    if (!nicknameValid) {
      flash('err', 'Nickname 3-16 karakter olmalı (harf, rakam, alt çizgi)');
      return;
    }
    if (blocked) {
      flash('err', config?.message ?? 'Launcher devre dışı');
      return;
    }
    if (update?.mandatory) {
      flash('err', 'Önce zorunlu güncellemeyi kurmalısın');
      return;
    }
    persist({ nickname, versionId, memoryGb });
    rememberAccount(nickname);
    setFailure(null);
    setSamples([]);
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
    setPhase('running');
    const result = await bridge.launch({ nickname, versionId, memoryGb });
    if (!result.ok) {
      setPhase('failed');
      setFailure(result.error ?? 'Başlatma başarısız');
    }
  };

  const cancel = async () => {
    await bridge.cancelLaunch();
    setPhase('failed');
    setFailure('İndirme iptal edildi');
  };

  const refreshConfig = async () => {
    const resolved = await bridge.getConfig(true);
    setConfig(resolved);
    await refreshStatus(true);
    flash(resolved.playBlocked ? 'err' : 'ok', resolved.message);
  };

  const runUpdateRef = useRef<null | (() => Promise<void>)>(null);

  // Windows bildirimine tıklanınca güncelleme indirmesi otomatik başlar.
  useEffect(() => {
    if (!bridge.preview) {
      const off = bridge.onUpdatePrompt(() => {
        setUpdateState((state) => {
          if (state === 'idle') void runUpdateRef.current?.();
          return state;
        });
      });
      return off;
    }
    return undefined;
  }, [bridge]);

  const runUpdate = async () => {
    if (!update) return;
    setUpdateState('downloading');
    setUpdateProgress({ received: 0, total: update.manifest.windows.size, bytesPerSecond: 0 });
    const res = await bridge.downloadUpdate(update.manifest);
    if (!res.ok || !res.path) {
      setUpdateState('idle');
      flash('err', res.error ?? 'Güncelleme indirilemedi');
      return;
    }
    setUpdatePath(res.path);
    setUpdateState('ready');
    flash('ok', 'Güncelleme indirildi ve SHA256 doğrulandı');
  };

  useEffect(() => {
    runUpdateRef.current = runUpdate;
  }, [runUpdate]);

  const installUpdate = async () => {
    if (!updatePath) return;
    setUpdateState('installing');
    const res = await bridge.installUpdate(updatePath);
    if (!res.ok) {
      setUpdateState('ready');
      flash('err', res.error ?? 'Kurulum başlatılamadı');
    }
  };

  const news = cfg?.announcements ?? [];
  const activeNews = news.find((n) => n.id === openNews) ?? null;

  // ── Splash ───────────────────────────────────────────────
  if (!booted) {
    return (
      <div className="app boot-screen">
        <Embers />
        <div className="boot-grid" aria-hidden />
        <div className="boot-inner">
          <div className="boot-mark">
            <span className="boot-halo" aria-hidden />
            <img src="./lastmc-fox.png" alt="" className="boot-logo" />
          </div>
          <div className="boot-word">
            LAST<span>MC</span>
          </div>
          <div className="boot-sub">SUNUCU API</div>
          <div className="boot-bar">
            <span />
          </div>
          <div className="boot-steps" aria-hidden>
            <i className="on" />
            <i />
            <i />
          </div>
          <div className="boot-hint">istemci hazırlanıyor</div>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <Embers />
      <div className="app-noise" aria-hidden />

      <header className="chrome">
        <div className="chrome-brand">
          <img src="./lastmc-fox.png" alt="" />
          <div className="chrome-word">
            LAST<span>MC</span>
          </div>
        </div>
        <div className="chrome-right">
          <span className={`signal signal-${statusTone}`}>
            <i />
            {config?.state === 'fresh'
              ? 'sunucu bağlı'
              : config?.state === 'disabled'
                ? 'devre dışı'
                : config?.state === 'bundled'
                  ? 'çevrimdışı'
                  : config?.state === 'cache_valid' || config?.state === 'cache_expired'
                    ? 'önbellek'
                    : config
                      ? 'çevrimdışı'
                      : 'bağlanıyor'}
          </span>
          <button className="winbtn" onClick={() => void refreshConfig()} title="Yenile">
            <IconRefresh size={15} />
          </button>
          <button className="winbtn" onClick={() => bridge.minimize()} title="Küçült">
            <IconMinus size={15} />
          </button>
          <button className="winbtn winbtn-close" onClick={() => bridge.close()} title="Kapat">
            <IconClose size={15} />
          </button>
        </div>
      </header>

      <div className="shell">
        <nav className="rail" aria-label="Bölümler">
          <button className={view === 'home' ? 'is-active' : ''} onClick={() => setView('home')} title="Ana ekran">
            <IconHome size={19} />
            <span>Oyna</span>
          </button>
          <button className={view === 'news' ? 'is-active' : ''} onClick={() => setView('news')} title="Duyurular">
            <IconNews size={19} />
            <span>Duyuru</span>
            {news.length > 0 && <em className="rail-badge">{news.length}</em>}
          </button>
          <button className={view === 'settings' ? 'is-active' : ''} onClick={() => setView('settings')} title="Ayarlar">
            <IconSettings size={19} />
            <span>Ayar</span>
          </button>
          <div className="rail-spacer" />
          {cfg?.links.discord && (
            <button className="rail-ghost" onClick={() => void bridge.openLink(cfg.links.discord!)} title="Discord">
              <IconDiscord size={18} />
            </button>
          )}
          {cfg?.links.website && (
            <button className="rail-ghost" onClick={() => void bridge.openLink(cfg.links.website!)} title="Website">
              <IconGlobe size={18} />
            </button>
          )}
        </nav>

        <main className="stage">
          {view === 'home' && (
            <>
              <section className="hero">
                <div className="hero-bg" aria-hidden />
                <div className="hero-content">
                  <img className="hero-logo" src={cfg?.branding.logoUrl ?? './lastmc-logo.png'} alt="LastMC" />
                  <div className="hero-tagline">
                    {(cfg?.branding.serverName ?? 'SUNUCU API').toUpperCase()} · PAPER{' '}
                    {versionId || cfg?.defaultVersion || '1.21.11'} · VIAVERSION
                  </div>
                  <div className="telemetry">
                    <button className="tele-cell tele-address" onClick={() => void copyAddress()}>
                      <span className="tele-label">sunucu</span>
                      <span className="tele-value mono">
                        {cfg ? `${cfg.server.host}` : '—'}
                        <IconCopy size={13} />
                      </span>
                    </button>
                    <div className="tele-cell" title={status?.error ?? ''}>
                      <span className="tele-label">sunucu durumu</span>
                      <span className={`tele-value ${status?.online ? 'is-online' : statusUnknown ? 'is-unknown' : 'is-offline'}`}>
                        <i className="dot" />
                        {statusLoading && !status
                          ? 'sorgulanıyor'
                          : status?.online
                            ? 'çevrimiçi'
                            : statusUnknown
                              ? 'sorgulanamadı'
                              : 'kapalı'}
                      </span>
                    </div>
                    <div className="tele-cell">
                      <span className="tele-label">oyuncu</span>
                      <span className="tele-value mono">
                        {status?.players ? `${status.players.online} / ${status.players.max}` : '—'}
                      </span>
                    </div>
                    <div className="tele-cell">
                      <span className="tele-label">ping</span>
                      <span className="tele-value mono">{status?.latencyMs ? `${status.latencyMs} ms` : '—'}</span>
                    </div>
                    <div className="tele-cell">
                      <span className="tele-label">sürüm</span>
                      <span className="tele-value mono">{status?.version ?? versionId ?? '—'}</span>
                    </div>
                  </div>
                </div>
                <div className="hero-mark" aria-hidden>
                  <img src="./lastmc-fox.png" alt="" />
                </div>
              </section>

              {cfg?.notice && cfg.notice.title && (
                <div className={`banner banner-${cfg.notice.severity}`}>
                  <IconAlert size={16} />
                  <div>
                    <strong>{cfg.notice.title}</strong>
                    <p>{cfg.notice.message}</p>
                  </div>
                </div>
              )}

              {update && (
                <div className="banner banner-update">
                  <IconDownload size={16} />
                  <div>
                    <strong>
                      Launcher güncellemesi {update.manifest.version}
                      {update.mandatory ? ' (zorunlu)' : ''}
                    </strong>
                    <p>{update.manifest.release_notes?.slice(0, 160) || 'Yeni sürüm hazır.'}</p>
                  </div>
                  <div className="banner-actions">
                    {updateState === 'idle' && <button className="btn btn-ghost" onClick={() => void runUpdate()}>İndir</button>}
                    {updateState === 'downloading' && (
                      <span className="mono small">
                        {fmtBytes(updateProgress?.received ?? 0)} / {fmtBytes(updateProgress?.total ?? 0)}
                      </span>
                    )}
                    {updateState === 'ready' && <button className="btn btn-accent" onClick={() => void installUpdate()}>Kur ve yenile</button>}
                    {updateState === 'installing' && <span className="mono small">kurulum başlatılıyor…</span>}
                  </div>
                </div>
              )}

              <div className="play-area">
                <section className="play-panel">
                  <div className="field-block">
                    <label htmlFor="nick">nickname</label>
                    <div className={`nick-input ${nickname && !nicknameValid ? 'is-bad' : ''}`}>
                      <span className="nick-avatar">
                        {nickname ? nickname.slice(0, 1).toUpperCase() : <img src="./lastmc-fox.png" alt="" />}
                      </span>
                      <input
                        id="nick"
                        value={nickname}
                        maxLength={16}
                        placeholder="nicknameini yaz"
                        autoComplete="off"
                        spellCheck={false}
                        autoFocus={!nickname}
                        disabled={phase === 'running'}
                        title="Minecraft hesabı gerekmez; bu isimle sunucuya girersin"
                        onChange={(e) => setNickname(e.target.value.replace(/[^A-Za-z0-9_]/g, ''))}
                        onBlur={() => persist({ nickname })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && canPlay && phase !== 'running') void start();
                        }}
                      />
                      <span className="nick-count">{nickname.length}/16</span>
                    </div>
                    {nickname && !nicknameValid && <small className="hint bad">3-16 karakter · harf, rakam, alt çizgi</small>}
                    {!nickname && <small className="hint">Hesap/şifre yok — bu isim oyunda görünecek, bir sonraki açılışta hatırlanır.</small>}
                    <div className="accounts">
                      {accounts.map((account) => (
                        <button
                          key={account}
                          className={`account-chip ${account === nickname ? 'is-active' : ''}`}
                          onClick={() => switchAccount(account)}
                          title={`${account} ile oyna`}
                        >
                          {account}
                          <span
                            className="x"
                            role="button"
                            aria-label={`${account} hesabını kaldır`}
                            onClick={(e) => {
                              e.stopPropagation();
                              forgetAccount(account);
                            }}
                          >
                            ×
                          </span>
                        </button>
                      ))}
                      {nicknameValid && !accounts.includes(nickname) && (
                        <button className="account-add" onClick={() => rememberAccount(nickname)}>
                          + {nickname} hesabını kaydet
                        </button>
                      )}
                      {accounts.length === 0 && !nicknameValid && (
                        <span className="accounts-empty">alt hesap yok — nickname yaz, kaydet, tek tıkla geç</span>
                      )}
                    </div>
                  </div>

                  <div className="field-block">
                    <label>sürüm</label>
                    <div className="seg-row">
                      {cfg?.versions.map((v) => (
                        <button
                          key={v.id}
                          className={`seg ${versionId === v.id ? 'is-active' : ''}`}
                          disabled={phase === 'running'}
                          onClick={() => useVersion(v.id)}
                        >
                          {v.label}
                          {v.recommended && <em>önerilen</em>}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="field-block">
                    <label>
                      ram
                      <span className="label-note">
                        sistem {Math.round(memory.totalMb / 1024)} GB · boş {Math.round(memory.freeMb / 1024)} GB
                      </span>
                    </label>
                    <div className="seg-row">
                      {ramOptions.map((gb) => (
                        <button
                          key={gb}
                          className={`seg seg-ram ${memoryGb === gb ? 'is-active' : ''} ${gb > safeMaxGb ? 'is-risky' : ''}`}
                          disabled={phase === 'running'}
                          onClick={() => useRam(gb)}
                        >
                          {gb}
                          <em>gb</em>
                        </button>
                      ))}
                    </div>
                    {ramRisky && (
                      <small className="hint warn">
                        {memoryGb} GB bu bilgisayar için yüksek; önerilen üst sınır {safeMaxGb} GB.
                      </small>
                    )}
                  </div>

                  <div className="runtime-row">
                    {javaTooOld || javaMissing ? (
                      <button className="chip-state chip-bad chip-action" onClick={() => void installJava()} disabled={javaBusy}>
                        {javaBusy ? 'java kuruluyor…' : `java ${java?.required ?? 21} kur`}
                      </button>
                    ) : (
                      <span className="chip-state chip-ok">
                        {java === null ? 'java kontrol ediliyor' : `java ${java.major}`}
                      </span>
                    )}
                    {cfg?.resourcePack?.active && (
                      <span className="chip-state">paket {cfg.resourcePack.version}</span>
                    )}
                    {status?.srv && <span className="chip-state">srv</span>}
                  </div>
                </section>

                <aside className="launch-column">
                  <button
                    className={`launch-btn ${!canPlay ? 'is-disabled' : ''} ${phase === 'running' ? 'is-busy' : ''}`}
                    disabled={!canPlay || phase === 'running'}
                    onClick={() => void start()}
                  >
                    <span className="launch-glint" aria-hidden />
                    <span className="launch-label">
                      {phase === 'running' ? 'HAZIRLANIYOR' : blocked ? 'DEVRE DIŞI' : update?.mandatory ? 'GÜNCELLE' : 'OYNA'}
                    </span>
                    <span className="launch-sub mono">
                      {versionId || 'sürüm yok'} · {memoryGb} GB
                    </span>
                  </button>

                  <div className="launch-meta">
                    <div>
                      <span className="meta-k">sunucu</span>
                      <span className="meta-v mono">{cfg ? cfg.server.host : '—'}</span>
                    </div>
                    <div>
                      <span className="meta-k">paket</span>
                      <span className="meta-v mono">{cfg?.resourcePack?.active ? cfg.resourcePack.fileName : 'yok'}</span>
                    </div>
                    <div>
                      <span className="meta-k">config</span>
                      <span className="meta-v mono">
                        {config?.state ?? '—'}
                        {config?.ageHours ? ` · ${Math.round(config.ageHours)}s` : ''}
                      </span>
                    </div>
                  </div>

                  {blocked && <div className="inline-error">{config?.message}</div>}

                  {news.length > 0 && (
                    <button className="news-teaser" onClick={() => setOpenNews(news[0]!.id)}>
                      <span className="teaser-k">son duyuru</span>
                      <span className="teaser-t">{news[0]!.title}</span>
                      <IconArrow size={15} />
                    </button>
                  )}
                </aside>
              </div>

              <section className="strip">
                {news.slice(0, 3).map((n) => (
                  <button key={n.id} className="strip-card" onClick={() => setOpenNews(n.id)}>
                    <span className="strip-art">
                      {n.imageUrl ? <img src={n.imageUrl} alt="" /> : <span className="strip-art-ph" />}
                    </span>
                    <span className="strip-body">
                      <strong>{n.title}</strong>
                      <em>{n.description || 'devamını oku'}</em>
                    </span>
                  </button>
                ))}
                {news.length === 0 && <div className="strip-empty">Henüz duyuru yok.</div>}
              </section>
            </>
          )}

          {view === 'news' && (
            <section className="page">
              <header className="page-head">
                <h2>Duyurular</h2>
                <p>{news.length} yayında · son güncelleme {cfg ? new Date(cfg.updatedAt).toLocaleDateString('tr-TR') : '—'}</p>
              </header>
              <div className="news-grid">
                {news.map((n) => (
                  <button key={n.id} className="news-card" onClick={() => setOpenNews(n.id)}>
                    <span className="news-art">
                      {n.imageUrl ? <img src={n.imageUrl} alt="" /> : <span className="news-art-ph" />}
                    </span>
                    <span className="news-body">
                      <strong>{n.title}</strong>
                      <em>{n.description}</em>
                      <span className="news-date mono">
                        {n.startsAt ? new Date(n.startsAt).toLocaleDateString('tr-TR') : new Date(n.updatedAt).toLocaleDateString('tr-TR')}
                      </span>
                    </span>
                  </button>
                ))}
                {news.length === 0 && <div className="strip-empty">Henüz duyuru yok.</div>}
              </div>
            </section>
          )}

          {view === 'settings' && (
            <section className="page">
              <header className="page-head">
                <h2>Ayarlar</h2>
                <p>Bu ayarlar yalnızca bu bilgisayarda geçerlidir.</p>
              </header>

              <div className="settings-block">
                <div className="settings-title">java</div>
                <div className="settings-row">
                  <div>
                    <strong>Java yolu</strong>
                    <em>
                      {java ? `gerekli: ${java.required} · bulunan: ${java.major ?? 'yok'}` : 'kontrol ediliyor'}
                      {java?.version ? ` (${java.version})` : ''}
                    </em>
                  </div>
                  <select
                    value={settings.javaPath ?? ''}
                    onChange={(e) => {
                      const value = e.target.value || null;
                      persist({ javaPath: value });
                      if (versionId) void bridge.detectJava(versionId).then((r) => setJava({ required: r.required, major: r.java?.major ?? null, version: r.java?.version ?? null }));
                    }}
                  >
                    <option value="">otomatik (sistem)</option>
                    {javaList.available.map((j) => (
                      <option key={j.path} value={j.path}>
                        Java {j.major} — {j.version}
                      </option>
                    ))}
                  </select>
                  <button className="ghost-btn" onClick={() => void installJava()} disabled={javaBusy || !versionId}>
                    {javaBusy ? 'kuruluyor…' : `Java ${java?.required ?? 21} kur`}
                  </button>
                </div>
                <small className="hint">
                  Java yoksa OYNA'ya bastığında launcher resmi Temurin JRE'yi indirip kurar; elle kurulum gerekmez.
                </small>
              </div>

              <div className="settings-block">
                <div className="settings-title">hesaplar</div>
                <div className="settings-row">
                  <div>
                    <strong>Kayıtlı nickname'ler</strong>
                    <em>Alt hesaplar arasında tek tıkla geç; şifre yok, isim yeterli.</em>
                  </div>
                  <button className="btn btn-ghost" onClick={() => rememberAccount(nickname)} disabled={!nicknameValid}>
                    + mevcut nickname'i kaydet
                  </button>
                </div>
                {accounts.length === 0 && <div className="settings-row"><em>Henüz kayıtlı hesap yok.</em></div>}
                {accounts.map((account) => (
                  <div className="settings-row" key={account}>
                    <div>
                      <strong>{account}</strong>
                      <em>{account === nickname ? 'şu an seçili' : 'kullanmak için seç'}</em>
                    </div>
                    <span style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-ghost" onClick={() => switchAccount(account)} disabled={account === nickname}>
                        Seç
                      </button>
                      <button className="btn btn-ghost" onClick={() => forgetAccount(account)}>
                        <IconTrash size={14} />
                      </button>
                    </span>
                  </div>
                ))}
              </div>

              <div className="settings-block">
                <div className="settings-title">dosyalar</div>
                <div className="settings-row">
                  <div>
                    <strong>Oyun klasörü</strong>
                    <em>modlar, kaynak paketleri, loglar</em>
                  </div>
                  <button className="btn btn-ghost" onClick={() => void bridge.openPath('game')}>
                    <IconFolder size={15} /> Aç
                  </button>
                </div>
                <div className="settings-row">
                  <div>
                    <strong>Launcher logları</strong>
                    <em>hata ayıklama için</em>
                  </div>
                  <button className="btn btn-ghost" onClick={() => void bridge.openPath('logs')}>
                    <IconFolder size={15} /> Aç
                  </button>
                </div>
                <div className="settings-row">
                  <div>
                    <strong>Önbelleği temizle</strong>
                    <em>indirilen kaynak paketleri ve geçici dosyalar</em>
                  </div>
                  <button
                    className="btn btn-ghost"
                    onClick={() =>
                      void bridge.clearCache().then(() => flash('ok', 'Önbellek temizlendi'))
                    }
                  >
                    <IconTrash size={15} /> Temizle
                  </button>
                </div>
              </div>

              <div className="settings-block">
                <div className="settings-title">güncelleme</div>
                <div className="settings-row">
                  <div>
                    <strong>Launcher sürümü</strong>
                    <em>{update ? `yeni sürüm: ${update.manifest.version}` : 'güncel görünüyor'}</em>
                  </div>
                  {update ? (
                    <button className="btn btn-accent" onClick={() => void runUpdate()}>
                      <IconDownload size={15} /> İndir
                    </button>
                  ) : (
                    <button
                      className="btn btn-ghost"
                      onClick={() =>
                        void bridge.checkUpdate().then((r) => {
                          if (r.decision?.kind === 'up_to_date') flash('ok', 'En güncel sürümdesin');
                          else if (r.decision?.manifest) setUpdate({ manifest: r.decision.manifest, mandatory: r.decision.kind === 'mandatory' });
                          else flash('info', 'Güncelleme sunucusuna ulaşılamadı');
                        })
                      }
                    >
                      <IconRefresh size={15} /> Kontrol et
                    </button>
                  )}
                </div>
              </div>

              <div className="settings-block">
                <div className="settings-title">hakkında</div>
                <div className="settings-row">
                  <div>
                    <strong>LastMC Launcher</strong>
                    <em>
                      {cfg ? `${cfg.versions.length} sürüm · ${cfg.server.host}` : '—'}
                      {bridge.preview ? ' · önizleme modu' : ''}
                    </em>
                  </div>
                  <span className="mono small">{config?.state ?? '—'}</span>
                </div>
              </div>
            </section>
          )}
        </main>
      </div>

      <nav className="tabbar">
        <button className={view === 'home' ? 'is-active' : ''} onClick={() => setView('home')}>
          <IconHome size={18} />
          <span>Oyna</span>
        </button>
        <button className={view === 'news' ? 'is-active' : ''} onClick={() => setView('news')}>
          <IconNews size={18} />
          <span>Duyuru</span>
        </button>
        <button className={view === 'settings' ? 'is-active' : ''} onClick={() => setView('settings')}>
          <IconSettings size={18} />
          <span>Ayar</span>
        </button>
      </nav>

      {(phase === 'running' || phase === 'launched' || phase === 'failed') && (
        <div className="overlay">
          <div className="overlay-card">
            <header className="overlay-head">
              <div>
                <span className="overlay-kicker">{phase === 'launched' ? 'hazır' : phase === 'failed' ? 'durdu' : 'kurulum'}</span>
                <h3>{versionId || 'Minecraft'}</h3>
              </div>
              <div className="ring-wrap">
                <svg width="84" height="84" viewBox="0 0 84 84" className="ring" aria-hidden>
                  <defs>
                    <linearGradient id="emberGrad" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#ffb072" />
                      <stop offset="55%" stopColor="#ff5c1a" />
                      <stop offset="100%" stopColor="#c2200d" />
                    </linearGradient>
                  </defs>
                  <circle className="ring-bg" cx="42" cy="42" r="34" fill="none" strokeWidth="6" />
                  <circle
                    className="ring-fg"
                    cx="42"
                    cy="42"
                    r="34"
                    fill="none"
                    strokeWidth="6"
                    strokeDasharray={2 * Math.PI * 34}
                    strokeDashoffset={2 * Math.PI * 34 * (1 - Math.min(100, progress?.percent ?? 0) / 100)}
                  />
                </svg>
                <span className="overlay-pct mono">{Math.floor(progress?.percent ?? 0)}%</span>
              </div>
            </header>

            <div className="stage-track">
              {STAGE_ORDER.map((stage) => {
                const currentIndex = STAGE_ORDER.indexOf((progress?.stage ?? 'checking') as (typeof STAGE_ORDER)[number]);
                const index = STAGE_ORDER.indexOf(stage);
                const done = phase === 'launched' || index < currentIndex;
                const active = index === currentIndex && phase === 'running';
                return (
                  <div key={stage} className={`stage-step ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}`}>
                    <span className="stage-dot">{done ? <IconCheck size={11} /> : null}</span>
                    <span className="stage-name">{STAGE_LABEL[stage]}</span>
                  </div>
                );
              })}
            </div>

            <div className="bar">
              <span style={{ width: `${Math.min(100, progress?.percent ?? 0)}%` }} />
            </div>

            <div className="overlay-stats">
              <div>
                <span className="meta-k">dosya</span>
                <span className="meta-v mono">
                  {progress?.filesDone ?? 0} / {progress?.filesTotal ?? 0}
                </span>
              </div>
              <div>
                <span className="meta-k">veri</span>
                <span className="meta-v mono">
                  {fmtBytes(progress?.bytesReceived ?? 0)} / {fmtBytes(progress?.bytesTotal ?? 0)}
                </span>
              </div>
              <div>
                <span className="meta-k">hız</span>
                <span className="meta-v mono">{fmtSpeed(progress?.bytesPerSecond ?? 0)}</span>
              </div>
            </div>

            {samples.length > 2 && (
              <svg className="spark" viewBox="0 0 300 44" preserveAspectRatio="none" aria-hidden>
                <polyline
                  points={samples
                    .map((value, index) => {
                      const max = Math.max(...samples, 1);
                      const x = (index / (samples.length - 1)) * 300;
                      const y = 42 - (value / max) * 38;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                />
              </svg>
            )}

            <div className="overlay-msg">{failure ?? progress?.message ?? 'Hazırlanıyor'}</div>

            <footer className="overlay-foot">
              {phase === 'running' && (
                <button className="btn btn-ghost" onClick={() => void cancel()}>
                  İptal
                </button>
              )}
              {phase === 'launched' && (
                <>
                  <button className="btn btn-ghost" onClick={() => void bridge.openPath('logs')}>
                    <IconFolder size={15} /> Loglar
                  </button>
                  <button
                    className="btn btn-accent"
                    onClick={() => {
                      setPhase('idle');
                      setProgress(null);
                    }}
                  >
                    Tamam
                  </button>
                </>
              )}
              {phase === 'failed' && (
                <>
                  <button className="btn btn-ghost" onClick={() => setPhase('idle')}>
                    Kapat
                  </button>
                  <button className="btn btn-accent" onClick={() => void start()}>
                    Tekrar dene
                  </button>
                </>
              )}
            </footer>
          </div>
        </div>
      )}

      {activeNews && (
        <div className="modal-scrim" onClick={() => setOpenNews(null)}>
          <article className="news-modal" onClick={(e) => e.stopPropagation()}>
            {activeNews.imageUrl && <img className="news-modal-art" src={activeNews.imageUrl} alt="" />}
            <div className="news-modal-body">
              <h3>{activeNews.title}</h3>
              <p className="news-modal-date mono">
                {new Date(activeNews.updatedAt).toLocaleString('tr-TR')}
              </p>
              <p>{activeNews.description}</p>
            </div>
            <button className="news-modal-close" onClick={() => setOpenNews(null)} aria-label="Kapat">
              <IconClose size={16} />
            </button>
          </article>
        </div>
      )}

      {toast && <div className={`toast toast-${toast.kind}`}>{toast.text}</div>}
    </div>
  );
}
