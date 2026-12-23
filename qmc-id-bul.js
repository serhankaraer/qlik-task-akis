/*
 * QMC'nin task sayfasında kullandığı kimliğin QRS'te hangi alanda olduğunu bulur (qlik-task-akis).
 * Uygulamanın kendi ayarlarını ve sertifikasını kullanır; yalnız okur, hiçbir şeyi değiştirmez.
 *
 * Kullanım (server klasöründe, "npm run build" sonrası; CONFIG_FILE kullanıyorsanız önce onu set edin):
 *   node qmc-id-bul.js "<QMC'de task açıkken adres çubuğundaki adres>" [ortam]
 */
const { loadConfig } = require('./dist/config');
const { makeSource } = require('./dist/qrs/qrs-source');

const GUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi;
const UCLAR = ['reloadtask', 'task', 'schemaevent', 'compositeevent', 'executionresult', 'executionsession'];

/** kayıttaki tüm metin alanlarında kimliği arar, alan yollarını döndürür */
function ara(v, id, yol = '') {
  if (typeof v === 'string') return v.toLowerCase() === id ? [yol] : [];
  if (!v || typeof v !== 'object') return [];
  return Object.entries(v).flatMap(([k, x]) => ara(x, id, yol ? `${yol}.${k}` : k));
}

(async () => {
  const adres = process.argv[2] || '';
  const idler = [...new Set((adres.match(GUID) || []).map((x) => x.toLowerCase()))];
  if (!idler.length) return console.log('Kullanım: node qmc-id-bul.js "<QMC adresi>" [ortam]\nAdreste kimlik (GUID) bulunamadı.');
  const cfg = loadConfig();
  const o = process.argv[3] ? cfg.ortamlar.find((x) => x.id === process.argv[3]) : cfg.ortamlar[0];
  if (!o) return console.log(`Ortam bulunamadı. Olanlar: ${cfg.ortamlar.map((x) => x.id).join(', ')}`);
  console.log(`Ortam: ${o.id}  QRS: ${o.qrs.url}`);
  const src = makeSource(o.qrs);
  let kalip = adres;
  let tam = true;
  for (const id of idler) {
    console.log(`\nKimlik: ${id}`);
    let alan;
    for (const uc of UCLAR) {
      let r;
      try {
        r = await src.get(`/qrs/${uc}/full`);
      } catch (e) {
        console.log(`  /qrs/${uc}/full okunamadı: ${e.message}`);
        continue;
      }
      if (r.status !== 200) {
        console.log(`  /qrs/${uc}/full: HTTP ${r.status}`);
        continue;
      }
      const sayac = new Map();
      for (const k of JSON.parse(r.text)) for (const yol of ara(k, id)) if (!sayac.has(yol)) sayac.set(yol, k);
      for (const [yol, k] of sayac) {
        console.log(`  BULUNDU  /qrs/${uc}/full  alan: ${yol}  kayıt: ${k.name || k.id}  (kayıt id: ${k.id})`);
        if (uc === 'reloadtask' && !alan) alan = yol;
      }
    }
    if (alan) kalip = kalip.replace(new RegExp(id, 'gi'), `{${alan}}`);
    else {
      const s = await src.get(`/qrs/selection/${id}`).catch((e) => ({ status: e.message, text: '' }));
      if (s.status === 200) {
        const sec = JSON.parse(s.text);
        console.log(`  SEÇİM KAYDI: QMC bu kimliği geçici olarak üretmiş. Oluşturan: ${sec.modifiedByUserName || '?'}`);
        for (const i of sec.items || []) console.log(`    içindeki: ${i.type} ${i.objectID || i.objectId || i.objectid} ${i.objectName || i.objectname || ''}`);
        kalip = kalip.replace(new RegExp(id, 'gi'), '{selection}');
      } else {
        tam = false;
        console.log(`  reloadtask kaydında yok; /qrs/selection: HTTP ${s.status}`);
      }
    }
  }
  if (tam) console.log(`\nlocal.json'da ortama yazılacak değer:\n  "qmcTaskUrl": ${JSON.stringify(kalip)}`);
  else console.log('\nBu çıktıyı ve adresi paylaşın; bağlantı buna göre düzeltilir.');
  process.exit(0);
})().catch((e) => (console.error(e.message), process.exit(1)));
