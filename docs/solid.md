# SOLID ve nesne yönelimli tasarım

Her ilke için kodda nerede ve nasıl uygulandığı aşağıdadır. Paket yolları `apps/api/src/main/java/org/codeflow/veterineryproject/` altındadır. Desenlerin sınıf diyagramları [architecture.md](architecture.md) dosyasındadır.

## S: Tek Sorumluluk (Single Responsibility)

Bir sınıfın değişmek için tek bir sebebi olmalı.

| Sınıf | Paket | Tek sorumluluğu | Değişme sebebi |
|---|---|---|---|
| `BillingController` | `billing/controller` | HTTP: yol, `@PreAuthorize`, `X-Clinic-Id` başlığı, istek doğrulama | API sözleşmesi |
| `BillingService` | `billing/service` | Satış iş akışı: taslak, kesim, tahsilat, denetim izi, olay | Satış kuralı |
| `BillingJdbcRepository` | `billing/repository` | SQL (JdbcTemplate) | Şema / sorgu |
| `LinePricing` | `billing/service` | Satır fiyatlama formülü (`price`, `totals`), saf fonksiyon | KDV / indirim kuralı |
| `InvoicePdfRenderer` | `billing/pdf` | PDF çizimi (`render`) | Fatura görünümü |
| `StockLedger` | `inventory/service` | Stok hareketinin tek yazma yolu (DRAFT → POSTED) | Hareket kaydı biçimi |
| `AuditRecorder` | `common/audit` | Denetim izine kayıt (`record`) | Denetim politikası |
| `GlobalExceptionHandler` | `common/api` | İstisna ve DB hatası → HTTP yanıtı (Türkçe) | Hata eşlemesi |

Bu ayrım bütün modüllerde aynıdır: `<modül>/{controller, service, repository, dto, model}`. SQL yalnız repository'dedir. Servisler `JdbcTemplate` kullanmaz. Entity API'den dönmez, yanıtlar `record` DTO'lardır. İki istisna var: `AppointmentController` yalnız `AppointmentJdbcRepository.Filter` kaydını (bir değer nesnesi) kullanır, `ClinicGroupController` ise salt okuma için `ClinicGroupRepository`'yi doğrudan çağırır.

Stok modülünde de sorumluluk okumaya ve yazmaya göre bölünmüştür: `StockQueryService` (stok, uyarılar, hareket listesi), `StockMovementService` (giriş, sayım, transfer), `StockConsumptionService` (muayene, aşı ve faturadan FEFO çıkışı).

## O: Açık/Kapalı (Open/Closed)

Yeni davranış, mevcut kodu değiştirmeden yeni sınıf ekleyerek gelir.

- **Yeni muayene türü:** `encounter/workflow` altında yeni bir `EncounterFlow` alt sınıfı (ör. `SurgeryEncounterFlow`). Kancaları (`steps`, `fieldsFor`, `requiredFor`, `onStepCompleted`, `beforeClose`) ezer. İskelet metotlar `final` olduğu için (`previousOf`, `completeStep`, `close`, `describe`) akış algoritması değişmez. Akış `EncounterFlows` bileşenine eklenir.
- **Yeni bildirim kanalı:** `NotificationChannel` arayüzünü uygulayan bir Spring bileşeni (ör. SMS). `NotificationChannelRegistry` kanalları `List<NotificationChannel>` olarak kendiliğinden toplar. `NotificationService` kanal döngüsü değişmez:

  ```java
  // notification/service/NotificationService.java
  for (NotificationChannel channel : channels.channelsFor(message.type())) {
      if (!channel.supports(recipient)) {
  ```

- **Yeni bildirim türü:** `NotificationEventHandler<E>` uygulayan bir bileşen. `NotificationEventListener` handler'ları `eventType()`'a göre eşler. Olayı yayınlayan servis değişmez.
- **Yeni hayvan türü:** `AbstractSpeciesScheduleFactory`'den türeyen yeni bir fabrika (`defaultSchedule`, `minimumFirstDoseAgeDays`). `VaccineScheduleFactories#forSpecies` seçer.
- **Yeni komisyon yöntemi:** yeni bir `CommissionPolicy` + seçici kuralı (`CommissionPolicySelector`). `BillingService` kesim akışı değişmez.

## L: Liskov Yerine Geçme (Liskov Substitution)

Alt tür, üst türün beklendiği her yerde davranışı bozmadan kullanılabilmeli.

- **`EncounterFlow` alt sınıfları:** `EncounterStep#execute(current, input, flow)` hangi akış verilirse verilsin aynı sözleşmeyle çalışır. Alt sınıflar yalnız kancaları değiştirir; sıra denetimi, zorunlu alan denetimi ve kapatma kuralı üst sınıfta `final`'dır. `EncounterFlows#forType` tanımsız türde `GeneralEncounterFlow`'a düşer.
- **`EncounterStep<I>` alt sınıfları:** `AdmissionStep`, `ExaminationStep`, `DiagnosisStep`, `PlanStep`, `CloseStep` aynı `execute` sırasını kullanır. Hiçbiri kapalı muayene kontrolünü ya da geçiş kontrolünü atlayamaz.
- **`GenericVaccineScheduleFactory`:** hazır takvimi olmayan tür için boş taslak döner (`defaultSchedule()` → `List.of()`). Çağıran özel durum kontrolü yazmaz.
- **`NoCommissionPolicy` / `PlatformRuleCommissionPolicy`:** ikisi de `CommissionPolicy` sözleşmesine uyar (`code()`, `chargesCommission()`); fatura kesimi hangisinin seçildiğini bilmeden çalışır.
- **`DisabledPushGateway`:** push kapalıyken `ExpoPushGateway` yerine geçer. Sözleşmedeki hata türünü (`PushGatewayException`) fırlatır; `PushChannel` bunu diğer hatalar gibi FAILED gönderim kaydına çevirir.

## I: Arayüz Ayrımı (Interface Segregation)

İstemci kullanmadığı metotlara bağımlı olmamalı.

| Arayüz | Paket | Metotlar | Kullanan |
|---|---|---|---|
| `NotificationChannel` | `notification/channel` | `type`, `supports`, `deliver` | `NotificationService` |
| `NotificationEventHandler<E>` | `notification/event` | `eventType`, `compose` | `NotificationEventListener` |
| `PushGateway` | `notification/push` | `send` | `PushChannel` |
| `LotAllocationStrategy` | `inventory/allocation` | `allocate` | `StockLedger` |
| `CommissionPolicy` / `CommissionPolicySelector` | `commission/policy` | `code`, `chargesCommission` / `select` | `CommissionService` |
| `FileStorage` | `common/storage` | `provider`, `store`, `open`, `delete` | `AttachmentService` |

Repository'ler de dar tutulmuştur. Bildirim modülünde tek bir büyük repository yerine `NotificationJdbcRepository`, `NotificationPreferenceRepository`, `NotificationRecipientRepository`, `PushDeviceRepository` ve `VaccineReminderRepository` vardır. Her servis yalnız ihtiyaç duyduğunu enjekte eder.

## D: Bağımlılığın Tersine Çevrilmesi (Dependency Inversion)

Üst seviye modüller somut sınıflara değil soyutlamalara bağlıdır. Bağımlılıklar constructor injection ile verilir.

- **Push:** `PushChannel`, `private final PushGateway gateway` alanına bağlıdır, HTTP'yi bilmez. `PushGatewayConfig` yapılandırmaya göre `ExpoPushGateway` ya da `DisabledPushGateway` üretir. Testlerde sahte uygulama verilir (`PushChannelTest`).
- **Kanallar:** `NotificationService` somut `EmailChannel`, `InAppChannel`, `PushChannel` sınıflarını değil `NotificationChannelRegistry` üzerinden `NotificationChannel` arayüzünü kullanır.
- **Stok ayırma:** `StockLedger`, `private final LotAllocationStrategy allocation` alanına bağlıdır. Somut kural `FefoAllocationStrategy`'dir ve DB'siz test edilir (`FefoAllocationStrategyTest`).
- **Komisyon:** `CommissionService`, `CommissionPolicySelector` arayüzüne bağlıdır. Somut seçici `SubscriptionCommissionPolicySelector`'dır (TRIAL → `NoCommissionPolicy`, diğerleri → `PlatformRuleCommissionPolicy`).
- **Dosya depolama:** `AttachmentService`, `FileStorage` arayüzüne bağlıdır. Bugün `LocalDiskFileStorage` kullanılır; nesne depolamaya geçiş servisi değiştirmez.
- **Tenant bağlamı:** Servisler organizasyon kimliğini istekten almaz. `JwtAuthenticationFilter` bağlamı `TenantContext`'e yazar, `TenantAwareTransactionManager` her transaction başında veritabanına aktarır. İş kodu RLS ayrıntısına bağımlı değildir.

## Diğer nesne yönelimli ilkeler

- **Kalıtım yerine bileşim:** `StaffManagementService` (`user/service`) `UserService`'i miras almaz, sarar (Decorator). Yetki verme kurallarını `RoleGrantPolicy`'ye, limit kontrolünü `PlanLimitService`'e devreder. `UserService` bu kuralları bilmez.
- **Kapsülleme:** `StockLedger` paket görünürlüklüdür (`class StockLedger`). Stok yalnız `inventory/service` servisleri üzerinden yazılır. `TenantContext` `final` sınıftır ve yalnız statik metotlar (`set`, `setPlatformAdmin`, `get`, `require`, `clear`) sunar.
- **Değer nesneleri:** DTO'lar ve iç modeller değişmez `record`'lardır (ör. `RoleGrantPolicy.Caller`, `PushMessage`, `StockBucket`, `DomainEvents` içindeki olaylar).
- **Saf iş kuralları:** `LinePricing`, `SlotCalculator`, `OccupancyCalculator`, `VaccineScheduleCalculator`, `RoleGrantPolicy`, `FefoAllocationStrategy` veritabanına dokunmaz ve birim testleriyle doğrulanır.
