import { Component, useCallback, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { apiGet, apiSend, PanelApiError } from './api';
import type { MeResponse, Overview } from './types';
import { Button, Spinner, StatusPill, ToastProvider, useToast } from './ui';
import { GeneralSection, ServerSection } from './sections/SettingsSections';
import { VersionsSection } from './sections/VersionsSection';
import { AnnouncementsSection } from './sections/AnnouncementsSection';
import { PackSection } from './sections/PackSection';
import { BrandingSection } from './sections/BrandingSection';
import { ReleasesSection } from './sections/ReleasesSection';
import { DatabaseSection } from './sections/DatabaseSection';
import { SetupSection } from './sections/SetupSection';
import { DataModelSection } from './sections/DataModelSection';
import { RanksSection, StoreSection } from './sections/CommerceSections';
import { HighPrivilegeSection } from './sections/HighPrivilegeSection';

export type PanelKind = 'owner' | 'customer';

/** Beklenmedik bir hata tüm ekranı siyaha çevirmesin: mesaj + yenile. */
class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[panel] render hatası', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="boot">
          <div style={{ textAlign: 'center', maxWidth: 420, padding: 24 }}>
            <strong style={{ letterSpacing: '0.3em', fontSize: 13 }}>LASTMC</strong>
            <p className="muted" style={{ margin: '12px 0 16px' }}>
              Panel yüklenirken bir hata oluştu. Sayfayı yenilemeyi dene.
            </p>
            <button className="btn btn-primary" onClick={() => location.reload()}>
              Yenile
            </button>
            <p className="muted" style={{ fontSize: 11, marginTop: 14 }}>
              {this.state.error.message}
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const TABS: Record<PanelKind, { id: string; label: string }[]> = {
  owner: [
    { id: 'general', label: 'Genel' },
    { id: 'server', label: 'Sunucu' },
    { id: 'versions', label: 'Sürümler' },
    { id: 'announcements', label: 'Duyurular' },
    { id: 'pack', label: 'Kaynak Paketi' },
    { id: 'branding', label: 'Görseller' },
    { id: 'releases', label: 'Yayınlar' },
    { id: 'database', label: 'Veritabanı' },
    { id: 'setup', label: 'Kurulum' },
    { id: 'data', label: 'Veri Modeli' },
    { id: 'ranks', label: 'Rütbeler' },
    { id: 'store', label: 'Mağaza' },
    { id: 'privilege', label: 'Yüksek Yetki' },
  ],
  customer: [
    { id: 'general', label: 'Genel' },
    { id: 'server', label: 'Sunucu' },
    { id: 'versions', label: 'Sürümler' },
    { id: 'announcements', label: 'Duyurular' },
    { id: 'pack', label: 'Kaynak Paketi' },
    { id: 'branding', label: 'Görseller' },
    { id: 'database', label: 'Veritabanı' },
  ],
};

function LoginScreen({ panel, onDone }: { panel: PanelKind; onDone: () => void }) {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiSend('/api/v1/auth/login', 'POST', { panel, password });
      toast.push('ok', 'Giriş başarılı');
      onDone();
    } catch (err) {
      setError(err instanceof PanelApiError ? err.message : 'Giriş yapılamadı');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-shell">
      <div className="login-glow" aria-hidden />
      <form
        className="login-card"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="brand">
          <span className="brand-mark">L</span>
          <div>
            <strong>LASTMC</strong>
            <small>{panel === 'owner' ? 'YÖNETİM PANELİ' : 'SUNUCU PANELİ'}</small>
          </div>
        </div>
        <label className="field">
          <span className="field-label">Panel şifresi</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            placeholder="••••••••"
            autoComplete="current-password"
          />
        </label>
        {error && <p className="form-error">{error}</p>}
        <Button type="submit" loading={busy} disabled={!password}>
          Giriş yap
        </Button>
        <p className="login-note">
          {panel === 'owner'
            ? 'Bu panel yalnızca proje sahibi içindir. Şifre sunucu yapılandırmasında tutulur.'
            : 'Bu panel sunucu yönetimi içindir. Launcher durumu ve sürüm yayınlama bu panelde yoktur.'}
        </p>
      </form>
    </div>
  );
}

function Shell({ panel }: { panel: PanelKind }) {
  const toast = useToast();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [tab, setTab] = useState('general');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const data = await apiGet<Overview>('/api/v1/admin/overview');
      setOverview(data);
      setError(null);
    } catch (err) {
      if (err instanceof PanelApiError && err.status === 401) {
        setMe({ scope: panel, authenticated: false, configured: true, storageDriver: '', version: '' });
      } else {
        setError(err instanceof Error ? err.message : 'Panel verisi alınamadı');
      }
    }
  }, [panel]);

  useEffect(() => {
    (async () => {
      try {
        const meData = await apiGet<MeResponse>(`/api/v1/auth/me?panel=${panel}`);
        setMe(meData);
        if (meData.authenticated) await loadOverview();
      } catch {
        setMe({ scope: panel, authenticated: false, configured: true, storageDriver: '', version: '' });
      } finally {
        setLoading(false);
      }
    })();
  }, [panel, loadOverview]);

  const logout = async () => {
    try {
      await apiSend('/api/v1/auth/logout', 'POST', { panel });
    } finally {
      setMe({ scope: panel, authenticated: false, configured: true, storageDriver: '', version: '' });
      setOverview(null);
    }
  };

  if (loading) {
    return (
      <div className="boot">
        <Spinner label="Panel yükleniyor" />
      </div>
    );
  }

  if (!me?.authenticated) {
    return (
      <LoginScreen
        panel={panel}
        onDone={() => {
          void (async () => {
            const meData = await apiGet<MeResponse>(`/api/v1/auth/me?panel=${panel}`);
            setMe(meData);
            await loadOverview();
          })();
        }}
      />
    );
  }

  const tabs = TABS[panel];
  const activeTab = tabs.some((t) => t.id === tab) ? tab : 'general';

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand brand-side">
          <span className="brand-mark">L</span>
          <div>
            <strong>LASTMC</strong>
            <small>{panel === 'owner' ? 'yönetim' : 'sunucu'}</small>
          </div>
        </div>
        <nav>
          {tabs.map((t) => (
            <button
              key={t.id}
              className={`nav-item ${activeTab === t.id ? 'is-active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <span className="muted">v{overview?.environment.version ?? me.version}</span>
          <button className="link-btn" onClick={() => void logout()}>Çıkış</button>
        </div>
      </aside>

      <main className="content">
        <header className="topbar">
          <div>
            <h1>{tabs.find((t) => t.id === activeTab)?.label}</h1>
            <p className="muted">
              {panel === 'owner' ? 'Owner paneli' : 'Sunucu paneli'} ·{' '}
              {overview?.environment.storageDriver === 'mysql' ? 'MySQL bağlı' : 'dosya deposu'}
            </p>
          </div>
          <div className="topbar-right">
            {overview?.environment.devStorage && <StatusPill tone="warn">GELİŞTİRME DEPOSU</StatusPill>}
            {overview && !overview.environment.dbReachable && <StatusPill tone="bad">DB ERİŞİMİ YOK</StatusPill>}
            {overview && overview.environment.schemaPending.length > 0 && (
              <StatusPill tone="warn">ŞEMA BEKLİYOR</StatusPill>
            )}
            <StatusPill tone={overview?.settings.status === 'disabled' ? 'bad' : overview?.settings.status === 'warning' ? 'warn' : 'ok'}>
              {overview?.settings.status === 'disabled' ? 'KAPALI' : overview?.settings.status === 'warning' ? 'UYARI' : 'AKTİF'}
            </StatusPill>
          </div>
        </header>

        {error && <div className="banner banner-err">{error}</div>}
        {overview?.environment.devStorage && (
          <div className="banner banner-warn">
            Dosya deposu etkin: bu yalnızca yerel önizleme içindir. Üretimde <code>STORAGE_DRIVER=mysql</code> kullanın.
          </div>
        )}

        <div className="tab-bar">
          {tabs.map((t) => (
            <button key={t.id} className={`chip ${activeTab === t.id ? 'is-active' : ''}`} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>

        {!overview ? (
          <Spinner label="Veriler alınıyor" />
        ) : (
          <div className="sections">
            {activeTab === 'general' && <GeneralSection overview={overview} onChange={setOverview} />}
            {activeTab === 'server' && <ServerSection overview={overview} onChange={setOverview} />}
            {activeTab === 'versions' && <VersionsSection overview={overview} onChange={setOverview} />}
            {activeTab === 'announcements' && <AnnouncementsSection overview={overview} onChange={setOverview} />}
            {activeTab === 'pack' && <PackSection overview={overview} onChange={setOverview} />}
            {activeTab === 'branding' && <BrandingSection overview={overview} onChange={setOverview} />}
            {activeTab === 'releases' && panel === 'owner' && <ReleasesSection overview={overview} onChange={setOverview} />}
            {activeTab === 'database' && <DatabaseSection overview={overview} onChange={setOverview} />}
            {activeTab === 'setup' && panel === 'owner' && <SetupSection overview={overview} />}
            {activeTab === 'data' && panel === 'owner' && <DataModelSection />}
            {activeTab === 'ranks' && panel === 'owner' && <RanksSection overview={overview} onChange={setOverview} />}
            {activeTab === 'store' && panel === 'owner' && <StoreSection overview={overview} onChange={setOverview} />}
            {activeTab === 'privilege' && panel === 'owner' && <HighPrivilegeSection overview={overview} onChange={setOverview} />}
          </div>
        )}
      </main>

      <nav className="bottom-nav">
        {tabs.slice(0, 5).map((t) => (
          <button key={t.id} className={activeTab === t.id ? 'is-active' : ''} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
        <button onClick={() => setTab(tabs[tabs.length - 1]!.id)}>＋</button>
      </nav>

      <button className="hidden-logout" onClick={() => void logout()} aria-hidden />
      <span hidden>{toast ? '' : ''}</span>
    </div>
  );
}

export function App({ panel }: { panel: PanelKind }) {
  return (
    <Boundary>
      <ToastProvider>
        <Shell panel={panel} />
      </ToastProvider>
    </Boundary>
  );
}
