import { Card } from '../ui';

/**
 * Veri modeli: hangi içerik nerede duruyor, MySQL'e bağlanınca ne nereye geliyor.
 * Yeni modüller (rütbe, mağaza) eklendiğinde tabloları da buraya yazılır.
 */

const TABLES: Array<{ table: string; holds: string; appears: string; state: 'aktif' | 'planlı' }> = [
  { table: 'lastmc_documents', holds: 'settings · versions · announcements · resource pack', appears: 'Launcher açılışı (config) + Duyurular ekranı', state: 'aktif' },
  { table: 'lastmc_releases', holds: 'EXE sürümleri, SHA256, imza, yayın durumu', appears: 'Launcher güncelleme şeridi + Yayınlar sekmesi', state: 'aktif' },
  { table: 'lastmc_media', holds: 'Yüklenen görseller / EXE dosyaları (meta)', appears: 'Duyuru kartları, logo, /media/ çıktısı', state: 'aktif' },
  { table: 'lastmc_audit', holds: 'Müşteri paneli işlem kayıtları', appears: 'Yalnızca backend logu (arayüzde gösterilmez)', state: 'aktif' },
  { table: 'lastmc_ranks (Supabase)', holds: 'Rütbe adı, renk, öncelik, izinler', appears: 'Mağaza + oyuncu profili (planlı modül)', state: 'planlı' },
  { table: 'lastmc_store_items', holds: 'Mağaza ürünleri, fiyat, süre, rütbe bağlantısı', appears: 'Mağaza sekmesi (planlı modül)', state: 'planlı' },
];

const FLOW: Array<{ step: string; detail: string }> = [
  { step: '1 · Panel', detail: 'Müşteri panelinde bir alanı kaydedersin (ör. duyuru veya sunucu adresi).' },
  { step: '2 · API', detail: 'İstek doğrulanır, yetki kontrol edilir, audit kaydı yazılır.' },
  { step: '3 · Supabase', detail: 'Veri lastmc_ ön ekli PostgreSQL tablosuna yazılır (RLS açık, service_role). Şifre asla geri dönmez.' },
  { step: '4 · Config', detail: 'Launcher /api/v1/config çeker; 24 saat önbellek, sonra tazeler.' },
  { step: '5 · Ekran', detail: 'Duyuru kartı, sürüm listesi veya sunucu adresi launcherda güncellenir.' },
];

export function DataModelSection() {
  return (
    <div className="stack">
      <Card
        title="Veri modeli"
        subtitle="İşletme verisi Supabase (PostgreSQL) üzerinde; müşterinin kendi MySQL'i yalnızca nickname doğrulaması için ayrı durur."
      >
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Tablo</th>
                <th>İçerik</th>
                <th>Nerede görünür</th>
                <th>Durum</th>
              </tr>
            </thead>
            <tbody>
              {TABLES.map((row) => (
                <tr key={row.table}>
                  <td><code>{row.table}</code></td>
                  <td>{row.holds}</td>
                  <td>{row.appears}</td>
                  <td>
                    <span className={`pill ${row.state === 'aktif' ? 'pill-ok' : 'pill-warn'}`}>{row.state}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Bağlantı akışı" subtitle="Panelden launcher ekranına kadar verinin izlediği yol.">
        <ol className="flow">
          {FLOW.map((item) => (
            <li key={item.step}>
              <strong>{item.step}</strong>
              <span>{item.detail}</span>
            </li>
          ))}
        </ol>
      </Card>

      <Card
        title="Rütbeler ve mağaza nereye gelecek?"
        subtitle="Bu iki modül henüz kodlanmadı; yerleri ve tabloları şimdiden sabit."
      >
        <p className="muted">
          Rütbeler Supabase'de <code>lastmc_ranks</code> tablosunda duracak (ad, renk, öncelik, izin listesi). Mağaza
          ürünleri <code>lastmc_store_items</code> içinde tutulacak ve satın alma sonucu rütbeyi oyuncuya bağlayacak.
          Müşterinin kendi MySQL'ine hiçbir zaman yazmayız; oradan yalnızca nickname sorgusu (SELECT) yapılır. Panelde
          iki ayrı sekme olarak açılacak, launcher tarafında Mağaza butonu Discord'un yanına eklenecek. Bu sayfa
          güncellenmeden hiçbir modül "tamamlandı" sayılmaz.
        </p>
      </Card>
    </div>
  );
}
