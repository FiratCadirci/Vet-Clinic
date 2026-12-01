/**
 * docs/*.md içindeki Mermaid diyagramlarını docs/diagrams/*.png olarak çizer (Word raporu için).
 * Dosya adı, diyagramın üstündeki en yakın başlıktan üretilir.
 * Çalıştırma (repo kökünden): node docs/render-diagrams.mjs   (internet gerekir: mermaid CDN)
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dir = new URL('./', import.meta.url);
const outDir = new URL('diagrams/', dir);
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const SOURCES = ['architecture.md', 'er-diagram.md'];
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[çÇ]/g, 'c').replace(/[ğĞ]/g, 'g').replace(/[ıİ]/g, 'i').replace(/[öÖ]/g, 'o').replace(/[şŞ]/g, 's').replace(/[üÜ]/g, 'u')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

const diagrams = [];
for (const file of SOURCES) {
  // Windows'ta CRLF satır sonları olabilir.
  const text = readFileSync(new URL(file, dir), 'utf8').replaceAll('\r\n', '\n');
  let heading = file.replace('.md', '');
  const re = /^(#{1,4}) (.+)$|^```mermaid\n([\s\S]*?)```/gm;
  for (let m; (m = re.exec(text)); ) {
    if (m[2]) heading = m[2];
    else diagrams.push({ title: heading, code: m[3] });
  }
}

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  body { margin: 0; background: #fff; font-family: 'Segoe UI', Arial, sans-serif; }
  .d { display: inline-block; padding: 16px; background: #fff; }
</style></head><body>
${diagrams.map((d, i) => `<div class="d" id="d${i}"><pre class="mermaid">${d.code.replace(/</g, '&lt;')}</pre></div>`).join('\n')}
<script type="module">
  import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
  // useMaxWidth: false → diyagram doğal boyutunda çizilir (aksi halde inline-block kapta küçülür, yazılar okunmaz).
  const natural = { useMaxWidth: false };
  mermaid.initialize({ startOnLoad: false, theme: 'neutral', securityLevel: 'loose', flowchart: natural, sequence: natural, class: natural, er: natural });
  try { await mermaid.run({ querySelector: 'pre.mermaid' }); } catch (e) { window.__err = String(e); }
  // Bazı diyagram türleri (classDiagram) useMaxWidth'i dikkate almaz: SVG viewBox boyutuna sabitlenir.
  for (const svg of document.querySelectorAll('pre.mermaid svg')) {
    const vb = svg.viewBox.baseVal;
    if (vb && vb.width) { svg.style.maxWidth = 'none'; svg.setAttribute('width', vb.width); svg.setAttribute('height', vb.height); }
  }
  window.__done = true;
</script></body></html>`;
const htmlPath = new URL('diagrams/_render.html', dir);
writeFileSync(htmlPath, html);

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 2 });
await page.goto(htmlPath.href);
await page.waitForFunction(() => window.__done === true, null, { timeout: 180_000 });
const err = await page.evaluate(() => window.__err);
const used = new Map();
const index = [];
for (let i = 0; i < diagrams.length; i++) {
  const el = page.locator(`#d${i}`);
  const ok = await el.locator('svg').count();
  let name = `${String(i + 1).padStart(2, '0')}-${slug(diagrams[i].title)}`;
  used.set(name, (used.get(name) ?? 0) + 1);
  if (used.get(name) > 1) name += `-${used.get(name)}`;
  if (!ok) {
    console.log(`✗ ${name} çizilemedi`);
    continue;
  }
  await el.screenshot({ path: fileURLToPath(new URL(`${name}.png`, outDir)) });
  index.push(`| ${i + 1} | ${diagrams[i].title} | \`diagrams/${name}.png\` |`);
}
await browser.close();
rmSync(htmlPath);
writeFileSync(
  new URL('README.md', outDir),
  `# Diyagram görselleri\n\n> \`node docs/render-diagrams.mjs\` ile \`architecture.md\` ve \`er-diagram.md\`'den üretilir.\n\n| No | Diyagram | Dosya |\n|---|---|---|\n${index.join('\n')}\n`,
);
console.log(`${index.length}/${diagrams.length} diyagram → docs/diagrams/${err ? ` · HATA: ${err}` : ''}`);
