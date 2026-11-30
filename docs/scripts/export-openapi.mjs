/**
 * Çalışan API'den OpenAPI dokümanını (springdoc, /v3/api-docs) alıp docs/openapi.json'a yazar.
 * API ÇALIŞIYOR OLMALI: önce başka bir terminalde `npm run api` (varsayılan http://localhost:3000).
 * API'ye ulaşılamazsa mevcut dosyaya dokunmaz, uyarı verir ve 1 ile çıkar.
 * Çalıştırma (repo kökünden): node docs/scripts/export-openapi.mjs
 * Ortam değişkeni: API_DOCS_URL (varsayılan http://localhost:3000/v3/api-docs).
 */
import { writeFileSync } from 'node:fs';

const url = process.env.API_DOCS_URL ?? 'http://localhost:3000/v3/api-docs';
try {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const doc = await res.json();
  if (!doc.paths) throw new Error('yanıtta "paths" yok');
  const ops = Object.values(doc.paths).reduce((n, p) => n + Object.keys(p).length, 0);
  writeFileSync(new URL('../openapi.json', import.meta.url), `${JSON.stringify(doc, null, 1)}\n`);
  console.log(`docs/openapi.json güncellendi (${Object.keys(doc.paths).length} yol, ${ops} uç nokta)`);
} catch (err) {
  console.warn(`OpenAPI alınamadı (${url}): ${err.message}. API çalışıyor mu? Önce "npm run api". docs/openapi.json değiştirilmedi.`);
  process.exitCode = 1;
}
