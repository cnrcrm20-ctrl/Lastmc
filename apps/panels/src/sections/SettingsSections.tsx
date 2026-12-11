import { useState } from 'react';
import { apiSend, PanelApiError } from '../api';
import type { Overview } from '../types';
import { Button, Card, Field, Toggle, useToast } from '../ui';

interface Props {
  overview: Overview;
  onChange: (next: Overview) => void;
}

async function saveSettings(
  overview: Overview,
  patch: Record<string, unknown>,
  onChange: (n: Overview) => void,
): Promise<string[]> {
  const res = await apiSend<{ settings: Overview['settings']; changed: string[] }>(
    '/api/v1/admin/settings',
    'PUT',
    patch,
  );
  onChange({ ...overview, settings: res.settings });
  return res.changed;
}

/** Genel: durum (kill switch), bakım modu, bilgilendirme. */
export function GeneralSection({ overview, onChange }: Props) {
  const toast = useToast();
  const { settings } = overview;
  const canStatus = overview.capabilities.canChangeStatus;
  const [notice, setNotice] = useState(settings.notice ?? { title: '', message: '', severity: 'info' as const });
  const [busy, setBusy] = useState<string | null>(null);

  const setStatus = async (status: Overview['settings']['status']) => {
    if (status === 'disabled' && !window.confirm('Launcher tüm kullanıcılar için devre dışı bırakılsın mı?')) return;
    setBusy(status);
    try {
      await saveSettings(overview, { status }, onChange);
      toast.push('ok', status === 'disabled' ? 'Launcher devre dışı bırakıldı' : 'Durum güncellendi');
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Durum güncellenemedi');
    } finally {
      setBusy(null);
    }
  };

  const saveNotice = async () => {
    setBusy('notice');
    try {
      await saveSettings(overview, { notice: notice.title ? notice : null }, onChange);
      toast.push('ok', 'Bilgilendirme kaydedildi');
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Kaydedilemedi');
    } finally {
      setBusy(null);
    }
  };

  const saveMaintenance = async (value: boolean) => {
    try {
      await saveSettings(overview, { maintenance: value }, onChange);
      toast.push('ok', value ? 'Bakım modu açıldı' : 'Bakım modu kapatıldı');
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Kaydedilemedi');
    }
  };

  return (
    <>
      <Card title="Launcher durumu" subtitle="Bu ayar yeni EXE gerektirmeden tüm kullanıcılara uygulanır.">
        {canStatus ? (
          <div className="status-grid">
            {(
              [
                { id: 'active', title: 'Aktif', desc: 'Launcher normal çalışır.' },
                { id: 'warning', title: 'Uyarı', desc: 'Çalışır, kullanıcıya bilgilendirme gösterilir.' },
                { id: 'disabled', title: 'Kapalı', desc: 'OYNA kilitlenir, oyun başlatılamaz.' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                className={`status-card status-${s.id} ${settings.status === s.id ? 'is-active' : ''}`}
                onClick={() => void setStatus(s.id)}
                disabled={busy !== null}
              >
                <strong>{s.title}</strong>
                <span>{s.desc}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="muted">Bu ayar yalnızca owner panelinden yönetilir.</p>
        )}
        {canStatus && (
          <div className="row-gap">
            <Toggle
              checked={settings.maintenance}
              onChange={(v) => void saveMaintenance(v)}
              label="Bakım modu (kullanıcı bilgilendirmesi gösterilir)"
            />
          </div>
        )}
      </Card>

      <Card title="Bilgilendirme mesajı" subtitle="Seçili durumda launcher ana ekranında gösterilir.">
        <div className="grid-2">
          <Field label="Başlık">
            <input value={notice.title} maxLength={120} onChange={(e) => setNotice({ ...notice, title: e.target.value })} />
          </Field>
          <Field label="Seviye">
            <select
              value={notice.severity}
              onChange={(e) => setNotice({ ...notice, severity: e.target.value as typeof notice.severity })}
            >
              <option value="info">Bilgi</option>
              <option value="warning">Uyarı</option>
              <option value="critical">Kritik</option>
            </select>
          </Field>
        </div>
        <Field label="Mesaj">
          <textarea
            rows={3}
            maxLength={2000}
            value={notice.message}
            onChange={(e) => setNotice({ ...notice, message: e.target.value })}
          />
        </Field>
        <div className="actions">
          <Button onClick={() => void saveNotice()} loading={busy === 'notice'}>
            Kaydet
          </Button>
        </div>
      </Card>
    </>
  );
}

/** Sunucu: adres/port, RAM, varsayılan sürüm, önbellek, bağlantılar. */
export function ServerSection({ overview, onChange }: Props) {
  const toast = useToast();
  const { settings, versions, capabilities } = overview;
  const [host, setHost] = useState(settings.server.host);
  const [port, setPort] = useState(String(settings.server.port));
  const [memoryOptions, setMemoryOptions] = useState(settings.memory.options.join(', '));
  const [memoryDefault, setMemoryDefault] = useState(settings.memory.default);
  const [defaultVersion, setDefaultVersion] = useState(settings.defaultVersion ?? '');
  const [ttl, setTtl] = useState(settings.cache.ttlHours);
  const [manifestUrl, setManifestUrl] = useState(settings.update.manifestUrl ?? '');
  const [discord, setDiscord] = useState(settings.links.discord ?? '');
  const [website, setWebsite] = useState(settings.links.website ?? '');
  const [busy, setBusy] = useState(false);

  const isOwner = capabilities.editableSettings.includes('status');
  const activeVersions = versions.filter((v) => v.active);

  const save = async () => {
    const parsedOptions = memoryOptions
      .split(/[,\s]+/)
      .map((v) => Number(v))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 64);

    if (!/^[a-zA-Z0-9.-]+$/.test(host)) {
      toast.push('err', 'Sunucu adresi geçersiz (harf, rakam, nokta, tire)');
      return;
    }
    const portNum = Number(port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      toast.push('err', 'Port 1-65535 arasında olmalı');
      return;
    }
    if (parsedOptions.length === 0) {
      toast.push('err', 'En az bir RAM seçeneği girin');
      return;
    }

    const patch: Record<string, unknown> = {
      server: { host, port: portNum },
      memory: { options: parsedOptions, default: parsedOptions.includes(memoryDefault) ? memoryDefault : parsedOptions[0] },
      defaultVersion: defaultVersion || null,
      links: { discord: discord.trim() || null, website: website.trim() || null },
    };
    if (isOwner) {
      patch.cache = { ttlHours: Math.min(168, Math.max(1, Number(ttl) || 24)) };
      patch.update = { manifestUrl: manifestUrl.trim() || null };
    }

    setBusy(true);
    try {
      await saveSettings(overview, patch, onChange);
      toast.push('ok', 'Sunucu ayarları kaydedildi');
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Kaydedilemedi');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Sunucu ve başlatma ayarları">
      <div className="grid-2">
        <Field label="Sunucu adresi">
          <input value={host} onChange={(e) => setHost(e.target.value)} placeholder="oyna.lastmc.com.tr" />
        </Field>
        <Field label="Port">
          <input value={port} onChange={(e) => setPort(e.target.value)} inputMode="numeric" />
        </Field>
      </div>

      <div className="grid-2">
        <Field label="RAM seçenekleri (GB)" hint="virgülle ayırın">
          <input value={memoryOptions} onChange={(e) => setMemoryOptions(e.target.value)} placeholder="2, 3, 4, 5, 6, 7, 8" />
        </Field>
        <Field label="Varsayılan RAM (GB)">
          <input value={memoryDefault} onChange={(e) => setMemoryDefault(Number(e.target.value) || 0)} inputMode="numeric" />
        </Field>
      </div>

      <div className="grid-2">
        <Field label="Varsayılan Minecraft sürümü">
          <select value={defaultVersion} onChange={(e) => setDefaultVersion(e.target.value)}>
            <option value="">(ilk aktif sürüm)</option>
            {activeVersions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </Field>
        {isOwner && (
          <Field label="Önbellek geçerliliği (saat)" hint="1-72">
            <input value={ttl} onChange={(e) => setTtl(Number(e.target.value) || 24)} inputMode="numeric" />
          </Field>
        )}
      </div>

      <div className="grid-2">
        <Field label="Discord bağlantısı" hint="boş bırakılırsa buton gizlenir">
          <input value={discord} onChange={(e) => setDiscord(e.target.value)} placeholder="https://discord.gg/..." />
        </Field>
        <Field label="Website bağlantısı" hint="boş bırakılırsa buton gizlenir">
          <input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://..." />
        </Field>
      </div>

      {isOwner && (
        <Field label="Güncelleme manifest adresi" hint="boşsa launcher bu API'yi kullanır">
          <input value={manifestUrl} onChange={(e) => setManifestUrl(e.target.value)} placeholder="https://..." />
        </Field>
      )}

      <div className="actions">
        <Button onClick={() => void save()} loading={busy}>
          Kaydet
        </Button>
      </div>
    </Card>
  );
}
