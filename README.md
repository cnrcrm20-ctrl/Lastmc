# LastMC Launcher

LastMC için Windows masaüstü launcher + bağımsız yönetim panelleri + REST API + MySQL altyapısı.
Bu depo **tek bir müşteri kurulumu** için tasarlanmıştır: proje sahibi (owner) üst katmanda,
sunucu sahibi (customer) kendi panelinden içerik yönetir.

## Bileşenler

| Bileşen | Yol | Açıklama |
|---|---|---|
| Launcher (Electron) | `apps/launcher` | Frameless pencere, nickname girişi, sürüm/RAM seçimi, gerçek indirme ilerlemesi, kaynak paketi, otomatik güncelleme |
| Backend API | `apps/api` | Fastify + MySQL, iki panel kimliği, config servisi, release/imza doğrulama, kurulum sihirbazı uçları |
| Yönetim paneli (owner) | `apps/panels` → `/panel/` | Tüm ayarlar + launcher durumu (kill switch) + sürüm yayınlama + DB şeması |
| Sunucu paneli (customer) | `apps/panels` → `/customer/` | Sunucu adresi, sürümler, duyurular, görseller, kaynak paketi, kendi MySQL'i |
| Ortak paketler | `packages/*` | `contracts` (API sözleşmeleri), `shared`, `config-client`, `update-client`, `mc-engine` |

Minecraft motoru (`packages/mc-engine`) Electron'dan bağımsızdır; ileride Kotlin/C#/Rust bir istemci
aynı HTTP sözleşmeleriyle çalışabilir. Bkz. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Hızlı başlangıç (yerel)

```bash
npm install
cp .env.example .env      # değerleri doldurun
docker compose up -d      # yerel MySQL (üretimde kendi sunucunuz)
npm run dev               # API + paneller: http://localhost:8080
```

- Yönetim paneli: `http://localhost:8080/panel/`
- Sunucu paneli: `http://localhost:8080/customer/`
- Launcher önizleme (tarayıcı, sahte motor): `http://localhost:8080/preview/`

> Not: `.env` içinde `STORAGE_DRIVER=mysql` üretim içindir. `file` yalnızca yerel önizleme
> içindir ve panelde uyarı gösterilir — sessiz veritabanı değişimi yoktur.

## Komutlar

| Komut | Ne yapar |
|---|---|
| `npm run dev` | API'yi izleme modunda başlatır |
| `npm run start` | API'yi üretim modunda başlatır |
| `npm run typecheck` | Tüm çalışma alanlarını tip denetler |
| `npm test` | Birim testleri (vitest) |
| `npm run test:api` | Gerçek HTTP entegrasyon testi |
| `npm run test:renderer` | Paneller + launcher renderer smoke testi (jsdom) |
| `npm run build` | Paneller + launcher renderer build |
| `npm run dist` | Windows EXE (yerel Windows makinesi) |
| `npm run release` | Build → EXE → SHA256 → Ed25519 imza → yükle → yayınla |
| `npm run keys:generate` | Launcher güncelleme imza anahtarı üretir |
| `npm run hash:password` | Panel şifresi için scrypt hash üretir |

## Dokümanlar

- [Kurulum](docs/INSTALL.md) · [Geliştirme](docs/DEV.md) · [API](docs/API.md)
- [Mimari](docs/ARCHITECTURE.md) · [Release](docs/RELEASE.md) · [Test raporu](docs/TEST-REPORT.md)

## Güvenlik özeti

- İki panel, iki ayrı şifre ve ayrı oturum çerezi; müşteri oturumu owner uçlarına erişemez.
- Tüm yazma işlemlerinde CSRF, girişte rate limit, httpOnly + SameSite=Strict çerez.
- Launcher güncellemesi **Ed25519 imza + SHA256** ile doğrulanır; imza yoksa yayınlanmaz.
- Özel imzalama anahtarı repoda/sunucuda/EXE'de tutulmaz.
- Launcher MySQL'e bağlanmaz; yalnızca API ile konuşur.

## Lisans

GPL-3.0-or-later (bkz. `LICENSE`).
