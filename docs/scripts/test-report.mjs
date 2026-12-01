/**
 * Testleri çalıştırır ve docs/test-report.md üretir.
 *   1) Backend: node scripts/gradle.mjs test → apps/api/build/test-results/test/*.xml (JUnit)
 *      Entegrasyon testleri (*IT) Docker'daki PostgreSQL'i kullanır (localhost:5432, vet/vet): önce `npm run db:up`.
 *   2) Web: apps/web içinde npx vitest run --reporter=json
 * Çalıştırma (repo kökünden): node docs/scripts/test-report.mjs            (testleri koşar)
 *                             node docs/scripts/test-report.mjs --skip-api (backend'i koşmaz, mevcut JUnit sonuçlarını kullanır)
 * Başarısız test varsa rapor yine üretilir, betik 1 ile çıkar. Bağımlılık yok.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const runApi = !process.argv.includes('--skip-api');
const resultsDir = join(repo, 'apps/api/build/test-results/test');
const webJson = join(mkdtempSync(join(tmpdir(), 'vet-web-')), 'vitest.json');
const win = process.platform === 'win32';

function exec(label, cmd, args, cwd) {
  console.log(`▶ ${label}: ${cmd} ${args.join(' ')}`);
  const t0 = Date.now();
  // Windows'ta npx/gradle .cmd dosyaları kabukla çalışır; komut tek dize olarak verilir.
  const r = win ? spawnSync([cmd, ...args].join(' '), { cwd, stdio: 'inherit', shell: true }) : spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  return { ok: r.status === 0, seconds: ((Date.now() - t0) / 1000).toFixed(0) };
}

let apiRun = { ok: true, seconds: null };
let webRun = { ok: true, seconds: null };
if (runApi) apiRun = exec('Backend testleri', 'node', ['scripts/gradle.mjs', 'test'], repo);
{
  webRun = exec('Web testleri', 'npx', ['vitest', 'run', '--reporter=json', win ? `--outputFile="${webJson}"` : `--outputFile=${webJson}`], join(repo, 'apps/web'));
}

// ------------------------------------------------------------------ JUnit XML
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? decode(m[1]) : null;
};
if (!existsSync(resultsDir)) {
  console.error(`JUnit sonuçları yok: ${resultsDir}. Önce testleri çalıştırın (node scripts/gradle.mjs test).`);
  process.exit(1);
}
const suites = [];
for (const f of readdirSync(resultsDir).filter((x) => x.endsWith('.xml'))) {
  const xml = readFileSync(join(resultsDir, f), 'utf8');
  const head = xml.match(/<testsuite [^>]*>/)[0];
  // Dosya adı tam sınıf adını verir; @DisplayName varsa testsuite adı açıklamadır.
  const cls = f.replace(/^TEST-/, '').replace(/.xml$/, '');
  const display = attr(head, 'name');
  const cases = [];
  for (const m of xml.matchAll(/<testcase ([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const inner = m[3] ?? '';
    const status = /<(failure|error)\b/.test(inner) ? 'failed' : /<skipped\b/.test(inner) ? 'skipped' : 'passed';
    cases.push({ name: attr(`<x ${m[1]}>`, 'name').replace(/\(\)$/, ''), time: Number(attr(`<x ${m[1]}>`, 'time')), status });
  }
  suites.push({ cls, display: display !== cls ? display : null, short: cls.split('.').pop(), module: cls.replace('org.codeflow.veterineryproject.', '').split('.').slice(0, -1)[0] ?? '', time: Number(attr(head, 'time')), timestamp: attr(head, 'timestamp'), cases });
}
const isIT = (s) => /IT$/.test(s.short) || /ApplicationTests$/.test(s.short);
const api = { it: suites.filter(isIT), unit: suites.filter((s) => !isIT(s)) };

// ------------------------------------------------------------------ Vitest JSON
let web = null;
if (existsSync(webJson)) web = JSON.parse(readFileSync(webJson, 'utf8'));
else console.warn('Web test sonucu okunamadı (vitest JSON yok).');

const count = (list) => {
  const cases = list.flatMap((s) => s.cases);
  return { total: cases.length, passed: cases.filter((c) => c.status === 'passed').length, failed: cases.filter((c) => c.status === 'failed').length, skipped: cases.filter((c) => c.status === 'skipped').length, time: list.reduce((a, s) => a + s.time, 0) };
};
const cIT = count(api.it);
const cUnit = count(api.unit);
const cWeb = web
  ? { total: web.numTotalTests, passed: web.numPassedTests, failed: web.numFailedTests, skipped: web.numPendingTests + (web.numTodoTests ?? 0), time: null }
  : null;
const rows = [
  ['Backend birim testleri (`*Test`, DB\'siz: desenler, alan kuralları, güvenlik)', api.unit.length, cUnit],
  ['Backend entegrasyon testleri (`*IT`, MockMvc + gerçek PostgreSQL + RLS)', api.it.length, cIT],
  ...(cWeb ? [['Web birim testleri (Vitest)', web.testResults.length, cWeb]] : []),
];
const total = rows.reduce((a, [, , c]) => ({ total: a.total + c.total, passed: a.passed + c.passed, failed: a.failed + c.failed, skipped: a.skipped + c.skipped }), { total: 0, passed: 0, failed: 0, skipped: 0 });
const sec = (t) => (t == null ? '—' : `${t.toFixed(1)} sn`);
const firstRun = suites.map((s) => s.timestamp).filter(Boolean).sort()[0];
const fmtTime = (iso) => new Date(iso).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' });

let md = `# Test raporu

> \`docs/scripts/test-report.mjs\` ile **otomatik üretildi**: ${fmtTime(new Date().toISOString())}. Backend koşusu: ${firstRun ? fmtTime(firstRun) : '—'}. Elle düzenlemeyin.

| Test türü | Sınıf / dosya | Toplam | Başarılı | Başarısız | Atlanan | Süre |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
`;
for (const [name, n, c] of rows) md += `| ${name} | ${n} | ${c.total} | ${c.passed} | ${c.failed} | ${c.skipped} | ${sec(c.time)} |\n`;
md += `| **Toplam** | | **${total.total}** | **${total.passed}** | **${total.failed}** | **${total.skipped}** | |\n\n`;
if (!apiRun.ok || !webRun.ok) md += `> Uyarı: ${!apiRun.ok ? 'backend' : ''}${!apiRun.ok && !webRun.ok ? ' ve ' : ''}${!webRun.ok ? 'web' : ''} test komutu hatayla bitti.\n\n`;

md += `**Yöntem** (gerekçe: [ADR-0011](adr/0011-test-stratejisi.md)):

- **Birim testleri** desen ve alan sınıflarını veritabanısız doğrular (JUnit 5 + Mockito): \`EncounterFlow\`, \`VaccineScheduleFactory\`, \`CommissionPolicySelector\`, \`FefoAllocationStrategy\`, \`PushChannel\`, \`RoleGrantPolicy\`, \`LinePricing\` vb.
- **Entegrasyon testleri** (\`*IT\`) uygulamayı gerçek Spring bağlamı ve MockMvc ile çalıştırır. Her koşu Docker'daki PostgreSQL 17 üzerinde geçici bir \`vet_it_*\` veritabanı açar, Flyway migration'larını (V1–V31) uygular, sorguları RLS'e tabi \`vet_app\` rolüyle yapar ve sonunda veritabanını siler. Böylece RLS politikaları, EXCLUDE kısıtları ve trigger'lar gerçekten sınanır.
- **Eşzamanlılık testleri** aynı anda paralel istek göndererek kısıtların ve satır kilitlerinin doğru çalıştığını kanıtlar.
- **Web testleri** (Vitest) fiyat hesabının backend ile aynı sonucu verdiğini ve biçimlendirmeyi doğrular.
- Çalıştırma: \`node scripts/gradle.mjs test\` (backend), \`cd apps/web && npx vitest run\` (web), ya da \`npm test\`.

`;

// ------------------------------------------------------------------ Kritik doğrulamalar
const allCases = suites.flatMap((s) => s.cases.map((c) => ({ ...c, ref: `${s.short}#${c.name}`, key: `${s.cls}#${c.name}`, it: isIT(s) })));
const CRITERIA = [
  { label: 'Çakışan randevular engellenir (eşzamanlı istekler dahil)', match: /(appointment|portal|WorkingHours).*#.*(overlap|conflict|sameslot|forthesameslot)/i },
  { label: 'Stok sıfırın altına inmez', match: /(inventory|billing|vaccine)\..*#.*(negative|insufficient|oversell|stockguard|yetersiz stok)/i },
  { label: 'Farklı tenant kayıtlarına nesne kimliğiyle erişim reddedilir (404)', match: /#.*(404|otherorganization|othertenant|isolation|crosstenant|başka organizasyon)/i },
  { label: 'Eşzamanlı satış ve stok çıkışında stok ve komisyon tutarlı kalır', match: /(billing|inventory|vaccine)\..*#.*concurren/i },
  { label: 'Şubeler arası yetkili erişim, yetkisiz şube erişimi reddi', match: /#.*(sibling|othergroup|clinicheader|branchscope|branchuser|branchmanager|otherclinic|kardeş)/i },
  { label: 'Rol tabanlı erişim: yetkisiz rol 403', match: /IT#.*(403|forbidden|unauthorizedrole|permission)/i },
  { label: 'Aşı hatırlatması (zamanında, bir kez, doğru kişiye)', match: /#.*(reminder|hatırlat)|VaccineReminder/i },
  { label: 'Abonelik ve komisyon kayıtları', match: /(subscription|commission|platform)\./i },
  { label: 'Tasarım desenleri (birim)', match: /(EncounterFlowTest|EncounterStepTest|VaccineScheduleFactoryTest|VaccineDraftFactoryTest|CommissionPolicySelectorTest|FefoAllocationStrategyTest|PushChannelTest|ExpoPushGatewayTest|NotificationDispatcherTest|NotificationServiceTest|RoleGrantPolicyTest|PortalVaccineScheduleMapperTest|AccessAuditRuleTest|StaffInvitedNotificationHandlerTest)#/ },
];
md += `## Kritik doğrulamalar\n\nProje dokümanındaki kritik doğrulamalar ve bunları kanıtlayan testler (test adından eşlenir). Gereksinim bazında tam eşleme: [requirements.md](requirements.md).\n\n| Doğrulama | Test | Durum | Örnek testler |\n|---|:-:|:-:|---|\n`;
for (const c of CRITERIA) {
  const related = allCases.filter((t) => c.match.test(t.key));
  const ok = related.length > 0 && related.every((t) => t.status === 'passed');
  const sample = related.slice(0, 4).map((t) => `\`${t.ref}\``).join(', ');
  md += `| ${c.label} | ${related.length} | ${ok ? 'Geçti' : 'KALDI'} | ${sample}${related.length > 4 ? ` ve ${related.length - 4} test daha` : ''} |\n`;
}

// ------------------------------------------------------------------ Sınıf bazında senaryolar
const MODULES = {
  '': 'Uygulama', animal: 'Hasta hayvan', appointment: 'Randevu', audit: 'Denetim izi', auth: 'Kimlik doğrulama ve token',
  billing: 'Satış ve fatura', catalog: 'Hizmet kataloğu', client: 'Müşteri (hayvan sahibi kartı)', clinic: 'Şube ve klinik grubu',
  commission: 'Komisyon', common: 'Ortak altyapı', encounter: 'Muayene', inventory: 'Stok', notification: 'Bildirim',
  organization: 'Klinik kaydı', patient: 'Hasta geçmişi', platform: 'Platform paneli', portal: 'Hayvan sahibi portalı',
  report: 'Rapor', search: 'Arama', staff: 'Personel ve çalışma saatleri', subscription: 'Abonelik', tenant: 'Tenant izolasyonu',
  user: 'Kullanıcı ve rol', vaccine: 'Aşı',
};
const mark = (s) => (s === 'passed' ? 'Geçti' : s === 'failed' ? 'KALDI' : 'Atlandı');
const label = (n) => (/\s/.test(n) ? n.replace(/\|/g, '\\|') : `\`${n}\``);
md += `\n## Test senaryoları (sınıf bazında)\n\nYol: \`apps/api/src/test/java/org/codeflow/veterineryproject/<modül>/...\`. Senaryo adı test metodunun adıdır (\`@DisplayName\` varsa Türkçe açıklaması).\n`;
const byModule = new Map();
for (const s of suites.sort((a, b) => a.module.localeCompare(b.module) || a.short.localeCompare(b.short))) {
  if (!byModule.has(s.module)) byModule.set(s.module, []);
  byModule.get(s.module).push(s);
}
for (const [mod, list] of byModule) {
  const c = count(list);
  md += `\n### ${MODULES[mod] ?? mod} (\`${mod || 'kök'}\`): ${c.passed}/${c.total}\n`;
  for (const s of list) {
    const sc = count([s]);
    md += `\n**${s.short}**${s.display ? ` (${s.display})` : ''} · ${isIT(s) ? 'entegrasyon' : 'birim'} · ${sc.passed}/${sc.total} · ${sec(s.time)}\n\n| | Senaryo |\n|:-:|---|\n`;
    for (const t of s.cases) md += `| ${mark(t.status)} | ${label(t.name)} |\n`;
  }
}
if (web) {
  md += `\n### Web (\`apps/web\`, Vitest): ${web.numPassedTests}/${web.numTotalTests}\n`;
  for (const f of web.testResults) {
    const name = f.name.replace(/\\/g, '/').replace(/.*\/apps\/web\//, 'apps/web/');
    md += `\n**${name}**\n\n| | Senaryo |\n|:-:|---|\n`;
    for (const a of f.assertionResults) md += `| ${mark(a.status)} | ${[...a.ancestorTitles, a.title].join(' › ').replace(/\|/g, '\\|')} |\n`;
  }
}

writeFileSync(join(repo, 'docs/test-report.md'), md);
console.log(`docs/test-report.md: ${total.passed}/${total.total} başarılı (${api.unit.length + api.it.length} backend sınıfı${web ? `, ${web.testResults.length} web dosyası` : ''})`);
if (total.failed > 0 || !apiRun.ok || !webRun.ok) process.exitCode = 1;
