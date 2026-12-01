# ADR-0011: Test stratejisi: gerçek PostgreSQL'de entegrasyon, desenlere birim testi

- **Durum:** Kabul edildi

## Bağlam

Proje dokümanı otomatik birim ve entegrasyon testleri istiyor; özellikle tenant izolasyonu ve şubeler arası yetkilendirme test edilmeli. Kritik kurallar veritabanında (RLS, `EXCLUDE`, trigger'lar; [ADR-0004](0004-tenant-izolasyonu-rls.md), [ADR-0005](0005-kritik-kurallar-veritabaninda.md)). Bu kurallar sahte (mock) veritabanıyla ya da H2 gibi gömülü bir veritabanıyla doğrulanamaz. RLS yalnız `NOBYPASSRLS` rolüyle bağlanıldığında çalışır.

## Karar

- **İki test türü** (JUnit 5, `apps/api/src/test/java`):
  - **Entegrasyon testleri (`*IT`):** Spring Boot uygulaması + MockMvc + gerçek PostgreSQL 17. HTTP isteği uçtan uca gider: filtre zinciri, `@PreAuthorize`, servis, repository, RLS, trigger.
  - **Birim testleri (`*Test`):** veritabanısız, saf Java. Tasarım desenleri ve hesap kuralları: `EncounterFlowTest`, `EncounterStepTest` (Template Method), `VaccineScheduleFactoryTest`, `VaccineDraftFactoryTest`, `VaccineScheduleCalculatorTest` (Factory Method), `CommissionPolicySelectorTest`, `FefoAllocationStrategyTest`, `RoleGrantPolicyTest` (Strategy/politika), `PushChannelTest`, `ExpoPushGatewayTest`, `NotificationDispatcherTest` (Adapter, Observer), `PortalVaccineScheduleMapperTest`, `LinePricingTest`, `SlotCalculatorTest`, `OccupancyCalculatorTest`, `JwtTokenServiceTest`, `JwtAuthenticationFilterTest`.
- **Gerçek veritabanı, her koşuda sıfırdan.** `PostgresContainerSupport` her test JVM'inde geçici bir `vet_it_<rastgele>` veritabanı açar, `vet_app` rolünü kurar, tüm Flyway migration'larını yönetici kullanıcıyla uygular ve uygulamayı **`vet_app` rolüyle** bağlar. JVM kapanırken veritabanı silinir. `VET_IT_URL` verilmişse (yerel Docker PostgreSQL; `scripts/gradle.mjs` bunu `localhost:5432` olarak ayarlar) o sunucu, verilmemişse Testcontainers (`postgres:17-alpine`) kullanılır. İkisi de yoksa IT'ler atlanır.
- **Test yardımcıları.** `ApiTestSupport` gerçek giriş yapıp token alır ve MockMvc ile JSON çağrıları yapar. Her modülün test verisi kendi `*TestData` sınıfındadır (`TenantTestData`, `ClinicalTestData`, `BillingTestData`, `PortalTestData` …); sabit UUID önekleri çakışmaz.
- **Zorunlu senaryolar.** Her FG gereksinimi için en az bir IT; başka organizasyonun kaydına kimlikle erişim **404**; yetkisiz rol **403**; doğrulama hatası **400** (Türkçe mesaj). Tüm tenant tablolarının RLS'i ayrıca taranır (`AllTablesTenantIsolationIT`).
- **Eşzamanlılık testleri.** Paralel iş parçacıklarıyla (`ExecutorService`, `CountDownLatch`; doğrudan SQL gereken testlerde gerçek bağlantı havuzu `pooledVetAppDataSource`): aynı hekime çakışan randevu, son stok birimi için eşzamanlı fatura kesimi, eşzamanlı stok tüketimi, eşzamanlı aşı hatırlatma görevi, portalda aynı saate eşzamanlı talep, hasta numarası tekilliği.
- **Web testleri.** Vitest: `apps/web/src/components/admin/pricing.test.ts` (fiyat formülünün backend ile ortak vektörlerle eşliği), `apps/web/src/lib/format.test.ts`.
- **Çalıştırma.** `npm run test:api` (`node scripts/gradle.mjs test`) JDK 21'i bulur ve IT değişkenlerini ayarlar. CI (`.github/workflows/ci.yml`) aynı testleri gerçek PostgreSQL servisiyle, web için tip denetimi + lint + Vitest + derlemeyle çalıştırır.

## Gerekçe

- Kuralların asıl yeri veritabanı olduğu için onları kanıtlamanın tek güvenilir yolu gerçek PostgreSQL'dir.
- Uygulamanın kullandığı rolle bağlanmak, RLS'in testte de etkin olduğunu garanti eder. Yönetici rolüyle çalışan test, izolasyon hatasını gizlerdi.
- Her koşuda boş veritabanı: testler birbirinin verisine bağımlı kalmaz, migration zinciri her seferinde baştan doğrulanır.
- Desenlerin birim testleri hızlıdır ve desenin sözleşmesini (sabit iskelet, kanca, seçim kuralı) veritabanından bağımsız gösterir.

## Sonuçlar ve ödünleşimler

- Entegrasyon testleri birim testlerden yavaştır ve Docker'da PostgreSQL gerektirir.
- Mobil uygulama ve web ekranları için otomatik UI testi yoktur; portal davranışı `OwnerPortalIT` ile API düzeyinde test edilir.
- Bildirimler arka planda gönderildiği için ilgili IT'ler sonucu kısa süre bekleyerek doğrular.

## Kodda nerede

- `apps/api/src/test/java/org/codeflow/veterineryproject/common/test/PostgresContainerSupport.java`, `ApiTestSupport.java`, `*TestData.java`
- `apps/api/src/test/java/org/codeflow/veterineryproject/**/*IT.java`, `**/*Test.java`
- `apps/api/src/test/resources/billing/pricing-vectors.json`
- `scripts/gradle.mjs`, `.github/workflows/ci.yml`, `apps/api/docs/DEVELOPMENT.md`
- Sonuçlar: [test-report.md](../test-report.md)
