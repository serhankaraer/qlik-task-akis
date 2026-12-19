# qlik-task-akis

Qlik Sense (on-prem) reload task'ları ile uygulamalar arasındaki **tetikleme zincirlerini** akış olarak gösterir.
QMC'deki "A bitince B'yi çalıştır" kurallarını QRS'ten okur, hangi task'ın hangi app'i yüklediğini, neyin neyi
tetiklediğini, zamanlamaları ve kopuk/şüpheli zincirleri tek ekranda gösterir.

**1. aşama (bu sürüm):** yalnız task ↔ app ilişkisi, statik. Çalışma süreleri yok.
Sonraki aşamalar: (2) mashup config ve sayfa bilgisinin zincirin sonuna eklenmesi + çalışan task bilgisinin ekranda
gösterilmesi, (3) app içindeki Script Designer akışlarıyla QVD bazında lineage ve etki analizi.

![Zincir görünümü](docs/1-zincir.png)

## Hızlı başlangıç

```bash
node unbundle.js qlik-task-akis.bundle.txt qlik-task-akis
cd qlik-task-akis
npm ci                     # lock dosyasındaki sürümler (Script Designer ile aynı); npm install daha yeni sürüm çekebilir
npm test                   # web (vitest) + server (jest)
npm run build              # arayüz server/public'e, sunucu server/dist'e

# Qlik olmadan, örnek veriyle:
npm run start:mock         # http://localhost:3200

# Gerçek QRS ile (sertifikalar server/certs altında):
QRS_URL=https://qlik-sunucu:4242 npm start
```

Node 20.11+. Ortama özel ayarları `server/config/local.json` dosyasına yazın (default.json'un üstüne birleşir; bundle
güncellemesinde korunur):

```json
{
  "server": { "port": 3200 },
  "qrs": {
    "mode": "qrs",
    "url": "https://qlik.sirket.local:4242",
    "userDirectory": "SIRKET",
    "userId": "svc_qlik"
  },
  "graph": { "cacheMinutes": 10 }
}
```

## QRS bağlantısı

- Adres doğrudan QRS: `https://<sunucu>:4242` (virtual proxy değil).
- Sertifikalar: QMC > Certificates > Export, "Platform-independent PEM", şifresiz. `root.pem`, `client.pem`,
  `client_key.pem` dosyalarını `server/certs/` klasörüne koyun (git ve bundle dışında kalır).
- `qrs.userDirectory` / `qrs.userId`: QRS'e hangi kullanıcı adına gidileceği (`X-Qlik-User`). Servis kullanıcınızı
  yazın; tüm task'ları görme yetkisi olmalı (`INTERNAL\sa_repository` hepsini görür).
- Sunucu sertifikasının adı bağlanılan adresle uyuşmuyorsa `rejectUnauthorized: false` (varsayılan) kalsın.
- Ortam değişkenleri: `QRS_MODE` (qrs|mock), `QRS_URL`, `QRS_USER_DIRECTORY`, `QRS_USER_ID`, `QRS_CERT_DIR`,
  `GRAPH_CACHE_MINUTES`, `PORT`.

Okunan uçlar (yalnız GET):

| Uç | Ne için |
|---|---|
| `/qrs/reloadtask/full` | task, app, stream, tag, özel özellikler, etkin/pasif |
| `/qrs/externalprogramtask/full` | harici program task'ları (yoksa 404 → boş sayılır) |
| `/qrs/schemaevent/full` | zamanlı tetikleyiciler |
| `/qrs/compositeevent/full` | olay tetikleyicileri: koşullar (başarılı/başarısız), AND, zaman penceresi |

## Ekran

- **Üst çubuk:** task/app/tetikleyici sayıları, **Son güncelleme** zamanı (QRS'ten son okuma) ve **⟳ Yenile**.
  Yenile QRS'i hemen yeniden okur. Ayrıca veri `graph.cacheMinutes` (varsayılan 10 dk) dolunca bir sonraki istekte
  tazelenir; 0 verilirse yalnız açılışta ve Yenile ile okunur. Okuma hata verirse eski veri, hatayla birlikte gösterilir.
- **Sol panel:**
  - *Task'lar:* ad / app adı / id ile arama (Türkçe karakter duyarsız), stream, tag ve tür filtreleri.
  - *Zincirler:* birbirine bağlı task grupları, başlangıç task'ları, task sayısı ve derinlik. En büyük zincir açılışta gösterilir.
  - *Uyarılar:* aşağıdaki kontrollerin sonuçları; tıklayınca ilgili task'lar açılır.
- **Akış:** soldan sağa. Seçilen task için **⬅ Yukarı** (öncüller), **Aşağı ➡** (etkilenenler), **İkisi** ya da **Tüm zincir**.
  - Yeşil düz ok: başarılı olunca; kırmızı kesikli ok: hata verince; gri noktalı: pasif.
  - **VE** düğümü: birden çok task'ı bekleyen tetikleyici, altında zaman penceresi (ör. "6 sa").
  - ⏰ kutusu: task'ın zamanlaması (QMC'deki schedule özeti).
  - "×2 task" rozeti: aynı app'i birden çok task yüklüyor.
  - *Pasifleri göster* kapatılırsa pasif task'lar ve onların ötesi gizlenir.
  - Tek tık: sağda ayrıntı (app id, stream, tag, zamanlama + ham QRS alanları, tetikleyenler, tetiklediği task'lar).
    Çift tık: o task'a odaklan.
- Adres çubuğu odakla güncellenir (`#f=<taskId>&m=down`), bağlantı paylaşılabilir.

![Aşağı yönlü görünüm ve ayrıntı](docs/2-asagi-detay.png)

### Uyarılar

| Tür | Önem | Anlamı |
|---|---|---|
| Döngü | hata | task'lar birbirini tetikliyor (sonsuz döngü riski) |
| Eksik öncül | hata | tetikleyici listede olmayan bir task'a bağlı (silinmiş ya da servis kullanıcısı göremiyor) |
| Zincirde pasif task | hata/uyarı | tetikleyici etkin ama öncül task pasif; zincir kopuk |
| Pasif task tetikleniyor | uyarı | tetikleyici etkin, hedef task pasif |
| Koşulsuz tetikleyici | uyarı | olay tetikleyicisinde hiç koşul yok |
| Tetikleyicisi yok | bilgi | etkin task'ın etkin zamanlaması ya da olay tetikleyicisi yok; yalnız elle çalışır |
| Aynı app'e birden çok task | bilgi | bir app'i birden çok task yüklüyor |

![Uyarılar](docs/3-uyarilar.png)

## API

| Uç | Açıklama |
|---|---|
| `GET /api/graph` | `{graph, updatedAt, loadMs, source, error?}`: task'lar, VE düğümleri, oklar, zincirler, uyarılar |
| `POST /api/refresh` | QRS'i hemen yeniden okur, aynı yanıt |
| `GET /api/health` | `{ok:true}` |

Graf tipleri: `server/src/graph/model.ts` (arayüz de aynı dosyayı kullanır).

## Doğrulanması gerekenler (gerçek QRS'te)

- Zamanlama özeti `incrementOption` değerlerini 0 bir kez, 1 saatlik, 2 günlük, 3 haftalık, 4 aylık, 5 özel kabul eder;
  haftalık günler `schemaFilterDescription` içindeki 4. alandan okunur. Ayrıntı panelinde ham alanlar da gösterilir;
  QMC'deki ile uyuşmayan bir özet görürseniz o alanları gönderin, düzeltelim.
- `ruleState` 1 başarılı, 2 başarısız olarak yorumlanır.
- Başlangıç saati QRS'teki `startDate` metninden okunur (saat dilimi ayrıca gösterilir).

## Geliştirme

```bash
npm run dev:server         # ts-node, :3200 (QRS_MODE=mock ile örnek veri)
npm run dev:web            # vite, :5173 (/api isteklerini :3200'e yönlendirir)
npm run bundle             # qlik-task-akis.bundle.txt üretir
```

Yerleşim bağımlılıksızdır (`web/src/core/layout.ts`, katmanlı Sugiyama benzeri), React Flow (`@xyflow/react`) çizer.
Kurum içi npm aynası yeni paket sürümlerine 403 verebildiği için ek paket kullanılmadı; sürümler Script Designer'ın
çalışan lock dosyasından alındı.
