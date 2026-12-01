/**
 * Demo verisi — `npm run seed` (repo kökünden). Bağımlılık yok (Node 24+, yerleşik fetch).
 *
 * Akış:
 *  1. 3000 portunda API çalışıyorsa durur (çalışan API Flyway'i yeniden çalıştırmaz).
 *  2. `veterinery` veritabanını siler ve `apps/api/db/dev-setup.sql` ile yeniden hazırlar (Docker'daki PostgreSQL).
 *  3. API'yi arka planda başlatır (`node scripts/gradle.mjs bootRun`); Flyway migration'ları uygular.
 *  4. Veriyi **HTTP API üzerinden** oluşturur: klinik kaydı, davet + kabul (davet kodu Mailpit'ten), şubeler, hizmetler,
 *     ürünler, stok, sahip/hasta, randevu, muayene akışları, reçete, aşı, fatura/ödeme, abonelik, komisyon kuralları,
 *     mobil hesap ve randevu talepleri, aşı hatırlatma görevi. İş kuralları (stok düşümü, komisyon, fatura numarası,
 *     bildirim) böylece gerçekten çalışır; kurallar ayrıca kanıtlanır (409 / 404 / 403).
 *  5. SQL (yönetici kullanıcı `vet`) yalnız API'si olmayan iki iş için: platform yöneticisi hesabı ve geçmişe tarihleme.
 *  6. API'yi durdurur ve `docs/demo-accounts.md`'yi üretir.
 *
 * Geçmişe tarihleme: geçmiş ziyaretler bugün API ile, gerçek (geçmiş) randevu saatleriyle oluşturulur. Her adım bir
 * "zaman penceresi" içinde yapılır (pencere sınırları veritabanı saatinden okunur); seed sonunda pencerede oluşan
 * satırların zaman damgaları hedef tarihe kaydırılır. Kapalı muayene ve kesilmiş stok hareketi tetikleyicilerle
 * değiştirilemez (immutable); bu nedenle kaydırma tek transaction'da `session_replication_role = replica` ile yapılır.
 * Denetim izi (audit_logs) bilerek kaydırılmaz: kayıtların seed sırasında oluşturulduğunu gösterir.
 * Rastgelelik sabit tohumludur; tarihler seed gününe göre görelidir.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, openSync, readFileSync, writeFileSync, existsSync, closeSync } from 'node:fs';
import net from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3000;
const API = `http://127.0.0.1:${PORT}`;
const MAILPIT = 'http://localhost:8025';
const DB = 'veterinery';
/** Ortak demo parolası. Klinik kaydı ve davet kabulü en az 10 karakter ister. */
const PASSWORD = 'Demo12345!';
const DAY = 86_400_000;
const TR_OFFSET = 3 * 3_600_000; // Europe/Istanbul: sabit UTC+3
const NOW = Date.now();
const LOG_FILE = join(ROOT, 'apps', 'api', 'build', 'seed-api.log');

// ====================================================================== tarih yardımcıları
/** Klinik yerel tarihi (bugünden `offset` gün sonra): "YYYY-MM-DD". */
const localDate = (offset) => new Date(NOW + TR_OFFSET + offset * DAY).toISOString().slice(0, 10);
/** 0 = Pazar … 6 = Cumartesi (PostgreSQL DOW ile aynı). */
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
const at = (date, hhmm) => new Date(`${date}T${hhmm}:00+03:00`);
const addMin = (d, m) => new Date(d.getTime() + m * 60_000);
const iso = (d) => new Date(d.getTime() + TR_OFFSET).toISOString().slice(0, 19) + '+03:00';
const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const toHhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const pastDate = (o) => (weekday(localDate(o)) === 0 ? localDate(o - 1) : localDate(o));
const futureDate = (o) => (weekday(localDate(o)) === 0 ? localDate(o + 1) : localDate(o));
const tl = (v) => `${Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Hekim çalışma saatleri (tüm hekimler): Pzt–Cum 09:00–18:00, Cmt 10:00–14:00. */
const WORK_HOURS = [
  ...[1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, startTime: '09:00', endTime: '18:00' })),
  { dayOfWeek: 6, startTime: '10:00', endTime: '14:00' },
];
function openHours(date) {
  const h = WORK_HOURS.find((w) => w.dayOfWeek === weekday(date));
  return h ? [toMin(h.startTime), toMin(h.endTime)] : null;
}

/** Deterministik rastgele sayı üreteci (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = rng(20261109);
const pick = (arr) => arr[Math.floor(random() * arr.length)];

// ====================================================================== veri tanımları
// Ürünler: fiyatlar KDV hariç TL; KDV ilaç/aşıda %10, diğerlerinde %20.
const P = (key, name, productType, baseUnit, purchase, sale, min, lots, barcode) => ({
  key, name, productType, baseUnit, purchase, sale, min, lots, barcode,
  tax: productType === 'MEDICATION' || productType === 'VACCINE' ? 10 : 20,
});
const PRODUCTS = [
  P('mama-kopek', 'Yetişkin Köpek Maması Kuzu Etli 3 kg', 'FOOD', 'paket', 560, 850, 4, false, '8690100000011'),
  P('mama-yavru-kedi', 'Yavru Kedi Maması Tavuklu 1,5 kg', 'FOOD', 'paket', 330, 520, 4, false, '8690100000028'),
  P('mama-kisir-kedi', 'Kısırlaştırılmış Kedi Maması Somonlu 2 kg', 'FOOD', 'paket', 450, 690, 4, false, '8690100000035'),
  P('mama-diyet', 'Hassas Mide Veteriner Diyet Maması 2 kg', 'FOOD', 'paket', 640, 980, 3, false, '8690100000042'),
  P('yem-tavsan', 'Tavşan Yemi Yonca Karışımı 1 kg', 'FOOD', 'paket', 150, 240, 3, false, '8690100000059'),
  P('amoksisilin', 'Amoksisilin 250 mg Tablet (10 tablet)', 'MEDICATION', 'kutu', 110, 180, 5, true, '8690200000010'),
  P('meloksikam', 'Meloksikam Oral Süspansiyon 15 ml', 'MEDICATION', 'şişe', 160, 260, 3, true, '8690200000027'),
  P('kulak-damlasi', 'Kulak Damlası 20 ml', 'MEDICATION', 'şişe', 120, 210, 5, false, '8690200000034'),
  P('goz-damlasi', 'Antibiyotikli Göz Damlası 10 ml', 'MEDICATION', 'şişe', 90, 150, 3, false, '8690200000041'),
  P('klindamisin', 'Klindamisin 25 mg/ml Oral Solüsyon 20 ml', 'MEDICATION', 'şişe', 140, 230, 2, false, '8690200000072'),
  P('kus-vitamin', 'Kuş Vitamin Damlası 15 ml', 'MEDICATION', 'şişe', 60, 110, 2, false, '8690200000089'),
  P('dis-parazit', 'Dış Parazit Damlası (Pipet)', 'MEDICATION', 'adet', 200, 320, 6, true, '8690200000058'),
  P('ic-parazit', 'İç Parazit Tableti', 'MEDICATION', 'tablet', 90, 150, 10, true, '8690200000065'),
  P('asi-karma-kopek', 'Köpek Karma Aşısı (DHPPi+L)', 'VACCINE', 'doz', 260, 450, 5, true, '8690300000019'),
  P('asi-kuduz', 'Kuduz Aşısı', 'VACCINE', 'doz', 170, 300, 5, true, '8690300000026'),
  P('asi-karma-kedi', 'Kedi Karma Aşısı (FVRCP)', 'VACCINE', 'doz', 240, 420, 5, true, '8690300000033'),
  P('asi-losemi', 'Kedi Lösemi Aşısı (FeLV)', 'VACCINE', 'doz', 280, 480, 3, true, '8690300000040'),
  P('asi-rhd', 'Tavşan RHD Aşısı', 'VACCINE', 'doz', 230, 390, 2, true, '8690300000057'),
  P('asi-miksomatozis', 'Tavşan Miksomatozis Aşısı', 'VACCINE', 'doz', 220, 370, 2, true, '8690300000064'),
  P('eldiven', 'Steril Muayene Eldiveni (100 adet)', 'CONSUMABLE', 'kutu', 150, 250, 3, false, '8690400000018'),
  P('enjektor', 'Enjektör 5 ml (100 adet)', 'CONSUMABLE', 'kutu', 180, 300, 3, false, '8690400000025'),
  P('yakalik', 'Koruyucu Elizabeth Yakalık (M)', 'CONSUMABLE', 'adet', 95, 180, 3, false, '8690400000032'),
  P('gazli-bez', 'Steril Gazlı Bez (50 adet)', 'CONSUMABLE', 'paket', 50, 90, 5, false, '8690400000049'),
];
const productDef = (key) => PRODUCTS.find((p) => p.key === key);
/** Ürün kartları organizasyon geneldir; Klinik B daha küçük bir katalog kullanır. */
const PRODUCTS_B = new Set(['mama-kopek', 'mama-kisir-kedi', 'amoksisilin', 'meloksikam', 'ic-parazit', 'dis-parazit',
  'asi-karma-kopek', 'asi-kuduz', 'asi-karma-kedi', 'eldiven', 'yakalik']);

/** Stok girişleri: [ürün, miktar, parti, SKT (bugünden gün)]. KDZ-2612 bilerek 25 gün içinde dolar. */
const RECEIPTS = {
  kadikoy: [
    ['mama-kopek', 20], ['mama-yavru-kedi', 15], ['mama-kisir-kedi', 20], ['mama-diyet', 12], ['yem-tavsan', 15],
    ['amoksisilin', 30, 'AMX-2609', 330], ['meloksikam', 15, 'MLX-2608', 300],
    ['kulak-damlasi', 7], ['goz-damlasi', 12], ['klindamisin', 6], ['kus-vitamin', 6],
    ['dis-parazit', 25, 'DPR-2705', 240], ['ic-parazit', 60, 'IPR-2706', 270],
    ['asi-karma-kopek', 20, 'KRM-2706', 240], ['asi-kuduz', 8, 'KDZ-2612', 25], ['asi-kuduz', 20, 'KDZ-2709', 300],
    ['asi-karma-kedi', 20, 'FVR-2705', 200], ['asi-losemi', 10, 'FLV-2706', 220], ['asi-rhd', 6, 'RHD-2704', 180],
    ['asi-miksomatozis', 6, 'MKS-2704', 180],
    ['eldiven', 10], ['enjektor', 8], ['yakalik', 12], ['gazli-bez', 20],
  ],
  besiktas: [
    ['mama-kopek', 12], ['mama-yavru-kedi', 10], ['mama-kisir-kedi', 12], ['mama-diyet', 10], ['yem-tavsan', 10],
    ['amoksisilin', 20, 'AMX-2609', 330], ['meloksikam', 10, 'MLX-2608', 300],
    ['kulak-damlasi', 10], ['goz-damlasi', 10], ['dis-parazit', 15, 'DPR-2705', 240], ['ic-parazit', 40, 'IPR-2706', 270],
    ['asi-karma-kopek', 10, 'KRM-2706', 240], ['asi-kuduz', 12, 'KDZ-2709', 300], ['asi-karma-kedi', 12, 'FVR-2705', 200],
    ['asi-losemi', 6, 'FLV-2706', 220], ['asi-rhd', 4, 'RHD-2704', 180], ['asi-miksomatozis', 4, 'MKS-2704', 180],
    ['eldiven', 8], ['enjektor', 6], ['yakalik', 8], ['gazli-bez', 15],
  ],
  cankaya: [
    ['mama-kopek', 15], ['mama-kisir-kedi', 15], ['amoksisilin', 20, 'AMX-2610', 320], ['meloksikam', 12, 'MLX-2609', 310],
    ['ic-parazit', 40, 'IPR-2707', 280], ['dis-parazit', 15, 'DPR-2706', 250],
    ['asi-karma-kopek', 15, 'KRM-2707', 230], ['asi-kuduz', 10, 'KDZ-2710', 290], ['asi-karma-kedi', 10, 'FVR-2706', 210],
    ['eldiven', 6], ['yakalik', 6],
  ],
};

/** Hizmetler (fiyat KDV hariç, KDV %20) ve randevu türü. */
const S = (key, name, minutes, price, type) => ({ key, name, minutes, price, type });
const SERVICES = {
  A: [
    S('genel', 'Genel muayene', 30, 750, 'EXAM'), S('asi', 'Aşı uygulaması', 15, 450, 'VACCINATION'),
    S('kontrol', 'Kontrol muayenesi', 15, 400, 'FOLLOW_UP'), S('acil', 'Acil muayene', 30, 1200, 'EXAM'),
    S('kisirlastirma', 'Kısırlaştırma operasyonu', 90, 6500, 'SURGERY'), S('dis-tasi', 'Diş taşı temizliği', 60, 3200, 'SURGERY'),
    S('kucuk-cerrahi', 'Küçük cerrahi müdahale', 60, 3800, 'SURGERY'), S('ultrason', 'Ultrason görüntüleme', 30, 1500, 'IMAGING'),
  ],
  B: [
    S('genel', 'Genel muayene', 30, 650, 'EXAM'), S('asi', 'Aşı uygulaması', 15, 400, 'VACCINATION'),
    S('kontrol', 'Kontrol muayenesi', 15, 350, 'FOLLOW_UP'), S('acil', 'Acil muayene', 30, 1000, 'EXAM'),
    S('kisirlastirma', 'Kısırlaştırma operasyonu', 90, 5500, 'SURGERY'),
  ],
};

const BRANCH_CLINIC = { kadikoy: 'A', besiktas: 'A', cankaya: 'B' };
const BRANCH_LABEL = { kadikoy: 'Kadıköy', besiktas: 'Beşiktaş', cankaya: 'Çankaya' };
const BRANCH_VET = { kadikoy: 'vetK', besiktas: 'vetB', cankaya: 'vetC' };
const BRANCH_RECEPTION = { kadikoy: 'recK', besiktas: 'recB', cankaya: 'recC' };

const ROLE_LABEL = { clinic_admin: 'Klinik yöneticisi', branch_manager: 'Şube yöneticisi', veterinarian: 'Veteriner hekim', receptionist: 'Resepsiyon' };
const STAFF = [
  { key: 'adminA', clinic: 'A', role: 'clinic_admin', fullName: 'Selin Aydın', email: 'yonetici@patidostu.local', branches: ['kadikoy', 'besiktas'], note: 'Tüm şubeler, abonelik, personel, raporlar, komisyon dökümü' },
  { key: 'vetK', clinic: 'A', role: 'veterinarian', fullName: 'Dr. Mehmet Yılmaz', email: 'mehmet.yilmaz@patidostu.local', branches: ['kadikoy'], license: 'TVHB-34-11873', note: 'Kadıköy hekimi; aynı klinik grubundaki Beşiktaş kayıtlarını da görür (salt okunur)' },
  { key: 'vetB', clinic: 'A', role: 'veterinarian', fullName: 'Dr. Zeynep Demir', email: 'zeynep.demir@patidostu.local', branches: ['besiktas'], license: 'TVHB-34-12904', note: 'Beşiktaş hekimi; Kadıköy kayıtlarını okur, değiştiremez (403)' },
  { key: 'recK', clinic: 'A', role: 'receptionist', fullName: 'Ayşe Kara', email: 'ayse.kara@patidostu.local', branches: ['kadikoy'], note: 'Randevu, kayıt, stok, satış — Kadıköy; `clinical.read` yetkisi yok' },
  { key: 'recB', clinic: 'A', role: 'receptionist', fullName: 'Burak Şahin', email: 'burak.sahin@patidostu.local', branches: ['besiktas'], note: 'Randevu, kayıt, stok, satış — Beşiktaş; `clinical.read` yetkisi yok' },
  { key: 'mgrB', clinic: 'A', role: 'branch_manager', fullName: 'Can Öztürk', email: 'can.ozturk@patidostu.local', branches: ['besiktas'], note: 'Beşiktaş şube yöneticisi; stok girişi, personel, raporlar' },
  { key: 'adminB', clinic: 'B', role: 'clinic_admin', fullName: 'Hakan Çelik', email: 'yonetici@candostlar.local', branches: ['cankaya'], note: 'Deneme (TRIAL) aboneliği, self-servis kayıt' },
  { key: 'vetC', clinic: 'B', role: 'veterinarian', fullName: 'Dr. Elif Arslan', email: 'elif.arslan@candostlar.local', branches: ['cankaya'], license: 'TVHB-06-20417', note: 'Çankaya hekimi' },
  { key: 'recC', clinic: 'B', role: 'receptionist', fullName: 'Gamze Koç', email: 'gamze.koc@candostlar.local', branches: ['cankaya'], note: 'Randevu, kayıt, stok, satış — Çankaya' },
];
const PLATFORM_EMAIL = 'admin@vetclinic.local';
const MOBILE = { fullName: 'Deniz Yıldız', email: 'sahip@demo.local', phone: '05321112233' };

const CLINICS = {
  A: {
    name: 'Pati Dostu Veteriner Kliniği', planCode: 'profesyonel-aylik', phone: '02165551010', email: 'info@patidostu.local',
    address: 'Caferağa Mah. Moda Cad. No:12, Kadıköy/İstanbul', taxNumber: '7310045821', adminKey: 'adminA',
    branches: {
      kadikoy: { name: 'Kadıköy Şubesi', phone: '02165551010', city: 'İstanbul', district: 'Kadıköy', addressLine: 'Caferağa Mah. Moda Cad. No:12' },
      besiktas: { name: 'Beşiktaş Şubesi', phone: '02125552020', city: 'İstanbul', district: 'Beşiktaş', addressLine: 'Sinanpaşa Mah. Ihlamurdere Cad. No:5' },
    },
  },
  B: {
    name: 'Can Dostlar Veteriner Polikliniği', planCode: 'baslangic-aylik', phone: '03125553030', email: 'iletisim@candostlar.local',
    address: 'Kızılay Mah. Ziya Gökalp Cad. No:40, Çankaya/Ankara', taxNumber: '4820017734', adminKey: 'adminB',
    branches: {
      cankaya: { name: 'Çankaya Şubesi', phone: '03125553030', city: 'Ankara', district: 'Çankaya', addressLine: 'Kızılay Mah. Ziya Gökalp Cad. No:40' },
    },
  },
};

const OWNERS = [
  { key: 'deniz', branch: 'kadikoy', ...MOBILE, address: 'Fenerbahçe Mah. Bağdat Cad. No:41 D:6, Kadıköy/İstanbul' },
  { key: 'ahmet', branch: 'kadikoy', fullName: 'Ahmet Koç', phone: '05331234567', email: 'ahmet.koc@posta.local', address: 'Rasimpaşa Mah. Söğütlüçeşme Cad. No:18, Kadıköy/İstanbul' },
  { key: 'elif', branch: 'kadikoy', fullName: 'Elif Şimşek', phone: '05427654321', email: 'elif.simsek@posta.local', address: 'Koşuyolu Mah. Mahmut Yesari Cad. No:7, Kadıköy/İstanbul' },
  { key: 'mustafa', branch: 'kadikoy', fullName: 'Mustafa Aksoy', phone: '05359876543', email: 'mustafa.aksoy@posta.local' },
  { key: 'gizem', branch: 'kadikoy', fullName: 'Gizem Polat', phone: '05061112244', address: 'Göztepe Mah. Tütüncü Mehmet Efendi Cad. No:22, Kadıköy/İstanbul' },
  { key: 'kerem', branch: 'kadikoy', fullName: 'Kerem Erdoğan', phone: '05443332211', email: 'kerem.erdogan@posta.local' },
  { key: 'ece', branch: 'besiktas', fullName: 'Ece Kurt', phone: '05325554433', email: 'ece.kurt@posta.local', address: 'Levazım Mah. Koru Sok. No:3, Beşiktaş/İstanbul' },
  { key: 'oguz', branch: 'besiktas', fullName: 'Oğuz Özdemir', phone: '05387778899', email: 'oguz.ozdemir@posta.local', address: 'Abbasağa Mah. Yıldız Cad. No:30, Beşiktaş/İstanbul' },
  { key: 'seda', branch: 'besiktas', fullName: 'Seda Aydemir', phone: '05301239876', email: 'seda.aydemir@posta.local' },
  { key: 'murat', branch: 'besiktas', fullName: 'Murat Güneş', phone: '05552223344', address: 'Türkali Mah. Nüzhetiye Cad. No:55, Beşiktaş/İstanbul' },
  { key: 'denizB', branch: 'cankaya', ...MOBILE, address: 'Kızılay Mah. Atatürk Blv. No:120 D:8, Çankaya/Ankara' },
  { key: 'fatma', branch: 'cankaya', fullName: 'Fatma Yurt', phone: '05312224455', email: 'fatma.yurt@posta.local', address: 'Bahçelievler Mah. 7. Cad. No:14, Çankaya/Ankara' },
  { key: 'emre', branch: 'cankaya', fullName: 'Emre Doğan', phone: '05463338877', email: 'emre.dogan@posta.local' },
  { key: 'busra', branch: 'cankaya', fullName: 'Büşra Çetin', phone: '05074446655', address: 'Ayrancı Mah. Hoşdere Cad. No:9, Çankaya/Ankara' },
];

/** birthDate: ISO tarih ya da bugünden gün farkı (yavru hastalar için göreli). Irk adları V21 kataloğundandır. */
const PETS = [
  { key: 'karamel', owner: 'deniz', branch: 'kadikoy', name: 'Karamel', species: 'DOG', breed: 'Golden Retriever', birthDate: '2021-04-12', sex: 'FEMALE', chip: '900215000123401', notes: 'Uysal, veteriner korkusu yok' },
  { key: 'mirmir', owner: 'deniz', branch: 'kadikoy', name: 'Mırmır', species: 'CAT', breed: 'British Shorthair', birthDate: -110, sex: 'MALE', chip: '900215000123402' },
  { key: 'pasa', owner: 'ahmet', branch: 'kadikoy', name: 'Paşa', species: 'DOG', breed: 'Kangal', birthDate: '2019-02-10', sex: 'MALE', chip: '900215000123403', notes: 'Bahçede yaşıyor, yüzmeyi seviyor' },
  { key: 'minnos', owner: 'ahmet', branch: 'kadikoy', name: 'Minnoş', species: 'CAT', breed: 'Tekir (Domestic Shorthair)', birthDate: '2022-04-04', sex: 'FEMALE' },
  { key: 'boncuk', owner: 'elif', branch: 'kadikoy', name: 'Boncuk', species: 'CAT', breed: 'Van Kedisi', birthDate: '2020-08-15', sex: 'FEMALE', chip: '900215000123405', allergy: { substance: 'Penisilin grubu antibiyotikler', reaction: 'Deride kızarıklık ve kaşıntı', severity: 'MODERATE' } },
  { key: 'pamuk', owner: 'elif', branch: 'kadikoy', name: 'Pamuk', species: 'RABBIT', breed: 'Holland Lop', birthDate: '2024-01-20', sex: 'FEMALE' },
  { key: 'zeytin', owner: 'mustafa', branch: 'kadikoy', name: 'Zeytin', species: 'CAT', breed: 'Scottish Fold', birthDate: '2022-11-03', sex: 'MALE', chip: '900215000123407' },
  { key: 'duman', owner: 'gizem', branch: 'kadikoy', name: 'Duman', species: 'DOG', breed: 'Husky', birthDate: '2020-05-05', sex: 'MALE', chip: '900215000123408' },
  { key: 'fistik', owner: 'gizem', branch: 'kadikoy', name: 'Fıstık', species: 'BIRD', breed: 'Muhabbet Kuşu', birthDate: '2023-03-01', sex: 'MALE' },
  { key: 'tarcin', owner: 'kerem', branch: 'kadikoy', name: 'Tarçın', species: 'DOG', breed: 'Beagle', birthDate: -105, sex: 'FEMALE', chip: '900215000123410' },
  { key: 'luna', owner: 'ece', branch: 'besiktas', name: 'Luna', species: 'CAT', breed: 'Ankara Kedisi', birthDate: '2021-12-24', sex: 'FEMALE', chip: '900215000123411' },
  { key: 'rocky', owner: 'oguz', branch: 'besiktas', name: 'Rocky', species: 'DOG', breed: 'Fransız Bulldog', birthDate: '2022-02-14', sex: 'MALE', chip: '900215000123412', allergy: { substance: 'Tavuk proteini', reaction: 'Gıda alerjisine bağlı kaşıntı ve atopik dermatit', severity: 'MILD' } },
  { key: 'bulut', owner: 'oguz', branch: 'besiktas', name: 'Bulut', species: 'RABBIT', breed: 'Lionhead', birthDate: '2023-05-10', sex: 'MALE' },
  { key: 'prenses', owner: 'seda', branch: 'besiktas', name: 'Prenses', species: 'CAT', breed: 'Persian (İran Kedisi)', birthDate: '2015-07-07', sex: 'FEMALE', chip: '900215000123414', notes: 'Yaşlı hasta, böbrek değerleri takipte' },
  { key: 'cakil', owner: 'murat', branch: 'besiktas', name: 'Çakıl', species: 'DOG', breed: 'Melez (Karışık)', birthDate: '2017-03-03', sex: 'MALE' },
  { key: 'sans', owner: 'denizB', branch: 'cankaya', name: 'Şans', species: 'DOG', breed: 'Labrador Retriever', birthDate: -118, sex: 'MALE', chip: '900215000223401' },
  { key: 'mavis', owner: 'fatma', branch: 'cankaya', name: 'Maviş', species: 'CAT', breed: 'Tekir (Domestic Shorthair)', birthDate: '2019-10-10', sex: 'FEMALE' },
  { key: 'max', owner: 'emre', branch: 'cankaya', name: 'Max', species: 'DOG', breed: 'Alman Çoban Köpeği', birthDate: '2020-01-15', sex: 'MALE', chip: '900215000223403' },
  { key: 'limon', owner: 'busra', branch: 'cankaya', name: 'Limon', species: 'BIRD', breed: 'Kanarya', birthDate: '2022-06-06', sex: 'FEMALE' },
  { key: 'badem', owner: 'busra', branch: 'cankaya', name: 'Badem', species: 'CAT', breed: 'Van Kedisi', birthDate: -415, sex: 'MALE', chip: '900215000223405' },
];

// ---------------------------------------------------------------- klinik geçmişi
// Muayene türü akışı: CONSULTATION (genel), VACCINATION (aşı ziyareti: tanı adımı yok), EMERGENCY, SURGERY.
// procedures → "uygulanan işlem" (PROCEDURE tedavi kalemi; acil ve cerrahide zorunlu).
const genel = (o) => ({ type: 'CONSULTATION', ...o });
const asiZiyareti = (complaint, weightKg, temperatureC, plan) => ({
  type: 'VACCINATION', complaint, weightKg, temperatureC,
  exam: 'Genel durum iyi, mukozalar pembe, aşıya engel bulgu yok', plan, procedures: 'Aşı deri altı (s.c.) uygulandı, 15 dk gözlem',
});

/** Aşılar protokol koduyla (türün onaylı şablonu) ve doz numarasıyla verilir; ürün verilirse stoktan FEFO ile düşer. */
const VISITS = [
  // ------------------------------ Kadıköy — Dr. Mehmet Yılmaz
  { pet: 'karamel', branch: 'kadikoy', day: -80, time: '10:00', service: 'genel', pay: 'partial', method: 'CREDIT_CARD',
    exam: genel({ complaint: 'Sol arka bacağını basmıyor, topallıyor', history: 'Parkta koşarken aniden topallamaya başlamış, iki gündür sürüyor', weightKg: 31.2, temperatureC: 38.7,
      exam: 'Sol arka bacak diz ekleminde palpasyonda hafif ağrı, şişlik yok, çekmece testi negatif', diagnosis: 'Sol arka bacakta kas zorlanması', plan: '10 gün kısıtlı egzersiz ve tasmalı yürüyüş, ağrı kesici; düzelmezse röntgen' }),
    rx: [{ product: 'meloksikam', dosage: 'Günde 1 kez 1,2 ml, yemekle birlikte', days: 5 }],
    extra: [{ product: 'meloksikam', qty: 1 }, { product: 'mama-kopek', qty: 1 }] },
  { pet: 'pasa', branch: 'kadikoy', day: -84, time: '10:30', service: 'genel', pay: 'paid', method: 'CREDIT_CARD', label: 'pasa',
    exam: genel({ complaint: 'Kulaklarını sürekli kaşıyor, başını sallıyor', history: 'Bir haftadır devam ediyor, hafta sonu gölde yüzmüş', weightKg: 48.5, temperatureC: 38.6,
      exam: 'Her iki kulak kanalında kızarıklık, kahverengi akıntı ve kötü koku', diagnosis: 'Bilateral otitis externa (maya kaynaklı)',
      plan: 'Kulak temizliği, 10 gün kulak damlası, 2 hafta sonra kontrol', procedures: 'Kulak kanalı temizliği' }),
    rx: [{ product: 'kulak-damlasi', dosage: 'Her kulağa günde 2 kez 5 damla', days: 10 }],
    extra: [{ product: 'kulak-damlasi', qty: 1 }] },
  { pet: 'pasa', branch: 'kadikoy', day: -68, time: '14:30', service: 'kontrol', pay: 'paid', method: 'CASH',
    exam: genel({ type: 'FOLLOW_UP', complaint: 'Otitis kontrolü', exam: 'Kulak kanallarında kızarıklık belirgin şekilde azalmış, akıntı yok', diagnosis: 'Otitis externa — iyileşme',
      plan: 'Tedavi tamamlandı; yüzme sonrası kulakların kurulanması ve haftalık temizlik önerildi' }) },
  { pet: 'duman', branch: 'kadikoy', day: -70, time: '11:00', service: 'genel', pay: 'paid', method: 'CASH',
    exam: genel({ complaint: 'Kuru öksürük, egzersizde artıyor', history: 'Bir hafta önce pansiyondan dönmüş', weightKg: 27.3, temperatureC: 39.1,
      exam: 'Trakeal palpasyonda öksürük refleksi pozitif, akciğer sesleri normal', diagnosis: 'Bulaşıcı trakeobronşit (kennel cough)', plan: '7 gün antibiyotik, dinlenme, boyun tasması yerine göğüs tasması' }),
    rx: [{ product: 'amoksisilin', dosage: 'Günde 2 kez 1 tablet', days: 7 }],
    extra: [{ product: 'amoksisilin', qty: 2 }] },
  { pet: 'karamel', branch: 'kadikoy', day: -45, time: '15:00', service: 'asi', pay: 'paid', method: 'CREDIT_CARD', label: 'karamelKadikoy',
    exam: asiZiyareti('Yıllık kuduz aşısı', 31.0, 38.4, 'Kuduz aşısı yapıldı, 1 yıl sonra rapel'),
    vaccines: [{ code: 'RABIES', dose: 1, product: 'asi-kuduz' }, { code: 'PARASITE', dose: 1 }],
    extra: [{ product: 'ic-parazit', qty: 1 }] },
  { pet: 'tarcin', branch: 'kadikoy', day: -40, time: '11:30', service: 'asi', pay: 'paid', method: 'CASH',
    exam: asiZiyareti('Yavru aşı takvimi — 1. karma aşı ve parazit', 3.4, 38.5, 'Karma aşı 1. doz ve iç parazit; 21 gün sonra 2. doz'),
    vaccines: [{ code: 'CORE', dose: 1, product: 'asi-karma-kopek' }, { code: 'PARASITE', dose: 1 }],
    extra: [{ product: 'ic-parazit', qty: 1 }] },
  { pet: 'pamuk', branch: 'kadikoy', day: -35, time: '16:00', service: 'asi', pay: 'paid', method: 'CREDIT_CARD',
    exam: asiZiyareti('Miksomatozis aşısı', 1.9, 38.9, 'Miksomatozis aşısı yapıldı, 6 ay sonra tekrar'),
    vaccines: [{ code: 'MYXO', dose: 1, product: 'asi-miksomatozis' }],
    extra: [{ product: 'yem-tavsan', qty: 2 }] },
  { pet: 'boncuk', branch: 'kadikoy', day: -30, time: '10:00', service: 'genel', pay: 'paid', method: 'CREDIT_CARD',
    exam: genel({ complaint: 'Ağız kokusu ve yemek yerken zorlanma', history: 'Penisilin alerjisi biliniyor; iştah azalmış', weightKg: 4.2, temperatureC: 38.8,
      exam: 'Belirgin diş taşı birikimi, diş etlerinde kızarıklık ve kanama', diagnosis: 'Periodontal hastalık — evre 2 (gingivitis)',
      plan: 'Genel anestezi altında diş taşı temizliği planlandı; o zamana kadar antibiyotik' }),
    rx: [{ product: 'klindamisin', dosage: 'Günde 2 kez 1 ml', days: 7, instructions: 'Penisilin alerjisi nedeniyle amoksisilin yerine tercih edildi' }],
    extra: [{ product: 'klindamisin', qty: 1 }] },
  { pet: 'zeytin', branch: 'kadikoy', day: -25, time: '09:00', service: 'kisirlastirma', pay: 'paid', method: 'CREDIT_CARD',
    exam: { type: 'SURGERY', complaint: 'Planlı kısırlaştırma operasyonu', history: 'Aşıları tam, kronik hastalığı yok; 12 saat aç bırakıldı', weightKg: 5.3, temperatureC: 38.4,
      exam: 'Operasyona engel bulgu yok, kalp-akciğer sesleri doğal', diagnosis: 'Elektif kastrasyon', plan: '7 gün koruyucu yakalık, 10 gün sonra dikiş kontrolü',
      procedures: 'Genel anestezi altında orşiektomi (kastrasyon)', vetNotes: 'Operasyon ve anesteziden uyanma sorunsuz, komplikasyon yok' },
    rx: [{ product: 'meloksikam', dosage: 'Günde 1 kez 0,3 ml', days: 3 }],
    extra: [{ product: 'yakalik', qty: 1 }, { product: 'meloksikam', qty: 1 }, { product: 'mama-kisir-kedi', qty: 1, discount: 69 }] },
  { pet: 'mirmir', branch: 'kadikoy', day: -24, time: '13:30', service: 'asi', pay: 'paid', method: 'CREDIT_CARD',
    exam: asiZiyareti('Yavru aşı takvimi — 1. karma aşı', 1.8, 38.7, 'Karma aşı 1. doz; 21 gün sonra 2. doz'),
    vaccines: [{ code: 'CORE', dose: 1, product: 'asi-karma-kedi' }, { code: 'PARASITE', dose: 1 }],
    extra: [{ product: 'mama-yavru-kedi', qty: 1 }, { product: 'ic-parazit', qty: 1 }] },
  { pet: 'boncuk', branch: 'kadikoy', day: -22, time: '09:30', service: 'dis-tasi', pay: 'unpaid',
    exam: { type: 'SURGERY', complaint: 'Planlı diş taşı temizliği', history: 'Penisilin alerjisi; operasyon öncesi 12 saat aç bırakıldı', weightKg: 4.1, temperatureC: 38.5,
      exam: 'Anestezi öncesi muayene ve kan değerleri normal', diagnosis: 'Periodontal hastalık — evre 2', plan: '3 gün yumuşak mama, ağız bakım jeli; 1 ay sonra kontrol',
      procedures: 'Ultrasonik diş taşı temizliği, polisaj, 1 adet sallanan azı dişi çekimi', vetNotes: 'Anestezi sorunsuz, uyanma süresi 20 dk' },
    extra: [{ product: 'mama-kisir-kedi', qty: 1 }] },
  { pet: 'tarcin', branch: 'kadikoy', day: -19, time: '11:00', service: 'asi', pay: 'paid', method: 'CASH',
    exam: asiZiyareti('Yavru aşı takvimi — 2. karma aşı', 4.6, 38.6, 'Karma aşı 2. doz; 21 gün sonra 3. doz'),
    vaccines: [{ code: 'CORE', dose: 2, product: 'asi-karma-kopek' }] },
  { pet: 'fistik', branch: 'kadikoy', day: -15, time: '14:00', service: 'genel', pay: 'paid', method: 'CASH',
    exam: genel({ complaint: 'Tüy dökülmesi ve iştahsızlık', weightKg: 0.04, exam: 'Göğüs ve kanat altında tüy kaybı, deri lezyonu ve parazit bulgusu yok',
      diagnosis: 'Mevsimsel tüy değişimi, vitamin eksikliği şüphesi', plan: 'Vitamin-mineral takviyesi, kafes hijyeni ve günışığı' }),
    rx: [{ product: 'kus-vitamin', dosage: 'İçme suyuna günde 3 damla', days: 14 }],
    extra: [{ product: 'kus-vitamin', qty: 1 }] },
  { pet: 'minnos', branch: 'kadikoy', day: -8, time: '16:30', service: 'genel', pay: 'unpaid',
    exam: genel({ complaint: '3 gündür ishal', history: 'Yeni mamaya geçilmemiş, dışarı çıkıyor', weightKg: 3.6, temperatureC: 38.9,
      exam: 'Karın palpasyonunda hafif hassasiyet, dehidrasyon yok; dışkı testinde parazit yumurtası', diagnosis: 'Bağırsak paraziti (dışkı testi pozitif)', plan: 'İç parazit tedavisi, 2 hafta sonra tekrar doz' }),
    rx: [{ product: 'ic-parazit', dosage: 'Tek doz 1 tablet, 14 gün sonra tekrar', days: 1 }],
    extra: [{ product: 'ic-parazit', qty: 2 }] },
  // ------------------------------ Beşiktaş — Dr. Zeynep Demir
  { pet: 'luna', branch: 'besiktas', day: -55, time: '10:00', service: 'genel', pay: 'paid', method: 'CREDIT_CARD',
    exam: genel({ complaint: 'Hapşırma ve göz akıntısı', history: 'Üç gündür, iştahı biraz azalmış', weightKg: 4.0, temperatureC: 39.4,
      exam: 'Bilateral seröz göz ve burun akıntısı, submandibular lenf yumrularında hafif büyüme', diagnosis: 'Üst solunum yolu enfeksiyonu (kedi nezlesi)', plan: 'Antibiyotik ve göz damlası, bol sıvı, 1 hafta sonra kontrol' }),
    rx: [{ product: 'amoksisilin', dosage: 'Günde 2 kez yarım tablet', days: 7 }, { product: 'goz-damlasi', dosage: 'Günde 3 kez her göze 1 damla', days: 7 }],
    extra: [{ product: 'amoksisilin', qty: 1 }, { product: 'goz-damlasi', qty: 1 }] },
  { pet: 'rocky', branch: 'besiktas', day: -40, time: '13:30', service: 'genel', pay: 'paid', method: 'CREDIT_CARD',
    exam: genel({ complaint: 'Patilerini sürekli yalıyor, karında kızarıklık', history: 'Tavuklu mama ile besleniyor; tavuk alerjisi kayıtlı', weightKg: 12.4, temperatureC: 38.7,
      exam: 'Karın ve parmak aralarında eritem, sekonder enfeksiyon bulgusu yok', diagnosis: 'Gıda alerjisine bağlı atopik dermatit', plan: '8 hafta eliminasyon diyeti (hidrolize protein), tavuk içeren ödüllerden kaçınılmalı' }),
    extra: [{ product: 'mama-diyet', qty: 2 }] },
  { pet: 'bulut', branch: 'besiktas', day: -28, time: '15:00', service: 'genel', pay: 'paid', method: 'CASH',
    exam: genel({ complaint: 'Yemek yiyemiyor, ağzından salya akıyor', weightKg: 2.3, temperatureC: 39.0, exam: 'Alt kesici dişlerde aşırı uzama, dil ve yanakta yaralanma yok',
      diagnosis: 'Kesici diş malokluzyonu', plan: '4–6 haftada bir diş kontrolü, bol kuru ot (saman)', procedures: 'Kesici diş törpüleme' }),
    extra: [{ product: 'yem-tavsan', qty: 1 }] },
  { pet: 'prenses', branch: 'besiktas', day: -18, time: '11:00', service: 'genel', pay: 'partial', method: 'CREDIT_CARD',
    exam: genel({ complaint: 'Kilo kaybı, çok su içiyor', history: 'Son 2 ayda yaklaşık 600 g kilo kaybı, idrar miktarı artmış', weightKg: 3.1, temperatureC: 38.3,
      exam: '%5 dehidrasyon, böbrekler palpasyonda küçük ve düzensiz', diagnosis: 'Kronik böbrek hastalığı şüphesi (evre 2)',
      plan: 'Kan biyokimyası ve idrar tahlili, böbrek diyetine geçiş, 2 hafta sonra kontrol', procedures: 'Batın ultrasonu' }),
    extra: [{ service: 'ultrason' }] },
  // Kadıköy'de kayıtlı hasta Beşiktaş şubesinde acil muayene (randevusuz): şubeler arası geçmiş senaryosu.
  { pet: 'karamel', branch: 'besiktas', day: -12, time: '17:00', service: 'acil', appointment: false, pay: 'paid', method: 'CREDIT_CARD', label: 'karamelBesiktas',
    exam: { type: 'EMERGENCY', complaint: 'Gece boyunca 5 kez kusma, iştahsızlık', history: 'Yürüyüşte yerden yiyecek yemiş olabilir; Kadıköy şubesinde kayıtlı hasta', weightKg: 30.6, temperatureC: 39.6,
      exam: 'Karın palpasyonunda hassasiyet, %5 dehidrasyon, mukozalar pembe', diagnosis: 'Akut gastroenterit (diyet hatası)',
      plan: '24 saat yağsız diyet, ardından hassas mide maması; kusma devam ederse tekrar başvuru', procedures: 'Subkutan sıvı tedavisi (250 ml), antiemetik enjeksiyon' },
    extra: [{ product: 'mama-diyet', qty: 1 }] },
  { pet: 'cakil', branch: 'besiktas', day: -10, time: '10:00', service: 'kucuk-cerrahi', pay: 'unpaid',
    exam: { type: 'SURGERY', complaint: 'Göğüs yan duvarında yumuşak kitle', history: 'Kitle son 3 ayda büyümüş, ağrı yok', weightKg: 14.8, temperatureC: 38.5,
      exam: 'Sağ göğüs yan duvarında 3 cm, hareketli, yumuşak kıvamlı kitle', diagnosis: 'Lipom (ince iğne aspirasyonu ile)', plan: 'Yara bakımı, 10 gün sonra dikiş alımı',
      procedures: 'Genel anestezi altında kitle eksizyonu', vetNotes: 'Kitle histopatolojiye gönderildi' },
    rx: [{ product: 'meloksikam', dosage: 'Günde 1 kez 0,8 ml', days: 3 }],
    extra: [{ product: 'yakalik', qty: 1 }, { product: 'meloksikam', qty: 1 }] },
  // ------------------------------ Çankaya (Klinik B) — Dr. Elif Arslan
  { pet: 'max', branch: 'cankaya', day: -50, time: '10:30', service: 'genel', pay: 'paid', method: 'CREDIT_CARD',
    exam: genel({ complaint: 'Merdiven çıkarken zorlanma, arka bacaklarda güçsüzlük', history: '6 yaşında, son aylarda kilo almış', weightKg: 36.0, temperatureC: 38.5,
      exam: 'Kalça ekleminde ağrı ve hareket kısıtlılığı, Ortolani testi pozitif', diagnosis: 'Bilateral kalça displazisi', plan: 'Ağrı kesici, kilo kontrolü, eklem destekleyici; fizik tedavi önerildi' }),
    rx: [{ product: 'meloksikam', dosage: 'Günde 1 kez 1,5 ml, yemekle', days: 14 }],
    extra: [{ product: 'meloksikam', qty: 2 }, { product: 'mama-kopek', qty: 1 }] },
  { pet: 'sans', branch: 'cankaya', day: -43, time: '14:00', service: 'asi', pay: 'paid', method: 'CREDIT_CARD',
    exam: asiZiyareti('Yavru aşı takvimi — 1. karma aşı ve parazit', 4.1, 38.6, 'Karma aşı 1. doz ve iç parazit; 21 gün sonra 2. doz'),
    vaccines: [{ code: 'CORE', dose: 1, product: 'asi-karma-kopek' }, { code: 'PARASITE', dose: 1 }],
    extra: [{ product: 'ic-parazit', qty: 1 }] },
  { pet: 'mavis', branch: 'cankaya', day: -33, time: '11:00', service: 'genel', pay: 'partial', method: 'CASH',
    exam: genel({ complaint: 'Sık sık tuvalete gidiyor, idrarda kan', weightKg: 4.5, temperatureC: 38.6, exam: 'Mesane palpasyonda hassas ve küçük, idrar tahlilinde eritrosit',
      diagnosis: 'Feline idiyopatik sistit', plan: 'Su tüketimini artırma, ıslak mama, stres azaltma, ağrı kesici' }),
    rx: [{ product: 'meloksikam', dosage: 'Günde 1 kez 0,2 ml', days: 5 }],
    extra: [{ product: 'mama-kisir-kedi', qty: 2 }] },
  { pet: 'sans', branch: 'cankaya', day: -22, time: '15:30', service: 'asi', pay: 'unpaid',
    exam: asiZiyareti('Yavru aşı takvimi — 2. karma aşı ve kuduz', 6.3, 38.5, 'Karma aşı 2. doz ve kuduz; 21 gün sonra karma 3. doz'),
    vaccines: [{ code: 'CORE', dose: 2, product: 'asi-karma-kopek' }, { code: 'RABIES', dose: 1, product: 'asi-kuduz' }] },
  { pet: 'badem', branch: 'cankaya', day: -14, time: '09:30', service: 'kisirlastirma', pay: 'paid', method: 'CREDIT_CARD',
    exam: { type: 'SURGERY', complaint: 'Planlı kısırlaştırma operasyonu', history: '14 aylık, aşıları tam; 12 saat aç bırakıldı', weightKg: 4.8, temperatureC: 38.6,
      exam: 'Operasyona engel bulgu yok', diagnosis: 'Elektif kastrasyon', plan: '7 gün koruyucu yakalık, 10 gün sonra kontrol',
      procedures: 'Genel anestezi altında orşiektomi', vetNotes: 'Komplikasyon gelişmedi' },
    extra: [{ product: 'yakalik', qty: 1 }] },
  { pet: 'limon', branch: 'cankaya', day: -7, time: '16:00', service: 'genel', pay: 'paid', method: 'CASH',
    exam: genel({ complaint: 'Gaga ve tırnakları uzamış', weightKg: 0.09, exam: 'Üst gagada aşırı uzama, tırnaklar kıvrılmış; genel durum iyi',
      diagnosis: 'Gaga ve tırnak aşırı uzaması', plan: 'Kafese mineral taşı ve doğal tüneklik konulması', procedures: 'Gaga ve tırnak törpüleme' }) },
];

/** Fabrika taslağında olup kliniklerin kullanmadığı (onaylamayıp sildiği) aşı serileri. */
const UNUSED_PROTOCOLS = ['DOG-CORONA', 'DOG-KENNEL'];

/** Eski aşı ziyaretleri (randevusuz aşı muayenesi, satış yok): yıllık rapeller ve parazit uygulamaları → hatırlatmalar. */
const OLD_VACCINATIONS = [
  // Karamel'in yavruluk karma serisi (3 doz): takvim seriyi tamamlanmış sayar, sonraki tarih yıllık rapelden gelir.
  { pet: 'karamel', branch: 'kadikoy', date: '2021-05-31', code: 'CORE', dose: 1, weightKg: 6.5, temperatureC: 38.6 },
  { pet: 'karamel', branch: 'kadikoy', date: '2021-06-21', code: 'CORE', dose: 2, weightKg: 9.8, temperatureC: 38.5 },
  { pet: 'karamel', branch: 'kadikoy', date: '2021-07-12', code: 'CORE', dose: 3, weightKg: 13.2, temperatureC: 38.4 },
  { pet: 'karamel', branch: 'kadikoy', day: -363, code: 'CORE', dose: 3, weightKg: 30.8, temperatureC: 38.5 }, // rapel 2 gün içinde
  { pet: 'pasa', branch: 'kadikoy', day: -200, code: 'RABIES', dose: 1, weightKg: 47.9, temperatureC: 38.4 },
  { pet: 'pasa', branch: 'kadikoy', day: -95, code: 'PARASITE', dose: 1, weightKg: 48.2, temperatureC: 38.6 }, // gecikmiş
  { pet: 'pamuk', branch: 'kadikoy', day: -364, code: 'RHD', dose: 1, weightKg: 1.7, temperatureC: 38.8 }, // yarın
  { pet: 'luna', branch: 'besiktas', day: -370, code: 'CORE', dose: 3, weightKg: 3.9, temperatureC: 38.6 }, // gecikmiş
  { pet: 'rocky', branch: 'besiktas', day: -100, code: 'RABIES', dose: 1, weightKg: 12.1, temperatureC: 38.5 },
  { pet: 'max', branch: 'cankaya', day: -363, code: 'RABIES', dose: 1, weightKg: 35.2, temperatureC: 38.4 }, // 2 gün içinde
  { pet: 'mavis', branch: 'cankaya', day: -200, code: 'CORE', dose: 3, weightKg: 4.4, temperatureC: 38.6 },
];

/** Muayenesiz perakende satışlar (mama/ilaç → komisyon). */
const RETAIL = [
  { branch: 'kadikoy', owner: 'elif', day: -26, time: '12:10', lines: [{ product: 'yem-tavsan', qty: 2 }, { product: 'mama-kisir-kedi', qty: 1 }], pay: 'paid', method: 'CASH' },
  { branch: 'kadikoy', owner: 'ahmet', day: -16, time: '17:20', lines: [{ product: 'mama-kopek', qty: 2 }, { product: 'dis-parazit', qty: 1 }, { product: 'kulak-damlasi', qty: 1 }], pay: 'paid', method: 'CREDIT_CARD' },
  { branch: 'kadikoy', owner: 'gizem', day: -9, time: '13:15', lines: [{ product: 'mama-kopek', qty: 1 }, { product: 'kulak-damlasi', qty: 1 }], pay: 'partial', method: 'CASH' },
  { branch: 'kadikoy', owner: 'mustafa', day: -3, time: '18:05', lines: [{ product: 'mama-kisir-kedi', qty: 2 }], pay: 'unpaid' },
  { branch: 'kadikoy', owner: 'deniz', day: -1, time: '12:40', lines: [{ product: 'mama-kopek', qty: 1 }, { product: 'dis-parazit', qty: 2 }], pay: 'paid', method: 'CREDIT_CARD' },
  { branch: 'besiktas', owner: 'ece', day: -13, time: '12:30', lines: [{ product: 'mama-kisir-kedi', qty: 2 }], pay: 'paid', method: 'CREDIT_CARD' },
  { branch: 'besiktas', owner: 'oguz', day: -5, time: '16:45', lines: [{ product: 'mama-diyet', qty: 2 }, { product: 'yem-tavsan', qty: 1 }], pay: 'partial', method: 'BANK_TRANSFER' },
  { branch: 'cankaya', owner: 'emre', day: -20, time: '13:00', lines: [{ product: 'mama-kopek', qty: 2 }], pay: 'paid', method: 'CREDIT_CARD' },
  { branch: 'cankaya', owner: 'fatma', day: -6, time: '17:30', lines: [{ product: 'mama-kisir-kedi', qty: 1 }, { product: 'ic-parazit', qty: 2 }], pay: 'paid', method: 'CASH' },
  { branch: 'cankaya', owner: 'denizB', day: -2, time: '11:45', lines: [{ product: 'mama-kopek', qty: 1 }], pay: 'unpaid' },
];

/** Gelmedi / iptal edilen geçmiş randevular. */
const MISSED = [
  { pet: 'duman', branch: 'kadikoy', day: -6, time: '10:30', service: 'kontrol', outcome: 'no-show' },
  { pet: 'prenses', branch: 'besiktas', day: -4, time: '11:00', service: 'kontrol', outcome: 'no-show' },
  { pet: 'rocky', branch: 'besiktas', day: -20, time: '14:00', service: 'kontrol', outcome: 'cancel', reason: 'Hayvan sahibi iş seyahati nedeniyle iptal etti' },
  { pet: 'max', branch: 'cankaya', day: -9, time: '15:00', service: 'kontrol', outcome: 'cancel', reason: 'Hayvan sahibi telefonla iptal etti' },
];

/** Önümüzdeki günlerin sabit randevuları (aşı takibi, kontroller, bir iptal). */
const SPECIALS = [
  { pet: 'pamuk', branch: 'kadikoy', day: 1, time: '12:00', service: 'asi', note: 'RHD rapel aşısı' },
  { pet: 'zeytin', branch: 'kadikoy', day: 1, time: '15:00', service: 'kontrol', cancel: 'Hayvan sahibi telefonla iptal etti, yeni tarih için arayacak' },
  { pet: 'karamel', branch: 'kadikoy', day: 2, time: '09:00', service: 'asi', note: 'Karma aşı yıllık rapel' },
  { pet: 'tarcin', branch: 'kadikoy', day: 2, time: '13:00', service: 'asi', note: 'Yavru karma aşı 3. doz' },
  { pet: 'duman', branch: 'kadikoy', day: 3, time: '09:00', service: 'kontrol', note: 'Gelmediği kontrolün yeni tarihi' },
  { pet: 'prenses', branch: 'besiktas', day: 1, time: '11:00', service: 'kontrol', note: 'Böbrek değerleri kontrolü' },
  { pet: 'luna', branch: 'besiktas', day: 2, time: '16:00', service: 'asi', note: 'Gecikmiş karma rapel aşısı' },
  { pet: 'max', branch: 'cankaya', day: 2, time: '10:00', service: 'asi', note: 'Kuduz rapel aşısı' },
];

/** Bugün ve önümüzdeki 6 gün: hekim başına randevu saatleri. */
const DAY_PATTERN = {
  kadikoy: { weekday: ['09:30', '11:00', '14:00', '16:30'], saturday: ['10:30', '12:00'] },
  besiktas: { weekday: ['10:00', '13:30', '15:00'], saturday: ['11:00'] },
  cankaya: { weekday: ['09:30', '11:30', '15:30'], saturday: ['10:00'] },
};
const QUICK_EXAMS = {
  genel: genel({ complaint: 'Rutin genel sağlık kontrolü', exam: 'Deri-tüy, göz, kulak ve ağız muayenesi normal; kalp-akciğer sesleri doğal',
    diagnosis: 'Klinik olarak sağlıklı', plan: 'Aşı takvimine devam, 3 ayda bir parazit uygulaması' }),
  kontrol: genel({ type: 'FOLLOW_UP', complaint: 'Tedavi sonrası kontrol', exam: 'Genel durum iyi, vital bulgular normal',
    diagnosis: 'Tedavi sonrası iyileşme', plan: 'Ek tedavi gerekmiyor, rutin kontrol önerildi' }),
};

// ====================================================================== altyapı: süreçler, veritabanı, HTTP
function fail(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

function portInUse(port) {
  const tryHost = (host) => new Promise((resolve) => {
    const s = net.connect({ port, host });
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
  });
  return tryHost('127.0.0.1').then((v4) => v4 || tryHost('::1'));
}

/** Yönetici kullanıcıyla (`vet`) tek seferlik psql. */
function psqlScript(database, sql) {
  const r = spawnSync('docker', ['compose', 'exec', '-T', 'db', 'psql', '-U', 'vet', '-d', database, '-X', '-q', '-v', 'ON_ERROR_STOP=1'], {
    cwd: ROOT, input: sql, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`psql (${database}) başarısız: ${(r.stderr || r.stdout || r.error?.message || '').trim()}`);
  return r.stdout;
}

/**
 * Açık tutulan psql oturumu: yalnız zaman penceresi sınırlarını veritabanı saatinden (clock_timestamp) okumak için.
 * Böylece pencereler, uygulama ve veritabanı saatleri arasında kayma olsa bile kesin ayrılır.
 */
class DbClock {
  constructor() {
    this.proc = spawn('docker', ['compose', 'exec', '-T', 'db', 'psql', '-U', 'vet', '-d', DB, '-X', '-q', '-t', '-A'], {
      cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.buf = '';
    this.waiters = [];
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (line) this.waiters.shift()?.(line);
      }
    });
    this.proc.stderr.on('data', (d) => process.stderr.write(`[psql] ${d}`));
  }
  /**
   * Bazı zaman damgalarını uygulama (JVM, ana makine saati) yazar, bazılarını veritabanı (Docker saati). İki saat
   * arasındaki kayma ölçülür; pencere sınırlarının iki yanında bu kadar (+ pay) beklenerek her değerin kendi
   * penceresine düşmesi sağlanır.
   */
  async calibrate() {
    let best = null;
    for (let i = 0; i < 7; i++) {
      const before = Date.now();
      const db = dbMillis(await this.now());
      const after = Date.now();
      if (!best || after - before < best.rtt) best = { rtt: after - before, skew: db - (before + after) / 2 };
    }
    this.margin = Math.ceil(Math.abs(best.skew) + best.rtt + 15);
    if (this.margin > 1000) console.warn(`  ! Ana makine ile Docker saati arasında ${Math.round(best.skew)} ms fark var; seed yavaşlar (Docker'ı yeniden başlatmak düzeltir).`);
    return best;
  }
  /** Veritabanı saati, timestamptz metni (ör. "2026-11-16 18:20:31.123456+00"). */
  now() {
    return new Promise((resolve) => {
      this.waiters.push(resolve);
      this.proc.stdin.write('SELECT clock_timestamp()::text;\n');
    });
  }
  close() {
    this.proc.stdin.end();
  }
}

let apiProcess = null;
async function startApi() {
  mkdirSync(dirname(LOG_FILE), { recursive: true });
  const fd = openSync(LOG_FILE, 'w');
  apiProcess = spawn(process.execPath, [join(ROOT, 'scripts', 'gradle.mjs'), 'bootRun'], {
    cwd: ROOT, stdio: ['ignore', fd, fd], env: { ...process.env, SERVER_PORT: String(PORT) },
  });
  closeSync(fd);
  let exited = false;
  apiProcess.once('exit', () => { exited = true; });
  const deadline = Date.now() + 8 * 60_000;
  while (Date.now() < deadline) {
    if (exited) break;
    try {
      const r = await fetch(`${API}/actuator/health`);
      if (r.ok && (await r.json()).status === 'UP') return;
    } catch {
      /* henüz açılmadı */
    }
    await sleep(1500);
  }
  const tail = existsSync(LOG_FILE) ? readFileSync(LOG_FILE, 'utf8').split(/\r?\n/).slice(-40).join('\n') : '';
  throw new Error(`API başlatılamadı (günlük: ${LOG_FILE})\n${tail}`);
}

/** Yalnız seed'in başlattığı API'yi durdurur: 3000 portunu dinleyen Java süreci + kendi alt süreç ağacı. */
function stopApi() {
  if (!apiProcess) return;
  const pids = new Set();
  if (process.platform === 'win32') {
    const out = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' }).stdout ?? '';
    for (const line of out.split(/\r?\n/)) {
      const m = line.trim().split(/\s+/);
      if (m.length >= 5 && /:3000$/.test(m[1]) && m[3] === 'LISTENING') pids.add(m[4]);
    }
    for (const pid of pids) spawnSync('taskkill', ['/PID', pid, '/T', '/F'], { stdio: 'ignore' });
    if (apiProcess.exitCode === null) spawnSync('taskkill', ['/PID', String(apiProcess.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    const out = spawnSync('lsof', ['-t', `-iTCP:${PORT}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).stdout ?? '';
    for (const pid of out.split(/\s+/).filter(Boolean)) {
      try { process.kill(Number(pid), 'SIGTERM'); } catch { /* zaten kapandı */ }
    }
    if (apiProcess.exitCode === null) apiProcess.kill('SIGTERM');
  }
  apiProcess = null;
}

async function request(method, path, { token, clinic, body } = {}) {
  const headers = { accept: 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (clinic) headers['x-clinic-id'] = clinic;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* metin yanıt */
  }
  // Bazı uçlar { success, data, timestamp } zarfıyla döner.
  if (res.ok && data && typeof data === 'object' && 'success' in data && 'data' in data) data = data.data;
  return { status: res.status, data };
}
const describe = (r) => `HTTP ${r.status}${r.data?.message ? `: ${r.data.message}` : r.data?.error?.message ? `: ${r.data.error.message}` : ''}`;

/** Oturum açan kullanıcı: token süresi dolarsa (401) yeniden giriş yapıp isteği tekrarlar. */
class Actor {
  constructor(label, email, kind = 'staff') {
    Object.assign(this, { label, email, kind, token: null, clinic: null, session: null });
  }
  async login() {
    if (this.kind === 'owner') {
      const r = await request('POST', '/api/portal/auth/login', { body: { email: this.email, password: PASSWORD } });
      if (r.status !== 200) throw new Error(`${this.label} giriş yapamadı: ${describe(r)}`);
      this.token = r.data.accessToken;
      this.session = r.data;
      return this;
    }
    const r = await request('POST', '/api/auth/sign-in', { body: { email: this.email, password: PASSWORD } });
    if (r.status !== 200) throw new Error(`${this.label} giriş yapamadı: ${describe(r)} ${JSON.stringify(r.data)}`);
    if (this.kind === 'platform') {
      this.token = r.data.platform.accessToken;
    } else {
      this.useSession(r.data.tenant);
    }
    this.signIn = r.data;
    return this;
  }
  useSession(s) {
    this.token = s.accessToken;
    this.session = s;
    this.userId = s.userId;
    this.organizationId = s.organizationId;
    this.clinicIds = s.clinicIds ?? [];
    if (!this.clinic || !this.clinicIds.includes(this.clinic)) this.clinic = this.clinicIds[0] ?? null;
    return this;
  }
  async call(method, path, body, opts = {}) {
    if (!this.token) await this.login();
    const clinic = this.kind === 'staff' ? opts.clinic ?? this.clinic : undefined;
    let r = await request(method, path, { token: this.token, clinic, body });
    if (r.status === 401) {
      await this.login();
      r = await request(method, path, { token: this.token, clinic, body });
    }
    return r;
  }
  async ok(method, path, body, opts) {
    const r = await this.call(method, path, body, opts);
    if (r.status < 200 || r.status >= 300) {
      throw new Error(`${this.label}: ${method} ${path} → ${r.status} ${JSON.stringify(r.data)}${body ? `\n  gövde: ${JSON.stringify(body)}` : ''}`);
    }
    return r.data;
  }
  get(path, opts) { return this.ok('GET', path, undefined, opts); }
  post(path, body, opts) { return this.ok('POST', path, body, opts); }
  put(path, body, opts) { return this.ok('PUT', path, body, opts); }
  patch(path, body, opts) { return this.ok('PATCH', path, body, opts); }
}

// ====================================================================== kontroller
const checks = [];
function check(label, cond, detail) {
  checks.push({ ok: !!cond, label, detail });
  console.log(`  ${cond ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`);
}
async function expectStatus(label, expected, promise) {
  const r = await promise;
  check(label, r.status === expected, `${describe(r)}${r.status !== expected ? ` (beklenen ${expected})` : ''}`);
  return r;
}

// ====================================================================== durum
const actors = {};
const clinics = {}; // A/B → { organizationId, branches: {key: id}, services: {key: {...}}, products: {key: id}, protocols: {SPECIES-CODE: protocol} }
const owners = {};
const pets = {};
const refs = {};
const stats = { exams: 0, vaccinations: 0, appointments: 0, invoices: 0, drafts: 0, prescriptions: 0 };
const expectedCommission = { A: 0, B: 0 };
const COMMISSION_RATES = { FOOD: 5, MEDICATION: 3 };
let clock;
const windows = []; // { t0, t1, target: Date }
let openWindow = null;
const encounterEnds = []; // [encounterId, Date]

/** Zaman penceresi: bundan sonra oluşan satırlar seed sonunda `target` zamanına kaydırılır. */
async function phase(target) {
  await sleep(clock.margin);
  const now = await clock.now();
  if (openWindow) windows.push({ ...openWindow, t1: now });
  openWindow = { t0: now, target };
  await sleep(clock.margin);
}
async function endPhase() {
  if (!openWindow) return;
  await sleep(clock.margin);
  windows.push({ ...openWindow, t1: await clock.now() });
  openWindow = null;
}

/** Hekim takvimi: seed'in ürettiği randevular çakışmasın. */
const calendar = new Map();
const isFree = (vetId, start, minutes) => !(calendar.get(vetId) ?? []).some((b) => b.s < start.getTime() + minutes * 60_000 && b.e > start.getTime());
function reserve(vetId, start, minutes) {
  const list = calendar.get(vetId) ?? [];
  list.push({ s: start.getTime(), e: start.getTime() + minutes * 60_000 });
  calendar.set(vetId, list);
}
function findSlot(vetId, date, hhmm, minutes) {
  const hours = openHours(date);
  if (!hours) return null;
  const [open, close] = hours;
  let m = Math.min(Math.max(open, toMin(hhmm)), close - minutes);
  for (let i = 0; i < 80; i++) {
    if (m + minutes > close) m = open;
    const start = at(date, toHhmm(m));
    if (isFree(vetId, start, minutes)) {
      reserve(vetId, start, minutes);
      return start;
    }
    m += 15;
  }
  return null;
}

const clinicOf = (branch) => clinics[BRANCH_CLINIC[branch]];
const branchId = (branch) => clinicOf(branch).branches[branch];
const vetOf = (branch) => actors[BRANCH_VET[branch]];
const receptionOf = (branch) => actors[BRANCH_RECEPTION[branch]];

// ====================================================================== adımlar
async function resetDatabase() {
  console.log(`• Veritabanı sıfırlanıyor: ${DB}`);
  psqlScript('postgres', `DROP DATABASE IF EXISTS ${DB} WITH (FORCE);`);
  psqlScript('postgres', readFileSync(join(ROOT, 'apps', 'api', 'db', 'dev-setup.sql'), 'utf8'));
}

/** Mailpit'teki en yeni davet e-postasından davet kodunu okur. */
async function inviteToken(email, notBefore) {
  for (let i = 0; i < 20; i++) {
    const q = encodeURIComponent(`to:"${email}"`);
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${q}&limit=5`)).json();
    const msg = (list.messages ?? []).find((m) => Date.parse(m.Created) >= notBefore - 5000 && /davet/i.test(m.Subject ?? ''));
    if (msg) {
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json();
      const m = /accept-invite\?token=([^\s"<>]+)/.exec(full.Text ?? full.HTML ?? '');
      if (m) return decodeURIComponent(m[1]);
    }
    await sleep(500);
  }
  throw new Error(`${email} için davet e-postası Mailpit'te bulunamadı (${MAILPIT})`);
}
const dbMillis = (text) => Date.parse(text.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));

async function setupPlatform() {
  // Platform yöneticisi için uç nokta yok (bilinçli: ilk yönetici kurulumda eklenir). Parola pgcrypto bcrypt ile.
  psqlScript(DB, `INSERT INTO vet.platform_admins (email, password_hash, display_name, is_active)
    VALUES ('${PLATFORM_EMAIL}', vet.crypt('${PASSWORD}', vet.gen_salt('bf', 10)), 'Platform Yöneticisi', true);`);
  actors.platform = await new Actor('Platform yöneticisi', PLATFORM_EMAIL, 'platform').login();
  const validFrom = iso(at(localDate(-120), '00:00'));
  await actors.platform.post('/api/platform/commission-rules', { productType: 'FOOD', ratePercent: 5, validFrom, name: 'Mama komisyonu', active: true });
  await actors.platform.post('/api/platform/commission-rules', { productType: 'MEDICATION', ratePercent: 3, validFrom, name: 'İlaç komisyonu', active: true });
  const plans = await actors.platform.get('/api/platform/plans');
  console.log(`• Platform: yönetici hesabı, ${plans.length} paket satırı, komisyon kuralları (mama %5, ilaç %3)`);
}

async function setupClinics() {
  for (const key of ['A', 'B']) {
    const c = CLINICS[key];
    const [firstKey] = Object.keys(c.branches);
    const admin = STAFF.find((s) => s.key === c.adminKey);
    // Self-servis klinik kaydı (FG-A1): organizasyon + klinik grubu + ilk şube + yönetici + deneme aboneliği.
    const session = await request('POST', '/api/auth/signup', {
      body: {
        clinicName: c.name, phone: c.phone, email: c.email, address: c.address, taxNumber: c.taxNumber,
        branchName: c.branches[firstKey].name, adminFullName: admin.fullName, adminEmail: admin.email, password: PASSWORD, planCode: c.planCode,
      },
    });
    if (session.status !== 201) throw new Error(`Klinik kaydı başarısız (${c.name}): ${describe(session)}`);
    const actor = new Actor(admin.fullName, admin.email).useSession(session.data);
    actors[admin.key] = actor;
    clinics[key] = { key, name: c.name, organizationId: session.data.organizationId, branches: { [firstKey]: actor.clinic }, services: {}, products: {}, protocols: {} };
    await actor.put(`/api/v1/clinics/${actor.clinic}`, { ...c.branches[firstKey], email: c.email });
    if (key === 'A') {
      // Profesyonel paket: deneme süresindeki kliniğin ilk (simüle) ödemesi aboneliği aktifleştirir.
      await actor.post('/api/v1/subscription/pay');
      for (const [bk, b] of Object.entries(c.branches)) {
        if (bk === firstKey) continue;
        const created = await actor.post('/api/v1/clinics', b);
        clinics[key].branches[bk] = created.id;
      }
      await actor.login(); // yeni şube oturumdaki şube listesine girsin
    }
  }
  const sub = await actors.adminA.get('/api/v1/subscription');
  console.log(`• Pati Dostu (${sub.subscription.planName}, ${sub.subscription.status}, 2 şube) ve Can Dostlar (Başlangıç, deneme) kaydoldu`);
}

async function setupStaff() {
  for (const key of ['A', 'B']) {
    const admin = actors[CLINICS[key].adminKey];
    const roles = await admin.get('/api/v1/roles');
    clinics[key].roles = Object.fromEntries((Array.isArray(roles) ? roles : roles.content).map((r) => [r.code, r.id]));
  }
  let invited = 0;
  for (const d of STAFF) {
    const c = clinics[d.clinic];
    if (d.role === 'clinic_admin') {
      actors[d.key].clinic = c.branches[d.branches[0]];
      continue;
    }
    const admin = actors[CLINICS[d.clinic].adminKey];
    const since = dbMillis(await clock.now());
    // FG-A2: yönetici davet eder → davet kodu yalnız e-postayla gider → personel kabul edip hesabını açar.
    await admin.post('/api/v1/staff-invitations', { email: d.email, roleId: c.roles[d.role], clinicIds: d.branches.map((b) => c.branches[b]) }, { clinic: c.branches[d.branches[0]] });
    const token = await inviteToken(d.email, since);
    const accepted = await request('POST', '/api/auth/accept-invite', { body: { token, fullName: d.fullName, password: PASSWORD } });
    if (accepted.status !== 201) throw new Error(`Davet kabulü başarısız (${d.email}): ${describe(accepted)}`);
    actors[d.key] = new Actor(d.fullName, d.email).useSession(accepted.data);
    actors[d.key].clinic = c.branches[d.branches[0]];
    invited++;
    if (d.role === 'veterinarian') {
      const vet = await admin.post(`/api/v1/users/${accepted.data.userId}/veterinarian`, {
        licenseNo: d.license, licenseAuthority: 'Türk Veteriner Hekimleri Birliği', specialty: 'Küçük hayvan hekimliği', graduationYear: 2014,
      });
      actors[d.key].veterinarianId = vet.id;
      const branch = d.branches[0];
      await admin.put('/api/v1/working-hours', { veterinarianId: vet.id, hours: WORK_HOURS }, { clinic: c.branches[branch] });
    }
  }
  console.log(`• Personel davet akışıyla açıldı (${invited} davet, kodlar Mailpit'ten), hekim profilleri ve çalışma saatleri tanımlandı`);
}

async function setupCatalog() {
  for (const key of ['A', 'B']) {
    const c = clinics[key];
    const admin = actors[CLINICS[key].adminKey];
    for (const sv of SERVICES[key]) {
      const row = await admin.post('/api/v1/services', { code: sv.key.toUpperCase(), name: sv.name, category: sv.type === 'SURGERY' ? 'Cerrahi' : 'Muayene', durationMinutes: sv.minutes, price: sv.price, taxRate: 20, active: true });
      c.services[sv.key] = { ...sv, id: row.id };
    }
    for (const p of PRODUCTS) {
      if (key === 'B' && !PRODUCTS_B.has(p.key)) continue;
      const row = await admin.post('/api/v1/products', {
        barcode: p.barcode, name: p.name, productType: p.productType, baseUnit: p.unit ?? p.baseUnit, stockItem: true, tracksLot: p.lots,
        minimumStock: p.min, purchasePrice: p.purchase, salePrice: p.sale, taxRate: p.tax,
      });
      c.products[p.key] = row.id;
    }
  }
  console.log('• Hizmet kataloğu ve ürün kartları oluşturuldu');
}

/** Açılış stoğu, hasta kayıtları ve aşı şablonu onayları ~100 gün öncesine tarihlenir. */
async function setupOpening() {
  await phase(at(localDate(-100), '09:30'));
  const receivers = { kadikoy: 'recK', besiktas: 'mgrB', cankaya: 'recC' };
  for (const [branch, list] of Object.entries(RECEIPTS)) {
    const c = clinicOf(branch);
    for (const [productKey, quantity, lotNumber, expiryDays] of list) {
      await actors[receivers[branch]].post('/api/v1/inventory/receipts', {
        productId: c.products[productKey], quantity, unitCost: productDef(productKey).purchase,
        ...(lotNumber ? { lotNumber, expiresAt: localDate(expiryDays) } : {}), notes: 'Açılış stoğu — tedarikçi irsaliyesi',
      }, { clinic: branchId(branch) });
    }
  }
  const species = await actors.adminA.get('/api/v1/species');
  const speciesId = Object.fromEntries(species.map((s) => [s.code, s.id]));
  const breeds = {};
  for (const code of ['DOG', 'CAT', 'RABBIT', 'BIRD']) {
    breeds[code] = Object.fromEntries((await actors.adminA.get(`/api/v1/species/${speciesId[code]}/breeds`)).map((b) => [b.name, b.id]));
  }

  await phase(at(localDate(-95), '10:00'));
  for (const o of OWNERS) {
    const parts = o.fullName.split(' ');
    const addr = o.address ? /^(.*), ([^,/]+)\/([^,]+)$/.exec(o.address) : null;
    const row = await receptionOf(o.branch).post('/api/v1/clients', {
      clientType: 'PERSON', firstName: parts.slice(0, -1).join(' '), lastName: parts.at(-1), preferredChannel: o.email ? 'EMAIL' : 'SMS', marketingConsent: false,
      contact: { phone: o.phone, ...(o.email ? { email: o.email } : {}) },
      ...(addr ? { address: { addressLine: addr[1], district: addr[2], city: addr[3], countryCode: 'TR' } } : {}),
    }, { clinic: branchId(o.branch) });
    owners[o.key] = { id: row.id, branch: o.branch, def: o };
  }
  for (const p of PETS) {
    const rec = receptionOf(p.branch);
    const opts = { clinic: branchId(p.branch) };
    const row = await rec.post(`/api/v1/clients/${owners[p.owner].id}/animals`, {
      name: p.name, speciesId: speciesId[p.species], breedId: breeds[p.species][p.breed] ?? null, sex: p.sex,
      birthDate: typeof p.birthDate === 'number' ? localDate(p.birthDate) : p.birthDate, birthDateEstimated: typeof p.birthDate === 'number',
      sterilized: false, profileNotes: p.notes ?? null,
    }, opts);
    pets[p.key] = { id: row.id, patientNo: row.patientNo, def: p, owner: p.owner };
    if (p.chip) await rec.post(`/api/v1/animals/${row.id}/identifiers`, { identifierType: 'MICROCHIP', identifierValue: p.chip, issuedAt: typeof p.birthDate === 'number' ? localDate(p.birthDate + 60) : localDate(-400) }, opts);
    if (p.allergy) await rec.post(`/api/v1/animals/${row.id}/allergies`, p.allergy, opts);
  }

  // Aşı şablonları (FG-D1): türün fabrikasından taslak üretilir → hekim onaylar. Kuş şablonu bilerek onay bekliyor.
  await phase(at(localDate(-94), '12:00'));
  const plan = [['A', 'vetK', ['DOG', 'CAT', 'RABBIT', 'BIRD'], ['DOG', 'CAT', 'RABBIT']], ['B', 'vetC', ['DOG', 'CAT'], ['DOG', 'CAT']]];
  for (const [key, vetKey, generate, approve] of plan) {
    const vet = actors[vetKey];
    for (const code of generate) await vet.post('/api/v1/vaccine-protocols/generate', { speciesId: speciesId[code] });
    const drafts = (await vet.get('/api/v1/vaccine-protocols?status=DRAFT&size=100')).content;
    for (const p of drafts) {
      if (UNUSED_PROTOCOLS.includes(p.code)) {
        // Klinik bu aşıları uygulamıyor: kullanılmamış taslak silinir (onaylanırsa her köpeğin takviminde gecikmiş görünürdü).
        await vet.ok('DELETE', `/api/v1/vaccine-protocols/${p.id}`);
      } else if (approve.includes(p.speciesCode)) {
        await vet.post(`/api/v1/vaccine-protocols/${p.id}/approve`);
      }
    }
    const approved = (await vet.get('/api/v1/vaccine-protocols?status=APPROVED&size=100')).content;
    for (const p of approved) clinics[key].protocols[p.code] = p;
  }
  await endPhase();
  console.log(`• Açılış stoğu (partili/SKT), ${OWNERS.length} sahip kartı, ${PETS.length} hasta (mikroçip, alerji), aşı şablonları (kuş taslak)`);
}

async function setupMobileOwner() {
  // FG-B3: aynı e-posta + telefonla iki klinikteki sahip kartı mobil hesaba otomatik bağlanır.
  const r = await request('POST', '/api/portal/auth/register', { body: { ...MOBILE, password: PASSWORD } });
  if (r.status !== 201 && r.status !== 200) throw new Error(`Mobil kayıt başarısız: ${describe(r)}`);
  actors.owner = new Actor(MOBILE.fullName, MOBILE.email, 'owner');
  actors.owner.token = r.data.accessToken;
  actors.owner.session = r.data;
  console.log(`• Mobil hesap ${MOBILE.email} açıldı; bağlı klinik: ${r.data.owner.organizations.map((o) => o.name).join(', ')}`);
}

// ---------------------------------------------------------------- iş akışı yardımcıları
function protocolDose(branch, petKey, code, dose) {
  const p = clinicOf(branch).protocols[`${pets[petKey].def.species}-${code}`];
  if (!p) throw new Error(`Onaylı aşı şablonu yok: ${pets[petKey].def.species}-${code}`);
  const doses = [...p.doses].sort((a, b) => a.doseNumber - b.doseNumber);
  return doses.find((d) => d.doseNumber === dose) ?? doses.at(-1);
}

/** Template Method akışı: kabul → inceleme → (tanı) → plan → reçete/aşı → kapatma. */
async function runExam(vet, branch, target, e, { rx = [], vaccines = [], administeredAt, close = true } = {}) {
  const opts = { clinic: branchId(branch) };
  const admission = { encounterType: e.type, chiefComplaint: e.complaint, history: e.history ?? null, temperatureC: e.temperatureC ?? null };
  const enc = target.appointmentId
    ? await vet.post(`/api/v1/appointments/${target.appointmentId}/encounter`, admission, opts)
    : await vet.post('/api/v1/encounters', { animalId: pets[target.pet].id, ...admission }, opts);
  await vet.post(`/api/v1/encounters/${enc.id}/examination`, { examinationSummary: e.exam ?? null, weightKg: e.weightKg ?? null, temperatureC: e.temperatureC ?? null }, opts);
  if (!close) return enc.id;
  if (e.procedures) await vet.post(`/api/v1/encounters/${enc.id}/treatments`, { itemType: 'PROCEDURE', name: e.procedures.slice(0, 200), notes: e.procedures }, opts);
  if (e.type !== 'VACCINATION') await vet.post(`/api/v1/encounters/${enc.id}/diagnosis`, { assessment: e.diagnosis }, opts);
  await vet.post(`/api/v1/encounters/${enc.id}/plan`, { treatmentPlan: e.plan }, opts);
  const c = clinicOf(branch);
  for (const r of rx) {
    await vet.post(`/api/v1/encounters/${enc.id}/prescriptions`, { productId: c.products[r.product], frequencyText: r.dosage, durationDays: r.days ?? null, quantity: 1, instructions: r.instructions ?? null }, opts);
    stats.prescriptions++;
  }
  for (const v of vaccines) {
    await vet.post('/api/v1/vaccinations', {
      encounterId: enc.id, protocolDoseId: protocolDose(branch, target.pet, v.code, v.dose).id, administeredAt: iso(administeredAt),
      route: 'SC', ...(v.product ? { productId: c.products[v.product] } : {}),
    }, opts);
    stats.vaccinations++;
  }
  await vet.post(`/api/v1/encounters/${enc.id}/close`, e.vetNotes ? { vetNotes: e.vetNotes } : {}, opts);
  stats.exams++;
  return enc.id;
}

function invoiceLines(branch, lines) {
  const c = clinicOf(branch);
  return lines.map((l) => {
    if (l.service) {
      const s = c.services[l.service];
      return { lineType: 'SERVICE', serviceId: s.id, description: s.name, quantity: 1, unitPrice: s.price, taxRate: 20 };
    }
    const p = productDef(l.product);
    return { lineType: 'PRODUCT', productId: c.products[l.product], description: p.name, quantity: l.qty ?? 1, unitPrice: p.sale, taxRate: p.tax, ...(l.discount ? { discountAmount: l.discount } : {}) };
  });
}

/** Satış: taslak → kes (FEFO stok düşümü + komisyon + numara) → tahsilat. `at` verilirse adımlar geçmişe tarihlenir. */
async function makeSale({ branch, ownerKey, petKey, encounterId, lines, pay, method, when }) {
  const rec = receptionOf(branch);
  const opts = { clinic: branchId(branch) };
  const clientId = owners[ownerKey ?? pets[petKey].owner].id;
  if (when) await phase(when);
  const draft = await rec.post('/api/v1/billing/invoices', {
    clientId, ...(petKey ? { animalId: pets[petKey].id } : {}), ...(encounterId ? { encounterId } : {}), lines: invoiceLines(branch, lines),
  }, opts);
  const id = draft.invoice.id;
  if (pay === 'draft') {
    stats.drafts++;
    return draft;
  }
  const issued = await rec.post(`/api/v1/billing/invoices/${id}/issue`, undefined, opts);
  if (BRANCH_CLINIC[branch] === 'A') {
    for (const l of lines) {
      const rate = l.product && COMMISSION_RATES[productDef(l.product).productType];
      if (rate) expectedCommission.A += Math.round(((l.qty ?? 1) * productDef(l.product).sale - (l.discount ?? 0)) * rate) / 100;
    }
  }
  if (pay !== 'unpaid') {
    const total = Number(issued.invoice.grandTotal);
    const amount = pay === 'paid' ? total : Math.max(10, Math.floor(total / 2 / 10) * 10);
    if (when) await phase(addMin(when, 3));
    await rec.post(`/api/v1/billing/invoices/${id}/payments`, { amount, paymentMethod: method ?? 'CASH' }, opts);
  }
  stats.invoices++;
  return issued;
}

/** Randevu (hazırlık: 2 gün önce alınır ve onaylanır) → kabul → muayene → aşı → satış; hepsi gerçek zamanına tarihlenir. */
async function pastVisit(v, start, { closeAt } = {}) {
  const c = clinicOf(v.branch);
  const vet = vetOf(v.branch);
  const rec = receptionOf(v.branch);
  const svc = c.services[v.service];
  const opts = { clinic: branchId(v.branch) };
  let appointmentId;
  if (v.appointment !== false) {
    await phase(new Date(Math.min(start.getTime() - 2 * DAY, Date.now() - 3 * 3_600_000)));
    const appt = await rec.post('/api/v1/appointments', {
      animalId: pets[v.pet].id, veterinarianId: vet.veterinarianId, serviceId: svc.id, appointmentType: svc.type,
      startsAt: iso(start), endsAt: iso(addMin(start, svc.minutes)), reason: v.exam.complaint, bookingChannel: 'PHONE',
    }, opts);
    appointmentId = appt.id;
    await rec.post(`/api/v1/appointments/${appointmentId}/confirm`, undefined, opts);
    stats.appointments++;
    await phase(addMin(start, -5));
    await rec.post(`/api/v1/appointments/${appointmentId}/check-in`, undefined, opts);
  }
  await phase(addMin(start, 2));
  const examId = await runExam(vet, v.branch, { pet: v.pet, appointmentId }, v.exam, { rx: v.rx, vaccines: v.vaccines, administeredAt: addMin(start, 8) });
  const end = closeAt ?? addMin(start, Math.max(12, svc.minutes - 3));
  encounterEnds.push([examId, end]);
  const sale = await makeSale({
    branch: v.branch, petKey: v.pet, encounterId: examId, lines: [{ service: v.service }, ...(v.extra ?? [])],
    pay: v.pay, method: v.method, when: addMin(end, 4),
  });
  await endPhase();
  if (v.label) refs[v.label] = { examId, invoiceId: sale.invoice.id };
  return { examId, sale };
}

async function oldVaccination(o) {
  const start = at(o.date ?? pastDate(o.day), '11:15');
  await phase(start);
  const examId = await runExam(vetOf(o.branch), o.branch, { pet: o.pet }, {
    type: 'VACCINATION', complaint: 'Rutin aşı', weightKg: o.weightKg, temperatureC: o.temperatureC,
    exam: 'Genel durum iyi, aşıya engel bulgu yok', plan: 'Aşı uygulandı; takvime göre rapel',
  }, { vaccines: [{ code: o.code, dose: o.dose }], administeredAt: addMin(start, 6) });
  encounterEnds.push([examId, addMin(start, 14)]);
  await endPhase();
}

async function seedHistory() {
  const timeline = [];
  for (const v of VISITS) {
    const vetId = vetOf(v.branch).veterinarianId;
    const start = findSlot(vetId, pastDate(v.day), v.time, clinicOf(v.branch).services[v.service].minutes);
    if (!start) throw new Error(`Geçmiş ziyaret için saat bulunamadı: ${v.pet} ${v.day}`);
    timeline.push({ at: start, run: () => pastVisit(v, start) });
  }
  for (const o of OLD_VACCINATIONS) timeline.push({ at: at(o.date ?? pastDate(o.day), '11:15'), run: () => oldVaccination(o) });
  for (const r of RETAIL) {
    const t = at(pastDate(r.day), r.time);
    timeline.push({ at: t, run: async () => { await makeSale({ branch: r.branch, ownerKey: r.owner, lines: r.lines, pay: r.pay, method: r.method, when: t }); await endPhase(); } });
  }
  for (const m of MISSED) {
    const svc = clinicOf(m.branch).services[m.service];
    const start = findSlot(vetOf(m.branch).veterinarianId, pastDate(m.day), m.time, svc.minutes);
    timeline.push({
      at: start,
      run: async () => {
        const rec = receptionOf(m.branch);
        const opts = { clinic: branchId(m.branch) };
        await phase(addMin(start, -3 * 24 * 60));
        const appt = await rec.post('/api/v1/appointments', {
          animalId: pets[m.pet].id, veterinarianId: vetOf(m.branch).veterinarianId, serviceId: svc.id, appointmentType: svc.type,
          startsAt: iso(start), endsAt: iso(addMin(start, svc.minutes)), reason: 'Kontrol', bookingChannel: 'PHONE',
        }, opts);
        stats.appointments++;
        if (m.outcome === 'cancel') {
          await phase(addMin(start, -26 * 60));
          await rec.post(`/api/v1/appointments/${appt.id}/cancel`, { cancellationReason: m.reason }, opts);
        } else {
          await phase(addMin(start, 45));
          await rec.post(`/api/v1/appointments/${appt.id}/no-show`, undefined, opts);
        }
        await endPhase();
      },
    });
  }
  timeline.sort((x, y) => x.at - y.at);
  for (const t of timeline) await t.run();
  console.log(`• Klinik geçmişi: ${stats.exams} kapalı muayene, ${stats.vaccinations} aşı, ${stats.prescriptions} reçete kalemi, ${stats.invoices} kesilmiş fatura`);
}

/** Bugün ve önümüzdeki 6 gün: sabit randevular + hekim başına günlük düzen; bugünün geçmiş saatleri tamamlanmış ziyaret. */
async function seedSchedule() {
  const future = [];
  const book = async (branch, petKey, serviceKey, start, note) => {
    const svc = clinicOf(branch).services[serviceKey];
    const appt = await receptionOf(branch).post('/api/v1/appointments', {
      animalId: pets[petKey].id, veterinarianId: vetOf(branch).veterinarianId, serviceId: svc.id, appointmentType: svc.type,
      startsAt: iso(start), endsAt: iso(addMin(start, svc.minutes)), reason: note ?? svc.name, bookingChannel: 'STAFF',
    }, { clinic: branchId(branch) });
    stats.appointments++;
    future.push({ id: appt.id, branch, petKey, start, minutes: svc.minutes });
    return appt;
  };
  for (const sp of SPECIALS) {
    const svc = clinicOf(sp.branch).services[sp.service];
    const start = findSlot(vetOf(sp.branch).veterinarianId, futureDate(sp.day), sp.time, svc.minutes);
    if (!start) continue;
    const appt = await book(sp.branch, sp.pet, sp.service, start, sp.note);
    if (sp.cancel) {
      await receptionOf(sp.branch).post(`/api/v1/appointments/${appt.id}/cancel`, { cancellationReason: sp.cancel }, { clinic: branchId(sp.branch) });
      future.pop();
    } else if (sp.day === 1) {
      await receptionOf(sp.branch).post(`/api/v1/appointments/${appt.id}/confirm`, undefined, { clinic: branchId(sp.branch) });
    }
  }
  let todayDone = 0;
  for (const [branch, pattern] of Object.entries(DAY_PATTERN)) {
    const vetId = vetOf(branch).veterinarianId;
    const branchPets = PETS.filter((p) => p.branch === branch).map((p) => p.key);
    for (let d = 0; d <= 6; d++) {
      const date = localDate(d);
      const wd = weekday(date);
      if (wd === 0) continue;
      const used = new Set();
      for (const time of wd === 6 ? pattern.saturday : pattern.weekday) {
        const r = random();
        let petKey = pick(branchPets);
        for (let i = 0; i < 10 && used.has(petKey); i++) petKey = pick(branchPets);
        const start = at(date, time);
        let serviceKey = r < 0.45 ? 'genel' : r < 0.75 ? 'kontrol' : 'asi';
        const past = start.getTime() < Date.now() + 5 * 60_000;
        // Kuşa aşı randevusu verilmez; bugünün geçmiş saatleri aşı kaydı gerektirmeyen ziyaretlerdir.
        if (serviceKey === 'asi' && (pets[petKey].def.species === 'BIRD' || past)) serviceKey = 'kontrol';
        const minutes = clinicOf(branch).services[serviceKey].minutes;
        if (!isFree(vetId, start, minutes)) continue;
        // Az önce başlamış saat atlanır (geçmiş ziyaret penceresi seed'in kendi saatine yaklaşmasın).
        if (past && start.getTime() > Date.now() - 90 * 60_000) continue;
        used.add(petKey);
        reserve(vetId, start, minutes);
        if (!past) {
          await book(branch, petKey, serviceKey, start);
        } else {
          await pastVisit({ pet: petKey, branch, service: serviceKey, exam: QUICK_EXAMS[serviceKey], pay: 'paid', method: 'CREDIT_CARD' }, start);
          todayDone++;
        }
      }
    }
  }

  // Mobil sahip: uygun saatlerden seçip randevu TALEBİ oluşturur (durum: REQUESTED, klinik onayı bekler).
  const requests = [['kadikoy', 'mirmir', 'asi'], ['cankaya', 'sans', 'asi']];
  refs.requested = [];
  for (const [branch, petKey, serviceKey] of requests) {
    const c = clinicOf(branch);
    const svc = c.services[serviceKey];
    for (let d = 1; d <= 6; d++) {
      const date = localDate(d);
      const q = new URLSearchParams({ organizationId: c.organizationId, clinicId: branchId(branch), serviceId: svc.id, veterinarianId: vetOf(branch).veterinarianId, date });
      const avail = await actors.owner.get(`/api/portal/availability?${q}`);
      const slots = (avail.slots ?? []).filter((s) => isFree(vetOf(branch).veterinarianId, at(date, s.time), svc.minutes));
      const slot = slots.find((s) => s.time >= '12:00') ?? slots[0];
      if (!slot) continue;
      const appt = await actors.owner.post('/api/portal/appointments', {
        organizationId: c.organizationId, clinicId: branchId(branch), veterinarianId: vetOf(branch).veterinarianId, serviceId: svc.id,
        animalId: pets[petKey].id, startsAt: iso(at(date, slot.time)), note: 'Mobil uygulamadan talep — aşı zamanı geldi bildirimi üzerine',
      });
      reserve(vetOf(branch).veterinarianId, at(date, slot.time), svc.minutes);
      refs.requested.push(appt);
      stats.appointments++;
      break;
    }
  }

  // Devam eden muayene (bugün, Kadıköy, randevusuz): kabul ve inceleme tamam, tanı adımında bekliyor.
  refs.openExam = await runExam(actors.vetK, 'kadikoy', { pet: 'boncuk' }, {
    type: 'CONSULTATION', complaint: 'Diş taşı temizliği sonrası kontrol', history: 'Yumuşak mamaya geçildi, iştah normal',
    temperatureC: 38.6, weightKg: 4.2, exam: 'Diş etleri iyileşmiş, çekim bölgesi temiz',
  }, { close: false });

  // Fatura taslağı (kesilmemiş satış).
  refs.draft = await makeSale({ branch: 'kadikoy', petKey: 'tarcin', lines: [{ service: 'kontrol' }, { product: 'mama-kopek', qty: 1 }, { product: 'yakalik', qty: 1 }], pay: 'draft' });
  console.log(`• Randevular: bugün ${todayDone} tamamlanan ziyaret, ${future.length} yaklaşan randevu, ${refs.requested.length} mobil talep; açık muayene ve 1 fatura taslağı`);
  return future;
}

// ---------------------------------------------------------------- geçmişe tarihleme
/**
 * Kaydırılacak sütunlar: [tablo, timestamptz sütunları, date sütunları]. Her timestamptz değeri, içine düştüğü
 * pencerenin hedefine kaydırılır (sonradan güncellenen sütunlar da kendi adımının tarihini alır). Date sütunları
 * satırın created_at penceresine göre gün olarak kaydırılır. Randevu saati (starts_at/ends_at), aşı uygulama tarihi
 * ve SKT gibi iş tarihleri zaten API'ye gerçek değerleriyle verildiği için listede yoktur.
 */
const SHIFT = [
  ['clients', ['created_at', 'updated_at']],
  ['client_contacts', ['created_at']],
  ['client_addresses', ['created_at']],
  ['client_clinic_access', ['granted_at']],
  ['animals', ['created_at', 'updated_at']],
  ['animal_owners', ['created_at'], ['valid_from']],
  ['animal_identifiers', ['created_at']],
  ['animal_allergies', ['created_at']],
  ['animal_clinic_access', ['granted_at']],
  ['animal_weights', ['created_at', 'measured_at']],
  ['vaccine_protocols', ['approved_at']],
  ['appointments', ['created_at', 'updated_at', 'cancelled_at']],
  ['appointment_status_history', ['changed_at']],
  ['encounters', ['created_at', 'started_at', 'ended_at', 'signed_at', 'updated_at']],
  ['encounter_vitals', ['measured_at']],
  ['encounter_treatments', ['created_at', 'performed_at']],
  ['prescriptions', ['created_at', 'prescribed_at'], ['valid_until']],
  ['vaccine_records', ['created_at']],
  ['inventory_lots', ['created_at', 'received_at']],
  ['inventory_transactions', ['created_at', 'occurred_at', 'posted_at']],
  ['inventory_transaction_lines', ['created_at']],
  ['invoices', ['created_at', 'issued_at', 'updated_at'], ['due_at']],
  ['invoice_payments', ['applied_at']],
  ['payments', ['created_at', 'paid_at']],
  ['commission_records', ['created_at', 'calculated_at']],
  ['notification_outbox', ['created_at', 'scheduled_at', 'sent_at', 'read_at']],
];

function backdateSql() {
  const q = (s) => `'${s}'`;
  const values = windows.map((w) => `(${q(w.t0)}::timestamptz, ${q(w.t1)}::timestamptz, ${q(w.target.toISOString())}::timestamptz)`).join(',\n  ');
  const inWindow = (expr) => `${expr} >= w.t0 AND ${expr} < w.t1`;
  const stmts = [
    // Geçmiş ziyaretlerin uygulama içi bildirimleri okunmuş sayılır (okunmamış sayısı yalnız güncel bildirimleri gösterir).
    `UPDATE vet.notification_outbox t SET read_at = t.created_at FROM seed_windows w WHERE t.channel = 'IN_APP' AND t.read_at IS NULL AND ${inWindow('t.created_at')};`,
  ];
  for (const [table, cols, dateCols = []] of SHIFT) {
    for (const c of dateCols) {
      stmts.push(`UPDATE vet.${table} t SET ${c} = t.${c} + ((w.target AT TIME ZONE 'Europe/Istanbul')::date - (w.t0 AT TIME ZONE 'Europe/Istanbul')::date) FROM seed_windows w WHERE ${inWindow('t.created_at')};`);
    }
    for (const c of cols) stmts.push(`UPDATE vet.${table} t SET ${c} = t.${c} + (w.target - w.t0) FROM seed_windows w WHERE ${inWindow(`t.${c}`)};`);
  }
  const ends = encounterEnds.map(([id, end]) => `(${q(id)}::uuid, ${q(end.toISOString())}::timestamptz)`).join(',\n  ');
  return `BEGIN;
-- Kapalı muayene (trg_encounters_closed_immutable) ve kesilmiş stok hareketi (trg_inventory_*_immutable) tetikleyicileri
-- geçmişe tarihlemeyi engeller; yalnız bu seed transaction'ında tetikleyiciler devre dışı bırakılır (updated_at
-- tetikleyicisi de zaman damgasını ezmesin). İş verisi değişmez, yalnız zaman damgaları kaydırılır.
SET LOCAL session_replication_role = replica;
CREATE TEMP TABLE seed_windows (t0 timestamptz, t1 timestamptz, target timestamptz) ON COMMIT DROP;
INSERT INTO seed_windows VALUES
  ${values};
${stmts.join('\n')}
-- Muayene süresi: başlangıç (kaydırılmış) → gerçekçi kapanış zamanı.
UPDATE vet.encounters e SET ended_at = v.ended, updated_at = v.ended,
       signed_at = CASE WHEN e.signed_at IS NULL THEN NULL ELSE v.ended END
  FROM (VALUES
  ${ends}) AS v(id, ended)
 WHERE e.id = v.id AND e.status = 'CLOSED';
COMMIT;
`;
}

// ---------------------------------------------------------------- senaryo kontrolleri
async function scenarioChecks(future) {
  console.log('\n— İş kuralı kontrolleri');
  const kadikoy = branchId('kadikoy');
  // 1) Randevu çakışması: aynı hekimin dolu saatine başka hasta → 409 (DB EXCLUDE kısıtı).
  const target = future.find((f) => f.branch === 'kadikoy');
  const other = PETS.find((p) => p.branch === 'kadikoy' && p.key !== target.petKey && p.species !== 'BIRD').key;
  const genelSvc = clinics.A.services.genel;
  const r1 = await actors.recK.call('POST', '/api/v1/appointments', {
    animalId: pets[other].id, veterinarianId: actors.vetK.veterinarianId, serviceId: genelSvc.id, appointmentType: 'EXAM',
    startsAt: iso(target.start), endsAt: iso(addMin(target.start, genelSvc.minutes)), reason: 'Çakışma denemesi',
  }, { clinic: kadikoy });
  check('Çakışan randevu engellendi (aynı hekim, aynı saat) → 409', r1.status === 409, describe(r1));
  refs.conflictAt = target.start;

  // 2) Stoktan fazla satış → 409 INSUFFICIENT_STOCK; taslak iptal edilir, stok değişmez.
  const over = await actors.recK.post('/api/v1/billing/invoices', {
    clientId: owners.kerem.id, lines: invoiceLines('kadikoy', [{ product: 'mama-diyet', qty: 500 }]),
  }, { clinic: kadikoy });
  const r2 = await actors.recK.call('POST', `/api/v1/billing/invoices/${over.invoice.id}/issue`, undefined, { clinic: kadikoy });
  check('Stoktan fazla satış reddedildi → 409', r2.status === 409, `${describe(r2)}${r2.data?.code ? ` (${r2.data.code})` : ''}`);
  await actors.recK.post(`/api/v1/billing/invoices/${over.invoice.id}/void`, undefined, { clinic: kadikoy });

  // 3) Paket limiti: Can Dostlar (Başlangıç, 1 şube) ikinci şube açamaz → 409.
  const r3 = await actors.adminB.call('POST', '/api/v1/clinics', { name: 'Kızılay Şubesi', city: 'Ankara', district: 'Çankaya' });
  check('Can Dostlar ikinci şube açamaz (paket limiti) → 409', r3.status === 409, describe(r3));

  // 4) Tenant dışı erişim: başka kliniğin kaydına ID ile erişim → 404.
  const b = actors.adminB;
  await expectStatus('Can Dostlar yöneticisi → Pati Dostu hastası (GET /animals/{id}) → 404', 404, b.call('GET', `/api/v1/animals/${pets.pasa.id}`));
  await expectStatus('Can Dostlar yöneticisi → Pati Dostu sahip kartı → 404', 404, b.call('GET', `/api/v1/clients/${owners.ahmet.id}`));
  await expectStatus('Can Dostlar yöneticisi → Pati Dostu muayenesi → 404', 404, b.call('GET', `/api/v1/encounters/${refs.pasa.examId}`));
  await expectStatus('Can Dostlar yöneticisi → Pati Dostu faturası → 404', 404, b.call('GET', `/api/v1/billing/invoices/${refs.pasa.invoiceId}`));
  await expectStatus('Mobil sahip başkasının hastasını göremez → 404', 404, actors.owner.call('GET', `/api/portal/pets/${pets.pasa.id}`));

  // 5) Şubeler arası erişim (Özge'nin modeli): aynı klinik grubundaki şubeler veriyi paylaşır, başka şubenin kaydı
  //    yalnız okunur; clinical.read yetkisi olmayan rol (resepsiyon) muayene içeriğini göremez, gizli kayıt sayısını görür.
  const besiktas = branchId('besiktas');
  const histZ = await actors.vetB.get(`/api/v1/patients/${pets.karamel.id}/history?size=50`, { clinic: besiktas });
  const clinicsSeen = [...new Set(histZ.content.filter((i) => i.type === 'ENCOUNTER').map((i) => i.clinicName))];
  check('Beşiktaş hekimi Karamel geçmişinde iki şubenin muayenesini görür (aynı klinik grubu)', clinicsSeen.length === 2 && histZ.hiddenCount === 0, `${clinicsSeen.join(' + ')}; gizli ${histZ.hiddenCount}`);
  await expectStatus('Beşiktaş hekimi Kadıköy muayenesini okur → 200', 200, actors.vetB.call('GET', `/api/v1/encounters/${refs.karamelKadikoy.examId}`, undefined, { clinic: besiktas }));
  await expectStatus('Beşiktaş hekimi Kadıköy\'deki açık muayeneyi değiştiremez → 403', 403,
    actors.vetB.call('PATCH', `/api/v1/encounters/${refs.openExam}`, { vetNotes: 'Deneme' }, { clinic: besiktas }));
  const histA = await actors.recK.get(`/api/v1/patients/${pets.karamel.id}/history?size=50`, { clinic: kadikoy });
  check('Resepsiyon (clinical.read yok) Karamel geçmişinde muayene/aşı içeriğini görmez, gizli kayıt sayısını görür',
    histA.clinicalAccess === false && histA.hiddenCount > 0 && histA.content.every((i) => i.type === 'APPOINTMENT'),
    `görünen ${histA.content.length} randevu satırı; gizli ${histA.hiddenCount} (muayene ${histA.hiddenByType.encounters}, aşı ${histA.hiddenByType.vaccinations})`);
  await expectStatus('Resepsiyon muayene kaydını açamaz (yetkisiz rol) → 403', 403, actors.recK.call('GET', `/api/v1/encounters/${refs.karamelKadikoy.examId}`, undefined, { clinic: kadikoy }));

  // 6) Kritik stok ve SKT'si yaklaşan parti (Kadıköy).
  const alerts = await actors.recK.get('/api/v1/inventory/alerts', { clinic: kadikoy });
  refs.alerts = alerts;
  const low = alerts.lowStock.map((x) => `${x.name} (${Number(x.onHand)}/${Number(x.minimumStock)})`);
  check('Kadıköy\'de kritik stok uyarısı (Kulak Damlası)', alerts.lowStock.some((x) => x.name.startsWith('Kulak Damlası')), low.join(', '));
  const exp = alerts.expiring.map((x) => `${x.name} ${x.lotNumber} SKT ${x.expiresAt}`);
  check(`Kadıköy'de SKT'si ${alerts.expiryDays} gün içinde dolan parti (KDZ-2612)`, alerts.expiring.some((x) => x.lotNumber === 'KDZ-2612'), exp.join(', '));

  // 7) Aşı hatırlatma görevi (Observer → uygulama içi + e-posta).
  const remA = await actors.adminA.post('/api/v1/notifications/run-vaccine-reminders');
  const remB = await actors.adminB.post('/api/v1/notifications/run-vaccine-reminders');
  check('Aşı hatırlatmaları gönderildi', remA.processed > 0 && remB.processed > 0, `Pati Dostu ${remA.processed}, Can Dostlar ${remB.processed}`);
  const due = await actors.vetK.get('/api/v1/vaccinations/due?days=3&size=100', { clinic: kadikoy });
  const overdue = due.content.filter((d) => d.status === 'OVERDUE').length;
  check('Pati Dostu: 3 gün içinde vadesi gelen ve gecikmiş aşılar listelenir', due.content.length > 0 && overdue > 0, `${due.content.length} kayıt, ${overdue} gecikmiş`);
}

async function verify() {
  console.log('\n— Demo durumu');
  const kadikoy = branchId('kadikoy');
  // Faturalar
  const inv = await actors.adminA.get('/api/v1/billing/invoices?size=200', { clinic: kadikoy });
  const statuses = {};
  for (const i of inv.content) statuses[i.status] = (statuses[i.status] ?? 0) + 1;
  check('Pati Dostu faturaları: ödendi / kısmi / ödenmemiş + taslak', Object.keys(statuses).length >= 4 && statuses.DRAFT >= 1, Object.entries(statuses).map(([k, v]) => `${k} ${v}`).join(', '));

  // Komisyon: Pati Dostu (aktif) mama %5 + ilaç %3; Can Dostlar deneme → komisyon yok.
  const comA = await actors.adminA.get('/api/v1/commissions?size=500', { clinic: kadikoy });
  const comB = await actors.adminB.get('/api/v1/commissions?size=500');
  const sumA = comA.content.reduce((s, c) => s + Number(c.commissionAmount), 0);
  refs.commissionA = sumA;
  check('Pati Dostu komisyon kayıtları beklenen toplamla tutuyor (mama %5, ilaç %3)', comA.content.length > 0 && Math.abs(sumA - expectedCommission.A) < 0.01 * comA.content.length + 0.005,
    `${comA.content.length} satır, ${tl(sumA)} (beklenen ${tl(expectedCommission.A)})`);
  check('Can Dostlar (deneme aboneliği) faturalarından komisyon alınmadı', comB.content.length === 0, `${comB.content.length} satır`);

  // Abonelik ve platform
  const tenants = await actors.platform.get('/api/platform/tenants');
  const list = Array.isArray(tenants) ? tenants : tenants.content;
  const ta = list.find((t) => t.id === clinics.A.organizationId);
  const tb = list.find((t) => t.id === clinics.B.organizationId);
  refs.tenants = { ta, tb };
  check('Pati Dostu: Profesyonel paket, ACTIVE, simüle ödeme', ta.subscription.planName === 'Profesyonel' && ta.subscription.status === 'ACTIVE' && Number(ta.subscriptionRevenue) > 0,
    `${ta.activeBranches} şube / ${ta.activeUsers} kullanıcı, abonelik geliri ${tl(ta.subscriptionRevenue)}, komisyon ${tl(ta.commissionRevenue)}`);
  check('Can Dostlar: Başlangıç paketi, TRIAL', tb.subscription.planName === 'Başlangıç' && tb.subscription.status === 'TRIAL', `dönem sonu ${String(tb.subscription.currentPeriodEnd).slice(0, 10)}`);
  const payments = await actors.adminA.get('/api/v1/subscription/payments');
  check('Pati Dostu abonelik ödemesi kaydı (simüle)', payments.length === 1, payments.map((p) => `${p.eventNo} ${tl(p.amount)} ${p.paymentMode}`).join(', '));

  // Aşı şablonu taslağı (kuş)
  const drafts = (await actors.vetK.get('/api/v1/vaccine-protocols?status=DRAFT&size=50', { clinic: kadikoy })).content;
  check('Kuş aşı şablonu hekim onayı bekliyor (DRAFT)', drafts.some((p) => p.speciesCode === 'BIRD'), drafts.map((p) => `${p.code} ${p.name}`).join(', '));
  const open = await actors.vetK.get(`/api/v1/encounters/${refs.openExam}`, { clinic: kadikoy });
  refs.openExamStatus = open.status;
  check('Boncuk: bugün açılmış muayene tanı adımında bekliyor', open.status !== 'CLOSED', `durum ${open.status}`);

  // Mobil sahip
  const mpets = await actors.owner.get('/api/portal/pets');
  const mclinics = await actors.owner.get('/api/portal/clinics');
  check('Mobil sahip iki klinikteki 3 hastasını görür', mpets.length === 3 && mclinics.length === 2, `${mpets.map((p) => `${p.name} (${p.organizationName})`).join(', ')}`);
  check('Mobil aşı takvimi: sonraki aşı tarihleri güncel kayıtlardan gelir', mpets.every((p) => p.nextVaccineAt && p.nextVaccineAt >= localDate(-60)),
    mpets.map((p) => `${p.name} ${p.nextVaccineAt}`).join(', '));
  const mappts = await actors.owner.get('/api/portal/appointments');
  const requested = mappts.filter((a) => a.status === 'REQUESTED');
  check('Mobil sahibin 2 randevu talebi onay bekliyor (REQUESTED)', requested.length === 2, `${mappts.length} randevu, ${requested.length} talep`);
  const r2 = await actors.owner.call('POST', '/api/portal/appointments', {
    organizationId: clinics.A.organizationId, clinicId: kadikoy, veterinarianId: actors.vetK.veterinarianId, serviceId: clinics.A.services.kontrol.id,
    animalId: pets.karamel.id, startsAt: iso(refs.conflictAt),
  });
  check('Mobil talep dolu saate verilemez → 409', r2.status === 409, describe(r2));
  const notes = await actors.owner.get('/api/portal/notifications?size=100');
  const items = Array.isArray(notes) ? notes : notes.content ?? notes.items ?? [];
  const reminders = items.filter((n) => n.type === 'VACCINE_DUE');
  const remindedPets = PETS.filter((p) => reminders.some((n) => n.animalId === pets[p.key].id)).map((p) => p.name);
  check('Mobil sahibe Karamel, Mırmır ve Şans için aşı hatırlatması düştü', ['Karamel', 'Mırmır', 'Şans'].every((n) => remindedPets.includes(n)),
    `${reminders.length} hatırlatma (${remindedPets.join(', ')}), ${items.filter((n) => !n.readAt).length}/${items.length} okunmamış bildirim`);
  const minv = await actors.owner.get('/api/portal/invoices');
  check('Mobil sahip faturalarını görür', minv.length > 0, `${minv.length} fatura`);
}

// ---------------------------------------------------------------- doküman
function writeDocs() {
  const rows = [
    ['Platform yöneticisi', '—', '—', PLATFORM_EMAIL, 'Paketler, komisyon kuralları, klinik listesi, gelir ve komisyon raporları'],
    ...STAFF.map((d) => [ROLE_LABEL[d.role], d.clinic === 'A' ? 'Pati Dostu' : 'Can Dostlar',
      d.role === 'clinic_admin' && d.branches.length > 1 ? 'Tümü' : d.branches.map((b) => BRANCH_LABEL[b]).join(', '), d.email, `${d.fullName} — ${d.note}`]),
    ['Hayvan sahibi (mobil)', 'Pati Dostu + Can Dostlar', '—', MOBILE.email, `${MOBILE.fullName} — 3 hasta, 2 klinik, aşı hatırlatmaları, randevu talepleri`],
  ];
  const md = `# Demo hesapları

> Bu dosya \`npm run seed\` tarafından otomatik üretilir — elle düzenlemeyin.
> Seed geliştirme veritabanını (\`veterinery\`) **sıfırlar**, Flyway migration'larını uygular ve aşağıdaki demo verisini API üzerinden yeniden oluşturur.
> Tarihler seed'in çalıştırıldığı güne göre görelidir (geçmiş ~3 ay, bugün, önümüzdeki 7 gün); sayılar seed'in konsol çıktısında yazar.

**Tüm hesapların parolası: \`${PASSWORD}\`** (personel ve platform: web paneli \`/api/auth/sign-in\`; hayvan sahibi: mobil uygulama \`/api/portal/auth/login\`)

| Rol | Klinik | Şube | E-posta | Açıklama |
|---|---|---|---|---|
${rows.map((r) => `| ${r[0]} | ${r[1]} | ${r[2]} | \`${r[3]}\` | ${r[4]} |`).join('\n')}

## Klinikler

| Klinik | Paket | Abonelik | Şubeler |
|---|---|---|---|
| Pati Dostu Veteriner Kliniği | Profesyonel (3 şube / 15 kullanıcı) | Aktif — 1 simüle ödeme | Kadıköy Şubesi, Beşiktaş Şubesi (aynı klinik grubu) |
| Can Dostlar Veteriner Polikliniği | Başlangıç (1 şube / 5 kullanıcı) | Deneme (14 gün, self-servis kayıt) | Çankaya Şubesi |

## Hangi hesapla ne gösterilir?

| Kabul kriteri | Nasıl gösterilir |
|---|---|
| En az 2 klinik, birinde 2 şube | \`${PLATFORM_EMAIL}\` → Klinikler listesi; \`yonetici@patidostu.local\` → Şubeler |
| Örnek sahipler ve hastalar | Pati Dostu: 10 sahip / 15 hasta (köpek, kedi, tavşan, kuş; mikroçip, alerji kayıtları — Boncuk: penisilin, Rocky: tavuk proteini). Can Dostlar: 4 sahip / 5 hasta |
| Randevu çakışma kontrolü | \`ayse.kara@patidostu.local\` → Dr. Mehmet Yılmaz'ın dolu saatine randevu → **409** (mobil talepte de 409). Seed bunu kendisi dener ("✓ Çakışan randevu engellendi") |
| Aşı hatırlatması | Hatırlatma görevi seed sonunda iki klinik için çalıştırıldı (\`POST /api/v1/notifications/run-vaccine-reminders\`): \`sahip@demo.local\` mobilde Karamel, Mırmır ve Şans hatırlatmalarını görür, diğer sahiplere de bildirim düşer; e-postalar Mailpit'te (http://localhost:8025). \`GET /api/v1/vaccinations/due?days=3\` 3 gün içindeki ve gecikmiş aşıları listeler |
| Stoktan satış ve fatura taslağı | \`ayse.kara@patidostu.local\` → Faturalar: ödendi / kısmi ödendi / ödenmemiş durumlarında kesilmiş faturalar (stok FEFO ile düşer, numara \`F-000001\`…) ve 1 taslak (Tarçın). Stoktan fazla satış **409**. Kadıköy'de *Kulak Damlası* kritik stokta, *Kuduz Aşısı KDZ-2612* partisinin SKT'si ${refs.alerts.expiryDays} gün içinde |
| Şubeler arası yetkili erişim | Karamel (Kadıköy) Beşiktaş'ta acil muayene oldu. Kadıköy ve Beşiktaş aynı klinik grubunda olduğu için veriyi paylaşır: \`zeynep.demir@patidostu.local\` Karamel'in geçmişinde iki şubenin muayenesini görür, ancak başka şubenin kaydını değiştiremez (Kadıköy'deki açık muayene → **403**). Yetkisiz çalışan = \`clinical.read\` yetkisi olmayan rol: \`ayse.kara@patidostu.local\` (resepsiyon) Karamel'in geçmişinde yalnız randevuları görür; muayene ve aşı satırları gizlidir, geçmiş ekranında türe göre gizli kayıt sayısı gösterilir (\`GET /api/v1/patients/{id}/history\` → \`clinicalAccess: false\`, \`hiddenCount\`), muayene kaydını açmak **403** |
| Tenant dışı erişim reddi | \`yonetici@candostlar.local\` ile Pati Dostu'nun hasta/sahip/muayene/fatura kimlikleri → **404**; mobil sahip başkasının hastası → **404** |
| Abonelik ve komisyon kayıtları | \`${PLATFORM_EMAIL}\` → Gelir raporu (abonelik ödemesi + komisyon); \`yonetici@patidostu.local\` → Abonelik ve Komisyon dökümü (mama %5, ilaç %3; toplam ${tl(refs.commissionA)}). Can Dostlar deneme aboneliğinde olduğu için komisyon alınmaz |
| Mobil uygulama | \`sahip@demo.local\` → 2 klinik, 3 hasta (Karamel, Mırmır, Şans), ziyaret geçmişi, aşı takvimi, 2 randevu talebi (onay bekliyor), faturalar |

Ek demo durumları: Kadıköy'de bugün başlamış, *tanı* adımında bekleyen bir muayene (Boncuk, durum \`${refs.openExamStatus}\`); kuş aşı şablonu hekim onayı bekliyor; gelmedi ve iptal edilmiş randevular; Can Dostlar ikinci şube açmaya çalışınca paket limiti (**409**).
`;
  const path = join(ROOT, 'docs', 'demo-accounts.md');
  writeFileSync(path, md, 'utf8');
  return { path, rows };
}

// ====================================================================== ana akış
async function main() {
  const started = Date.now();
  if (await portInUse(PORT)) {
    fail(`${PORT} portunda çalışan bir API var. Önce API'yi durdurun (çalışan API Flyway migration'larını yeniden çalıştırmaz), sonra tekrar deneyin.`);
  }
  try {
    await fetch(`${MAILPIT}/api/v1/info`);
  } catch {
    fail(`Mailpit'e (${MAILPIT}) ulaşılamadı: davet kodları e-postadan okunur. Önce \`npm run db:up\` çalıştırın.`);
  }
  try {
    await resetDatabase();
  } catch (e) {
    fail(`${e.message}\nDocker açık mı? (npm run db:up)`);
  }
  console.log(`• API başlatılıyor (node scripts/gradle.mjs bootRun; günlük: ${LOG_FILE})…`);
  try {
    await startApi();
    console.log(`• API hazır: ${API} (Flyway migration'ları uygulandı)`);
    clock = new DbClock();
    const { skew, rtt } = await clock.calibrate();
    console.log(`• Saat farkı (Docker − ana makine): ${Math.round(skew)} ms (ölçüm ±${Math.ceil(rtt / 2)} ms)`);
    await setupPlatform();
    await setupClinics();
    await setupStaff();
    await setupCatalog();
    await setupOpening();
    await setupMobileOwner();
    await seedHistory();
    psqlScript(DB, backdateSql());
    console.log(`• Geçmiş kayıtlar gerçek tarihlerine kaydırıldı (${windows.length} zaman penceresi)`);
    const future = await seedSchedule();
    await scenarioChecks(future);
    await verify();
    const { path, rows } = writeDocs();
    const failed = checks.filter((c) => !c.ok);
    console.log(`\n— Demo hesapları (parola: ${PASSWORD})`);
    console.table(rows.map((r) => ({ Rol: r[0], Klinik: r[1], Şube: r[2], 'E-posta': r[3] })));
    console.log(`Özet: ${stats.exams} kapalı muayene, ${stats.vaccinations} aşı, ${stats.appointments} randevu, ${stats.invoices} kesilmiş fatura + ${stats.drafts} taslak.`);
    console.log(`Hesap tablosu: ${path}`);
    console.log(`Mailpit (e-postalar): ${MAILPIT}`);
    console.log(failed.length
      ? `\n✗ ${failed.length}/${checks.length} kontrol başarısız: ${failed.map((f) => f.label).join('; ')}`
      : `\n✓ ${checks.length} kontrolün tamamı geçti (${((Date.now() - started) / 1000).toFixed(0)} sn)`);
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    clock?.close();
    stopApi();
    console.log('• API durduruldu.');
  }
}

process.on('SIGINT', () => {
  stopApi();
  process.exit(130);
});

main().catch((err) => {
  console.error('\n✗ Seed başarısız:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
}).finally(() => process.exit(process.exitCode ?? 0));
