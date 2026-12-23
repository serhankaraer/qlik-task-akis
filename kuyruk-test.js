/*
 * Kuyruk testi (qlik-task-akis). QRS'in çalışma kayıtlarında kuyruk beklemesinin nasıl göründüğünü yazar.
 * Uygulamanın kendi ayarlarını kullanır, yalnız okur. Sertifika, şifre ya da adres yazmaz; task ve node adları yazar.
 *
 * Kullanım (server klasöründe, "npm run build" sonrası; CONFIG_FILE uygulamadaki gibi):
 *   node kuyruk-test.js                      tüm kayıtların özeti
 *   node kuyruk-test.js "task adı ya da id"  adı bunu içeren (ya da id'si bu olan) task'ların son çalışmaları
 *   node kuyruk-test.js "task adı" uat       ortam: local.json'daki ortamlar[].id. Verilmezse listedeki ilk ortam
 */
const DURUM = ['Hiç başlamadı', 'Triggered', 'Started', 'Queued', 'AbortInitiated', 'Aborting', 'Aborted', 'FinishedSuccess', 'FinishedFail', 'Skipped', 'Retry', 'Error', 'Reset'];
const saat = (s) => (!s || s.startsWith('1753') ? '-' : new Date(s).toLocaleString('tr-TR'));

(async () => {
  const { loadConfig } = require('./dist/config');
  const { makeSource } = require('./dist/qrs/qrs-source');
  const cfg = loadConfig();
  const ara = (process.argv[2] || '').toLocaleLowerCase('tr');
  const o = process.argv[3] ? cfg.ortamlar.find((x) => x.id === process.argv[3]) : cfg.ortamlar[0];
  if (!o) return console.log(`Ortam yok: ${process.argv[3]}. Olanlar: ${cfg.ortamlar.map((x) => x.id).join(', ')}`);
  console.log(`Ortam: ${o.id}   (config'teki ortamlar: ${cfg.ortamlar.map((x) => x.id).join(', ')})`);
  const src = makeSource(o.qrs);
  const [runs, snap] = await Promise.all([src.loadRuns(), src.load()]);
  const ad = new Map([...snap.reloadTasks, ...snap.externalProgramTasks].map((t) => [t.id, t.name]));

  console.log(`\n1) Özet: ${runs.length} çalışma kaydı`);
  const say = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  const st = new Map();
  const gecis = new Map();
  for (const r of runs) {
    say(st, `${r.status} ${DURUM[r.status] || '?'}`);
    for (const d of r.details || []) if (/task[- ]state/i.test(d.message || '')) say(gecis, d.message);
  }
  for (const [k, n] of [...st].sort()) console.log(`  status ${k}: ${n}`);
  console.log(`  details dolu kayıt: ${runs.filter((r) => (r.details || []).length).length}`);
  console.log(`  Queued geçişi olan kayıt: ${runs.filter((r) => (r.details || []).some((d) => /queued/i.test(d.message || ''))).length}`);
  console.log('  Durum geçişi mesajları:');
  for (const [k, n] of [...gecis].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`    ${n} x ${k}`);

  const pasif = new Set([...snap.reloadTasks, ...snap.externalProgramTasks].filter((t) => t.enabled === false).map((t) => t.id));
  const neden = new Map();
  for (const r of runs.filter((x) => x.status === 9)) {
    const m = (r.details || []).map((d) => String(d.message || '').trim()).filter((x) => x && !/changing task|trying to start/i.test(x));
    say(neden, `${!ad.has(r.taskID) ? 'task silinmiş' : pasif.has(r.taskID) ? 'task pasif ' : 'task etkin '} | ${[...new Set(m)].join(' / ').slice(0, 120) || '(neden yazılmamış)'}`);
  }
  console.log("  Skipped nedenleri (etkin/pasif: task'ın şu anki hali):");
  for (const [k, n] of [...neden].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`    ${n} x ${k}`);

  if (!ara) return console.log('\nBir task için: node kuyruk-test.js "task adı"');
  const idMi = (id) => (id || '').toLowerCase() === process.argv[2].trim().toLowerCase();
  if (![...ad].some(([id, n]) => idMi(id) || n.toLocaleLowerCase('tr').includes(ara))) return console.log(`\n"${process.argv[2]}" adında ya da id'sinde task yok (ortam: ${o.id}).`);
  const bul = runs.filter((r) => idMi(r.taskID) || (ad.get(r.taskID) || '').toLocaleLowerCase('tr').includes(ara)).sort((a, b) => ((a.startTime || '') < (b.startTime || '') ? 1 : -1));
  console.log(`\n2) "${process.argv[2]}" için ${bul.length} kayıt (en yeni 20)`);
  for (const r of bul.slice(0, 20)) {
    console.log(`\n  ${ad.get(r.taskID)}  [${r.executingNodeName || '-'}]`);
    console.log(`    status ${r.status} ${DURUM[r.status] || '?'} | başlangıç ${saat(r.startTime)} | bitiş ${saat(r.stopTime)} | süre ${Math.round((r.duration || 0) / 1000)} sn`);
    const ds = [...(r.details || [])].sort((a, b) => ((a.detailCreatedDate || '') < (b.detailCreatedDate || '') ? -1 : 1));
    if (!ds.length) console.log('    (details boş)');
    for (const d of ds) console.log(`    ${saat(d.detailCreatedDate)}  ${String(d.message || '').slice(0, 160)}`);
  }
})().catch((e) => {
  console.log('HATA: ' + e.message);
  process.exit(1);
});
