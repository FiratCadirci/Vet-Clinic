/**
 * Veritabanı yedekleme / geri yükleme (Docker'daki PostgreSQL).
 *   npm run db:backup                  → backups/vetclinic-YYYYMMDD-HHMMSS.dump
 *   npm run db:restore -- <dosya>      → yedeği geri yükler (mevcut veriyi DEĞİŞTİRİR)
 * pg_dump özel biçimi (-Fc) kullanılır: sıkıştırılmış, pg_restore ile seçici geri yüklenebilir.
 */
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [mode, file] = process.argv.slice(2);
const root = resolve(import.meta.dirname, '..');
const compose = (args) => spawn('docker', ['compose', 'exec', '-T', 'db', ...args], { cwd: root, stdio: ['pipe', 'pipe', 'inherit'] });

function finish(child, label) {
  return new Promise((ok, fail) =>
    child.on('close', (code) => (code === 0 ? ok() : fail(new Error(`${label} başarısız (çıkış kodu ${code})`)))),
  );
}

if (mode === 'backup') {
  const dir = join(root, 'backups');
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const out = join(dir, `vetclinic-${stamp}.dump`);
  const child = compose(['pg_dump', '-U', 'vet', '-d', 'veterinery', '-Fc']);
  child.stdout.pipe(createWriteStream(out));
  child.stdin.end();
  await finish(child, 'Yedekleme');
  console.log(`Yedek alındı: ${out} (${(statSync(out).size / 1024).toFixed(0)} KB)`);
} else if (mode === 'restore') {
  if (!file || !existsSync(file)) {
    console.error('Kullanım: npm run db:restore -- backups/vetclinic-....dump');
    process.exit(1);
  }
  const child = compose(['pg_restore', '-U', 'vet', '-d', 'veterinery', '--clean', '--if-exists', '--no-owner']);
  createReadStream(resolve(file)).pipe(child.stdin);
  child.stdout.pipe(process.stdout);
  await finish(child, 'Geri yükleme');
  console.log(`Geri yüklendi: ${file}`);
} else {
  console.error('Kullanım: node scripts/db-backup.mjs backup | restore <dosya>');
  process.exit(1);
}
