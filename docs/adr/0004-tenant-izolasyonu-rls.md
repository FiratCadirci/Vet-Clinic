# ADR-0004: Tenant izolasyonu: PostgreSQL RLS, `vet_app` rolü ve 404 yanıtı

- **Durum:** Kabul edildi

## Bağlam

Her klinik işletmesi ayrı bir tenant'tır (organizasyon). Bir işletmenin birden çok şubesi olabilir. Farklı işletmelerin verisi kesin olarak ayrılmalı; başka tenant'ın kaydına nesne kimliğiyle doğrudan erişim reddedilmeli (proje dokümanı, kritik doğrulamalar). Uygulama kodundaki tek bir eksik `WHERE organization_id = ?` koşulu veri sızıntısı demektir.

## Karar

- **Paylaşımlı şema, satır düzeyi güvenlik.** Tüm tenant tablolarında `organization_id uuid NOT NULL` vardır. Tablolarda `ENABLE` ve `FORCE ROW LEVEL SECURITY` açıktır. Temel politika `tenant_isolation`:
  `organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid` (V1). `FORCE` sayesinde tablo sahibi de politikaya tabidir.
- **Uygulama rolü `vet_app`:** `NOSUPERUSER NOBYPASSRLS`. Uygulama veritabanına bu rolle bağlanır; migration'lar ayrı yönetici kullanıcıyla uygulanır (`apps/api/db/dev-setup.sql`, `docker-compose.yml`).
- **Bağlam istekten değil token'dan gelir.** `JwtAuthenticationFilter` token'daki organizasyon ve kullanıcıyla `TenantContext.set(organizationId, userId, clinicId)` çağırır. Tenant kimliği hiçbir zaman istek gövdesinden ya da URL'den alınmaz.
- **Transaction başında `set_config`.** `TenantAwareTransactionManager.doBegin` her transaction'da `select set_config('app.organization_id', ?, true)` (ayrıca `app.user_id`, `app.clinic_id`, `app.platform_admin_id`) çalıştırır. `true` parametresi değeri transaction'a yerel tutar; bağlantı havuzuna geri dönen bağlantıda bağlam kalmaz.
- **Okumalar da transaction içinde.** Bağlam yalnız transaction başında kurulduğu için okuyan servis metotları `@Transactional(readOnly = true)` taşır. Transaction'sız sorgu RLS altında hiç satır döndürmez (güvenli tarafta hata).
- **Şube seçimi `X-Clinic-Id` başlığıyla.** Başlıktaki şube token'daki `clinics` listesinde olmalıdır, değilse filtre 403 döner. Başlık yoksa listedeki ilk şube kullanılır. Yazma uçları başlığı zorunlu ister.
- **Klinik grubu paylaşımı (V8–V12).** Organizasyon → klinik grubu → şube hiyerarşisi vardır. Aynı gruptaki şubeler müşteri, hayvan ve klinik kayıtlarını paylaşır; gruplar ve organizasyonlar birbirinin verisini göremez. V10, şube politikalarını `vet.clinics_in_same_group` / `vet.current_user_has_clinic_group_access` ile yeniden yazar. V11–V12 şube meta verisini ve kullanıcı görünürlüğünü de grupla sınırlar.
- **Başka tenant → 404.** Görünmeyen kayıt servis katmanında "bulunamadı" olarak ele alınır (`EntityNotFoundException`), `GlobalExceptionHandler` 404 döner. 403 dönülmez; kaydın var olduğu bilgisi de sızmaz.
- **Oturum öncesi sorgular `SECURITY DEFINER` fonksiyonlarla.** Giriş, organizasyon kodu çözme, davet kabulü ve sahip hesabı gibi tenant bağlamı olmadan çalışması gereken işlemler dar kapsamlı fonksiyonlardır: `vet.resolve_organization_by_code` (V2, V19), `vet.resolve_login_candidates` (V17, V19), `vet.list_active_organizations` (V18), `vet.register_clinic`, `vet.accept_staff_invitation` (V23), `vet.portal_*` (V30). Yalnız gereken kolonları döner.
- **Platform yöneticisi.** `vet.is_platform_admin()` (V3) ve `app.platform_admin_id` ile ayrı politikalar: tenant tablolarında salt okuma (V4, V10), yalnız abonelik güncelleme ve platform kataloğu yazma (V29). Platform yöneticisinin her yazması `vet.log_platform_admin_write` trigger'ıyla `platform_admin_access_log`'a düşer (V6).

## Gerekçe

- İzolasyon veritabanında zorlanır. Uygulamada unutulan bir filtre bile başka tenant'ın satırını döndüremez.
- Tek şema ve tek bağlantı havuzu: tenant başına şema veya veritabanına göre işletmesi ve migration'ı basittir.
- 404, nesne kimliği tahmin eden saldırgana kaydın varlığını göstermez.

## Sonuçlar ve ödünleşimler

- Her yeni tablo için RLS ve politika yazmak zorunludur (geliştirme kuralı; bkz. `apps/api/docs/DEVELOPMENT.md`).
- Transaction'sız okuma sessizce boş sonuç verir. Bu hata entegrasyon testlerinde hemen görülür, çünkü testler de `vet_app` rolüyle çalışır.
- Politikalar arası özyinelemeyi kırmak için bazı yardımcı fonksiyonlar `SECURITY DEFINER`'dır (V11, V30). Bunlar dikkatle sınırlı tutulmalıdır.
- Zamanlanmış görevler (aşı hatırlatma, abonelik yenileme) organizasyonları tek tek dolaşır ve her biri için ayrı tenant bağlamı kurar; RLS delinmez.

## Değerlendirilen alternatifler

- **Yalnız uygulama katmanında filtre:** tek eksik koşul sızıntı demektir.
- **Tenant başına şema / veritabanı:** daha güçlü ayrım, ama migration ve bağlantı yönetimi tenant sayısıyla büyür.

## Kodda nerede

- `common/tenant/TenantContext.java`, `common/tenant/TenantAwareTransactionManager.java`, `common/tenant/TenantTransactionManagerConfig.java`
- `auth/security/JwtAuthenticationFilter.java` (`resolveActiveClinicId`)
- `common/api/GlobalExceptionHandler.java` (404 eşlemesi)
- Migration'lar: `V1__baseline.sql` (politikalar), `V2`–`V6` (platform), `V8`–`V12` (klinik grubu), `V17`–`V19` (oturum öncesi fonksiyonlar)
- Testler: `tenant/TenantRlsIT.java` ve modüllerdeki "başka organizasyon 404" testleri
