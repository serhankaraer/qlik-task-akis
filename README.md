# qlik-task-akis

Qlik Sense (on-prem) reload task'ları ile uygulamalar arasındaki **tetikleme zincirlerini** akış olarak gösterir.
QMC'deki "A bitince B'yi çalıştır" kurallarını QRS'ten okur, hangi task'ın hangi app'i yüklediğini, neyin neyi
tetiklediğini, zamanlamaları, kopuk/şüpheli zincirleri, zincirin sonundaki **mashup app'lerini** ve seçilen andaki
**yükleme durumunu** tek ekranda gösterir.

**Sürüm 1.1:** birden çok Qlik Sense ortamı, AD girişi ve grup bazlı görünürlük, mashup app'leri (IIS'teki
`APP_ID_CONFIG`), zaman sorgusu (şimdi ya da seçilen an) ile renklenen kartlar, çalışma geçmişi, app boyutu,
retry/timeout, Zena etiketi, VE'ye bağlı app'ler, karmaşık yükleme bilgisi, gruplu uyarılar, sürüklenebilir kartlar,
eğri oklar, boyutlanır/küçülür/tam ekran paneller.
**Sürüm 1.2:** 24 saatlik zaman seçici; Script Designer'daki gibi panel düğmeleri ve tam ekran (tuval dahil);
 zincirin başı yeniden başlayınca sırası gelmemiş task'lar beyaz ("öncül bekliyor");
Hatalı / Çalışıyor / Kuyrukta / Retry / Tamamlanmadı / Çok uzun süzgeçleri (task, zincir, mashup); toplam akış süresinin açılır adım listesi;
çalışma geçmişi günlük dosyalarda (365 gün, bellekte yalnız son 35 gün); sıkıştırılmış ve önbellekli API yanıtları.
**Sürüm 1.4:** VE'nin süresi dolunca bekleyen task'ın "çalışmayacak" görünmesi; "VE beklemesi"nin kuyruktan ayrılması;
birden çok tetikleyici için VEYA düğümü; Ayrıntı'daki günlükte zincir başlangıcına göre görünüm; eksik kayıtların
"Durumu bilinmiyor" gösterilmesi; çoklu seçimli süzgeçler; bitişi QRS'ten alınamayan çalışmaların sürüyor görünmemesi.
**Sürüm 1.5:** zincirin süresini belirleyen task'ların (darboğaz) tuvalde vurgulanması; QRS'ten ilk okumadan sonra
yalnız değişen kayıtların okunması.
Kurulum ve güncelleme: [Kurulum ve güncelleme](#kurulum-ve-güncelleme-çalışma-geçmişini-kaybetmeden).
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
      "mashup": { "configUrl": "https://mashup.sirket.local/ortak/app-config.js" }
    },
    {
      "id": "test", "ad": "Test",
      "qrs": { "url": "https://qlik-test.sirket.local:4242", "certDir": "./certs/test" },
      "mashup": { "configUrl": "https://mashup-test.sirket.local/ortak/app-config.js" }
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
- **Qlik'in okunması** (üst düzey `cache.minutes`, varsayılan 5): sunucu bütün ortamların Qlik verisini (task, app,
  tetikleyici, mashup config ve çalışma sonuçları) birlikte, saatin 5'in katı dakikalarında (:00, :05, :10…) kendisi
  okur; açılışta da bir kez okur. **Kullanıcı istekleri Qlik'e hiç gitmez**: ekranlar ve **⟳ Yenile** yalnız sunucudaki
  son okumayı getirir. Okuma hata alırsa eski veri hata notuyla kalır, bir sonraki 5 dakikada yeniden denenir. 0: yalnız açılışta.
  Eski sürümlerin ortam bazlı `cacheMinutes` / `runsPollSeconds` ayarları ve `GRAPH_CACHE_MINUTES` artık kullanılmaz; dosyada kalmaları sorun çıkarmaz.
- Çalışma sonuçları (`/qrs/executionresult/full`): bir task iki okuma arasında 4'ten çok çalışırsa aradaki çalışmalar geçmişe girmez.
  QRS her task için yalnız son ~4 çalışmayı tuttuğu için uygulama sonuçları kendisi biriktirir (bkz. *Çalışma geçmişi*).
  Geçmiş zaman sorgusu bu birikime dayanır; uygulamanın çalışmaya başlamasından önceki anlar "bilinmiyor" görünür.
- `zenaTags`: Zena'nın tetiklediği task'lara QMC'de verilen tag adları (varsayılan `Zena`, büyük/küçük harf duyarsız).
  Bu tag'li task'lar "Zena" rozeti alır ve "Tetikleyicisi yok" bilgisinden çıkar.
- `complexDepth`: bu kadar katmandan derin zincirler "karmaşık yükleme" bilgisi alır (varsayılan 4).
- `flowLimitMinutes`: genel akış süresi limiti (dk, varsayılan 120; 0 kapalı). Seçilen andan önceki **son başarılı
  akışta** zincirin ilk task'ının başlangıcından app'in yüklemesinin bitişine kadar geçen süre bu limiti aşarsa app
  "çok uzun yükleme süresi" uyarısı alır (Uyarılar sekmesinde, kartta ⏱ rozeti).
- `queueWarnMinutes`: son çalışması kuyrukta bu kadar dakikadan uzun bekleyen task'lar "Kuyrukta bekleme" uyarısı alır
  (varsayılan 1; 0 kapalı).
- Sertifikalar: QMC > Certificates > Export, "Platform-independent PEM", şifresiz. `root.pem`, `client.pem`,
  `client_key.pem`; her ortam için ayrı klasör verilebilir (`certDir`). `*.pem` git ve bundle dışında kalır.
- Ortam değişkenleri: `PORT`, `CONFIG_FILE`, `AUTH_MODE`, `QRS_MODE` (tüm ortamlar için qrs|mock), `QRS_USER_DIRECTORY`,
  `QRS_USER_ID`, `QRS_CERT_DIR`. `QRS_URL` ortak varsayılandır (url'si boş ortamlar kullanır; tek ortamlı kurulum için yeterli).

### Çalışma geçmişi

- Disk: `<dataDir>/<ortam>/runs/YYYY-MM-DD.ndjson`, her gün için bir dosya (çalışmanın başlangıç günü, UTC), satır başına
  bir çalışma. Her okumada yalnız **yeni ya da değişen** çalışmalar dosyanın sonuna eklenir; dosyanın tamamı yeniden
  yazılmaz. Aynı çalışmanın birden çok satırı varsa (çalışıyor → başarılı) sonuncusu geçerlidir; 2 günden eski
  dosyalar günde bir kez tekrarsız hale getirilir.
- `runs.keepDays` (varsayılan 365): bundan eski gün dosyaları silinir. `runs.hotDays` (varsayılan 35): bellekte tutulan
  gün sayısı. "Şimdi" ve son 35 gün içindeki anlar bellekten, daha eski bir an seçilirse yalnız o ana yakın günlerin
  dosyaları okunur (son okunan 40 gün önbellekte). Ayrıntıdaki **Daha eski çalışmaları göster** bir task'ın tüm
  geçmişini dosyalardan okur.
- Ölçüm (2117 task, günde 1 çalışma, 365 gün = 140 MB): açılış ~1 sn, bellek ~40 MB; 6 ay önceki bir an ilk seçimde
  ~30 ms, tekrarında ~5 ms; bir task'ın 365 günlük geçmişi ~0,3 sn.
- Eski sürümün `data/<ortam>/runs.json` dosyası ilk açılışta günlük dosyalara taşınır ve `runs.json.tasindi` olarak
  yeniden adlandırılır (silinmez; sorun olmazsa sonra silebilirsiniz).

Okunan QRS uçları (yalnız GET):

| Uç | Ne için |
|---|---|
| `/qrs/reloadtask/full` | task, app, stream, tag, özel özellikler, etkin/pasif, max retries, timeout |
| `/qrs/externalprogramtask/full` | harici program task'ları (yoksa 404 → boş sayılır) |
| `/qrs/schemaevent/full` | zamanlı tetikleyiciler |
| `/qrs/compositeevent/full` | olay tetikleyicileri: koşullar (başarılı/başarısız), AND, zaman penceresi |
| `/qrs/app/full` | app boyutu (`fileSize`), sahibi, son reload zamanı |
| `/qrs/executionresult/full` | çalışma sonuçları (durum, başlangıç, bitiş, süre) |
| `/qrs/tag/full`, `/qrs/stream/full` | ad değişikliğini fark etmek için |
| `/qrs/<uç>/count` | artımlı okumadan sonra kayıt sayısının denetimi |

**Artımlı okuma.** Açılışta ve sonra saatte bir her şey baştan okunur; aradaki 5 dakikalık okumalarda QRS'e filtre
verilip yalnız değişenler istenir (`modifiedDate gt '…'`; app'te `lastReloadTime` de; çalışmalarda son bir saatte
başlayan ya da biten ile bitişi yazılmamış olanlar). Kayıp olmaması için her okumada üç denetim yapılır, biri
tutmazsa o uç hemen baştan okunur:

- Aralık, eldeki en yeni kaydın tarihinden biraz geriden başlar (10 dk; çalışmalarda 1 saat). O kayıtlar yanıtta yeniden
  gelmelidir. Gelmiyor ama QRS'te duruyorlarsa filtre o sunucuda güvenilir değildir (ör. saat dilimi): günlüğe uyarı
  yazılır ve o uç, uygulama yeniden başlayana kadar her seferinde tümüyle okunur.
- Eldeki kayıt sayısı QRS'in `count` yanıtıyla tutmalıdır (silinenler).
- Task ya da tetikleyici değiştiyse tetikleyicilerin tümü, tag ya da stream adı değiştiyse her şey baştan okunur.

Okuma süreleri uç uç, sunucu günlüğünde ve üst çubuktaki QRS zamanının ipucunda yazar ("tümü" / "yalnız değişenler").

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

- **Üst çubuk:** ortam seçimi, **Şimdi / tarih + saat + dakika** seçici (24 saat; dakika 5'er), sayılar, QRS'ten son okuma zamanı + okuma aralığı,
  çalışmaların son okunma zamanı, **⟳ Yenile** (sunucudaki son okumayı getirir, Qlik'e istek göndermez), kullanıcı ve Çıkış.
- **Zaman sorgusu:** kartlar seçilen andaki duruma göre renklenir: pastel **yeşil** başarılı, **sarı** çalışıyor,
  **kırmızı** hatalı, düz çerçeveli beyaz kayıt yok. **Kesikli çerçeveli beyaz, öncül bekliyor:** zincirin başındaki task, bu task'ın son
  çalışmasından sonra yeniden başlamış; önündeki task'lar henüz bitmemiştir ve önceki çalışması kartta gösterilmez
  ("⏳ öncül bekliyor · zincir 23:16'da başladı"). Yalnız "hata verince" tetiklenen task'lar (bildirim vb.) sıra beklemez.
  Kartın altında o andaki son yüklemenin başlangıcı ve süresi (ya da
  "…'ten beri" çalışma süresi) yazar. "Şimdi" modunda durumlar sunucunun 5 dakikalık okumasıyla tazelenir.
- **Toplam akış süresi:** kartta "akış …" olarak, ayrıntıda başlangıç task'ı ve adım sayısıyla. Son başarılı
  yüklemeden geriye doğru öncüller izlenir: her tetikleyici için, bu çalışma başlamadan en fazla 10 dk önce koşulu
  sağlayarak biten öncül çalışması aranır. VE'yi son biten giriş tetikler: yalnız onun hemen önce bitmiş olması
  beklenir, diğer girişler VE'nin zaman penceresi içinde saatler önce bitmiş olabilir; akış en erken başlayan girişin
  zincirinden sayılır (v1.3'ten önce girişler arası 10 dk'yı aşınca süre sıfırlanıyordu). Öncül bulunamazsa
  (elle, zamanlı ya da Zena başlatması) akış o task'ta başlar. Ayrıntıdaki **▸ N adım** düğmesi toplamı oluşturan
  adımları açar: her task'ın başlangıcı, kuyruk ve yükleme süresi, varsa önceki adımın bitişinden tetiklenmeye kadar
  geçen süre; altta toplamlar. Araya VE giriyorsa ayrı **VE** satırında girişleri, bitiş saatleri ve **VE beklemesi**
  (diğer girişlerin bitmesini bekleme; kuyruk sayılmaz) yazar; geçmişte çalışması bulunmayan giriş "geçmişte yok" olarak belirtilir.

![Akış adımları ve VE](docs/v13-03-ve-adimlari.png)
- **Oklar** eğri (bezier) ve mavidir: düz = başarılı olunca, kesikli = hata verince, noktalı = pasif.
  Mor kesikli ok task → mashup app bağıdır.
- **VE** düğümü: birden çok task'ı bekleyen tetikleyici; içinde zaman penceresi ve VE'ye bağlı app sayısı (ℹ), altında
  o andaki durumu: "1/2 · kalan 35 dk", "✓" ya da "⌛ süre doldu". Ayrıntısında her girişin bitiş saati, sürenin dolacağı
  an ve VE'den önce bağlanan app'ler.
- **VE süresi.** Süre, ilk biten girişle başlar. Diğer girişler süresinde koşulu sağlamazsa (hata alan giriş "başarılı
  olunca" koşulunu sağlamaz) sonraki task artık "öncül bekliyor" görünmez: **Tamamlanmadı (VE süresi doldu)** olur, ardındaki
  task'larda "öncülü çalışmayacak" yazar, Uyarılar'a "VE süresi doldu" düşer. Qlik'in kuralı kayan penceredir: süresi
  dolan ilk giriş sayılmaz, süre kalan girişlere göre yeniden işler. Süre, çalışmaların son okunduğu ana göre
  değerlendirilir. Task'ı başka bir tetikleyici hâlâ başlatabilecekse beklemeye devam eder.
- **VEYA** düğümü: task'ın birden çok etkin olay tetikleyicisi varsa araya konur; herhangi biri task'ı başlatır. Qlik'te
  ayrı bir nesne değildir, yalnız çizimdir. VE, tek bir tetikleyici sayılır. Zamanlama da VEYA'ya bağlanır.

![VE süresi doldu](docs/v14-01-ve-suresi.png)
![VEYA düğümü](docs/v14-02-veya.png)
- **Darboğaz:** zincirin süresini belirleyen yol turuncu çerçeve ve kalın okla vurgulanır (araç çubuğundaki **Darboğazı
  göster**). Son başarılı akışta bitişten geriye gidilir; her adımda sonraki task'ı fiilen başlatan, VE'de **en geç biten**
  giriş izlenir. Kartta task'ın kendi süresi (kuyruk ve retry dahil) ve toplamdaki payı yazar. Dolu turuncu rozet,
  kısaltılırsa en çok kazandıracak task'tır. Sol üstteki kutu ilk üçünü "en çok … kazandırır" ile listeler: task hiç sürmeseydi zincir
  en fazla bu kadar erken biterdi, sonrasında başka bir kol belirleyici olur. Bir task odaktayken ("Yukarı", "İkisi") yol o
  task'a kadardır; "Tüm zincir" ve "Aşağı"da toplam akışı en uzun olan task'a kadar.

![Darboğaz](docs/v15-01-darbogaz.png)
- **Kartlar sürüklenebilir;** konumlar tarayıcıda ortam başına saklanır. Tuvalin sağ üstündeki **⚙** menüsü:
  *Otomatik düzenle* (bu görünümdeki elle taşınanları sıfırlar), *Her zaman otomatik yerleşim*, *Küçük harita*.
- **Sol panel (Listeler):** Task (arama, stream/tag/node/kişi filtresi, durum noktası, Zena rozeti), Zincir (katman sayısı,
  mashup sayısı, "karmaşık yükleme" ve Zena rozetleri), Mashup (anahtar/açıklama/app araması), Uyarı.
  Task, Zincir ve Mashup sekmelerinin üstünde seçilen ana göre **Hatalı / Çalışıyor / Kuyrukta / Retry / Tamamlanmadı / Çok uzun** süzgeçleri vardır
  (sayılarıyla): zincir, içindeki herhangi bir task uyuyorsa; mashup app, yükleyen task'lardan biri uyuyorsa listelenir.
  "Çok uzun": son başarılı akışı `flowLimitMinutes`'ı geçenler.
- **Açılır süzgeçler** (solda stream, tag, node, kişi; günlükte node, kişi) birden çok seçime izin verir: aynı süzgeçte
  seçilenlerden **herhangi birine**, farklı süzgeçlerin **hepsine** uyanlar listelenir. Seçenek çoksa listenin üstünde
  arama kutusu çıkar.
- **Node süzgeci** seçilen ana göre task'ın son (ya da süren) çalışmasının node'una bakar. **Kişi süzgeci** iki
  gruptur: task'ı son değiştiren, app sahibi.
- **Öncül bekliyor** ile **Scheduler kuyruğunda** ayrıdır. Öncül bekliyor (beyaz, kesikli): zincir yeniden başladı ama
  bu task'ın önündeki task'lar henüz bitmedi. Scheduler kuyruğunda (turuncu): Qlik task'ı tetikledi (Triggered ya da
  Queued) ama yükleme başlamadı. **Kuyrukta** süzgeci ikincisini gösterir; "Çalışıyor"a sayılmaz.
- **Kuyruk süresi** yalnız Qlik'in çalışma kaydına yazdığı durum geçişlerinden (`executionresult.details`) hesaplanır:
  Triggered ve Queued durumlarında geçen süre. Öncülün bitişinden tahmin yapılmaz; geçiş bilgisi olmayan eski kayıtta
  "-" yazar. Kaydın `status` alanı son durumu tutar; biten çalışmada 3 (Queued) görünmez. Okuma aralığı
  (5 dk) süreyi değiştirmez, "şu an kuyrukta" bilgisini geciktirir.
- **Retry** ayrı durumdur (mavi). Task hata alınca Qlik yeni bir çalışma kaydı açar; kaydın ilk geçişi
  "from Retry to Started" olur. **Retry** sütunu ilk denemenin başından bu denemenin başına kadar geçen süredir; "↻2"
  ikinci denemeyi gösterir. Retry kuyruk sayılmaz. **Retry** süzgeci, süren ya da son çalışması retry olan task'ları
  gösterir; süren retry "Çalışıyor"a da girer. Çalışma günlüğünde bitmiş retry'lar da bu süzgeçle bulunur.
- **Bitişi alınamayan çalışma.** QRS task başına son ~4 kaydı tutar; bir kaydın kapanışı hiç gelmeyebilir. Böyle bir kayıt
  sonsuza kadar "çalışıyor" ya da "yeniden deneniyor" kalmaz: ardından retry geldiyse o anda hatayla bitmiş sayılır;
  son denemeyse ve ilk denemenin kaydı daha sonra kapandıysa onun sonucuyla kapanır (ipucunda yazar); hiçbiri yoksa ve
  task yeniden çalıştıysa ya da kayıt QRS'ten silindiyse **"Durumu bilinmiyor"** olur, süresi yazılmaz. Bunlar
  okurken hesaplanır, saklanan kayıtlar değişmez; eski kayıtlar da düzelir.
- **Eksik kayıt.** Olması gereken ama kaydı bulunmayan çalışma, günlüklerde kesik çerçeveli **Durumu bilinmiyor** satırı
  olarak görünür (kart durumunu ve uyarıları etkilemez; saklanan dosyalara yazılmaz):
  - *Eksik deneme:* bir retry var ama hemen öncesinde hata alan deneme yok (Qlik hatadan hemen sonra yeniden dener;
    10 dk'dan uzun boşluk eksik sayılır). Deneme sayısına (↻) dahildir.
  - *Zamanlama:* etkin zamanlama tetiklemeliydi ama o saatte (en çok 15 dk sonrasına kadar) kayıt yok. O sırada önceki
    çalışma sürüyorsa "önceki çalışma sürüyordu" yazar: Qlik yenisini başlatmamış olabilir. Gün içinde sık çalışan
    task'larda art arda eksikler tek satırdır ("12 tetik"), süren çalışma sırasında geçen tetikler listelenmez.
    Yalnız anlamı kesin zamanlamalar (her N dakika/saat/gün, haftanın günleri) denetlenir; task'ın ilk kaydından ve
    zamanlamanın son değiştirildiği andan öncesi aranmaz. Olay tetikleyicisiyle çalışan task'larda aranmaz.
- **Ayrıntı'daki günlük** iki türlü okunur (seçim tarayıcıda saklanır):
  - *Task başlangıcı:* task'ın kendi başlangıcı, kuyruk ve toplam süresi. Retry satırının toplamı ilk denemenin başından
    sayılır; altındaki "deneme …" yalnız o denemedir.
  - *Zincir başlangıcı:* her çalışmanın, onu başlatan zincirin başlangıç zamanı ve kök task'ı; task'ın zincir başından
    kaç dakika sonra başladığı ("+23 dk") ve zincirin başından task'ın bitişine geçen süre. Zinciri bulunamayan
    çalışmada (elle ya da zamanlı) "bu task ile başladı" yazar.

![Günlük, zincir başlangıcına göre](docs/v14-03-gunluk-zincir.png)
![Takılan denemeler ve eksik kayıtlar](docs/v14-04-eksik-kayit.png)
- **Durum grupları.** Qlik'in 13 durumu şu gruplarda gösterilir; tam ad kartta, günlükte ve Ayrıntı'da yazar:

  | Grup | Qlik durumu |
  |---|---|
  | Hatalı | FinishedFail |
  | Çalışıyor | Started (süren retry dahil) |
  | Kuyrukta | Triggered, Queued |
  | Retry | Retry |
  | Tamamlanmadı | Skipped, Aborted, AbortInitiated, Aborting, Error, Reset; ayrıca VE süresi dolanlar ve durumu bilinmeyenler |

  Skipped: tetiklendi ama çalıştırılmadı. Bilinen nedenler: task pasif; app için reload kapalı ("App not enabled");
  app'i o sırada başka bir task yüklüyor ("App already updating"); app'i çalıştırabilecek scheduler yok. Qlik'in yazdığı
  neden kartın ipucunda, günlükte ve Ayrıntı'da gösterilir. Pasif task'ın Skipped olması uyarı üretmez. Task çalışırken
  atlanan tetik, süren çalışmanın sonucunu örtmez; yalnız Çalışma günlüğünde görünür.
- **Uyarılar** sekmesinde "Scheduler kuyruğunda bekleme" yanında iki tür daha vardır: "Retry ile yüklendi" (kaçıncı
  deneme, önceki denemelerde geçen süre) ve "Tamamlanmadı" (nedeniyle).
- **Toplam** süre her yerde kuyruk ve önceki denemeler dahildir; **Yükleme** bunların dışındaki süredir. Toplam akış
  süresi de hata alan ilk denemenin başından sayılır.
- **Kuyruk ayıklama:** `kuyruk-test.js` (repo kökünde), verilen task'ın QRS kayıtlarını durum geçişleriyle yazar;
  özetinde Skipped kayıtlarını task'ın etkin/pasif olmasına ve Qlik'in yazdığı nedene göre sayar.
- **Sağ panel (Ayrıntı):** seçilen andaki durum, app, app boyutu, app sahibi, son reload, son değiştiren, node, kuyruk, retry, yeniden deneme, zaman aşımı,
  tag/özel özellikler, zamanlama (+ ham QRS alanları), tetikleyenler, tetikledikleri, beslediği mashup app'leri ve
  son 35 günün çalışmaları (daha eskisi düğmeyle).
- **Seçim yokken** tuval boştur (uygulama böyle açılır); **✕ Seçimi temizle** buna döner. Alt paneldeki çalışma günlüğü
  bu durumda tüm ortamı listeler. En çok 20.000 kayıt gelir, aşılırsa en yeniler gösterilir.
- **Alt panel (Çalışma günlüğü):** bir seçim varken **Görünüm / Tüm ortam** düğmesiyle görünümdeki task'ların seçilen andan önceki 2 sa / 12 sa / 24 sa / 7 gün içindeki
  ya da tüm ortamdaki çalışmalar; durum (birden çok seçilebilir), task/app adı, node ve kişi süzgeçleri; satıra tıklayınca task seçilir.
- **Paneller** Script Designer'daki gibi: kenarlarından sürükleyerek boyutlanır; sağ üst köşedeki **«** / **»** ile
  daralır (yanlarda başlığı dikey yazan dar şerit kalır, tıklayınca açılır; çift tık da daraltır/açar), alt panelde
  sekme çubuğu kalır. **⛶** paneli tam ekran yapar, **⤡** ya da **Esc** geri alır; diğer panellerin boyutu korunur.
  Tuvalin tam ekran düğmesi sol alttaki yakınlaştırma düğmelerinin altındadır. Düzen tarayıcıda saklanır.
- Sağ tık menüsü tüm ekranda kapalıdır (yalnız metin kutularında kopyala/yapıştır için açık).
- Adres çubuğu ortam, odak, görünüm ve seçilen zamanla güncellenir (`#o=prod&f=<taskId>&m=down&t=...`), paylaşılabilir.

![Seçim yokken boş tuval ve tüm ortamın günlüğü](docs/v13-01-tum-ortam.png)
![Çalışma süzgeçleri](docs/v13-02-suzgecler.png)
![Çalışan zincirler süzgeci](docs/v12-04-calisan-zincirler.png)
![Daraltılmış paneller](docs/v12-05-daraltilmis.png)
![Tuval tam ekran](docs/v12-07-tuval-tam-ekran.png)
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
| Scheduler kuyruğunda bekleme | uyarı | seçilen anda süren ya da son çalışma kuyrukta `queueWarnMinutes`'tan uzun bekledi (zamana göre değişir) |
| VE süresi doldu | uyarı | VE'nin diğer girişleri süresinde koşulu sağlamadı, sonraki task bu turda çalışmayacak (zamana göre değişir) |
| Yükleyeni olmayan mashup app | bilgi | config'teki app'i hiçbir task yüklemiyor (ya da app QRS'te yok) |

![Gruplu uyarılar](docs/04-uyarilar.png)
![Retry](docs/v13-06-retry.png)
![Tamamlanmadı ve uyarıları](docs/v13-07-tamamlanmadi.png)
![Kuyrukta süzgeci](docs/v13-05-kuyrukta-suzgeci.png)
![Kuyrukta bekleme uyarıları](docs/v13-04-kuyruk-uyarisi.png)

## API

| Uç | Açıklama |
|---|---|
| `GET /api/me` | giriş türü, kullanıcı, gruplar, görebildiği ortamlar |
| `POST /api/login` `{kullanici, sifre}` / `POST /api/logout` | oturum |
| `GET /api/graph?ortam=` | graf (kullanıcının görebildiği kadarı), QRS okuma zamanı, okuma aralığı (dk), mashup okuma zamanı/hatası. gzip + ETag (değişmediyse 304) |
| `GET /api/version?ortam=` | sunucu önbelleğinin sürümü (sayfa 20 sn'de bir yoklar, yalnız değişince veriyi yeniden ister) |
| `GET /api/status?ortam=&at=` | seçilen andaki task durumları (`pending` = öncül bekliyor, `blocked` = VE süresi doldu / öncülü çalışmayacak), VE durumları, toplam akış süreleri ve adımları (`at` ISO; yoksa şimdi). Çalışmalar yeniden okunana kadar önbellekten, gzip |
| `GET /api/critical?ortam=&taskId=&at=` | task'ın `at`'tan önceki son başarılı akışında süreyi belirleyen yol: adım başına kendi süresi (`ownMs`) ve en çok kazanç (`gainMs`) |
| `GET /api/runs/task?ortam=&taskId=&tum=1` | bir task'ın çalışmaları (`chain`: zincirinin başlangıcı, `missing`: eksik kayıt): son 35 gün (`more`: daha eskisi var); `tum=1` tüm geçmiş |
| `POST /api/runs/between?ortam=` `{from, to, taskIds}` ya da `{from, to, tum: true}` | çalışmalar listesi (`tum`: görülebilen tüm task'lar), `total` toplam kayıt sayısı |
| `GET /api/health` | `{ok:true}` |

Graf tipleri: `server/src/graph/model.ts` (arayüz de aynı dosyayı kullanır).

### Hız

2117 task / 1052 tetikleyici / 365 günlük geçmişle ölçüldü (v1.1 → v1.2):

| | v1.1 | v1.2 |
|---|---|---|
| `/api/graph` aktarılan | 1,7 MB | 265 KB (gzip); sayfa yeniden açılınca 304 |
| `/api/status` aktarılan | 1,1 MB | 171 KB (gzip) |
| `/api/status` sunucu süresi | 70–115 ms (her istekte, her kullanıcı için) | ~2 ms (çalışmalar yeniden okunana kadar önbellek) |
| İlk açılış (20 Mbit/sn, 4 kat yavaş işlemci) | ~3,1 sn | ~2,0 sn |

Arayüzde graf dizini yalnız graf değişince kurulur (v1.1'de her durum yenilemesinde yeniden kuruluyordu); task listesi
150'şer satır çizilir.

## Kurulum ve güncelleme (çalışma geçmişini kaybetmeden)

Kod ile veriyi ayırın; her sürüm yeni bir klasöre açılır, ayarlar ve çalışma geçmişi kod klasörünün dışında kalır.

```
D:\qlik-task-akis\
  ayarlar\local.json      ortamlar, QRS, LDAP ayarları
  ayarlar\yetki.json      AD grubu → ortam/stream/app eşlemesi
  sertifikalar\<ortam>\   client.pem, client_key.pem, root.pem
  veri\                   çalışma geçmişi (veri\<ortam>\runs\*.ndjson) ve oturum anahtarı
  surumler\v1.2\          kod (bundle'dan açılır)
```

`ayarlar\local.json` içinde yollar mutlak verilir (Windows'ta `/` ya da `\\` kullanın):

```json
{
  "server": { "dataDir": "D:/qlik-task-akis/veri" },
  "auth": { "yetkiFile": "D:/qlik-task-akis/ayarlar/yetki.json", "session": { "secretFile": "D:/qlik-task-akis/veri/oturum.key" } },
  "qrs": { "certDir": "D:/qlik-task-akis/sertifikalar/prod" },
  "ortamlar": [ { "id": "prod", "ad": "Prod", "qrs": { "url": "https://qlik-sunucu:4242" } } ]
}
```

Uygulama `CONFIG_FILE` ile bu dosyayı okur (mutlak yol olabilir): `set CONFIG_FILE=D:\qlik-task-akis\ayarlar\local.json`.

**Her güncellemede:**

1. Yeni sürümü yeni klasöre açın ve derleyin: `node unbundle.js qlik-task-akis.bundle.txt D:\qlik-task-akis\surumler\v1.2`,
   sonra o klasörde `npm ci` ve `npm run build`. Eski sürüm bu sırada çalışmaya devam eder.
2. Eski sürümü durdurun, yenisini aynı `CONFIG_FILE` ile başlatın (`npm start` ya da servis tanımında klasörü
   değiştirin). Sorun olursa eskisini yeniden başlatmak yeter; veri klasörü ortaktır.
3. Kesinti sırasında kayıp olmaz: açılışta QRS'ten her task'ın son ~4 çalışması okunur ve geçmişe eklenir.
   Kesinti sırasında 4'ten çok çalışan bir task yoksa boşluk kalmaz.

**v1.1'den v1.2'ye ilk geçiş (bir kez):**

1. Eski sürümü durdurun.
2. `<eski klasör>\server\data\<ortam>\runs.json` dosyalarını `D:\qlik-task-akis\veri\<ortam>\runs.json` olarak
   kopyalayın (ortam başına). `server\data\oturum.key` dosyasını da `veri` altına kopyalarsanız açık oturumlar düşmez.
   `config\local.json` ve `config\yetki.json` dosyalarını `ayarlar` altına, `server\certs` içeriğini `sertifikalar`
   altına taşıyın ve yolları yukarıdaki gibi verin.
3. v1.2'yi başlatın. İlk açılışta `runs.json` günlük dosyalara taşınır (`veri\<ortam>\runs\`), eski dosya
   `runs.json.tasindi` olur. Ayrıntı panelinde eski çalışmaların göründüğünü kontrol edin.
4. `runs.keepDays` varsayılanı artık 365'tir; local.json'da 35 yazıyorsa kaldırın ya da 365 yapın.

## Doğrulanması gerekenler (gerçek QRS'te)

- Zamanlama özeti `incrementOption` değerlerini 0 bir kez, 1 saatlik, 2 günlük, 3 haftalık, 4 aylık, 5 özel kabul eder.
- `ruleState` 1 başarılı, 2 başarısız olarak yorumlanır.
- `executionresult` durum kodları: 1 tetiklendi, 2 başladı, 3 kuyrukta, 10 yeniden deneniyor (hepsi çalışıyor sayılır), 7 başarılı, 8 hata,
  4/5/6/9/11/12 tamamlanmadı. Hiç başlamamış (1753 tarihli) kayıtlardan yalnız Skipped gibi sonuçlananlar alınır.
- `modifiedDate` ve `modifiedByUserName` alanları task kaydında gelir.
- `executionresult/full` yanıtında `details` dizisi "Changing task state …" geçişlerini saatiyle içerir. İçermiyorsa
  kuyruk süresi "-" görünür.
- VE süresi: Qlik'in yardımındaki kayan pencere kuralı uygulanır; dolma anı QMC'deki davranışla karşılaştırılmalı.
- Retry'larda ilk denemenin kaydının, tüm denemeler bitince yeniden kapandığı tek bir örnekten çıkarıldı.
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
