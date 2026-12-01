# ADR-0005: Kritik iş kurallarını veritabanında garanti etmek

- **Durum:** Kabul edildi

## Bağlam

Proje dokümanının kritik doğrulamaları: çakışan randevular engellenmeli, stok sıfırın altına inmemeli, eşzamanlı satışlarda stok ve komisyon kayıtları tutarlı kalmalı. Uygulamada yapılan "önce kontrol et, sonra yaz" denetimi eşzamanlı iki istekte yarışa açıktır: iki istek aynı anda kontrolü geçer, ikisi de yazar.

## Karar

Bu kurallar PostgreSQL kısıtı, trigger'ı ya da kilidiyle zorlanır. Aynı kural Java'da ikinci kez yazılmaz; Java yalnız kullanıcıya anlamlı hata verir.

| Kural | Veritabanında | Migration |
|---|---|---|
| Aynı hekime çakışan etkin randevu olmaz | `ex_appointments_vet_no_overlap`: `EXCLUDE USING gist (organization_id =, veterinarian_id =, tstzrange(starts_at, ends_at) &&)` | V1 |
| Aynı hayvana çakışan etkin randevu olmaz | `ex_appointments_animal_no_overlap` | V1 |
| Randevu hekimin çalışma saatleri içinde | `trg_validate_appointment_working_hours` | V1 |
| Hekim aynı saatte iki şubede çalışmaz | `ex_vet_working_hours_no_overlap` (gün + saat aralığı + geçerlilik tarihi) | V23 |
| Stok sıfırın altına inmez | `trg_a_inventory_stock_guard` → `vet.guard_inventory_stock_before_posting`: ürün/lot/lokasyon başına `pg_advisory_xact_lock`, bakiye eksiye düşerse `23514` | V1 |
| Kesinleşmiş stok hareketi değişmez | `trg_inventory_transactions_immutable`, `trg_inventory_transaction_lines_immutable` (düzeltme ters hareketle) | V1 |
| Fatura kesimi tek ifadede: stok düşümü + komisyon | `trg_invoice_post_inventory_commission` → `vet.post_invoice_inventory_and_commission` (DRAFT → ISSUED güncellemesinde çalışır) | V1, V28 |
| Yalnız taslak faturanın satırı değişir, durum geçişleri sınırlı | `trg_invoice_lines_draft_only`, fatura durum geçiş denetimi | V1 |
| Kapalı muayene değişmez, silinmez | `trg_encounters_closed_immutable` (düzeltme addendum ile) | V15 |
| Bir randevuya tek açık muayene | `uq_encounters_one_open_per_appointment` (kısmi unique index) | V15 |
| Denetim kaydı değişmez, silinmez | `trg_audit_logs_immutable` | V1 |
| Barkod organizasyonda tekil | `ux_products_org_barcode` | V1 |
| Paket limitleri eşzamanlı aşılmaz | `vet.check_plan_limit`: organizasyon satırı kilitlenerek sayılır | V23 |

**Hata eşlemesi.** `GlobalExceptionHandler` veritabanı hatalarını SQLState'e göre çevirir:

- `23P01` (EXCLUDE ihlali) → 409 `APPOINTMENT_TIME_CONFLICT`
- `23505` / `23503` (unique / FK) → 409 `DB_CONFLICT`
- `23514` / `P0001` (CHECK, `RAISE EXCEPTION`) → 422 `DB_RULE_VIOLATION` (çalışma saati gibi bilinen mesajlar için özel kod)

Fatura kesiminde stok guard hatası `BillingService.translateStockGuard` ile ürün adlı 409 `INSUFFICIENT_STOCK`'a çevrilir. FEFO lot bölmesi sırasında yetersiz stok `InsufficientStockException` (409) olarak fırlar.

## Gerekçe

- Kısıt ve trigger, isteğin hangi koddan geldiğinden bağımsız çalışır. Yeni bir uç nokta kuralı atlayamaz.
- Eşzamanlılık doğru çözülür: `EXCLUDE` kısıtı ve advisory lock, iki paralel istekten yalnız birinin başarılı olmasını garanti eder.
- Fatura kesimi tek `UPDATE` ifadesi ve tek transaction'dır. Stok yetersizse fatura, stok hareketi, komisyon ve numara sayacı birlikte geri alınır.

## Sonuçlar ve ödünleşimler

- Kuralın bir kısmı PL/pgSQL'dedir. Java servisi okuyan geliştirici ilgili migration'ı da okumalıdır; servislerin Javadoc'unda trigger adı geçer.
- Hata mesajı veritabanından gelir; kullanıcıya gösterilecek Türkçe metin `GlobalExceptionHandler` ve servis çevirileriyle sağlanır.
- Bu kurallar yalnız gerçek PostgreSQL ile test edilebilir; bu yüzden entegrasyon testleri gerçek veritabanında çalışır ([ADR-0011](0011-test-stratejisi.md)).

## Değerlendirilen alternatifler

- **Yalnız uygulama kontrolü:** eşzamanlı isteklerde yarış koşulu.
- **Uygulamada `SELECT ... FOR UPDATE` ile kilit:** her yazma yolunda tekrar edilmesi gerekir; unutulan bir yol kuralı deler.

## Kodda nerede

- `apps/api/src/main/resources/db/migration/V1__baseline.sql`, `V15__clinical_records.sql`, `V23__clinic_signup_staff_invitations_plan_limits.sql`, `V28__billing_pricing_commission_policy.sql`
- `common/api/GlobalExceptionHandler.java`
- `billing/service/BillingService.java` (`issue`, `translateStockGuard`), `inventory/service/InsufficientStockException.java`
- Testler: `appointment/AppointmentRulesIT`, `billing/BillingSalesIT`, `inventory/InventoryIT`, `encounter/ExaminationFlowIT` (eşzamanlı istek senaryoları dahil)
