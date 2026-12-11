# API Sözleşmesi (v1)

Temel adres: `https://panel.lastmc.com.tr`

Tüm yanıtlar aynı zarftadır:

```json
{ "ok": true, "data": { } }
```

```json
{ "ok": false, "error": { "code": "validation_failed", "message": "…", "details": null } }
```

Hata kodları: `bad_request` (400), `unauthorized` (401), `forbidden` (403),
`not_found` (404), `conflict` (409), `rate_limited` (429), `validation_failed` (422),
`update_required` (426), `storage_error` (503), `internal_error` (500).

## Kimlik doğrulama

İki ayrı panel = iki ayrı oturum.

| Panel | Çerez | Kapsam |
|---|---|---|
| owner | `lastmc_owner_session` | Tüm ayarlar, kill switch, release yönetimi |
| customer | `lastmc_customer_session` | Sunucu, sürüm, duyuru, görsel, kaynak paketi, kendi DB'si |

- Yazma istekleri (`POST/PUT/DELETE`) `x-csrf-token` başlığı ister. Token `lastmc_csrf` çerezinden okunur.
- Çerezler `httpOnly`, `SameSite=Strict`, üretimde `Secure`.
- Müşteri oturumu owner uçlarında **403** alır.

## Herkese açık uçlar

| Metot | Yol | Açıklama |
|---|---|---|
| GET | `/api/v1/health` | Sürüm, depo tipi, uptime |
| GET | `/api/v1/config` | Launcher yapılandırması (sır içermez) |
| GET | `/api/v1/update/manifest?platform=win32&arch=x64` | Yayınlanmış güncelleme manifesti (yoksa 404) |
| POST | `/api/v1/launch/authorize` | Kill switch + nickname doğrulama + min sürüm kontrolü |

### `POST /api/v1/launch/authorize`

```json
{ "nickname": "Oyuncu_1", "version": "1.21.11", "launcherVersion": "1.0.0" }
```

```json
{
  "ok": true,
  "data": {
    "allowed": false,
    "reason": "disabled",
    "message": "Launcher yönetici tarafından devre dışı bırakıldı."
  }
}
```

`reason`: `ok` · `maintenance` · `disabled` · `nickname_rejected` ·
`customer_db_unavailable` · `update_required`

## Oturum uçları

| Metot | Yol | Gövde |
|---|---|---|
| POST | `/api/v1/auth/login` | `{ "panel": "owner" \| "customer", "password": "…" }` |
| POST | `/api/v1/auth/logout` | `{ "panel": "owner" }` |
| GET | `/api/v1/auth/me?panel=owner` | — |
| POST | `/api/v1/auth/password` | `{ "panel", "currentPassword", "newPassword" }` (min 8) |

## Panel uçları

| Metot | Yol | Kapsam | Açıklama |
|---|---|---|---|
| GET | `/api/v1/admin/overview` | ikisi | Panelin açılış verisi (ayarlar, sürümler, duyurular, ortam bilgisi) |
| PUT | `/api/v1/admin/settings` | ikisi* | Kısmi ayar güncelleme; yalnızca değişen alanlar kaydedilir |
| PUT | `/api/v1/admin/versions` | ikisi | Sürüm listesinin tamamı |
| POST | `/api/v1/admin/announcements` | ikisi | Duyuru oluştur/güncelle (`id` varsa günceller) |
| DELETE | `/api/v1/admin/announcements/:id` | ikisi | Duyuru sil |
| PUT | `/api/v1/admin/resource-pack` | ikisi | `{ "pack": {...} \| null }` |
| GET/PUT | `/api/v1/admin/customer-db` | ikisi | Müşterinin kendi MySQL'i (parola yaz-only) |
| POST | `/api/v1/admin/customer-db/test` | ikisi | Gerçek bağlantı testi |
| POST | `/api/v1/admin/uploads` | ikisi | Görsel yükleme (PNG/JPEG/WEBP, magic byte kontrolü) |
| GET | `/api/v1/admin/releases` | **owner** | Sürüm listesi |
| POST | `/api/v1/admin/releases/upload` | **owner** | EXE/MSI/ZIP yükleme, SHA256 döner |
| POST | `/api/v1/admin/releases` | **owner** | Taslak oluştur (manifest'te görünmez) |
| POST | `/api/v1/admin/releases/:version/publish` | **owner** | Dosya + SHA256 + Ed25519 doğrulaması sonrası yayınlar |
| POST | `/api/v1/admin/releases/:version/revoke` | **owner** | Yayından çeker |

\* Customer yalnızca `server`, `memory`, `links`, `branding`, `defaultVersion` alanlarını değiştirebilir;
`status`, `maintenance`, `notice`, `cache`, `update` sessizce yok sayılır (yanıtta `changed` boş döner).

## Kurulum uçları

| Metot | Yol | Kapsam | Açıklama |
|---|---|---|---|
| GET | `/api/v1/setup/status` | herkese açık | Depo durumu, migration listesi, şifre anahtarları tanımlı mı |
| POST | `/api/v1/setup/db-test` | owner | MySQL bağlantı testi (parola yanıtta dönmez) |
| POST | `/api/v1/setup/migrate` | owner | `{ "confirm": false }` → dry-run plan; `true` → uygular |

## Örnek: kill switch

```bash
# 1) giriş
curl -c jar -X POST https://panel.lastmc.com.tr/api/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"panel":"owner","password":"…"}'

CSRF=$(awk '/lastmc_csrf/{print $7}' jar)

# 2) launcher'ı kapat
curl -b jar -X PUT https://panel.lastmc.com.tr/api/v1/admin/settings \
  -H "content-type: application/json" -H "x-csrf-token: $CSRF" \
  -d '{"status":"disabled","notice":{"title":"Bakım","message":"Kısa bir bakım yapıyoruz","severity":"critical"}}'

# 3) doğrula
curl https://panel.lastmc.com.tr/api/v1/config | jq '.data.status'   # "disabled"
```

## Veri tipleri

Kesin şemalar `packages/contracts/src/index.ts` içinde (zod) tanımlıdır ve hem API hem panel
hem de launcher tarafından kullanılır. Yeni bir istemci (Kotlin/C#/Rust) aynı şemaları
uygulayarak mevcut altyapıyla çalışabilir.

### `LaunchConfig`

```jsonc
{
  "schemaVersion": 1,
  "revision": 12,
  "status": "active",              // active | warning | disabled
  "maintenance": false,
  "notice": { "title": "", "message": "", "severity": "info" },
  "server": { "host": "oyna.lastmc.com.tr", "port": 25565 },
  "versions": [{ "id": "1.21.11", "label": "1.21.11", "active": true, "recommended": true }],
  "defaultVersion": "1.21.11",
  "memory": { "options": [2,3,4,5,6,7,8], "default": 4 },
  "links": { "discord": "https://discord.gg/…", "website": null },
  "announcements": [],
  "resourcePack": { "url": "…", "fileName": "…", "sha256": "…", "version": "1.0", "active": true },
  "branding": { "logoUrl": null, "heroUrl": null },
  "update": { "manifestUrl": null },
  "cache": { "ttlHours": 24 },
  "updatedAt": "2026-01-01T00:00:00.000Z"
}
```

### `UpdateManifest`

```jsonc
{
  "schemaVersion": 1,
  "version": "1.0.2",
  "minimum_supported_version": "1.0.0",
  "mandatory": false,
  "release_notes": "…",
  "published_at": "2026-01-01T00:00:00.000Z",
  "windows": {
    "url": "/media/releases/LastMC-Setup-1.0.2.exe",
    "sha256": "…64 hex…",
    "signature": "…base64 Ed25519…",
    "signature_algorithm": "ed25519",
    "size": 81234567
  }
}
```

İmza şu canonical payload üzerinden doğrulanır (anahtarlar alfabetik):

```json
{"mandatory":false,"minimum_supported_version":"1.0.0","published_at":"…","sha256":"…","version":"1.0.2"}
```
