import { useState } from 'react';
import { apiSend, PanelApiError } from '../api';
import type { Overview } from '../types';
import { Button, Card, Field, StatusPill, useConfirm, useToast } from '../ui';

/**
 * Yüksek Yetki — yalnızca sahip panelinde.
 *
 * Gerçekler:
 * - `disabled` → launcher arayüzü OYNA'yı kilitler, motor (main) katmanı da başlatmayı reddeder.
 * - Çevrimiçi oyuncular oyundan atılmaz; yeni oturum/başlatma engellenir.
 * - İstemciler en geç önbellek TTL'i kadar sonra etkilenir (acil kilitte 1 saat).
 * - Uzak dosya silme YOKTUR. "İmha" = tüm istemciler için kalıcı kilit + bakım + uyarı.
 */
export function HighPrivilegeSection({ overview, onChange }: { overview: Overview; onChange: (n: Overview) => void }) {
  const toast = useToast();
  const { confirm, element: confirmEl } = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [phrase, setPhrase] = useState('');
  const [reason, setReason] = useState(overview.settings.notice?.message ?? '');

  const save = async (patch: Record<string, unknown>, key: string) => {
    setBusy(key);
    try {
      const res = await apiSend<{ settings: Overview['settings']; changed: string[] }>(
        '/api/v1/admin/settings',
        'PUT',
        patch,
      );
      onChange({ ...overview, settings: res.settings });
      toast.push('ok', res.changed.length ? 'Uygulandı' : 'Değişiklik yok');
    } catch (err) {
      toast.push('err', err instanceof PanelApiError ? err.message : 'İşlem başarısız');
    } finally {
      setBusy(null);
    }
  };

  const deactivate = async () => {
    const ok = await confirm(
      'Launcher tüm kullanıcılar için devre dışı bırakılsın mı? OYNA kilitlenir; panelden geri açabilirsin.',
    );
    if (!ok) return;
    await save(
      {
        status: 'disabled',
        notice: {
          title: 'Launcher geçici olarak kapalı',
          message: reason.trim() || 'Bakım çalışması nedeniyle launcher devre dışı.',
          severity: 'critical',
        },
      },
      'off',
    );
  };

  const emergency = async () => {
    const ok = await confirm(
      'Acil kilit: durum kapatılır, bakım açılır, önbellek 1 saate iner. İstemciler en geç 1 saat içinde kilitlenir. Devam?',
    );
    if (!ok) return;
    await save(
      {
        status: 'disabled',
        maintenance: true,
        cache: { ttlHours: 1 },
        notice: {
          title: 'Acil kilit',
          message: reason.trim() || 'Erişim geçici olarak durduruldu.',
          severity: 'critical',
        },
      },
      'emergency',
    );
  };

  const destroy = async () => {
    if (phrase.trim().toLocaleUpperCase('tr-TR') !== 'İMHA ET') {
      toast.push('err', 'Onay için İMHA ET yazmalısın');
      return;
    }
    const ok = await confirm(
      'Kendini imha: launcher tüm istemcilerde kilitlenir, bakım açılır, önbellek 1 saate iner. Dosyalar silinmez; diskteki EXE oyun başlatamaz. Onaylıyor musun?',
    );
    if (!ok) return;
    await save(
      {
        status: 'disabled',
        maintenance: true,
        cache: { ttlHours: 1 },
        notice: {
          title: 'Launcher devre dışı',
          message: reason.trim() || 'Bu launcher sürümü devre dışı bırakıldı. Discord üzerinden duyuru takip edin.',
          severity: 'critical',
        },
      },
      'destroy',
    );
    setPhrase('');
  };

  const reactivate = async () => {
    await save(
      { status: 'active', maintenance: false, cache: { ttlHours: 24 }, notice: null },
      'on',
    );
  };

  const disabled = overview.settings.status === 'disabled';

  return (
    <div className="stack">
      {confirmEl}
      <Card
        title="Yüksek yetki"
        subtitle="Launcher'ı uzaktan durdur. Sunucudaki dosyalara erişmez; yalnızca başlatmayı engeller."
      >
        <div className="kv">
          <span>Durum</span>
          <StatusPill tone={disabled ? 'bad' : overview.settings.maintenance ? 'warn' : 'ok'}>
            {disabled ? 'DEVRE DIŞI' : overview.settings.maintenance ? 'BAKIM' : 'AKTİF'}
          </StatusPill>
        </div>
        <div className="kv">
          <span>Önbellek</span>
          <strong>{overview.settings.cache.ttlHours} saat</strong>
        </div>
        <div className="kv">
          <span>Son etki</span>
          <span className="muted">
            Kapatma anında yeni başlatmalar engellenir; istemciler en geç {overview.settings.cache.ttlHours} saat içinde
            yeni durumu görür.
          </span>
        </div>

        <Field label="Kullanıcıya gösterilecek sebep" hint="Launcher'da kırmızı şeritte görünür">
          <input
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Örn. Sunucu bakımda, 22:00'de döneceğiz."
          />
        </Field>

        <div className="danger-grid">
          <div className="danger-card">
            <strong>Launcher'ı deaktive et</strong>
            <span>OYNA kilitlenir, yeni giriş yapılamaz. İstediğin an geri açabilirsin.</span>
            <Button variant="danger" onClick={() => void deactivate()} loading={busy === 'off'}>
              Devre dışı bırak
            </Button>
          </div>

          <div className="danger-card">
            <strong>Acil kilit</strong>
            <span>Bakım + kapatma + 1 saat önbellek. En hızlı etki.</span>
            <Button variant="danger" onClick={() => void emergency()} loading={busy === 'emergency'}>
              Acil kilidi uygula
            </Button>
          </div>

          <div className="danger-card danger-card--severe">
            <strong>Kendini imha</strong>
            <span>
              Kalıcı kilit. Kullanıcının diskindeki dosya silinmez; sadece oyun başlatamaz. Onay için <code>İMHA ET</code>{' '}
              yaz.
            </span>
            <input value={phrase} onChange={(e) => setPhrase(e.target.value)} placeholder="İMHA ET" />
            <Button variant="danger" onClick={() => void destroy()} loading={busy === 'destroy'}>
              Kalıcı olarak kilitle
            </Button>
          </div>
        </div>

        <div className="row-actions">
          <Button variant="ghost" onClick={() => void reactivate()} loading={busy === 'on'}>
            Her şeyi geri aç (aktif + bakım kapalı + 24 saat önbellek)
          </Button>
        </div>
      </Card>

      <Card title="Ne yapar, ne yapmaz" subtitle="Yanlış güvenlik hissi vermemek için açıkça yazıldı.">
        <ul className="facts">
          <li>✓ Yeni launcher başlatmalarını hem arayüzde hem motor katmanında engeller.</li>
          <li>✓ Önbellekten bağımsız olarak, API'ye ulaşan istemcide anında etki eder.</li>
          <li>✗ Kullanıcının diskindeki dosyayı silemez veya EXE'yi uzaktan çalıştıramaz.</li>
          <li>✗ Sunucu (Paper) tarafındaki oyuncuları atamaz; oyun içi yasak için sunucu eklentisi gerekir.</li>
          <li>✗ API çevrimdışıysa istemci son önbelleklenmiş durumu kullanır (en fazla TTL kadar).</li>
        </ul>
      </Card>
    </div>
  );
}
