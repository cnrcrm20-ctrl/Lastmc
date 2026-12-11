import { useState } from 'react';
import type { ResourcePack } from '@lastmc/contracts';
import { apiSend, PanelApiError } from '../api';
import type { Overview } from '../types';
import { Button, Card, Field, Toggle, useToast } from '../ui';

async function sha256OfFile(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function PackSection({ overview, onChange }: { overview: Overview; onChange: (n: Overview) => void }) {
  const toast = useToast();
  const pack = overview.resourcePack;
  const [enabled, setEnabled] = useState(Boolean(pack));
  const [url, setUrl] = useState(pack?.url ?? '');
  const [fileName, setFileName] = useState(pack?.fileName ?? '');
  const [sha256, setSha256] = useState(pack?.sha256 ?? '');
  const [version, setVersion] = useState(pack?.version ?? '1');
  const [description, setDescription] = useState(pack?.description ?? '');
  const [active, setActive] = useState(pack?.active ?? true);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      if (!enabled) {
        const res = await apiSend<{ resourcePack: null }>('/api/v1/admin/resource-pack', 'PUT', { pack: null });
        onChange({ ...overview, resourcePack: res.resourcePack });
        toast.push('ok', 'Kaynak paketi kaldırıldı');
        return;
      }
      if (!/^[a-f0-9]{64}$/i.test(sha256)) {
        toast.push('err', 'SHA256 64 karakterlik hex olmalı');
        return;
      }
      if (!url.trim() || !fileName.trim()) {
        toast.push('err', 'URL ve dosya adı zorunlu');
        return;
      }
      const res = await apiSend<{ resourcePack: ResourcePack }>('/api/v1/admin/resource-pack', 'PUT', {
        pack: {
          url: url.trim(),
          fileName: fileName.trim(),
          sha256: sha256.toLowerCase(),
          version: version.trim() || '1',
          active,
          description,
          updatedAt: new Date().toISOString(),
        },
      });
      onChange({ ...overview, resourcePack: res.resourcePack });
      toast.push('ok', 'Kaynak paketi kaydedildi');
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Kaydedilemedi');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Gens PvP kaynak paketi" subtitle="SHA256 doğrulanmayan paket launcher tarafından kullanılmaz.">
      <Toggle checked={enabled} onChange={setEnabled} label="Kaynak paketi kullanılsın" />

      {enabled && (
        <>
          <Field label="İndirme URL" hint="https:// ile başlamalı">
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://cdn.lastmc.com.tr/pack.zip" />
          </Field>
          <div className="grid-2">
            <Field label="Dosya adı">
              <input value={fileName} onChange={(e) => setFileName(e.target.value)} placeholder="genspvp-pack.zip" />
            </Field>
            <Field label="Paket sürümü">
              <input value={version} onChange={(e) => setVersion(e.target.value)} placeholder="1.4" />
            </Field>
          </div>
          <Field label="SHA256" hint="dosyayı seçerek otomatik hesaplayabilirsiniz">
            <div className="upload-row">
              <input value={sha256} onChange={(e) => setSha256(e.target.value)} maxLength={64} />
              <input
                type="file"
                accept=".zip,application/zip"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setFileName((prev) => prev || file.name);
                  void sha256OfFile(file).then((hash) => {
                    setSha256(hash);
                    toast.push('ok', 'SHA256 hesaplandı');
                  });
                }}
              />
            </div>
          </Field>
          <Field label="Açıklama">
            <textarea
              rows={2}
              value={description}
              maxLength={2000}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <Toggle checked={active} onChange={setActive} label="Aktif (launcher kullanıcıya sunsun)" />
        </>
      )}

      <div className="actions">
        <Button onClick={() => void save()} loading={busy}>Kaydet</Button>
      </div>
    </Card>
  );
}
