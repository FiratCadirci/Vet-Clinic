/**
 * docs/*.md + docs/adr/*.md + README → docs/VetClinic_Proje_Raporu.pdf
 * Mermaid diyagramları gerçek tarayıcıda (Edge) çizilir. İnternet gerekir (mermaid CDN).
 * Çalıştırma (repo kökünden): node docs/build-pdf.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';
import { chromium } from 'playwright';

const dir = new URL('./', import.meta.url);
const read = (f) => readFileSync(new URL(f, dir), 'utf8').replaceAll('\r\n', '\n');

// Mermaid kod bloklarını <pre class="mermaid"> olarak bırak
marked.use({
  renderer: {
    code({ text, lang }) {
      if (lang === 'mermaid') return `<pre class="mermaid">${text.replace(/</g, '&lt;')}</pre>`;
      return `<pre><code>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</code></pre>`;
    },
  },
});

// OpenAPI (springdoc) → uç nokta tablosu. Etiket "billing-controller" gibi gelir; modül adı yoldan çıkarılır.
const api = JSON.parse(read('openapi.json'));
const moduleOf = (path) => {
  const seg = path.split('/').filter(Boolean);
  if (seg[1] === 'v1') return seg[2] ?? '';
  return seg[1] ?? seg[0] ?? '';
};
const rows = [];
for (const [path, ops] of Object.entries(api.paths)) {
  for (const [method, op] of Object.entries(ops)) {
    rows.push({ module: moduleOf(path), tag: (op.tags?.[0] ?? '').replace(/-controller$/, ''), method: method.toUpperCase(), path });
  }
}
rows.sort((a, b) => a.module.localeCompare(b.module) || a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
let endpoints = `# REST API uç noktaları\n\nToplam **${rows.length}** uç nokta (${Object.keys(api.paths).length} yol). İstek/yanıt şemalarıyla tam doküman: \`docs/openapi.json\` ve çalışan sistemde \`/swagger-ui.html\`. Yanıtlar JSON. Önekler: personel \`/api/v1/**\` ve \`/api/auth/**\` (\`TENANT_ACCESS\` token, şube için \`X-Clinic-Id\` başlığı), hayvan sahibi \`/api/portal/**\` (\`OWNER_ACCESS\`), platform \`/api/platform/**\` (\`PLATFORM_ACCESS\`).\n\n| Alan | Controller | Yöntem | Yol |\n|---|---|---|---|\n`;
for (const r of rows) endpoints += `| ${r.module} | ${r.tag} | \`${r.method}\` | \`${r.path}\` |\n`;

const today = new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
const cover = `
<section class="cover">
  <h1>VetClinic</h1>
  <p class="sub">Veteriner Klinik, Hasta Hayvan, Aşı, Randevu, Stok ve Çok Şubeli İşletme Yönetim Platformu</p>
  <p class="meta">Grup 16 · Proje Raporu · ${today}</p>
  <table class="toc">
    <tr><td>1</td><td>Proje özeti ve teslim edilenler</td></tr>
    <tr><td>2</td><td>Gereksinim analizi ve izlenebilirlik</td></tr>
    <tr><td>3</td><td>Mimari ve tasarım (UML: bileşen, dağıtım, use case, class, sequence)</td></tr>
    <tr><td>4</td><td>Mimari karar kayıtları (ADR)</td></tr>
    <tr><td>5</td><td>SOLID ve nesne yönelimli tasarım</td></tr>
    <tr><td>6</td><td>Rol / şube / tenant yetki matrisi</td></tr>
    <tr><td>7</td><td>ER diyagramı</td></tr>
    <tr><td>8</td><td>REST API uç noktaları</td></tr>
    <tr><td>9</td><td>Test raporu</td></tr>
    <tr><td>10</td><td>Kurulum yönergesi ve demo hesapları</td></tr>
  </table>
</section>`;

const summary = `# 1. Proje özeti ve teslim edilenler

VetClinic, veteriner kliniklerinin hasta kayıtlarını, muayenelerini, aşı takvimlerini, randevularını, ilaç ve mama stoklarını, satış ve faturalarını tek sistemden yönettiği; hayvan sahiplerinin mobil uygulamadan sağlık geçmişine, randevu ve hatırlatmalara eriştiği **çok kiracılı (multi-tenant)** bir platformdur. Tek ve çok şubeli klinikleri destekler; farklı kliniklerin verileri veritabanı düzeyinde (PostgreSQL RLS) ayrılır.

| Teslim edilen | Teknoloji / yer |
|---|---|
| Klinik web paneli: randevu, sahip/hasta, muayene, aşı, stok, satış/fatura, rapor, personel/rol, şube, abonelik, denetim izi | React 19 + Mantine + TanStack Query (\`apps/web\`) |
| Platform yönetim paneli: klinikler, paketler, komisyon kuralları, gelir/komisyon raporu | Aynı web uygulaması (\`/platform\`) |
| Hayvan sahibi mobil uygulaması (Android/iOS): hayvanlar, ziyaret özetleri, aşı takvimi, randevu talebi/iptali, bildirimler, faturalar | Expo / React Native (\`apps/mobile\`) |
| Backend REST API: ${rows.length} uç nokta, OpenAPI dokümanı | Spring Boot 3 / Java 21 (\`apps/api\`) |
| Veritabanı: şema \`vet\`, Flyway V1–V31, FORCE RLS, EXCLUDE / trigger kuralları | PostgreSQL 17 |
| Tasarım desenleri: Factory Method, Template Method, Observer, Repository (dokümanda istenen) + Strategy, Adapter, Decorator, Facade, Interceptor (gerekçeli) | Bölüm 3.6 |
| UML: bileşen, dağıtım, use case, class, sequence; ER diyagramı; yetki matrisi; ADR'ler | Bölüm 3, 4, 6, 7 |
| Otomatik testler: birim + gerçek PostgreSQL üzerinde entegrasyon (eşzamanlılık dahil); test raporu | JUnit 5, MockMvc, Vitest (Bölüm 9) |
| Docker (geliştirme ve HTTPS'li tam sistem), yedekleme, kurulum yönergesi, örnek verili demo | \`docker-compose.yml\`, \`scripts/\` |

## Kabul kriterleri

| Asgari kabul kriteri | Nasıl karşılandı |
|---|---|
| En az 2 ayrı klinik tenant, birinde 2 şube | Demo verisi (bkz. demo hesapları); tenant izolasyon testleri iki organizasyon ve iki şubeyle koşar |
| Örnek hayvan sahipleri ve hastalar | Demo verisi |
| Randevu çakışma kontrolü | \`EXCLUDE\` kısıtları (hekim ve hasta için) → 409; eşzamanlı istek testi |
| Aşı hatırlatması | \`VaccineReminderJob\` (her gün 09:00) → Observer → uygulama içi + e-posta + push; tekrar gönderim engeli |
| Stoktan satış ve fatura taslağı | Tek transaction: FEFO lot seçimi, trigger ile stok düşümü ve komisyon, sıralı fatura numarası; PDF fatura taslağı |
| Şubeler arası yetkili erişim, tenant dışı erişim reddi | Klinik grubu paylaşımı + \`X-Clinic-Id\` kontrolü; başka tenant kimliğine 404 (RLS) |
| Abonelik ve komisyon kayıtlarının doğrulanması | Paket limitleri, simüle ödeme, süre kontrolü; komisyon kayıtları ve platform raporu |

## Varsayımlar ve açık konular

- **Backend çerçevesi:** proje dokümanı ASP.NET Core, NestJS veya FastAPI önerir. Ekip, eşdeğer katmanlı bir REST çerçevesi olan Spring Boot'u (Java 21) seçti; gerekçe [ADR-0002](adr/0002-spring-boot-java21.md).
- **Komisyon:** "uygun mama/ilaç satışı", mama ve ilaç türündeki ürün kalemleri olarak yorumlandı. Oranı platform kuralı belirler; klinik değiştiremez. Deneme aboneliğindeki kliniklerden komisyon alınmaz ([ADR-0008](adr/0008-komisyon-strategy.md)).
- **Fiyatlar KDV hariç** girilir; KDV satır bazında hesaplanıp yuvarlanır ([ADR-0009](adr/0009-para-numeric-bigdecimal.md)).
- **Fatura**, resmi e-Fatura değil, PDF **fatura/fiş taslağıdır**. **Tahsilat** ilk sürümde **simülasyondur**.
- **Bildirim kanalları** uygulama içi, e-posta ve push'tur. Gerçek telefonda push için Expo (EAS) yapılandırması ve \`PUSH_ENABLED=true\` gerekir; kapalıyken push kanalı devre dışı adaptörle çalışır.
- **Laboratuvar ve görüntüleme** tabloları şemada hazırdır; ilk sürümde API'leri yoktur.
- **Saat dilimi:** Klinik saatleri Europe/Istanbul kabul edilir.
`;

const adrIndex = read('adr/README.md');
const adrFiles = [...adrIndex.matchAll(/\]\(([^)]+\.md)\)/g)].map((m) => m[1]);
const adrs = ['# 4. Mimari karar kayıtları (ADR)\n', ...adrFiles.map((f) => read(`adr/${f}`).replace(/^# /, '## '))].join('\n\n');
const retitle = (text, title) => text.replace(/^# .*\n/, `# ${title}\n`);

const parts = [
  summary,
  retitle(read('requirements.md'), '2. Gereksinim analizi ve izlenebilirlik'),
  retitle(read('architecture.md'), '3. Mimari ve tasarım'),
  adrs,
  retitle(read('solid.md'), '5. SOLID ve nesne yönelimli tasarım'),
  retitle(read('permission-matrix.md'), '6. Rol / yetki matrisi'),
  retitle(read('er-diagram.md'), '7. ER diyagramı'),
  retitle(endpoints, '8. REST API uç noktaları'),
  retitle(read('test-report.md'), '9. Test raporu'),
  retitle(read('../README.md'), '10. Kurulum yönergesi'),
  read('demo-accounts.md').replace(/^# .*\n/, '## Demo hesapları\n'),
];
const body = parts.map((p) => `<section class="chapter">${marked.parse(p)}</section>`).join('\n');

const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>VetClinic Proje Raporu</title>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 10.5pt; color: #212529; line-height: 1.45; }
  h1 { color: #087f5b; font-size: 20pt; border-bottom: 2px solid #0ca678; padding-bottom: 4px; }
  h2 { color: #087f5b; font-size: 14pt; margin-top: 18px; }
  h3 { font-size: 12pt; }
  table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 9pt; page-break-inside: auto; }
  th, td { border: 1px solid #dee2e6; padding: 4px 6px; text-align: left; vertical-align: top; }
  th { background: #e6fcf5; }
  tr { page-break-inside: avoid; }
  code { background: #f1f3f5; padding: 0 3px; border-radius: 3px; font-size: 8.5pt; }
  pre { background: #f8f9fa; padding: 8px; border-radius: 6px; white-space: pre-wrap; font-size: 8.5pt; }
  pre.mermaid { background: none; text-align: center; page-break-inside: avoid; }
  pre.mermaid svg { max-width: 100% !important; height: auto; }
  blockquote { color: #868e96; border-left: 3px solid #dee2e6; margin: 0; padding-left: 10px; }
  .chapter { page-break-before: always; }
  .cover { text-align: center; padding-top: 60mm; }
  .cover h1 { border: none; font-size: 40pt; margin: 0; }
  .cover .sub { font-size: 14pt; color: #495057; max-width: 140mm; margin: 8px auto; }
  .cover .meta { color: #868e96; margin-top: 18px; }
  .cover .toc { width: 120mm; margin: 30mm auto 0; font-size: 11pt; }
  .cover .toc td { border: none; border-bottom: 1px solid #e9ecef; padding: 6px; }
  .cover .toc td:first-child { width: 10mm; color: #0ca678; font-weight: 700; }
</style>
<script type="module">
  import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
  mermaid.initialize({ startOnLoad: false, theme: 'neutral', securityLevel: 'loose', er: { useMaxWidth: true }, flowchart: { useMaxWidth: true } });
  try { await mermaid.run({ querySelector: 'pre.mermaid' }); window.__mermaidOk = true; }
  catch (e) { window.__mermaidError = String(e); }
  window.__done = true;
</script>
</head><body>${cover}${body}</body></html>`;

const htmlPath = new URL('VetClinic_Proje_Raporu.html', dir);
writeFileSync(htmlPath, html);

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(htmlPath.href);
await page.waitForFunction(() => window.__done === true, null, { timeout: 180_000 });
const failed = await page.evaluate(() => [...document.querySelectorAll('pre.mermaid')].filter((p) => !p.querySelector('svg')).length);
const total = await page.evaluate(() => document.querySelectorAll('pre.mermaid').length);
const mermaidError = await page.evaluate(() => window.__mermaidError);
await page.pdf({ path: fileURLToPath(new URL('VetClinic_Proje_Raporu.pdf', dir)), format: 'A4', printBackground: true, margin: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' }, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="font-size:8px;width:100%;text-align:center;color:#999">VetClinic · Grup 16 · <span class="pageNumber"></span>/<span class="totalPages"></span></div>' });
await browser.close();
console.log(`Diyagram: ${total - failed}/${total} çizildi${mermaidError ? ` · HATA: ${mermaidError}` : ''}`);
if (errors.length) console.log('Konsol:', errors.slice(0, 5).join('\n'));
console.log('docs/VetClinic_Proje_Raporu.pdf hazır');
