# qlik-task-akis

Qlik Sense (on-prem) reload task'ları ile uygulamalar arasındaki **tetikleme zincirlerini** akış olarak gösterir.
QMC'deki "A bitince B'yi çalıştır" kurallarını QRS'ten okur, hangi task'ın hangi app'i yüklediğini, neyin neyi
tetiklediğini, zamanlamaları, kopuk/şüpheli zincirleri, zincirin sonundaki **mashup app'lerini** ve seçilen andaki
**yükleme durumunu** tek ekranda gösterir.

**Sürüm 1.1:** birden çok Qlik Sense ortamı, AD girişi ve grup bazlı görünürlük, mashup app'leri (IIS'teki
`APP_ID_CONFIG`), zaman sorgusu (şimdi ya da seçilen an) ile renklenen kartlar, çalışma geçmişi, app boyutu,
retry/timeout, Zena etiketi, VE'ye bağlı app'ler, karmaşık yükleme bilgisi, gruplu uyarılar, sürüklenebilir kartlar,
eğri oklar, boyutlanır/küçülür/tam ekran paneller.
Sonraki adımlar: mashup kodundan sayfa çıkarma; app içindeki Script Designer akışlarıyla QVD bazında lineage ve etki analizi.

![Zincir ve yükleme durumu](docs/02-zincir-durum.png)

## Hızlı başlangıç

```bash
node unbundle.js qlik-task-akis.bundle.txt qlik-task-akis
cd qlik-task-akis
npm ci                     # lock dosyasındaki sürümler (Script Designer ile aynı); npm install daha yeni sürüm çekebilir
npm test                   # web (vitest) + server (jest)
npm run build              # arayüz server/public'e, sunucu server/dist'e

# Qlik olmadan, örnek veriyle (iki ortam, örnek mashup config, örnek kullanıcılar):
npm run start:demo         # http://localhost:3200  →  serhan / deneme (hepsi), ekipa / deneme (yalnız Prod, iki stream)

# Gerçek QRS ile: server/config/local.json yazın (aşağıda), sertifikalar server/certs altında
npm start
```

Node 20.11+. Ortama özel ayarları `server/config/local.json` dosyasına yazın (`default.json`'un üstüne birleşir; bundle
güncellemesinde korunur). Başka bir dosya için `CONFIG_FILE=...` ortam değişkeni kullanılabilir.

```json
{
  "server": { "port": 3200 },
  "qrs": { "userDirectory": "SIRKET", "userId": "svc_qlik" },
  "ortamlar": [
    {
      "id": "prod", "ad": "Prod",
      "qrs": { "url": "https://qlik-prod.sirket.local:4242", "certDir": "./certs/prod" },
      "mashup": { "configUrl": "https://mashup.sirket.local/ortak/app-config.js" },
      "cacheMinutes": 10
    },
    {
      "id": "test", "ad": "Test",
      "qrs": { "url": "https://qlik-test.sirket.local:4242", "certDir": "./certs/test" },
      "mashup": { "configUrl": "https://mashup-test.sirket.local/ortak/app-config.js" },
      "cacheMinutes": 5
    }
  ],
  "auth": {
    "mode": "ldap",
    "ldap": { "url": "ldaps://dc01.sirket.local:636", "domain": "SIRKET", "upnSuffix": "sirket.local", "baseDN": "DC=sirket,DC=local" }
  }
}
```

## Ortamlar (birden çok QRS)

- `ortamlar` listesindeki her kayıt ayrı bir Qlik Sense repository'sidir; ekranın üstündeki **Ortam** listesinden seçilir.
  Ortak QRS ayarları `qrs` altında, ortama özel olanlar her ortamın `qrs` alanında (üstüne yazılır).
  Ortak ortam varsayılanları `ortamVarsayilan` altındadır.
- `cacheMinutes`: o ortamın task/tetikleyici önbellek süresi (dk). Üst çubukta QRS'ten son okuma zamanı ve
  önbellek süresi görünür; **⟳ Yenile** hemen okur. 0: yalnız açılışta ve Yenile ile.
- `runsPollSeconds`: çalışma sonuçlarının (`/qrs/executionresult/full`) okunma aralığı (varsayılan 300 sn = 5 dk). Bir task bu aralıkta 4'ten çok çalışırsa aradaki çalışmalar geçmişe girmez.
  QRS her task için yalnız son ~4 çalışmayı tuttuğu için uygulama sonuçları kendisi biriktirir:
  `server/data/<ortam>/runs.json`, `runs.keepDays` (varsayılan 35) gün saklanır. Geçmiş zaman sorgusu bu birikime dayanır;
  uygulamanın çalışmaya başlamasından önceki anlar "bilinmiyor" görünür.
- `zenaTags`: Zena'nın tetiklediği task'lara QMC'de verilen tag adları (varsayılan `Zena`, büyük/küçük harf duyarsız).
  Bu tag'li task'lar "Zena" rozeti alır ve "Tetikleyicisi yok" bilgisinden çıkar.
- `complexDepth`: bu kadar katmandan derin zincirler "karmaşık yükleme" bilgisi alır (varsayılan 4).
- `flowLimitMinutes`: genel akış süresi limiti (dk, varsayılan 120; 0 kapalı). Seçilen andan önceki **son başarılı
  akışta** zincirin ilk task'ının başlangıcından app'in yüklemesinin bitişine kadar geçen süre bu limiti aşarsa app
  "çok uzun yükleme süresi" uyarısı alır (Uyarılar sekmesinde, kartta ⏱ rozeti).
- Sertifikalar: QMC > Certificates > Export, "Platform-independent PEM", şifresiz. `root.pem`, `client.pem`,
  `client_key.pem`; her ortam için ayrı klasör verilebilir (`certDir`). `*.pem` git ve bundle dışında kalır.
- Ortam değişkenleri: `PORT`, `CONFIG_FILE`, `AUTH_MODE`, `QRS_MODE` (tüm ortamlar için qrs|mock), `QRS_USER_DIRECTORY`,
  `QRS_USER_ID`, `QRS_CERT_DIR`, `GRAPH_CACHE_MINUTES`. `QRS_URL` ortak varsayılandır (url'si boş ortamlar kullanır; tek ortamlı kurulum için yeterli).

Okunan QRS uçları (yalnız GET):

| Uç | Ne için |
|---|---|
| `/qrs/reloadtask/full` | task, app, stream, tag, özel özellikler, etkin/pasif, max retries, timeout |
| `/qrs/externalprogramtask/full` | harici program task'ları (yoksa 404 → boş sayılır) |
| `/qrs/schemaevent/full` | zamanlı tetikleyiciler |
| `/qrs/compositeevent/full` | olay tetikleyicileri: koşullar (başarılı/başarısız), AND, zaman penceresi |
| `/qrs/app/full` | app boyutu (`fileSize`), sahibi, son reload zamanı |
| `/qrs/executionresult/full` | çalışma sonuçları (durum, başlangıç, bitiş, süre) |

## Mashup app'leri

`mashup.configUrl`, IIS'te kimlik doğrulamasız yayımlanan config dosyasının adresidir (http/https ya da yerel yol).
Dosyadaki `window.APP_ID_CONFIG = { anahtar: { appId: '...', description: '...' }, ... }` nesnesi **çalıştırılmadan**
ayrıştırılır (yalnız JS nesne yazımı: tek/çift tırnak, tırnaksız anahtar, yorum, sondaki virgül). Her anahtar mor bir
düğüm olur ve o app'i yükleyen task'ın sonuna bağlanır. Hiçbir task'ın yüklemediği anahtarlar "Yükleyeni olmayan
mashup app" bilgisi alır. Değişken adı farklıysa `mashup.variable`. Mashup kodundan sayfa çıkarma sonraki sürümde.

## Giriş ve yetki

- `auth.mode`: `none` (giriş yok, herkes her şeyi görür), `ldap` (Active Directory), `mock` (yalnız deneme).
- `ldap`: kullanıcı `kullanici`, `SIRKET\kullanici` ya da `kullanici@sirket.local` yazabilir; `kullanici@upnSuffix` ile bind
  edilir, `baseDN` doluysa `memberOf` grupları okunur. Oturum imzalı çerezle `session.ttlHours` saat sürer
  (anahtar `server/data/oturum.key`, ilk çalışmada üretilir). Hatalı denemeler kullanıcı başına yavaşlatılır.
- **Görünürlük** `server/config/yetki.json` ile verilir: AD grubu → görebileceği `ortamlar`, `streamler`, `appler`
  (id ya da ad). `"*"` hepsi. Birden çok grup birleşir. Dosya değişince yeniden başlatmadan okunur.
  Kullanıcı yalnız izinli stream/app'lerin task'larını görür; bunlara bağlı harici program task'ları da görünür.
  Gizlenen task sayısı üst çubukta yazar. Hiçbir gruba uymayan kullanıcı giriş yapar ama hiçbir şey görmez.

AD girişi sorunlarında `server` klasöründe `node ldap-test.js <kullanici>` çalıştırın (önce `npm run build`). Uygulamanın
ayarlarıyla ağ, TLS sertifika zinciri, bind (AD alt hata koduyla), gruplar ve yetki.json eşleşmesini adım adım dener;
şifreyi gizli sorar, yazmaz. "unable to get local issuer certificate" için `auth.ldap.caFile` (kurum CA'sı, PEM, tam yol)
ya da yalnız deneme için `auth.ldap.tlsInsecure: true`.

```json
{
  "gruplar": {
    "QS_Yonetici": { "ortamlar": ["*"], "streamler": ["*"] },
    "QS_Ekip_Operasyon": { "ortamlar": ["prod"], "streamler": ["ETL Katmanı", "Mashup - Operasyon"], "appler": [] }
  }
}
```

## Ekran

![Giriş](docs/01-giris.png)

- **Üst çubuk:** ortam seçimi, **Şimdi / tarih-saat** seçici, sayılar, QRS'ten son okuma zamanı + önbellek süresi,
  çalışmaların son okunma zamanı, **⟳ Yenile** (graf + mashup config + çalışmalar), kullanıcı ve Çıkış.
- **Zaman sorgusu:** kartlar seçilen andaki duruma göre renklenir: pastel **yeşil** başarılı, **sarı** çalışıyor,
  **kırmızı** hatalı, beyaz kayıt yok. Kartın altında o andaki son yüklemenin başlangıcı ve süresi (ya da
  "…'ten beri" çalışma süresi) yazar. "Şimdi" modunda durumlar `runsPollSeconds` aralığıyla tazelenir.
- **Toplam akış süresi:** kartta "akış …" olarak, ayrıntıda başlangıç task'ı ve adım sayısıyla. Son başarılı
  yüklemeden geriye doğru öncüller izlenir: her tetikleyici için, bu çalışma başlamadan en fazla 10 dk önce koşulu
  sağlayarak biten öncül çalışması aranır; VE'de tüm girişler, en erken başlayan esas alınır. Öncül bulunamazsa
  (elle, zamanlı ya da Zena başlatması) akış o task'ta başlar.
- **Oklar** eğri (bezier) ve mavidir: düz = başarılı olunca, kesikli = hata verince, noktalı = pasif.
  Mor kesikli ok task → mashup app bağıdır.
- **VE** düğümü: birden çok task'ı bekleyen tetikleyici; altında zaman penceresi ve VE'ye bağlı app sayısı (ℹ).
  Ayrıntısında VE'den önce bağlanan app'lerin listesi.
- **Kartlar sürüklenebilir;** konumlar tarayıcıda ortam başına saklanır. Tuvalin sağ üstündeki **⚙** menüsü:
  *Otomatik düzenle* (bu görünümdeki elle taşınanları sıfırlar), *Her zaman otomatik yerleşim*, *Küçük harita*.
- **Sol panel (Listeler):** Task (arama, stream/tag/tür filtresi, durum noktası, Zena rozeti), Zincir (katman sayısı,
  mashup sayısı, "karmaşık yükleme" ve Zena rozetleri), Mashup (anahtar/açıklama/app araması), Uyarı.
- **Sağ panel (Ayrıntı):** seçilen andaki durum, app, app boyutu, sahip, son reload, yeniden deneme, zaman aşımı,
  tag/özel özellikler, zamanlama (+ ham QRS alanları), tetikleyenler, tetikledikleri, beslediği mashup app'leri ve
  **kayıtlı tüm çalışmalar**.
- **Alt panel (Çalışmalar):** görünümdeki task'ların seçilen andan önceki 2 sa / 12 sa / 24 sa / 7 gün içindeki
  çalışmaları, çalışıyor/hatalı süzgeci; satıra tıklayınca task seçilir.
- **Paneller** Script Designer'daki gibi: kenarlarından sürükleyerek boyutlanır, **–** ile küçülür (şerit olarak kalır,
  tıklayınca açılır; çift tık da küçültür/açar), **□** ile tam ekran olur. Düzen tarayıcıda saklanır.
- Sağ tık menüsü tüm ekranda kapalıdır (yalnız metin kutularında kopyala/yapıştır için açık).
- Adres çubuğu ortam, odak, görünüm ve seçilen zamanla güncellenir (`#o=prod&f=<taskId>&m=down&t=...`), paylaşılabilir.

![Mashup app'i ve yükleyenleri](docs/03-mashup.png)
![Geçmiş bir an](docs/06-gecmis-zaman.png)
![Ekip kullanıcısı: yalnız kendi stream'leri](docs/07-ekip-kullanicisi.png)

### Uyarılar

Uyarı sekmesi önce öneme (Hatalar / Uyarılar / Bilgiler), içinde türe göre gruplanır; gruplar açılıp kapanır.

| Tür | Önem | Anlamı |
|---|---|---|
| Döngü | hata | task'lar birbirini tetikliyor (sonsuz döngü riski) |
| Eksik öncül | hata | tetikleyici listede olmayan bir task'a bağlı (silinmiş ya da servis kullanıcısı göremiyor) |
| Zincirde pasif task | hata/uyarı | tetikleyici etkin ama öncül task pasif; zincir kopuk |
| Pasif task tetikleniyor | uyarı | tetikleyici etkin, hedef task pasif |
| Koşulsuz tetikleyici | uyarı | olay tetikleyicisinde hiç koşul yok |
| Tetikleyicisi yok | bilgi | etkin task'ın etkin zamanlaması ya da olay tetikleyicisi yok ve Zena tag'i de yok |
| Aynı app'e birden çok task | bilgi | bir app'i birden çok task yüklüyor |
| Karmaşık yükleme | bilgi | zincir `complexDepth` katmandan derin |
| Çok uzun yükleme süresi | uyarı | seçilen andaki son başarılı akış `flowLimitMinutes`'ı aşıyor (zamana göre değişir) |
| Yükleyeni olmayan mashup app | bilgi | config'teki app'i hiçbir task yüklemiyor (ya da app QRS'te yok) |

![Gruplu uyarılar](docs/04-uyarilar.png)

## API

| Uç | Açıklama |
|---|---|
| `GET /api/me` | giriş türü, kullanıcı, gruplar, görebildiği ortamlar |
| `POST /api/login` `{kullanici, sifre}` / `POST /api/logout` | oturum |
| `GET /api/graph?ortam=` | graf (kullanıcının görebildiği kadarı), QRS okuma zamanı, önbellek süresi, mashup okuma zamanı/hatası |
| `POST /api/refresh?ortam=` | QRS'i, mashup config'i ve çalışmaları hemen yeniden okur |
| `GET /api/status?ortam=&at=` | seçilen andaki task durumları ve toplam akış süreleri (`at` ISO; yoksa şimdi) |
| `GET /api/runs/task?ortam=&taskId=` | bir task'ın kayıtlı tüm çalışmaları |
| `POST /api/runs/between?ortam=` `{from, to, taskIds}` | alt panel |
| `GET /api/health` | `{ok:true}` |

Graf tipleri: `server/src/graph/model.ts` (arayüz de aynı dosyayı kullanır).

## Doğrulanması gerekenler (gerçek QRS'te)

- Zamanlama özeti `incrementOption` değerlerini 0 bir kez, 1 saatlik, 2 günlük, 3 haftalık, 4 aylık, 5 özel kabul eder.
- `ruleState` 1 başarılı, 2 başarısız olarak yorumlanır.
- `executionresult` durum kodları: 1 tetiklendi, 2 başladı, 3 kuyrukta, 10 yeniden deneniyor (hepsi çalışıyor sayılır), 7 başarılı, 8/11 hata, 6 iptal (hata),
  9 atlandı. Hiç başlamamış (1753 tarihli) kayıtlar alınmaz.
- `taskSessionTimeout` dakika, `maxRetries` sayı olarak gösterilir.
- AD: `memberOf` CN adları yetki.json'daki grup adlarıyla birebir (büyük/küçük harf duyarsız) eşleşir.

## Geliştirme

```bash
npm run dev:server         # ts-node, :3200
npm run dev:web            # vite, :5173 (/api isteklerini :3200'e yönlendirir)
npm run bundle             # qlik-task-akis.bundle.txt üretir
```

Yerleşim bağımlılıksızdır (`web/src/core/layout.ts`, katmanlı Sugiyama benzeri), React Flow (`@xyflow/react`) çizer.
Kurum içi npm aynası yeni paket sürümlerine 403 verebildiği için ek paket olarak yalnız `ldapts` (Script Designer'daki
sürüm) eklendi; diğer sürümler de Script Designer'ın çalışan lock dosyasından alındı.
