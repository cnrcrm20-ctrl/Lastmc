# Kurulum

Bu doküman sunucu tarafını (API + paneller) ve launcher'ı üretime alma adımlarını anlatır.

## 1. Gereksinimler

| Bileşen | Minimum |
|---|---|
| Node.js | 20 LTS (22 önerilir) |
| MySQL | 8.0+ (utf8mb4) |
| İşletim sistemi | Linux (Debian/Ubuntu önerilir) |
| HTTPS | Zorunlu (panel çerezleri `Secure`) |

## 2. Dosyaları alın

```bash
git clone <repo> /opt/lastmc && cd /opt/lastmc
npm ci
cp .env.example .env
```

## 3. MySQL

Kendi sunucunuzda ayrı bir veritabanı ve kullanıcı oluşturun:

```sql
CREATE DATABASE lastmc CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'lastmc'@'127.0.0.1' IDENTIFIED BY 'GUCLU-PAROLA';
GRANT ALL PRIVILEGES ON lastmc.* TO 'lastmc'@'127.0.0.1';
FLUSH PRIVILEGES;
```

> Tablolar bu adımda **oluşturulmaz**. Uygulama yalnızca `lastmc_` ön ekli kendi tablolarını,
> siz panelden onay verdikten sonra oluşturur. Mevcut tablolara dokunmaz.

## 4. `.env`

Asgari alanlar:

```env
NODE_ENV=production
PORT=8080
PUBLIC_ORIGIN=https://panel.lastmc.com.tr
TRUST_PROXY=true

STORAGE_DRIVER=mysql
MYSQL_HOST=127.0.0.1
MYSQL_USER=lastmc
MYSQL_PASSWORD=GUCLU-PAROLA
MYSQL_DATABASE=lastmc
MYSQL_TABLE_PREFIX=lastmc_

OWNER_PASSWORD=<owner-şifresi>
CUSTOMER_PASSWORD=<sunucu-sahibi-şifresi>
COOKIE_SECURE=true
LASTMC_SECRET_KEY=<uzun-rastgele-string>   # müşteri DB parolasını şifrelemek için
```

İki şifre **birbirinden farklı** olmalıdır. İsterseniz düz metin yerine hash kullanın:

```bash
npm run hash:password -- "cok-guclu-sifre"
# çıktıyı OWNER_PASSWORD= scrypt$16384$8$1$... olarak yazın
```

## 5. Panelleri build edin

```bash
npm run build          # paneller + launcher renderer
```

Üretimde launcher renderer'ı `/preview/` altında yayınlanır. Bunu kapatmak isterseniz
`LAUNCHER_PREVIEW_DIR` değerini boş bir dizine verin veya nginx'te `/preview/` yolunu engelleyin.

## 6. Servisi başlatın (systemd)

`/etc/systemd/system/lastmc.service`:

```ini
[Unit]
Description=LastMC API
After=network.target mysql.service

[Service]
Type=simple
WorkingDirectory=/opt/lastmc
EnvironmentFile=/opt/lastmc/.env
ExecStart=/usr/bin/npm run start
Restart=always
RestartSec=5
User=lastmc

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now lastmc
```

## 7. Nginx + HTTPS

```nginx
server {
  listen 443 ssl http2;
  server_name panel.lastmc.com.tr;

  ssl_certificate     /etc/letsencrypt/live/panel.lastmc.com.tr/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/panel.lastmc.com.tr/privkey.pem;

  client_max_body_size 250m;          # EXE / görsel yüklemeleri

  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

`TRUST_PROXY=true` ve `COOKIE_SECURE=true` olduğundan proxy başlıkları zorunludur.

## 8. İlk giriş ve kurulum

1. `https://panel.lastmc.com.tr/panel/` → owner şifresi ile giriş.
2. **Kurulum** sekmesi → "Planı göster (dry-run)" ile oluşturulacak tabloları görün.
3. "Onayla ve uygula" → `lastmc_documents`, `lastmc_releases`, `lastmc_audit`, `lastmc_media`, `lastmc_migrations`.
4. **Genel** → sunucu adresi, Discord/website, duyuru, launcher durumu.
5. **Sürümler** → desteklenen Minecraft sürümleri (başlangıçta 5 sürüm hazır).
6. **Görseller** → logo ve arka plan yükleyin (boşsa launcher kendi varsayılanını kullanır).
7. **Yayınlar** → EXE yükleyip imza ile yayınlayın (bkz. [RELEASE.md](RELEASE.md)).

Sunucu sahibine yalnızca **`/customer/` adresi + customer şifresi** verilir.
Backend kaynak kodu, `.env`, MySQL erişimi ve imzalama anahtarı verilmez.

## 9. Opsiyonel: sunucu sahibinin kendi MySQL'i

Sunucu paneli → **Veritabanı**:
- "Kendi MySQL bağlantımı kullan" işaretlenir, bilgiler girilir, "Bağlantıyı test et" gerçek bağlantıyı dener.
- Nickname doğrulaması açılırsa launcher'dan gelen nickname bu tabloda aranır (yalnızca `SELECT`).
- Şifre AES-256-GCM ile şifrelenir, arayüze geri dönmez.
- **Bu bağlantı asla kaynak-of-truth değildir**: kill switch, config, duyurular LastMC veritabanında kalır.

## 10. Launcher dağıtımı

- EXE'yi GitHub Actions artifact olarak indirip sunucuya koyabilirsiniz.
- Launcher içindeki API adresi `LASTMC_API_URL` ortam değişkeni veya
  `apps/launcher/src/main/index.ts` başındaki **tek** merkezi sabitten gelir.

## 11. Sorun giderme

| Belirti | Kontrol |
|---|---|
| Panelde "DB ERİŞİMİ YOK" | MySQL servisi, `.env` kullanıcı/parola, `MYSQL_TABLE_PREFIX` |
| Giriş yapılamıyor | `OWNER_PASSWORD`/`CUSTOMER_PASSWORD` tanımlı mı, servis yeniden başlatıldı mı |
| "CSRF doğrulaması başarısız" | Ters proxy çerezleri düşürüyor mu, `TRUST_PROXY` ve `PUBLIC_ORIGIN` doğru mu |
| Görseller 404 | `UPLOAD_DIR` yazılabilir mi, `PUBLIC_MEDIA_BASE` ile nginx yolu uyumlu mu |
| Launcher "DEVRE DIŞI" | Panel → Genel → durum `disabled`; kill switch tüm kullanıcıları etkiler |


## Supabase (işletme verisi)

1. `supabase/schema.sql` dosyasını Supabase → SQL Editor içinde çalıştırın (veya `supabase db push`).
2. `.env` içine `STORAGE_DRIVER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` yazın.
3. `npm start` — API açılışta tabloları doğrular. Eksikse açık hata verir, dosya deposuna düşmez.
4. Müşteri MySQL'i panelden ayrıca girilir; yalnızca nickname doğrulaması için SELECT yetkisi verin.
