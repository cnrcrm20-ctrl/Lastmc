# Release (yayın) süreci

İki ayrı şey karıştırılmamalıdır:

| | Remote config | Launcher update |
|---|---|---|
| Ne değişir | Ayarlar, duyurular, sürüm listesi, bağlantılar, durum | Uygulama kodu / arayüz |
| Yeni EXE gerekir mi | **Hayır** | **Evet** |
| Nasıl yayınlanır | Panelden anında | İmzalı manifest ile |

## 1. İmza anahtarı (bir kez)

```bash
npm run keys:generate -- --out ./keys/lastmc-release.key
```

- Özel anahtar `./keys/` altında, `chmod 600`. **Repoya eklemeyin** (`.gitignore`'da).
- Çıktıdaki public key'i `.env` içine yazın:

```env
UPDATE_PUBLIC_KEY=<base64 public key>
```

- Launcher build'inde aynı public key gömülür (`LASTMC_UPDATE_PUBLIC_KEY` build zamanı ortam değişkeni).
  Public key herkese açık olabilir; özel anahtar asla paylaşılmaz.

## 2. Sürüm numarası

`package.json` (kök) ve `apps/launcher/package.json` sürümü artırılır veya
`LASTMC_RELEASE_VERSION` ile geçilir.

## 3. Otomatik hat: `npm run release`

```bash
LASTMC_API_URL=https://panel.lastmc.com.tr \
LASTMC_OWNER_PASSWORD='…' \
LASTMC_SIGNING_KEY_PATH=./keys/lastmc-release.key \
LASTMC_MIN_SUPPORTED=1.0.0 \
LASTMC_RELEASE_NOTES="Arayüz iyileştirmeleri" \
npm run release
```

Adımlar (herhangi biri başarısız → yayın yok):

1. `npm run build` — paneller + renderer + main/preload
2. `electron-builder` — Windows NSIS EXE
3. Sürüm/dosya kontrolü (EXE var mı, boyut makul mü)
4. SHA256 hesaplama
5. Ed25519 imza (canonical payload)
6. Owner oturumu ile EXE yükleme (`/api/v1/admin/releases/upload`)
7. Taslak oluşturma (`status: draft` — kullanıcılara görünmez)
8. Yayınlama: sunucu **dosyayı yeniden hashler**, imzayı public key ile doğrular, sonra yayınlar

## 4. Panelden manuel yayın

**Yayınlar** sekmesi: EXE yükle → sürüm, minimum sürüm, notlar, zorunlu bayrağı, imza (base64) →
"Taslak oluştur" → "Yayınla". İmza veya hash uyuşmazsa yayınlanmaz ve hata gösterilir.

## 5. Geri alma

- **Yayından çekme**: panelde "Geri çek" → `status: revoked`. Manifest'te görünmez.
- **Önceki sürüme dönme**: eski EXE dosyası `storage/releases/` altında durur; eski sürümü
  yeniden `publish` edin (aynı imza ve hash ile).
- Hash/İmza bozulmuşsa yayın zaten engellenir; kullanıcılar etkilenmez.

## 6. Zorunlu güncelleme

`mandatory: true` veya istemci `minimum_supported_version` altındaysa:
launcher OYNA'yı kilitler, `POST /api/v1/launch/authorize` → `reason: "update_required"` döner.

## 7. Authenticode (opsiyonel)

SHA256 yalnızca bütünlük sağlar; Windows'ta yayıncı kimliği için Authenticode gerekir.
Sertifikanız varsa CI'ya secret ekleyin:

| Secret | İçerik |
|---|---|
| `WINDOWS_CERT_PFX_BASE64` | `.pfx` dosyasının base64'ü |
| `WINDOWS_CERT_PASSWORD` | Sertifika parolası |

`windows-build.yml` bu değerleri `CSC_LINK` / `CSC_KEY_PASSWORD` olarak electron-builder'a verir.
Sertifika yoksa build **imzasız** çıkar; bu durum raporlanır ve Ed25519 manifest imzası
yine zorunlu kalır.

## 8. GitHub Actions

`.github/workflows/windows-build.yml` — `workflow_dispatch` veya `v*` etiketiyle:
build → EXE → SHA256 listesi → artifact (`LastMC-windows`).

Artifact'ı telefondan bile indirebilirsiniz; çalıştırmak için Windows gerekir.

## Uzaktan güncelleme (GitHub Releases)

1. `scripts/make-update-manifest.mjs` release asset'i `update.json` üretir (Ed25519 imzalı).
2. Launcher varsayılan manifest adresi: `https://github.com/cnrcrm20-ctrl/Lastmc/releases/download/windows-latest/update.json`.
3. İmza anahtarı: `keys/update-private.pem` (git'e girmez — `.gitignore`). GitHub'da
   **Settings → Secrets and variables → Actions → New secret** → ad: `UPDATE_SIGNING_KEY` → içerik: dosyanın tamamı.
   Secret yoksa workflow `update.json` üretmez, launcher normal çalışır.
4. Açık anahtar `apps/launcher/src/shared/update-key.ts` içinde gömülüdür.
5. Zorunlu güncelleme: workflow'a `MANDATORY=true`, eski istemcileri kesmek için `MIN_SUPPORTED=x.y.z` env'i eklenebilir.

## Oyun içi arayüz paketi

`apps/launcher/build/ui-pack/` → `scripts/build-ui-pack.mjs` zips → `build/lastmc-ui.zip` → kurulumda `resources/ui/lastmc-ui.zip`
→ launcher örneğe kurar ve `options.txt` içinde etkinleştirir (kullanıcı paketleri korunur).
