/*
 * AD/LDAP giriş testi (qlik-task-akis). Uygulamanın kendi ayarlarını (default.json + local.json) kullanır,
 * her adımı ayrı ayrı dener ve neyin takıldığını yazar. Şifre ekrana/dosyaya yazılmaz.
 *
 * Kullanım (server klasöründe, "npm run build" sonrası):
 *   cd C:\Works\GenAI\qlik-task-akis\code\server
 *   node ldap-test.js kullanici                       (config'teki ldap.url ile)
 *   node ldap-test.js kullanici ldaps://sunucu:636    (başka bir adresi denemek için)
 */
const fs = require('fs');
const path = require('path');
const net = require('net');
const tls = require('tls');
const readline = require('readline');

const ok = (m) => console.log('  [TAMAM] ' + m);
const bad = (m) => console.log('  [HATA ] ' + m);
const info = (m) => console.log('          ' + m);

function askHidden(q) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl._writeToOutput = (s) => rl.output.write(s.includes(q) ? s : '');
    rl.question(q, (a) => (rl.close(), process.stdout.write('\n'), resolve(a)));
  });
}

(async () => {
  const user = process.argv[2];
  if (!user) return console.log('Kullanım: node ldap-test.js <kullanici>');
  const { loadConfig } = require('./dist/config');
  const cfg = loadConfig();
  const l = { ...cfg.auth.ldap };
  if (process.argv[3]) l.url = process.argv[3];
  console.log('\n1) Ayarlar');
  info(`auth.mode   = ${cfg.auth.mode}`);
  info(`ldap.url    = ${l.url}`);
  info(`domain      = ${l.domain}   upnSuffix = ${l.upnSuffix}`);
  info(`baseDN      = ${l.baseDN || '(boş: gruplar okunmaz, yetki.json eşleşmez)'}`);
  info(`caFile      = ${l.caFile ? path.resolve(l.caFile) : '(yok)'}   tlsInsecure = ${!!l.tlsInsecure}`);
  info(`node        = ${process.version}`);
  if (l.caFile && fs.existsSync(l.caFile)) {
    const pem = fs.readFileSync(l.caFile, 'utf8');
    const certs = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
    if (!certs.length) bad('caFile içinde PEM sertifika yok (Base-64 değil, DER olabilir)');
    for (const c of certs) {
      try {
        const x = new (require('crypto').X509Certificate)(c);
        info(`  caFile sertifikası: ${x.subject.replace(/\n/g, ', ')}  ←  veren: ${x.issuer.replace(/\n/g, ', ')}${x.ca ? '  (CA)' : '  (CA DEĞİL: sunucu sertifikası; kök/ara CA gerekir)'}`);
      } catch (e) {
        bad(`caFile okunamadı: ${e.message}`);
      }
    }
  }
  info(`yetkiFile   = ${cfg.auth.yetkiFile}`);
  if (cfg.auth.mode !== 'ldap') bad(`auth.mode "ldap" değil; local.json'da "auth": { "mode": "ldap" } olmalı`);
  if (l.caFile && !fs.existsSync(l.caFile)) bad(`caFile bulunamadı: ${path.resolve(l.caFile)} (yol, uygulamanın çalıştığı klasöre göre)`);

  const u = new URL(l.url);
  const secure = u.protocol === 'ldaps:';
  const port = Number(u.port || (secure ? 636 : 389));
  console.log(`\n2) Ağ: ${u.hostname}:${port}`);
  await new Promise((res) => {
    const s = net.connect({ host: u.hostname, port, timeout: 5000 }, () => (ok('TCP bağlantısı açıldı'), s.destroy(), res()));
    s.on('timeout', () => (bad('Zaman aşımı: firewall/port kapalı ya da adres yanlış'), s.destroy(), res()));
    s.on('error', (e) => (bad(`${e.code || ''} ${e.message}`), res()));
  });

  if (secure) {
    console.log('\n3) TLS / sertifika');
    await new Promise((res) => {
      const opts = { host: u.hostname, port, servername: net.isIP(u.hostname) ? undefined : u.hostname, rejectUnauthorized: false, timeout: 5000 };
      if (l.caFile && fs.existsSync(l.caFile)) opts.ca = [fs.readFileSync(l.caFile)];
      const s = tls.connect(opts, () => {
        const c = s.getPeerCertificate(true);
        info(`Sunucu sertifikası: CN=${c.subject && c.subject.CN}  SAN=${c.subjectaltname || '-'}`);
        let x = c, i = 0;
        while (x && i++ < 5) { info(`  zincir: ${x.subject && x.subject.CN}  ←  veren: ${x.issuer && x.issuer.CN}`); if (x.issuerCertificate === x) break; x = x.issuerCertificate; }
        if (s.authorized) ok('Sertifika zinciri doğrulandı');
        else bad(`Doğrulanamadı: ${s.authorizationError}  → caFile'a yukarıdaki "veren" CA'yı (kök + ara) PEM olarak koyun ya da denemek için tlsInsecure: true`);
        if (net.isIP(u.hostname)) bad('URL\'de IP var; sertifika adıyla uyuşmaz. DC\'nin tam adını yazın (ör. ldaps://dc01.sirket.local:636)');
        s.end(); res();
      });
      s.on('error', (e) => (bad(`${e.code || ''} ${e.message}`), res()));
      s.on('timeout', () => (bad('TLS zaman aşımı'), s.destroy(), res()));
    });
  } else console.log('\n3) TLS yok (ldap://). Şifre açık metin gider; ldaps:// önerilir.');

  const { Client, InvalidCredentialsError } = require('ldapts');
  const tlsOptions = secure ? { rejectUnauthorized: !l.tlsInsecure, ...(l.caFile && fs.existsSync(l.caFile) ? { ca: [fs.readFileSync(l.caFile)] } : {}) } : undefined;
  const detail = (e) => `${e.constructor && e.constructor.name} ${e.code || ''} ${e.message}`;

  console.log('\n3b) LDAP ön testi (şifresiz RootDSE okuma; uygulamanın kullandığı ldapts ve TLS ayarlarıyla)');
  {
    const c = new Client({ url: l.url, timeout: l.timeoutMs, connectTimeout: l.timeoutMs, tlsOptions });
    try {
      const { searchEntries } = await c.search('', { scope: 'base', filter: '(objectClass=*)', attributes: ['dnsHostName', 'defaultNamingContext', 'supportedLDAPVersion'] });
      const r = searchEntries[0] || {};
      ok(`LDAP konuşuyor: dnsHostName=${r.dnsHostName}  defaultNamingContext=${r.defaultNamingContext}`);
      if (!l.baseDN && r.defaultNamingContext) info(`→ baseDN olarak "${r.defaultNamingContext}" yazabilirsiniz`);
    } catch (e) {
      bad(`RootDSE okunamadı: ${detail(e)}`);
      if (/ECONNRESET|socket hang up/i.test(e.message)) info('→ Bağlantı TLS el sıkışmasından sonra karşı taraftan kesiliyor: bu adres LDAP hizmeti vermiyor (yük dengeleyici/firewall/kurallar). Kurumun LDAPS adresini deneyin: node ldap-test.js <kullanici> ldaps://<ldaps-sunucusu>:636');
      if (/certificate|self.signed|issuer/i.test(e.message)) info('→ Sertifika: caFile ya da tlsInsecure');
    }
    await c.unbind().catch(() => {});
  }

  const pw = await askHidden(`\n4) ${user} için şifre: `);
  const sam = user.includes('\\') ? user.split('\\')[1] : user.includes('@') ? user.split('@')[0] : user;
  const upn = user.includes('@') ? user : `${sam}@${l.upnSuffix}`;
  const client = new Client({ url: l.url, timeout: l.timeoutMs, connectTimeout: l.timeoutMs, tlsOptions });
  try {
    info(`bind: ${upn}`);
    await client.bind(upn, pw);
    ok('Bind başarılı (kullanıcı adı/şifre doğru)');
  } catch (e) {
    if (e instanceof InvalidCredentialsError) bad(`Kullanıcı adı/şifre reddedildi. AD alt kodu: ${(/data ([0-9a-f]+)/i.exec(e.message) || [])[1] || '-'} (525 kullanıcı yok, 52e şifre yanlış, 532 şifre süresi dolmuş, 533 hesap kapalı, 701 hesap süresi dolmuş, 773 şifre değişmeli, 775 hesap kilitli). upnSuffix doğru mu?`);
    else bad(`Bind: ${detail(e)}`);
    await client.unbind().catch(() => {});
    return;
  }
  console.log('\n5) Gruplar');
  if (!l.baseDN) bad('baseDN boş: gruplar okunmadı');
  else {
    try {
      const { searchEntries } = await client.search(l.baseDN, { scope: 'sub', filter: `(&(objectClass=user)(sAMAccountName=${sam}))`, attributes: ['memberOf', 'displayName'], sizeLimit: 1 });
      if (!searchEntries.length) bad(`Kullanıcı ${l.baseDN} altında bulunamadı (baseDN yanlış ya da kapsam dışı)`);
      else {
        const mo = [].concat(searchEntries[0].memberOf || []).map((d) => (/^CN=((?:\\,|[^,])+)/i.exec(String(d)) || [])[1] || String(d));
        ok(`${searchEntries[0].displayName || sam}: ${mo.length} grup`);
        mo.forEach((g) => info(`- ${g}`));
        if (fs.existsSync(cfg.auth.yetkiFile)) {
          const y = JSON.parse(fs.readFileSync(cfg.auth.yetkiFile, 'utf8'));
          const keys = Object.keys(y.gruplar || {});
          const hit = keys.filter((k) => mo.some((g) => g.toLowerCase() === k.toLowerCase()));
          if (hit.length) ok(`yetki.json eşleşen gruplar: ${hit.join(', ')}`);
          else bad(`yetki.json'daki gruplardan (${keys.join(', ')}) hiçbiri yok: giriş olur ama hiçbir şey görünmez`);
          info('Not: memberOf yalnız doğrudan üyelikleri verir; iç içe gruplar gelmez.');
        } else bad(`yetki dosyası yok: ${cfg.auth.yetkiFile}`);
      }
    } catch (e) {
      bad(`Arama hatası: ${e.message}`);
    }
  }
  await client.unbind().catch(() => {});
})().catch((e) => console.error(e));
