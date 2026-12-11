import { useCallback, useEffect, useState } from 'react';
import { apiGet, apiSend, PanelApiError } from '../api';
import type { Overview } from '../types';
import { Button, Card, Spinner, StatusPill, useToast } from '../ui';

interface SetupStatus {
  storageDriver: string;
  devStorage: boolean;
  supabase?: { url: string; prefix: string; configured: boolean };
  mysql: { host: string; database: string; prefix: string };
  reachable: boolean;
  error: string | null;
  schema: { applied: string[]; pending: string[] };
  credentials: { ownerConfigured: boolean; customerConfigured: boolean };
  updateKeyConfigured: boolean;
}

export function SetupSection({ overview }: { overview: Overview }) {
  const toast = useToast();
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [plan, setPlan] = useState<{ pending: string[]; statements: string[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await apiGet<SetupStatus>('/api/v1/setup/status'));
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Durum alınamadı');
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const dryRun = async () => {
    setBusy('plan');
    try {
      const res = await apiSend<{ dryRun: boolean; pending: string[]; statements: string[] }>(
        '/api/v1/setup/migrate',
        'POST',
        { confirm: false },
      );
      setPlan({ pending: res.pending, statements: res.statements });
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Plan alınamadı');
    } finally {
      setBusy(null);
    }
  };

  const apply = async () => {
    if (!window.confirm('Yalnızca lastmc_ ön ekli tablolar oluşturulacak. Devam edilsin mi?')) return;
    setBusy('apply');
    try {
      const res = await apiSend<{ applied: string[] }>('/api/v1/setup/migrate', 'POST', { confirm: true });
      toast.push('ok', res.applied.length ? `${res.applied.length} migration uygulandı` : 'Uygulanacak migration yok');
      setPlan(null);
      await load();
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Migration başarısız');
    } finally {
      setBusy(null);
    }
  };

  if (!status) return <Spinner label="Kurulum durumu okunuyor" />;

  return (
    <>
      <Card title="Bağlantı durumu">
        <div className="kv">
          <span>Depolama</span>
          <strong>{status.storageDriver === 'mysql' ? 'MySQL' : 'Dosya (geliştirme)'}</strong>
        </div>
        <div className="kv">
          <span>MySQL hedefi</span>
          <strong className="mono">{status.mysql.host} / {status.mysql.database}</strong>
        </div>
        <div className="kv">
          <span>Tablo ön eki</span>
          <strong className="mono">{status.mysql.prefix}</strong>
        </div>
        <div className="kv">
          <span>Erişim</span>
          {status.reachable ? <StatusPill tone="ok">BAĞLI</StatusPill> : <StatusPill tone="bad">ERİŞİM YOK</StatusPill>}
        </div>
        {status.error && <p className="muted mono">{status.error}</p>}
        <div className="kv">
          <span>Owner şifresi</span>
          {status.credentials.ownerConfigured ? <StatusPill tone="ok">TANIMLI</StatusPill> : <StatusPill tone="bad">YOK</StatusPill>}
        </div>
        <div className="kv">
          <span>Sunucu şifresi</span>
          {status.credentials.customerConfigured ? <StatusPill tone="ok">TANIMLI</StatusPill> : <StatusPill tone="bad">YOK</StatusPill>}
        </div>
        <div className="kv">
          <span>Güncelleme public key</span>
          {status.updateKeyConfigured ? <StatusPill tone="ok">TANIMLI</StatusPill> : <StatusPill tone="warn">YOK</StatusPill>}
        </div>
        <p className="muted">
          API sürümü {overview.environment.version} · {overview.environment.publicOrigin}
        </p>
      </Card>

      <Card title="Veritabanı şeması" subtitle="Migration yalnızca onay verdiğinizde çalışır; mevcut tablolara dokunulmaz.">
        <div className="kv">
          <span>Uygulanmış</span>
          <strong>{status.schema.applied.length} adım</strong>
        </div>
        <div className="kv">
          <span>Bekleyen</span>
          <strong>{status.schema.pending.length} adım</strong>
        </div>

        <div className="actions actions-split">
          <Button variant="subtle" onClick={() => void dryRun()} loading={busy === 'plan'} disabled={!status.reachable}>
            Planı göster (dry-run)
          </Button>
          <Button onClick={() => void apply()} loading={busy === 'apply'} disabled={!status.reachable || status.schema.pending.length === 0}>
            Onayla ve uygula
          </Button>
        </div>

        {plan && (
          <div className="plan">
            <p className="muted">Uygulanacak adımlar: {plan.pending.join(', ') || '—'}</p>
            <pre className="code">{plan.statements.join('\n\n') || '-- yok'}</pre>
          </div>
        )}
        {status.devStorage && (
          <div className="banner banner-warn">
            Dosya deposu etkin. MySQL'e geçmek için <code>.env</code> içinde <code>STORAGE_DRIVER=mysql</code> ve bağlantı
            bilgilerini doldurup sunucuyu yeniden başlatın.
          </div>
        )}
      </Card>
    </>
  );
}
