/**
 * Veritabanından doküman üretir (elle çizilen diyagramlar zamanla koddan sapar):
 *   docs/er-diagram.md        Mermaid ER diyagramı (information_schema / pg_catalog, şema vet)
 *   docs/permission-matrix.md Rol / yetki matrisi (vet.seed_system_roles + vet.permissions + Permission.java)
 *
 * Gereken: Docker'daki PostgreSQL çalışıyor ve migration'lar uygulanmış olmalı (API bir kez başlatılmış olmalı:
 * `npm run db:up` ardından `npm run api`; Flyway açılışta V1–V31'i uygular).
 * Çalıştırma (repo kökünden): node docs/scripts/gen-er.mjs
 * Ortam değişkenleri: DOCS_DB (varsayılan veterinery), DOCS_DB_USER (varsayılan vet).
 * Compose proje adı klasör adından farklıysa COMPOSE_PROJECT_NAME verin (ör. worktree'de: COMPOSE_PROJECT_NAME=vetclinic).
 * Bağımlılık yok (yalnız Node.js ve docker CLI).
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const docs = join(repo, 'docs');
const db = process.env.DOCS_DB ?? 'veterinery';
const user = process.env.DOCS_DB_USER ?? 'vet';

const SQL = `
select json_build_object(
  'tables', (select json_agg(json_build_object('name', c.relname, 'rls', c.relrowsecurity, 'force', c.relforcerowsecurity) order by c.relname)
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'vet' and c.relkind in ('r','p') and c.relname <> 'flyway_schema_history'),
  'columns', (select json_agg(json_build_object('t', c.relname, 'col', a.attname, 'type', ty.typname, 'nn', a.attnotnull) order by c.relname, a.attnum)
              from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
              join pg_type ty on ty.oid = a.atttypid
              where n.nspname = 'vet' and c.relkind in ('r','p') and a.attnum > 0 and not a.attisdropped
                and c.relname <> 'flyway_schema_history'),
  'constraints', (select json_agg(json_build_object('t', c.relname, 'name', k.conname, 'type', k.contype,
                    'cols', (select json_agg(a.attname order by x.ord) from unnest(k.conkey) with ordinality x(attnum, ord)
                             join pg_attribute a on a.attrelid = k.conrelid and a.attnum = x.attnum),
                    'ref', r.relname, 'def', pg_get_constraintdef(k.oid)))
                  from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
                  left join pg_class r on r.oid = k.confrelid
                  where n.nspname = 'vet' and k.contype in ('p','f','u','x')),
  'triggers', (select json_agg(json_build_object('t', c.relname, 'name', t.tgname, 'fn', p.proname) order by c.relname, t.tgname)
               from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
               join pg_proc p on p.oid = t.tgfoid
               where n.nspname = 'vet' and not t.tgisinternal and p.proname not in ('set_updated_at', 'log_platform_admin_write')),
  'roles', (select pg_get_functiondef('vet.seed_system_roles(uuid)'::regprocedure)),
  'permissions', (select json_agg(json_build_object('code', code, 'description', description) order by code) from vet.permissions),
  'migration', (select max(version::numeric)::text from vet.flyway_schema_history where success)
)`;

function query() {
  try {
    const out = execFileSync('docker', ['compose', 'exec', '-T', 'db', 'psql', '-U', user, '-d', db, '-At', '-v', 'ON_ERROR_STOP=1', '-c', SQL], {
      cwd: repo,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return JSON.parse(out);
  } catch (err) {
    console.error(`Veritabanı okunamadı (${db}). Docker çalışıyor mu (npm run db:up), migration'lar uygulandı mı (npm run api bir kez)?`);
    console.error(String(err.stderr ?? err.message).trim());
    process.exit(1);
  }
}

const data = query();
const columns = new Map();
for (const c of data.columns) {
  if (!columns.has(c.t)) columns.set(c.t, []);
  columns.get(c.t).push(c);
}
const cons = data.constraints ?? [];
const pkOf = new Map();
const ukOf = new Map();
const fksOf = new Map();
for (const k of cons) {
  if (k.type === 'p') pkOf.set(k.t, new Set(k.cols));
  if (k.type === 'u' && k.cols.length === 1) (ukOf.get(k.t) ?? ukOf.set(k.t, new Set()).get(k.t)).add(k.cols[0]);
  if (k.type === 'f') (fksOf.get(k.t) ?? fksOf.set(k.t, []).get(k.t)).push(k);
}
/**
 * Bileşik FK'ler (organization_id, x_id) tenant tutarlılığı içindir; ilişkiyi asıl kolon belirler. Üç kolonlu
 * (organization_id, product_id, lot_id) → inventory_lots gibi FK'lerde hedefin id'sine giden son kolon asıl kolondur.
 */
const fkMainCols = (fk) => {
  const cols = fk.cols.length > 1 ? fk.cols.filter((c) => c !== 'organization_id') : fk.cols;
  return cols.length > 1 ? [cols.at(-1)] : cols;
};

/** Okunabilirlik için tablolar iş alanlarına göre ayrı diyagramlarda çizilir (modül = Java paketi). */
const GROUPS = [
  { title: 'Organizasyon, şube, kullanıcı ve rol (organization, clinic, user, staff, auth)', tables: ['organizations', 'clinic_groups', 'clinics', 'app_users', 'roles', 'permissions', 'role_permissions', 'user_roles', 'user_clinic_roles', 'staff_members', 'staff_clinic_assignments', 'staff_invitations', 'veterinarians', 'refresh_tokens'] },
  { title: 'Platform, abonelik ve paket (platform, subscription)', tables: ['platform_admins', 'platform_refresh_tokens', 'platform_admin_access_log', 'subscription_plans', 'organization_subscriptions', 'subscription_billing_events'] },
  { title: 'Müşteri ve hasta hayvan (client, animal)', tables: ['clients', 'client_contacts', 'client_addresses', 'client_clinic_access', 'consents', 'animals', 'animal_owners', 'animal_identifiers', 'animal_allergies', 'animal_weights', 'animal_clinic_access', 'user_animal_access', 'species', 'breeds', 'patient_number_counters', 'animal_care_schedules', 'animal_care_schedule_events'] },
  { title: 'Randevu, hizmet ve çalışma saatleri (appointment, catalog, staff)', tables: ['appointments', 'appointment_status_history', 'service_catalog', 'veterinarian_working_hours'] },
  { title: 'Muayene, reçete ve ek dosyalar (encounter, prescription)', tables: ['encounters', 'encounter_complaints', 'encounter_findings', 'encounter_vitals', 'encounter_diagnoses', 'diagnosis_catalog', 'encounter_treatments', 'encounter_addenda', 'clinical_documents', 'prescriptions', 'prescription_items', 'medication_administrations'] },
  { title: 'Aşı protokolü ve aşı kaydı (vaccine)', tables: ['vaccine_protocols', 'vaccine_protocol_doses', 'vaccine_records', 'vaccine_details', 'vaccine_reminder_dispatches'] },
  { title: 'Ürün ve stok (product, inventory)', tables: ['products', 'medication_details', 'inventory_locations', 'inventory_lots', 'inventory_transactions', 'inventory_transaction_lines', 'suppliers', 'purchase_orders', 'purchase_order_lines'] },
  { title: 'Fatura, ödeme ve komisyon (billing, commission)', tables: ['invoices', 'invoice_lines', 'invoice_payments', 'payments', 'commission_rules', 'commission_records', 'expenses', 'expense_categories', 'sequence_counters'] },
  { title: 'Bildirim, denetim izi ve hayvan sahibi hesabı (notification, audit, portal)', tables: ['notification_outbox', 'notification_preferences', 'push_devices', 'audit_logs', 'owner_accounts', 'owner_account_links', 'owner_refresh_tokens'] },
  { title: 'Laboratuvar ve görüntüleme (lab, imaging; şemada hazır, ilk sürümde API yok)', tables: ['lab_test_definitions', 'lab_reference_ranges', 'lab_orders', 'lab_order_items', 'lab_samples', 'lab_results', 'imaging_procedure_definitions', 'imaging_orders', 'imaging_studies', 'imaging_files', 'imaging_reports'] },
];
const all = new Set(data.tables.map((t) => t.name));
const grouped = new Set(GROUPS.flatMap((g) => g.tables));
const ungrouped = [...all].filter((n) => !grouped.has(n));
if (ungrouped.length) GROUPS.push({ title: 'Diğer', tables: ungrouped });
for (const g of GROUPS) g.tables = g.tables.filter((t) => all.has(t));

const BOILERPLATE = new Set(['created_at', 'updated_at', 'created_by', 'updated_by', 'deleted_at', 'version']);
const MAX_COLS = 12;
const typeName = (t) => (t.startsWith('_') ? `${t.slice(1)}_array` : t).replace(/[^A-Za-z0-9_]/g, '_');

function entity(name, inGroup) {
  const pk = pkOf.get(name) ?? new Set();
  const uk = ukOf.get(name) ?? new Set();
  const fkTarget = new Map();
  for (const fk of fksOf.get(name) ?? []) for (const c of fkMainCols(fk)) fkTarget.set(c, fk.ref);
  const cols = columns.get(name) ?? [];
  const important = (c) => pk.has(c.col) || fkTarget.has(c.col) || uk.has(c.col);
  const shown = [];
  for (const c of cols) if (important(c)) shown.push(c);
  for (const c of cols) if (!important(c) && !BOILERPLATE.has(c.col) && shown.length < MAX_COLS) shown.push(c);
  const order = new Map(cols.map((c, i) => [c.col, i]));
  shown.sort((a, b) => order.get(a.col) - order.get(b.col));
  let out = `  ${name} {\n`;
  for (const c of shown) {
    const keys = [pk.has(c.col) && 'PK', fkTarget.has(c.col) && 'FK', uk.has(c.col) && !pk.has(c.col) && 'UK'].filter(Boolean).join(', ');
    const target = fkTarget.get(c.col);
    const note = target && (!inGroup.has(target) || target === name) ? ` "${target}"` : '';
    out += `    ${typeName(c.type)} ${c.col}${keys ? ` ${keys}` : ''}${note}\n`;
  }
  const hidden = cols.length - shown.length;
  if (hidden > 0) out += `    more ek_kolon "${hidden} kolon daha"\n`;
  return `${out}  }\n`;
}

function diagram(group, index) {
  const inGroup = new Set(group.tables);
  let out = '```mermaid\nerDiagram\n';
  for (const t of group.tables) out += entity(t, inGroup);
  const seen = new Set();
  for (const t of group.tables) {
    for (const fk of fksOf.get(t) ?? []) {
      const main = fkMainCols(fk);
      if (!inGroup.has(fk.ref) || fk.ref === t) continue;
      // organization_id → organizations ilişkisi her tabloda var; yalnız ilk grupta çizilir.
      if (fk.ref === 'organizations' && main[0] === 'organization_id' && index !== 0) continue;
      const key = `${fk.ref}-${t}-${main.join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const nullable = main.some((c) => !(columns.get(t) ?? []).find((x) => x.col === c)?.nn);
      out += `  ${fk.ref} ${nullable ? '|o' : '||'}--o{ ${t} : "${main.join(', ')}"\n`;
    }
  }
  return `${out}\`\`\`\n`;
}

const rlsOn = data.tables.filter((t) => t.rls).length;
const forced = data.tables.filter((t) => t.force).length;
const notForced = data.tables.filter((t) => !t.force).map((t) => `\`${t.name}\``);
const excl = cons.filter((k) => k.type === 'x');
const now = new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' });

let er = `# ER diyagramı

> \`docs/scripts/gen-er.mjs\` ile **veritabanından üretildi** (${now}, şema \`vet\`, son migration V${data.migration}). Elle düzenlemeyin.

Toplam **${data.tables.length} tablo**. RLS açık: **${rlsOn}**, \`FORCE ROW LEVEL SECURITY\`: **${forced}**.${notForced.length ? ` FORCE olmayanlar (organizasyonsuz platform kataloğu ve oturum öncesi tablolar; erişim politikalar veya SECURITY DEFINER fonksiyonlarla): ${notForced.join(', ')}.` : ''}

Okuma kuralları:
- PK: birincil anahtar, FK: yabancı anahtar, UK: tek kolonlu benzersiz kısıt. Tırnak içindeki ad, FK'nin başka diyagramdaki hedef tablosudur.
- Her tablo için anahtar kolonlar ve en fazla ${MAX_COLS} önemli kolon gösterilir; \`created_at\` gibi standart kolonlar gizlenir, gizlenen sayısı \`ek_kolon\` satırında yazar.
- Kiracıya ait **her tabloda** \`organization_id → organizations.id\` vardır. Çoğu FK, tenant tutarlılığı için bileşiktir: \`(organization_id, x_id) → x(organization_id, id)\`. Diyagramda asıl kolon (\`x_id\`) gösterilir. \`organizations\` ilişkisi yalnız ilk diyagramda çizilir.
- Para kolonları \`numeric\` (Java'da \`BigDecimal\`), zaman kolonları \`timestamptz\`.

## Veritabanı kuralları

| Tür | Ad | Tablo | Tanım |
|---|---|---|---|
`;
for (const k of excl) er += `| EXCLUDE | \`${k.name}\` | \`${k.t}\` | \`${k.def.replace(/\|/g, '\\|')}\` |\n`;
for (const t of data.triggers ?? []) er += `| Trigger | \`${t.name}\` | \`${t.t}\` | \`vet.${t.fn}()\` |\n`;
GROUPS.forEach((g, i) => {
  er += `\n## ${i + 1}. ${g.title}\n\n${g.tables.length} tablo.\n\n${diagram(g, i)}`;
});
writeFileSync(join(docs, 'er-diagram.md'), er);

// ------------------------------------------------------------------ Rol / yetki matrisi
const roles = [...data.roles.matchAll(/\('(\w+)',\s*'([^']+)',\s*ARRAY\[([^\]]+)\]/g)].map((m) => ({
  code: m[1],
  name: m[2],
  perms: new Set([...m[3].matchAll(/'([^']+)'/g)].map((x) => x[1])),
}));
if (!roles.length) {
  console.error('vet.seed_system_roles içinden rol okunamadı.');
  process.exit(1);
}

// Permission.java sabitleri ve controller'larda kullanıldıkları yer (@PreAuthorize).
const javaRoot = join(repo, 'apps/api/src/main/java/org/codeflow/veterineryproject');
const permSrc = readFileSync(join(javaRoot, 'auth/security/Permission.java'), 'utf8');
const constOf = new Map([...permSrc.matchAll(/String (\w+) = "([^"]+)"/g)].map((m) => [m[2], m[1]]));
const controllers = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/Controller\.java$/.test(f)) controllers.push([f.replace('.java', ''), readFileSync(p, 'utf8')]);
  }
})(javaRoot);
const usedBy = (code) => {
  const c = constOf.get(code);
  return c ? controllers.filter(([, s]) => new RegExp(`Permission\\.${c}\\b`).test(s)).map(([n]) => n) : [];
};

let pm = `# Rol / yetki matrisi

> \`docs/scripts/gen-er.mjs\` ile **veritabanından üretildi** (${now}): roller \`vet.seed_system_roles\` (V22), açıklamalar \`vet.permissions\`, kullanım yerleri \`Permission.java\` sabitlerinin controller'lardaki \`@PreAuthorize\` kullanımından. Elle düzenlemeyin.

Her organizasyon açılırken dört sistem rolü oluşturulur. Rol, kullanıcıya **şube bazında** atanır (\`user_clinic_roles\`). Giriş anında kullanıcının yetkileri JWT'ye (\`perms\`) yazılır, uç noktalar \`@PreAuthorize("hasAuthority('" + Permission.X + "')")\` ile denetler. Yetkisi olmayan istek **403** döner. Web paneli menü ve butonları aynı kodlarla gizler (\`can('clients.write')\`).

| Yetki | Açıklama | ${roles.map((r) => r.name).join(' | ')} | Kullanan controller'lar |
|---|---|${roles.map(() => ':-:').join('|')}|---|
`;
for (const p of data.permissions) {
  const used = usedBy(p.code);
  pm += `| \`${p.code}\` | ${p.description} | ${roles.map((r) => (r.perms.has(p.code) ? 'Evet' : '—')).join(' | ')} | ${used.length ? used.join(', ') : '—'} |\n`;
}
pm += `| **Toplam** | | ${roles.map((r) => `**${r.perms.size}**`).join(' | ')} | |\n`;
const unused = data.permissions.filter((p) => !usedBy(p.code).length).map((p) => `\`${p.code}\``);
if (unused.length) pm += `\n${unused.join(', ')}: şemada tanımlı, rollere atanmış; ama ilk sürümde hiçbir uç nokta bu yetkiyi istemiyor (laboratuvar/görüntüleme API'si yok, rol atamaları \`users.manage\` ile yapılıyor).\n`;
pm += `
## Kapsam kuralları (rolden bağımsız)

| Kural | Uygulandığı yer |
|---|---|
| **Tenant izolasyonu.** Kullanıcı yalnız kendi organizasyonunun verisini görür. Organizasyon kimliği JWT'den gelir, istekten asla alınmaz. Her transaction başında \`app.organization_id\` oturuma yazılır; \`tenant_isolation\` RLS politikaları satırları süzer. Başka organizasyonun kaydı ID ile istenirse **404** döner. | \`JwtAuthenticationFilter\` → \`TenantContext\` → \`TenantAwareTransactionManager\` (\`set_config\`); RLS politikaları (V1); uygulama rolü \`vet_app\` (NOBYPASSRLS) |
| **Şube seçimi.** İstek \`X-Clinic-Id\` başlığıyla şube seçer. Şube JWT'deki \`clinics\` listesinde değilse **403**. Yazma uçlarında başlık zorunludur. | \`JwtAuthenticationFilter.resolveActiveClinicId\`, \`@RequestHeader("X-Clinic-Id")\` |
| **Klinik grubu paylaşımı.** Aynı klinik grubundaki kardeş şubeler, kullanıcının yetkisi varsa birbirinin hasta ve muayene kayıtlarını görür. Başka grubun kaydı görünmez (404). | \`vet.current_user_has_clinic_group_access\`, \`vet.clinics_in_same_group\` (V8–V12) |
| **Yetki verme.** Klinik yöneticisi rolünü yalnız klinik yöneticisi verir. Şube yöneticisi yalnız kendi şubelerine atama yapar ve yalnız kendi şubelerindeki personeli yönetir. Son aktif klinik yöneticisi pasifleştirilemez. | \`RoleGrantPolicy\`, \`StaffManagementService\` |
| **Paket limiti.** Aktif şube ve kullanıcı sayısı abonelik paketini aşamaz (409). | \`PlanLimitService\` (V23) |
| **Hayvan sahibi (mobil).** \`OWNER_ACCESS\` token'ı yalnız \`/api/portal/**\` uçlarında geçerlidir. Sahip yalnız kartına bağlı hayvanları görür; ziyaret özetinde hekim iç notları yoktur. Başkasının hayvanı 404. | \`OwnerAuthenticationFilter\`, \`OwnerOrganizations\`, \`owner_select_*\` RLS politikaları (\`user_animal_access\`) |
| **Platform yöneticisi.** \`PLATFORM_ACCESS\` token'ı yalnız \`/api/platform/**\` uçlarında geçerlidir (ayrı güvenlik zinciri). Uçlar abonelik, paket, komisyon kuralı ve gelir raporuyla sınırlıdır. Veritabanında tenant tablolarını yalnız okuyabilir; yazabildiği tek yerler abonelik satırı ve platform kataloğudur. Her yazması kayıt altına alınır. | \`PlatformSecurityConfig\`, \`PlatformAuthenticationFilter\`; \`platform_admin_select\` (V4), salt okuma (V10), dar yazma (V29), \`platform_admin_access_log\` (V6) |
| **Personel ve sahip ayrımı.** Personel token'ı portal uçlarında, sahip token'ı personel uçlarında geçersizdir (401). | \`JwtTokenService.parseAccessToken\` / \`parseOwnerToken\` (\`typ\` kontrolü) |
`;
writeFileSync(join(docs, 'permission-matrix.md'), pm);

console.log(`docs/er-diagram.md (${data.tables.length} tablo, ${GROUPS.length} diyagram) ve docs/permission-matrix.md (${data.permissions.length} yetki × ${roles.length} rol) üretildi`);
