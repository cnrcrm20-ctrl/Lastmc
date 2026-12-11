# Mimari

## Genel bakış

```
┌────────────────────┐        HTTPS/JSON        ┌──────────────────────────┐
│  Launcher (Electron)│ ───────────────────────► │  Backend API (Fastify)   │
│  main / preload / UI│ ◄─────────────────────── │  iki panel oturumu       │
└─────────┬──────────┘                           └───────┬──────────────────┘
          │ yerel FS (dosyalar, önbellek)                │ mysql2 (pool)
          ▼                                              ▼
   Minecraft dosyaları, Java                     MySQL (lastmc_* tabloları)
                                                         ▲
                        ┌────────────────────────────────┘
                        │
             ┌──────────┴───────────┐
             │ Paneller (React SPA) │  /panel (owner) · /customer
             └──────────────────────┘
```

Launcher **hiçbir zaman** MySQL'e bağlanmaz; tek temas noktası backend API'dir.

## Çalışma alanları

| Paket/uygulama | Sorumluluk | Bağımlılık |
|---|---|---|
| `packages/contracts` | Tüm istek/yanıt şemaları (zod), tipler, sabitler | zod |
| `packages/shared` | Logger, hata tipleri, kriptografi, dosya yardımcıları | — |
| `packages/config-client` | Uzak config + 24s önbellek + durum makinesi, API istemcisi | contracts, shared |
| `packages/update-client` | Manifest karşılaştırma, indirme, SHA256 + Ed25519 doğrulama | contracts, shared |
| `packages/mc-engine` | Sürüm çözümleme, indirme, doğrulama, natives, Java, launch, kaynak paketi | shared |
| `apps/api` | HTTP katmanı, depolama (MySQL/dosya), kimlik, release | tüm paketler |
| `apps/panels` | İki panelin SPA'sı (React + Vite) | contracts |
| `apps/launcher` | Electron kabuğu + renderer | tüm paketler |

### Teknoloji bağımsızlığı

- `packages/*` içinde Electron/React/Fastify import'u yoktur (yalnızca `node:*` ve zod).
- Motor; `ProgressSink`, enjekte edilen `Logger` ve saf dosya sistem işlemleri üzerinden çalışır.
- API sözleşmeleri `contracts` içinde; yeni bir istemci (Kotlin/C#/Rust) bu sözleşmeleri uygulayarak
  aynı backend ile çalışabilir. Launcher UI'ı değişse de panel + MySQL + API aynı kalır.

## Veri modeli (MySQL)

Kendi tablolarımız; mevcut şemaya dokunulmaz. Ön ek `.env` ile değiştirilebilir (`lastmc_`).

| Tablo | İçerik |
|---|---|
| `lastmc_documents` | `doc_key` + JSON gövde + revizyon: `settings`, `versions`, `announcements`, `resourcePack`, `credentials`, `customerDb` |
| `lastmc_releases` | Sürüm kaydı (draft/published/revoked) JSON gövde |
| `lastmc_audit` | İşlem kayıtları (panelde gösterilmez) |
| `lastmc_media` | Yüklenen görsel/EXE meta bilgisi |
| `lastmc_migrations` | Uygulanmış migration kimlikleri |

Doküman-tabanlı saklama, sık şema değişikliği gerektirmeden ayar evrimine izin verir;
her okuma zod ile doğrulanır, bozuk kayıt **güvenli varsayılana düşer** (uygulama çökmez).

Migration kuralları:
1. Yalnızca `CREATE TABLE IF NOT EXISTS`.
2. `DROP`/`ALTER` yok.
3. Otomatik çalışmaz: panelde dry-run → onay.

## Config ve davranış durumları

`ConfigClient` altı durum üretir:

| Durum | Anlamı | Oyun |
|---|---|---|
| `fresh` | Sunucudan taze config | açık |
| `cache_valid` | Ağ hatası, önbellek TTL içinde | açık |
| `cache_expired` | Ağ hatası, önbellek eskimiş (uyarı gösterilir) | açık |
| `config_invalid` | Sunucu geçersiz config döndürdü, önbellek kullanılıyor | önbelleğe göre |
| `unavailable` | Ağ yok + önbellek yok | kapalı (çökme yok) |
| `disabled` | Sunucu **gerçekten** kapalı dedi | kapalı |

Kritik kural: **ağ hatası asla `disabled` sayılmaz.** Kill switch gecikmesi = önbellek ömrü
(varsayılan 24 saat, panelden 1–72 saat arası ayarlanır).

Ek katman: launcher her başlatmadan önce `POST /api/v1/launch/authorize` çağırır; burada
kill switch, minimum sürüm ve (opsiyonel) müşteri MySQL nickname doğrulaması tek noktada uygulanır.

## Güncelleme akışı

```
manifest getir → semver karşılaştır → (zorunlu|opsiyonel)
   → indir (.part) → SHA256 → Ed25519 imza → kurulumu başlat
```

- SHA256 bütünlük verir; **yayıncı kimliği** yalnızca Ed25519 imzayla kanıtlanır.
- Mevcut kurulum, indirme + doğrulama bitmeden değiştirilmez.
- Sunucu tarafında da aynı doğrulama yapılır: imzası geçmeyen sürüm manifest'e girmez.
- `minimum_supported_version` altındaki istemciler başlatma izni alamaz (zorunlu güncelleme).
- Geri alma: panelde `revoke`; dosya silinmez, önceki sürüm yeniden yayınlanabilir.

## Kaynak paketi akışı

1. Config'teki `resourcePack` (URL, dosya adı, SHA256, sürüm) alınır.
2. Önbellekte varsa SHA256 doğrulanır → tekrar indirilmez.
3. Yoksa indirilir, SHA256 tutmazsa dosya **kullanılmaz** ve hata gösterilir.
4. `resourcepacks/` klasörüne kopyalanır.
5. `options.txt` satır satır korunarak yalnızca `resourcePacks` alanı güncellenir
   (kullanıcının render mesafesi, tuş atamaları, diğer paketleri korunur).

## Güvenlik

**Electron**: `contextIsolation: true`, `nodeIntegration: false`, preload'da contextBridge ile
dar allowlist (11 metot), `will-navigate` engeli, dış linkler yalnızca `https` + varsayılan tarayıcı,
üretimde devTools kapalı, tek örnek kilidi.

**Backend**: helmet CSP, rate limit (global 300/dk, giriş 10/dk), CSRF double-submit,
scrypt parola hash'i, mysql2 prepared statement + pool + connect timeout, dosya yüklemede
magic-byte kontrolü, tablo/kolon adlarında regex beyaz liste, audit log.

**Sırların yeri**:
| Sır | Nerede |
|---|---|
| Panel şifreleri | `.env` veya scrypt hash (DB) |
| Müşteri MySQL parolası | AES-256-GCM (DB), anahtar `.env` |
| Güncelleme özel anahtarı | Yalnızca sahibin makinesi / CI secret |
| Güncelleme public anahtarı | `.env` + launcher build sabiti |

**Kod koruması**: asar paketleme, minify, sourcemap yok, `.ts/.tsx` dosyaları pakete girmez,
hassas işlemler (imza, hash doğrulama, DB) sunucuda. Hiçbir istemcinin tamamen çözülemez
olduğu iddia edilmez.

## Loglama

`INFO / WARNING / ERROR / DEBUG` seviyeleri, ISO tarih damgası, gizli anahtar maskeleme
(`password`, `token`, `secret`, `signature`, `session`…). Launcher günlükleri
`%APPDATA%/LastMC/logs/`, API günlükleri servis stdout'una (journald) yazılır.


## Depolama: Supabase (işletme) + müşteri MySQL (ayrı)

- **Bizim tarafımız:** Supabase PostgreSQL, `lastmc_` ön ekli tablolar (`documents`, `releases`, `audit`, `media`, `migrations`). Erişim yalnızca sunucudaki `SUPABASE_SERVICE_KEY` ile; RLS açık olduğu için publishable/anon anahtar hiçbir satırı okuyamaz.
- **Müşterinin tarafı:** kendi MySQL sunucusu. Launcher/panel bu bağlantıyı yalnızca nickname doğrulaması için `SELECT` amacıyla kullanır, asla yazmaz.
- `STORAGE_DRIVER=supabase | mysql | file`. Sessiz geri dönüş yoktur; yanlış yapılandırma açık hata verir.
- Şema: `supabase/schema.sql`. PostgREST DDL çalıştırmadığı için tablolar SQL editöründe bir kez oluşturulur; API açılışta varlığını doğrular ve eksikse anlaşılır hata verir.
