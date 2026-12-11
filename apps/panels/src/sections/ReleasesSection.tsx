import { useState } from 'react';
import type { ReleaseRecord } from '@lastmc/contracts';
import { apiSend, apiUpload, PanelApiError } from '../api';
import type { Overview } from '../types';
import { Button, Card, Empty, Field, StatusPill, Toggle, useConfirm, useToast } from '../ui';

interface Uploaded {
  fileName: string;
  sha256: string;
  size: number;
}

export function ReleasesSection({ overview, onChange }: { overview: Overview; onChange: (n: Overview) => void }) {
  const toast = useToast();
  const { confirm, element: confirmEl } = useConfirm();
  const [releases, setReleases] = useState<ReleaseRecord[]>(overview.releases);
  const [version, setVersion] = useState('');
  const [minVersion, setMinVersion] = useState('');
  const [notes, setNotes] = useState('');
  const [mandatory, setMandatory] = useState(false);
  const [signature, setSignature] = useState('');
  const [uploaded, setUploaded] = useState<Uploaded | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const keyReady = overview.environment.updateKeyConfigured;

  const uploadExe = async (file: File) => {
    setBusy('upload');
    try {
      const res = await apiUpload<Uploaded>('/api/v1/admin/releases/upload', file);
      setUploaded(res);
      setVersion((prev) => prev || overview.environment.version);
      toast.push('ok', `Dosya yüklendi · SHA256 ${res.sha256.slice(0, 12)}…`);
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Yükleme başarısız');
    } finally {
      setBusy(null);
    }
  };

  const createDraft = async () => {
    if (!uploaded) {
      toast.push('err', 'Önce EXE dosyasını yükleyin');
      return;
    }
    if (!version.trim() || !minVersion.trim()) {
      toast.push('err', 'Sürüm ve minimum desteklenen sürüm zorunlu');
      return;
    }
    setBusy('draft');
    try {
      const res = await apiSend<{ release: ReleaseRecord }>('/api/v1/admin/releases', 'POST', {
        schemaVersion: 1,
        version: version.trim(),
        minimum_supported_version: minVersion.trim(),
        mandatory,
        release_notes: notes,
        published_at: new Date().toISOString(),
        windows: {
          url: `/media/releases/${uploaded.fileName}`,
          sha256: uploaded.sha256,
          signature: signature.trim(),
          signature_algorithm: 'ed25519',
          size: uploaded.size,
        },
        file_name: uploaded.fileName,
      });
      setReleases((prev) => [res.release, ...prev.filter((r) => r.version !== res.release.version)]);
      onChange({ ...overview, releases: [res.release, ...overview.releases] });
      toast.push('ok', 'Taslak oluşturuldu (henüz yayında değil)');
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Taslak oluşturulamadı');
    } finally {
      setBusy(null);
    }
  };

  const publish = async (v: string) => {
    if (!(await confirm(`${v} sürümü yayınlansın mı? İmza ve SHA256 doğrulanacak.`))) return;
    setBusy(v);
    try {
      const res = await apiSend<{ release: ReleaseRecord }>(`/api/v1/admin/releases/${v}/publish`, 'POST');
      setReleases((prev) => prev.map((r) => (r.version === v ? res.release : r)));
      toast.push('ok', `${v} yayınlandı`);
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Yayınlanamadı');
    } finally {
      setBusy(null);
    }
  };

  const revoke = async (v: string) => {
    if (!(await confirm(`${v} yayından çekilsin mi?`))) return;
    try {
      const res = await apiSend<{ release: ReleaseRecord }>(`/api/v1/admin/releases/${v}/revoke`, 'POST');
      setReleases((prev) => prev.map((r) => (r.version === v ? res.release : r)));
      toast.push('ok', `${v} geri çekildi`);
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Geri çekilemedi');
    }
  };

  return (
    <>
      <Card title="Yeni launcher sürümü" subtitle="Yayınlanmadan manifest'te görünmez; imza zorunludur.">
        {!keyReady && (
          <div className="banner banner-warn">
            Sunucuda <code>UPDATE_PUBLIC_KEY</code> tanımlı değil. İmza doğrulanamadığı için yayınlama yapılamaz.
          </div>
        )}
        <Field label="EXE dosyası" hint=".exe / .msi / .zip">
          <input
            type="file"
            accept=".exe,.msi,.zip"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadExe(file);
            }}
          />
        </Field>
        {uploaded && (
          <p className="muted mono">
            {uploaded.fileName} · {(uploaded.size / 1024 / 1024).toFixed(1)} MB · sha256 {uploaded.sha256}
          </p>
        )}

        <div className="grid-2">
          <Field label="Sürüm" hint="örn. 1.0.1">
            <input value={version} onChange={(e) => setVersion(e.target.value)} />
          </Field>
          <Field label="Minimum desteklenen sürüm" hint="bu sürümün altı çalışamaz">
            <input value={minVersion} onChange={(e) => setMinVersion(e.target.value)} />
          </Field>
        </div>
        <Field label="Sürüm notları">
          <textarea rows={3} value={notes} maxLength={8000} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <Field label="Ed25519 imza (base64)" hint="npm run release otomatik üretir">
          <input value={signature} onChange={(e) => setSignature(e.target.value)} className="mono" />
        </Field>
        <Toggle checked={mandatory} onChange={setMandatory} label="Zorunlu güncelleme" />
        <div className="actions">
          <Button onClick={() => void createDraft()} loading={busy === 'draft'} disabled={!uploaded}>
            Taslak oluştur
          </Button>
        </div>
      </Card>

      <Card title="Sürüm geçmişi">
        {releases.length === 0 ? (
          <Empty>Henüz sürüm yok.</Empty>
        ) : (
          <div className="release-list">
            {releases.map((r) => (
              <div className="release-row" key={r.version}>
                <div>
                  <strong>{r.version}</strong>{' '}
                  {r.status === 'published' ? (
                    <StatusPill tone="ok">YAYINDA</StatusPill>
                  ) : r.status === 'revoked' ? (
                    <StatusPill tone="bad">GERİ ÇEKİLDİ</StatusPill>
                  ) : (
                    <StatusPill tone="muted">TASLAK</StatusPill>
                  )}
                  {r.mandatory && <StatusPill tone="warn">ZORUNLU</StatusPill>}
                  <p className="muted">{r.release_notes || '—'}</p>
                  <small className="muted mono">
                    {new Date(r.published_at).toLocaleString('tr-TR')} · min {r.minimum_supported_version} ·{' '}
                    {r.windows.sha256.slice(0, 12)}…
                  </small>
                </div>
                <div className="row-actions">
                  {r.status !== 'published' && (
                    <Button variant="subtle" onClick={() => void publish(r.version)} loading={busy === r.version}>
                      Yayınla
                    </Button>
                  )}
                  {r.status === 'published' && (
                    <Button variant="danger" onClick={() => void revoke(r.version)}>Geri çek</Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      {confirmEl}
    </>
  );
}
