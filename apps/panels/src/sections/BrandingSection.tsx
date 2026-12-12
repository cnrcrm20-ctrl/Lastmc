import { useState } from 'react';
import { apiSend, apiUpload, PanelApiError } from '../api';
import type { Overview } from '../types';
import { Button, Card, Empty, Field, useToast } from '../ui';

export function BrandingSection({ overview, onChange }: { overview: Overview; onChange: (n: Overview) => void }) {
  const toast = useToast();
  const [logoUrl, setLogoUrl] = useState(overview.settings.branding.logoUrl ?? '');
  const [heroUrl, setHeroUrl] = useState(overview.settings.branding.heroUrl ?? '');
  const [serverName, setServerName] = useState(overview.settings.branding.serverName ?? '');
  const [busy, setBusy] = useState<string | null>(null);

  const upload = async (file: File, target: 'logo' | 'hero') => {
    setBusy(target);
    try {
      const res = await apiUpload<{ url: string }>('/api/v1/admin/uploads', file);
      if (target === 'logo') setLogoUrl(res.url);
      else setHeroUrl(res.url);
      toast.push('ok', 'Görsel yüklendi — kaydetmeyi unutmayın');
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Yükleme başarısız');
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    setBusy('save');
    try {
      const res = await apiSend<{ settings: Overview['settings'] }>('/api/v1/admin/settings', 'PUT', {
        branding: { logoUrl: logoUrl || null, heroUrl: heroUrl || null, serverName: serverName.trim() || null },
      });
      onChange({ ...overview, settings: res.settings });
      toast.push('ok', 'Görseller kaydedildi');
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Kaydedilemedi');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card title="Görsel kimlik" subtitle="Launcher ve panelde kullanılan logo ve arka plan.">
      <Field label="Sunucu adı" hint="launcher başlığında görünür (boşsa SUNUCU API)">
        <input value={serverName} maxLength={40} onChange={(e) => setServerName(e.target.value)} placeholder="SUNUCU API" />
      </Field>
      <div className="branding-grid">
        <div className="branding-item">
          <Field label="Logo" hint="şeffaf PNG önerilir">
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(file, 'logo');
              }}
            />
          </Field>
          <div className="preview preview-logo">
            {logoUrl ? <img src={logoUrl} alt="logo" /> : <Empty>Varsayılan logo kullanılıyor</Empty>}
          </div>
          {logoUrl && (
            <Button variant="ghost" onClick={() => setLogoUrl('')}>
              Varsayılana dön
            </Button>
          )}
        </div>

        <div className="branding-item">
          <Field label="Arka plan görseli" hint="16:9, koyu tonlar önerilir">
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(file, 'hero');
              }}
            />
          </Field>
          <div className="preview preview-hero">
            {heroUrl ? <img src={heroUrl} alt="arka plan" /> : <Empty>Varsayılan arka plan kullanılıyor</Empty>}
          </div>
          {heroUrl && (
            <Button variant="ghost" onClick={() => setHeroUrl('')}>
              Varsayılana dön
            </Button>
          )}
        </div>
      </div>

      <div className="actions">
        <Button onClick={() => void save()} loading={busy === 'save'}>Kaydet</Button>
      </div>
    </Card>
  );
}
