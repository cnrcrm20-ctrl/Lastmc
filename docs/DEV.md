# Geliştirme

## Kurulum

```bash
npm install                     # tüm workspace'ler
cp .env.example .env
# yerel önizleme için:
#   STORAGE_DRIVER=file
#   OWNER_PASSWORD=owner-dev-1234
#   CUSTOMER_PASSWORD=customer-dev-1234
#   COOKIE_SECURE=false
npm run dev                     # http://localhost:8080
```

`STORAGE_DRIVER=file` yalnızca geliştirme içindir; panellerde "GELİŞTİRME DEPOSU" uyarısı çıkar.
MySQL ile çalışmak için `docker compose up -d` + `STORAGE_DRIVER=mysql`.

## Dizin yapısı

```
apps/
  api/src/
    env.ts              ortam değişkenleri (tek giriş noktası)
    http/app.ts         fastify kurulumu, statik dosyalar, hata zarfı
    http/routes/*.ts    auth, public, admin, uploads, setup
    services/*.ts       settings, auth, releases, customer-db, audit
    store/*.ts          MySQL + dosya deposu, migration tanımları
  panels/src/
    App.tsx             kabuk, giriş, sekmeler
    sections/*.tsx      her sekme ayrı bileşen
    ui.tsx              kart, buton, toggle, modal, toast
  launcher/src/
    main/index.ts       pencere, IPC, config, launch, güncelleme
    preload/index.ts    contextBridge allowlist
    renderer/           App.tsx, bridge.ts (gerçek + önizleme), styles.css
packages/
  contracts/src/index.ts   tüm şemalar (tek doğruluk kaynağı)
  mc-engine/src/           java, minecraft, launch, resourcepack, zip, options-txt
tools/release/             keys, release, hash-password
tests/unit/                vitest birim testleri
tests/api-integration.mjs  gerçek HTTP testi
tests/renderer-smoke.mjs   jsdom smoke testi
```

## Günlük akış

```bash
npm run typecheck
npx vitest run
npm run test:api            # STORAGE_DRIVER=file
node tests/renderer-smoke.mjs
npm run build
```

Launcher'ı geliştirirken:

```bash
npm run build -w @lastmc/launcher
npm start -w @lastmc/launcher    # Windows/macOS'ta Electron penceresi
```

Linux sunucuda Electron açılamıyorsa `/preview/` rotasını kullanın: aynı renderer,
`bridge.ts` içindeki önizleme köprüsü ile sahte motor üzerinden çalışır.

## Yeni özellik ekleme kuralları

1. **Sözleşme önce**: yeni alan → `packages/contracts` → sonra API → sonra panel/launcher.
2. **İş mantığı paketlerde**, UI'da değil. UI yalnızca gösterir ve IPC çağırır.
3. **Sır istemciye girmez**: imza, DB, API anahtarı yalnızca sunucuda.
4. **Hata yönetimi**: servisler `code` alanlı `Error` veya `AppError` fırlatır; HTTP zarfı otomatik.
5. **Migration**: yeni tablo gerekiyorsa `store/migrations.ts`'e `CREATE TABLE IF NOT EXISTS` ekle,
   mevcut tabloyu değiştirme.
6. **Test**: davranış değiştiyse `tests/unit` veya `tests/api-integration.mjs` güncellenir.

## Sürüm ekleme / çıkarma

Sürümler koda gömülü değildir. Panelden eklenir; launcher sürümü Mojang manifestinden doğrular.
Kodda varsayılan liste `apps/api/src/services/settings.ts` → `DEFAULT_VERSIONS` (yalnızca ilk kurulum).

## Java gereksinimi

`packages/mc-engine/src/java.ts` → `requiredJavaMajor()`:
1.21.x → 21 · 1.20.5+ → 21 · 1.20.0–1.20.4 → 17 · 1.18–1.19 → 17 · 1.17 → 16 · 1.16.5 ve altı → 8.
Kullanıcı sisteminde uygun Java yoksa launcher anlaşılır hata verir (sessiz başarısızlık yok).

## Ortam değişkenleri

Tam liste `.env.example` içinde. Kritik olanlar:

| Değişken | Açıklama |
|---|---|
| `STORAGE_DRIVER` | `mysql` (üretim) / `file` (yalnızca yerel) |
| `MYSQL_TABLE_PREFIX` | Kendi tablolarımızın ön eki |
| `OWNER_PASSWORD` / `CUSTOMER_PASSWORD` | İki panelin ayrı şifreleri |
| `LASTMC_SECRET_KEY` | Müşteri DB parolası şifrelemesi |
| `UPDATE_PUBLIC_KEY` | Launcher güncelleme imzası (base64, 32 byte) |
| `UPLOAD_DIR`, `PUBLIC_MEDIA_BASE` | Dosya depolama ve yayın yolu |
