import { useState } from 'react';
import type { CustomerDbConfig } from '@lastmc/contracts';
import { apiSend, PanelApiError } from '../api';
import type { Overview } from '../types';
import { Button, Card, Field, StatusPill, Toggle, useToast } from '../ui';

export function DatabaseSection({ overview, onChange }: { overview: Overview; onChange: (n: Overview) => void }) {
  const toast = useToast();
  const cfg = overview.customerDb;
  const [form, setForm] = useState<CustomerDbConfig>({
    enabled: cfg.enabled,
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: '',
    ssl: cfg.ssl,
    verifyNickname: cfg.verifyNickname,
    table: cfg.table,
    nicknameColumn: cfg.nicknameColumn,
    onUnavailable: cfg.onUnavailable,
  });
  const [hasPassword, setHasPassword] = useState(cfg.hasPassword);
  const [testResult, setTestResult] = useState<{ ok: boolean; error?: string; serverVersion?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const test = async () => {
    setBusy('test');
    setTestResult(null);
    try {
      const res = await apiSend<{ ok: boolean; error?: string; serverVersion?: string }>(
        '/api/v1/admin/customer-db/test',
        'POST',
        { config: form },
      );
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, error: err instanceof PanelApiError ? err.message : 'Test başarısız' });
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    setBusy('save');
    try {
      const res = await apiSend<{ customerDb: CustomerDbConfig & { hasPassword: boolean } }>(
        '/api/v1/admin/customer-db',
        'PUT',
        form,
      );
      setHasPassword(res.customerDb.hasPassword);
      setForm((f) => ({ ...f, password: '' }));
      onChange({ ...overview, customerDb: res.customerDb });
      toast.push('ok', 'Veritabanı ayarları kaydedildi');
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'Kaydedilemedi');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card
      title="Kendi MySQL sunucum (opsiyonel)"
      subtitle="Kayıtlı oyuncu doğrulaması için ek katman. Launcher ayarları ve durum yönetimi her zaman LastMC sunucusunda kalır."
    >
      <Toggle
        checked={form.enabled}
        onChange={(v) => setForm({ ...form, enabled: v })}
        label="Kendi MySQL bağlantımı kullan"
      />

      {form.enabled && (
        <>
          <div className="grid-2">
            <Field label="Host">
              <input value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} placeholder="db.sunucum.com" />
            </Field>
            <Field label="Port">
              <input
                value={form.port}
                inputMode="numeric"
                onChange={(e) => setForm({ ...form, port: Number(e.target.value) || 3306 })}
              />
            </Field>
          </div>
          <div className="grid-2">
            <Field label="Veritabanı adı">
              <input value={form.database} onChange={(e) => setForm({ ...form, database: e.target.value })} />
            </Field>
            <Field label="Kullanıcı" hint="salt-okunur kullanıcı önerilir">
              <input value={form.user} onChange={(e) => setForm({ ...form, user: e.target.value })} />
            </Field>
          </div>
          <Field label="Şifre" hint={hasPassword ? 'kayıtlı — değiştirmek için yeni şifre girin' : 'tek yönlü saklanır'}>
            <input
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder={hasPassword ? '••••••••' : ''}
              autoComplete="new-password"
            />
          </Field>
          <Toggle checked={form.ssl} onChange={(v) => setForm({ ...form, ssl: v })} label="SSL kullan" />

          <hr className="divider" />
          <Toggle
            checked={form.verifyNickname}
            onChange={(v) => setForm({ ...form, verifyNickname: v })}
            label="Nickname girişini MySQL'den doğrula"
          />
          {form.verifyNickname && (
            <>
              <div className="grid-2">
                <Field label="Tablo adı">
                  <input value={form.table} onChange={(e) => setForm({ ...form, table: e.target.value })} placeholder="players" />
                </Field>
                <Field label="Nickname kolonu">
                  <input
                    value={form.nicknameColumn}
                    onChange={(e) => setForm({ ...form, nicknameColumn: e.target.value })}
                    placeholder="username"
                  />
                </Field>
              </div>
              <Field label="Bağlantı kurulamazsa">
                <select
                  value={form.onUnavailable}
                  onChange={(e) => setForm({ ...form, onUnavailable: e.target.value as CustomerDbConfig['onUnavailable'] })}
                >
                  <option value="continue">Launcher normal devam etsin (önerilen)</option>
                  <option value="block">Giriş engellensin</option>
                </select>
              </Field>
            </>
          )}

          <div className="actions actions-split">
            <Button variant="subtle" onClick={() => void test()} loading={busy === 'test'}>
              Bağlantıyı test et
            </Button>
            <Button onClick={() => void save()} loading={busy === 'save'}>
              Kaydet
            </Button>
          </div>

          {testResult && (
            <div className={`banner ${testResult.ok ? 'banner-ok' : 'banner-err'}`}>
              {testResult.ok ? (
                <>
                  <StatusPill tone="ok">BAĞLI</StatusPill> MySQL {testResult.serverVersion}
                </>
              ) : (
                <>Bağlantı başarısız: {testResult.error}</>
              )}
            </div>
          )}
        </>
      )}

      {!form.enabled && (
        <div className="actions">
          <Button onClick={() => void save()} loading={busy === 'save'}>Kaydet</Button>
        </div>
      )}
    </Card>
  );
}
