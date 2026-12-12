# Test Raporu

Tarih: 2026-12-12 · Ortam: Linux (Debian 12), Node 22.22.3

> Bu raporda **yalnızca gerçekten çalıştırılan** testler "geçti" olarak işaretlenmiştir.
> Windows, Java ve MySQL gerektiren adımlar açıkça "test edilemedi" bölümündedir.

## 1. Otomatik testler (çalıştırıldı)

| Test seti | Komut | Sonuç |
|---|---|---|
| Tip denetimi (tüm workspace) | `npm run typecheck` | ✅ 0 hata |
| Birim testleri | `npx vitest run` | ✅ **27/27** (5 dosya) |
| API entegrasyon (dosya deposu) | `STORAGE_DRIVER=file node tests/api-integration.mjs` | ✅ **28/28** |
| Renderer smoke (jsdom) | `node tests/renderer-smoke.mjs` | ✅ **3/3** (owner panel, customer panel, launcher renderer) |
| Panel/launcher build | `npm run build` | ✅ Paneller 2 giriş, renderer + main/preload |

### Birim test kapsamı (27 test)

| Dosya | Doğrulanan davranış |
|---|---|
| `minecraft-identity.test.ts` | Nickname regex (geçerli/geçersiz), offline UUID determinizm + v3 biçimi, sürüm→Java eşlemesi (1.21.11→21 … 1.16.5→8) |
| `options-txt.test.ts` | Diğer ayarların korunması, paket tekrarının engellenmesi, bozuk `resourcePacks` JSON'ının güvenli sıfırlanması, satır yoksa eklenmesi |
| `config-client.test.ts` | 6 durumun tamamı: fresh, cache_valid, cache_expired, unavailable, config_invalid, disabled; kill switch'in önbellekten de uygulanması; ağ hatasının `disabled` sayılmaması |
| `update-signing.test.ts` | Semver karşılaştırma; Ed25519 imza doğrulama; içerik değişince imzanın geçersizleşmesi; yanlış public key reddi |
| `settings-service.test.ts` | Varsayılan config üretimi, customer'ın `status`/`maintenance` değiştirememesi, owner kill switch, aktif sürüm zorunluluğu, varsayılan sürüm düşüşü, duyuru tarih filtresi, bozuk kayıtta varsayılana dönüş |

### API entegrasyon testi (28 kontrol)

Gerçek süreç ayağa kaldırılıp HTTP üzerinden doğrulandı:

- health / config varsayılan 5 sürüm
- owner girişi, setup durumu, migration dry-run, migration uygulama
- **CSRF'siz yazma → 403**, yanlış şifre → 401
- kill switch: `status=disabled` → config'te yansıması → `/launch/authorize` reddi
- aktifken izin verilmesi, geçersiz nickname → 422
- sürüm kaydı, pasif sürümün config'e girmemesi, "aktif sürüm yok" → 422
- duyuru oluşturma/görünme/silme
- kaynak paketi: geçersiz SHA256 → 422, geçerli kayıt → config'te görünme
- müşteri paneli: giriş, durum değiştirememe, kill switch açamama, release listesine 403, yayınlamaya 403
- çıkış sonrası oturumun geçersizleşmesi

### Renderer smoke testi (jsdom)

Build çıktıları DOM'a basılıyor mu, import sırasında çöküyor mu:

- `/panel/` → giriş ekranı render edildi
- `/customer/` → giriş ekranı render edildi
- `/preview/` → launcher ana ekranı render edildi (durum pili, sunucu adresi, sürüm/RAM/OYNA)

## 2. Elle doğrulananlar (çalışırken gözlemlendi)

| Kontrol | Sonuç |
|---|---|
| API 8080'de dinliyor, `/`, `/panel/`, `/customer/`, `/preview/` → 200 | ✅ |
| Statik varlıklar (`/preview/assets/*.js`, logo, hero) → 200 | ✅ |
| Görsel arka plan silme: orijinal logo → şeffaf PNG + .ico üretimi | ✅ |
| Build çıktısında `.ts/.tsx/.map` bulunmaması (asar içeriği) | ✅ kaynak dosyalar paket listesinde yok |

## 3. Test edilemeyenler (ortam kısıtı — açıkça belirtilir)

| Özellik | Neden test edilemedi | Nasıl doğrulanmalı |
|---|---|---|
| Gerçek Minecraft indirme + başlatma | Sandbox'ta Windows, Java ve Mojang CDN erişimi yok | Windows'ta `npm start -w @lastmc/launcher`, bir sürüm seçip OYNA |
| Gerçek MySQL bağlantısı / migration | Sandbox'ta MySQL sunucusu yok (docker yok) | `docker compose up -d` veya kendi DB'niz; `STORAGE_DRIVER=mysql node tests/api-integration.mjs` (CI'da otomatik koşar) |
| Windows EXE üretimi + kurulum | Linux sandbox, wine yok | GitHub Actions `windows-build.yml` artifact veya Windows'ta `npm run dist` |
| Electron penceresi (frameless, küçült/kapat, sürükleme) | Görüntü sunucusu yok | Windows/macOS'ta launcher'ı açıp pencere kontrollerini deneyin |
| Authenticode dijital imza | Code-signing sertifikası yok | Sertifika secret'ları eklenip CI'da imzalanır |
| Ed25519 uçtan uca release | Gerçek özel anahtar + yayınlanmış EXE yok | `npm run keys:generate` → `npm run release` |
| Gerçek kaynak paketi indirme/doğrulama | İnternet CDN'i ve gerçek paket yok | Panelden gerçek ZIP URL + SHA256 girip launcher'da OYNA |
| Müşteri MySQL nickname doğrulaması | Harici MySQL yok | Müşteri panelinde bilgileri girip "Bağlantıyı test et" |
| Dosya yükleme (görsel/EXE) | — (kod yolu hazır, gerçek dosya ile denenmedi) | Panelden logo yükleyip launcher'da görünümü kontrol edin |

## 4. Bilinen eksikler / sonraki adımlar

1. **Minecraft motoru**: vanilla kurulum + launch akışı yazıldı; gerçek sürümle ilk çalıştırma
   Windows'ta doğrulanmalı (natives çıkarma, classpath, argüman şablonları).
2. **Otomatik Java indirme** yok: sistemde uygun Java yoksa launcher anlaşılır hata verir.
   İstenirse Mojang runtime indirme modülü eklenebilir.
3. **Güncelleme uygulama (installer handoff)**: indirme + doğrulama hazır; EXE'yi çalıştırıp
   yeniden başlatma adımı Windows'ta test edilmeli.
4. **Görsel boyut doğrulaması**: yükleme magic-byte ve boyut kontrolünden geçiyor; `width/height`
   alanları şimdilik `null` dönüyor.
5. **Audit log arayüzü** bilinçli olarak yok (şartname 25); kayıtlar `lastmc_audit` tablosunda.


## Supabase depolama katmanı (2026-12-11)

- `SupabaseStore` birim testleri: 5/5 (getDoc, putDoc revizyon + service_role başlığı, countAudit, planMigrations, init hata mesajı).
- Şema `lastmc` projesine (eu-central-1, ref `nmjxywraslseartjrttu`) uygulandı; 5 tablo doğrulandı.
- **Test edilemedi:** canlı Supabase bağlantısı. Sandbox yalnızca github/npm/pypi'ye çıkabildiği için `*.supabase.co` erişimi yok; gerçek uçtan uca doğrulama sunucuda yapılmalı.

## v2.0.2 — çevrimdışı config, otomatik Java, marka metni
- `bundled` config durumu: ağ + önbellek yokken gömülü varsayılan kullanılır, oyun engellenmez (birim testi eklendi).
- Otomatik Java: `ensureJava()` Adoptium'dan Temurin JRE indirir + PowerShell `Expand-Archive` ile açar.
  **Test edilmedi:** gerçek indirme/kurulum (sandbox'ta Windows ve dış ağ yok); kod yolu tip kontrolünden geçti.
- Launcher başlığı artık `branding.serverName` (varsayılan "SUNUCU API"), panelden düzenlenebilir.

## v2.0.4 — RAM doğrulama düzeltmesi + özel açılış ekranı
- **Kritik düzeltme:** `launchMinecraft` RAM sınırını GB gibi kontrol ediyordu (1–64), launcher 4096 MB gönderdiği için
  “Geçersiz RAM değeri” hatası veriyordu. Aralık 512–32768 MB oldu. Birim testi: `tests/unit/launch-args.test.ts`.
- Sunucuya otomatik bağlanma (`--server` / `--port` / `quickPlayMultiplayer`) testle sabitlendi.
- Java bir kez kurulduktan sonra `runtime` klasöründen otomatik bulunur; ikinci kez indirilmez.
- Açılış ekranı yenilendi (tilki halo, blok ızgarası, LASTMC + SUNUCU API, adım göstergesi).

## v2.0.5 — sunucu adresi, oyun içi arayüz paketi, uzak güncelleme
- Varsayılan sunucu: `oyna.lastm.com.tr:25565` (panelden değiştirilebilir).
- Oyun içi paket: panorama (6 yüz), logo, buton spriteları, splash ve dil dosyaları üretildi; zip 384 KB.
  Launcher paketi örneğe kurup `options.txt` → `resourcePacks` + `incompatibleResourcePacks` satırlarını günceller
  (diğer anahtarlar korunur, birim testleri mevcut).
  **Test edilmedi:** gerçek istemcide görsel doğrulama (bu ortamda Minecraft yok).
- Uzak güncelleme: `update.json` (Ed25519) üretimi + verification yerel olarak doğrulandı (imza geçerli).

## v2.2.0 — arayüz paketi v2 (her açılışta zorla etkin)
- Paket 30 dosyaya çıktı: panorama (6 yüz) + panorama_overlay, LASTMC logosu, edition gizleme,
  buton alanları (text field, slider, tab, checkbox) koyu/turuncu tema, splash, dil dosyaları.
- Her başlatmada `options.txt` → `resourcePacks` + `incompatibleResourcePacks` yeniden yazılır;
  kullanıcı paketi kapatsa bile sonraki açılışta tekrar etkin (kullanıcı ayarları korunur).
  **Test edilmedi:** istemci içinde görsel doğrulama (bu ortamda Minecraft yok).
