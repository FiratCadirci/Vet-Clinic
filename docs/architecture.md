# VetClinic: Mimari ve tasarım dokümanı

Grup 16 · Veteriner klinik, hasta hayvan, aşı, randevu, stok ve çok şubeli işletme yönetim platformu

İlgili dokümanlar:
- [Gereksinimler ve izlenebilirlik](requirements.md)
- [Mimari karar kayıtları (ADR)](adr/README.md)
- [SOLID ve nesne yönelimli tasarım](solid.md)
- [ER diyagramı](er-diagram.md) ve [rol / yetki matrisi](permission-matrix.md) (veritabanından üretilir)
- [API dokümanı (OpenAPI)](openapi.json); çalışan sistemde `http://localhost:3000/swagger-ui.html`
- [Test raporu](test-report.md)

> Diyagramlardaki sınıf, metot, tablo ve dosya adları kodla birebir aynıdır. Java sınıfları `apps/api/src/main/java/org/codeflow/veterineryproject/` altında, migration'lar `apps/api/src/main/resources/db/migration/` altındadır. Kısa olsun diye diyagramlarda paket öneki (`org.codeflow.veterineryproject.`) yazılmaz. Diyagramlar yalnız anlatılan konuyla ilgili alan ve metotları gösterir.

---

## 1. Sistem bağlamı

Sistem **katmanlı modüler monolit** olarak tasarlandı ([ADR-0001](adr/0001-katmanli-moduler-monolit.md)). Tek bir Spring Boot uygulaması var ([ADR-0002](adr/0002-spring-boot-java21.md)). Her iş alanı kendi Java paketinde durur. Üç istemci aynı REST API'yi kullanır.

```mermaid
flowchart LR
  subgraph Istemciler["İstemciler (TypeScript)"]
    W["Klinik web paneli<br/>React 19 + Mantine + TanStack Query"]
    P["Platform yönetim paneli<br/>(aynı web uygulaması, /platform)"]
    M["Hayvan sahibi mobil<br/>Expo / React Native"]
  end
  subgraph Backend["Backend: Spring Boot 3 / Java 21 (modüler monolit)"]
    direction TB
    SEC["Güvenlik filtreleri<br/>JwtAuthenticationFilter · OwnerAuthenticationFilter ·<br/>PlatformAuthenticationFilter → TenantContext"]
    CTRL["Controller'lar (@PreAuthorize + Permission)<br/>AccessAuditInterceptor"]
    SRV["Servisler (@Transactional)<br/>TenantAwareTransactionManager → set_config"]
    REPO["JdbcTemplate repository'leri"]
    EV(("DomainEvents<br/>ApplicationEventPublisher"))
    SEC --> CTRL --> SRV --> REPO
    SRV -.-> EV
  end
  DB[("PostgreSQL 17 · şema vet<br/>FORCE RLS · vet_app rolü<br/>EXCLUDE / trigger kuralları")]
  MAIL["SMTP (Mailpit)"]
  PUSH["Expo Push API"]
  FS["Dosya deposu<br/>STORAGE_ROOT"]
  W & P -- "HTTPS / REST + JWT" --> SEC
  M -- "HTTP(S) / REST + OWNER JWT" --> SEC
  REPO -- "JDBC (vet_app)" --> DB
  SRV --> FS
  EV -. "AFTER_COMMIT" .-> MAIL
  EV -. "AFTER_COMMIT" .-> PUSH
```

| Aktör | Arayüz | API öneki | Token türü |
|---|---|---|---|
| Klinik personeli (4 rol) | Klinik web | `/api/v1/**`, `/api/auth/**` | `TENANT_ACCESS` |
| Platform yöneticisi | Platform web | `/api/platform/**` | `PLATFORM_ACCESS` |
| Hayvan sahibi | Mobil | `/api/portal/**` | `OWNER_ACCESS` |
| Zamanlayıcı | — | `VaccineReminderJob` (09:00), `SubscriptionRenewalJob` (01:00) | — |

### 1.1 Katmanlar

Her modül aynı paket düzenini izler: `<modül>.controller`, `.service`, `.repository`, `.dto`, `.model`. Desen sınıfları modülün kendi alt paketindedir (`encounter.workflow`, `vaccine.factory`, `commission.policy`, `inventory.allocation`, `notification.channel`, `notification.push`, `notification.event`).

| Katman | Sorumluluk | Kural | Örnek |
|---|---|---|---|
| Sunum (Controller) | HTTP uç noktası, `@Valid` doğrulama, yetki (`@PreAuthorize`) | Yalnız servis çağırır; entity döndürmez, `record` DTO döner | `BillingController`, `AnimalController` |
| Uygulama servisi | İş kuralı, transaction sınırı, denetim izi, olay yayınlama | SQL yazmaz; okumalar da `@Transactional(readOnly = true)` | `BillingService.issue`, `AppointmentService.create` |
| Alan modeli / desenler | Saf iş mantığı, DB'siz birim testli | Çerçeveden bağımsız | `EncounterFlow`, `VaccineScheduleFactory`, `FefoAllocationStrategy`, `LinePricing`, `SlotCalculator` |
| Veri erişimi (Repository) | SQL ve satır eşlemesi | Tüm SQL burada; tenant filtresini RLS uygular | `AppointmentJdbcRepository`, `BillingJdbcRepository` |
| Veritabanı | RLS, kısıtlar, trigger'lar | Kritik kurallar burada garanti edilir ([ADR-0005](adr/0005-kritik-kurallar-veritabaninda.md)) | `ex_appointments_vet_no_overlap`, `vet.post_invoice_inventory_and_commission` |

```mermaid
flowchart TB
  F["Filtre<br/>JwtAuthenticationFilter<br/>TenantContext.set"] --> C["Controller<br/>@PreAuthorize(Permission.X)"]
  C --> S["Service<br/>@Transactional"]
  S --> D["Alan / desen sınıfları<br/>(saf Java)"]
  S --> R["Repository<br/>JdbcTemplate"]
  S -. "publishEvent" .-> E["DomainEvents"]
  TM["TenantAwareTransactionManager<br/>doBegin → set_config"] -. "transaction başında" .-> DB
  R --> DB[("PostgreSQL<br/>RLS politikaları")]
  S -. "hata" .-> G["GlobalExceptionHandler<br/>404 / 409 / 422 / 400"]
```

---

## 2. UML bileşen diyagramı (Component)

Bileşenler gerçek Java paketleridir. Oklar `import` bağımlılıklarıdır (koddan çıkarıldı: `grep "^import org.codeflow.veterineryproject.<modül>"`). Bütün modüller `common` (tenant, hata, sayfalama, denetim, olaylar) ve `auth` (`Permission` sabitleri) paketlerini kullanır; okları sade tutmak için çizilmedi. `auth` yalnız `common` ve `user` paketlerine bağlıdır.

```mermaid
flowchart LR
  subgraph Ortak["common + auth"]
    COMMON["common<br/>«TenantContext, TenantAwareTransactionManager,<br/>GlobalExceptionHandler, AuditRecorder,<br/>DomainEvents, SequenceCounterRepository, FileStorage»"]
    AUTH["auth<br/>«JwtTokenService, Permission,<br/>güvenlik filtreleri»"]
  end
  ORGN["organization<br/>«ClinicSignupService»"]
  CLIN["clinic<br/>«BranchService, ClinicService»"]
  USER["user<br/>«UserService, StaffManagementService,<br/>RoleGrantPolicy, VeterinarianService»"]
  STAFF["staff<br/>«StaffInvitationService,<br/>WorkingHoursService»"]
  CLIENT["client"]
  ANIMAL["animal"]
  PATIENT["patient"]
  APPT["appointment<br/>«AppointmentService,<br/>AvailabilityService»"]
  ENC["encounter<br/>«EncounterService, EncounterFlow»"]
  PRES["prescription"]
  VAC["vaccine<br/>«VaccinationService,<br/>VaccineScheduleFactory»"]
  INV["inventory<br/>«StockConsumptionService,<br/>LotAllocationStrategy»"]
  PROD["product"]
  CAT["catalog"]
  BILL["billing<br/>«BillingService»"]
  COMM["commission<br/>«CommissionService,<br/>CommissionPolicySelector»"]
  SUB["subscription<br/>«PlanLimitService»"]
  PLAT["platform"]
  NOTIF["notification<br/>«NotificationEventListener,<br/>NotificationChannel, PushGateway»"]
  PORTAL["portal<br/>«OwnerAuthService,<br/>OwnerOrganizations»"]
  REP["report<br/>«DashboardService, ReportService»"]
  AUDIT["audit<br/>«AccessAuditInterceptor»"]
  SEARCH["search"]

  AUTH --> USER
  USER --> SUB
  STAFF --> USER
  STAFF --> SUB
  ORGN --> SUB
  CLIN --> SUB
  PLAT --> SUB
  ENC --> USER
  PRES --> ENC
  PRES --> USER
  VAC --> ENC
  VAC --> INV
  VAC --> USER
  APPT --> ENC
  APPT --> VAC
  BILL --> INV
  BILL --> COMM
  REP --> INV
  PORTAL --> APPT
  PORTAL --> VAC
  PORTAL --> NOTIF

  APPT -. "olay" .-> EVT(("common.event<br/>DomainEvents"))
  ENC -. "olay" .-> EVT
  VAC -. "olay" .-> EVT
  INV -. "olay" .-> EVT
  BILL -. "olay" .-> EVT
  STAFF -. "olay" .-> EVT
  EVT -. "@TransactionalEventListener" .-> NOTIF
```

- Kesikli oklar derleme zamanı bağımlılığı değildir: yayınlayan modül `notification` paketini tanımaz. Olay record'ları `common.event.DomainEvents` içindedir. Bu yüzden `notification` iş modüllerine değil, yalnız `common` ve `auth`'a bağlıdır (DIP).
- `animal`, `client`, `patient`, `catalog`, `product`, `commission`, `subscription`, `audit`, `search` başka iş modülüne bağlı değildir.
- `appointment → encounter` ve `appointment → vaccine` bağımlılığı yalnız randevunun klinik özetinden gelir (`AppointmentClinicalService`). Böylece `vaccine → encounter` yönüyle döngü oluşmaz.
- `lab`, `imaging`, `medication` paketlerinde yalnız şemayı belgeleyen `@Entity` sınıfları vardır; ilk sürümde API'leri yoktur.

---

## 3. UML dağıtım diyagramı (Deployment)

`docker compose --profile app up -d --build` ile kurulan tam sistem (`docker-compose.yml`). Geliştirmede yalnız `db` ve `mail` konteynerleri çalışır; API (`npm run api`) ve web (`npm run web`) yerelde çalışır.

```mermaid
flowchart TB
  subgraph Cihazlar["Kullanıcı cihazları"]
    BR["«device» Tarayıcı<br/>klinik + platform paneli"]
    PH["«device» Akıllı telefon<br/>Expo uygulaması"]
  end
  subgraph Sunucu["«execution environment» Docker sunucusu"]
    CAD["«container» https<br/>caddy:2-alpine · tls internal + HSTS · :8443"]
    WEB["«container» web<br/>nginx:1.29-alpine · React dist · :8080<br/>/api → api:3000"]
    API["«container» api<br/>eclipse-temurin:21-jre · Spring Boot · :3000<br/>Flyway migration'ları (FLYWAY_USER=vet)"]
    DBC["«container» db<br/>postgres:17 · :5432<br/>veterinery + vet_app (dev-setup.sql)"]
    MAI["«container» mail<br/>axllent/mailpit · SMTP :1025 · UI :8025"]
    VOL1[("«volume» dbdata")]
    VOL2[("«volume» uploads<br/>/app/storage")]
    VOL3[("«volume» caddydata")]
  end
  EXPO["«external» Expo Push API"]
  BR -- "HTTPS" --> CAD
  CAD -- "HTTP reverse_proxy" --> WEB
  WEB -- "HTTP /api" --> API
  PH -- "HTTP(S) REST" --> API
  API -- "JDBC · vet_app (RLS)" --> DBC
  API -- "SMTP" --> MAI
  API -- "HTTPS (PUSH_ENABLED=true)" --> EXPO
  DBC --- VOL1
  API --- VOL2
  CAD --- VOL3
```

- API, uygulama sorgularını RLS'e tabi `vet_app` rolüyle (`NOBYPASSRLS`) çalıştırır. Migration'ları yönetici kullanıcı (`FLYWAY_USER`) uygular.
- Yedekleme: `npm run db:backup` / `npm run db:restore` (`scripts/db-backup.mjs`, `pg_dump` / `pg_restore`).

---

## 4. Çok kiracılık (multi-tenancy) ve RLS

Ayrıntılı gerekçe: [ADR-0004](adr/0004-tenant-izolasyonu-rls.md), token türleri: [ADR-0010](adr/0010-jwt-uc-token-turu.md).

- **Tenant = organizasyon** (`organization_id`). Şube = `clinic` (`clinic_id`). Şubeler bir **klinik grubuna** (`clinic_groups`) bağlıdır.
- **Tenant kimliği yalnız JWT'den gelir.** `JwtAuthenticationFilter` token'ı çözer, `X-Clinic-Id` başlığının token'daki `clinics` listesinde olduğunu denetler (değilse 403) ve `TenantContext.set(organizationId, userId, clinicId)` çağırır.
- **Her transaction başında** `TenantAwareTransactionManager.doBegin` bağlamı veritabanı oturumuna yazar: `select set_config('app.organization_id', ?, true)` (ayrıca `app.user_id`, `app.clinic_id`). `true` parametresi değeri yalnız o transaction için geçerli kılar; bağlantı havuzunda sızıntı olmaz.
- **Tüm tablolarda `FORCE ROW LEVEL SECURITY` açıktır.** Politikalar `current_setting('app.organization_id')` ile satırı süzer. Bağlam yoksa hiçbir satır dönmez (varsayılan reddet). Bu yüzden okumalar da `@Transactional(readOnly = true)` içindedir.
- **Klinik grubu paylaşımı:** aynı gruptaki kardeş şubeler, kullanıcının yetkisi varsa birbirinin kaydını görür (`vet.current_user_has_clinic_group_access`, `vet.clinics_in_same_group`; V8–V12). Başka grup ya da organizasyon kaydı görünmez.
- **Başka tenant'ın kaydı ID ile istenirse 404 döner.** RLS satırı göstermediği için repository boş döner, servis `EntityNotFoundException` fırlatır. Kaydın varlığı bile sızdırılmaz.
- **Oturum öncesi işler** (giriş, kayıt, davet kabulü, sahip hesabı) `SECURITY DEFINER` fonksiyonlarla yapılır (ör. `vet.register_clinic`, `vet.portal_link_owner_cards`).

```mermaid
sequenceDiagram
  autonumber
  participant C as Web istemcisi
  participant F as JwtAuthenticationFilter
  participant J as JwtTokenService
  participant TC as TenantContext
  participant CT as AnimalController
  participant S as AnimalService
  participant TM as TenantAwareTransactionManager
  participant R as AnimalJdbcRepository
  participant DB as PostgreSQL (RLS)
  participant G as GlobalExceptionHandler
  C->>F: GET /api/v1/animals/{id} (Bearer JWT, X-Clinic-Id)
  F->>J: parseAccessToken(token)
  J-->>F: AccessTokenPayload (typ TENANT_ACCESS, organizationId, userId, clinicIds, permissions)
  F->>F: resolveActiveClinicId(X-Clinic-Id, clinicIds)
  alt şube token'da yok
    F-->>C: 403 FORBIDDEN
  end
  F->>TC: set(organizationId, userId, clinicId)
  F->>CT: get(id) [@PreAuthorize clients.read]
  CT->>S: get(id) [@Transactional(readOnly = true)]
  S->>TM: doBegin()
  TM->>DB: select set_config('app.organization_id', ?, true) (+ user_id, clinic_id)
  S->>R: findById(id)
  R->>DB: select ... from vet.animals where id = ?
  DB->>DB: tenant_isolation politikası:<br/>organization_id = current_setting('app.organization_id')
  alt başka organizasyon / başka klinik grubu
    DB-->>R: 0 satır
    R-->>S: Optional.empty()
    S-->>G: EntityNotFoundException
    G-->>C: 404 Hasta bulunamadı
  else kendi kaydı
    DB-->>R: satır
    S-->>CT: AnimalResponse
    CT-->>C: 200
  end
  F->>TC: clear() (finally)
```

Hayvan sahibi isteklerinde `OwnerAuthenticationFilter` `OWNER_ACCESS` token'ını çözer. `OwnerOrganizations`, sahibin bağlı olduğu her organizasyon için `TenantContext.withTenant(organizationId, appUserId, null)` ile ayrı bir bağlam ve transaction açar; sahip RLS politikaları (`owner_select_*`) yalnız ona bağlı hayvanları gösterir ([ADR-0012](adr/0012-hayvan-sahibi-global-hesap.md)). Platform isteklerini ayrı güvenlik zinciri (`PlatformSecurityConfig`, `@Order(1)`) ve `PlatformAuthenticationFilter` karşılar.

---

## 5. UML kullanım durumu diyagramları (Use Case)

Senaryoların adım adım açıklaması: [requirements.md §3](requirements.md#3-kullanım-senaryoları). Rol yetkileri: [permission-matrix.md](permission-matrix.md).

### 5.1 Klinik personeli (web paneli)

```mermaid
flowchart LR
  REC(["Resepsiyon"])
  VET(["Veteriner hekim"])
  ADM(["Klinik / şube yöneticisi"])

  subgraph Klinik["VetClinic: klinik web paneli"]
    direction TB
    UC1(Sahip ve hasta kaydı)
    UC2(Randevu oluştur / onayla / ertele / iptal / gelmedi)
    UC3(Muayene yürüt: kabul → inceleme → tanı → plan → kapatma)
    UC4(Reçete ve ek dosya ekle)
    UC5(Aşı uygula)
    UC6(Aşı protokolü üret ve onayla)
    UC7(Stok girişi / sayım / transfer)
    UC8(Fatura taslağı ve kesim)
    UC9(Tahsilat, PDF fatura)
    UC10(Personel davet et, rol ata)
    UC11(Şube, hizmet, çalışma saati yönet)
    UC12(Raporlar, denetim izi, bildirim kayıtları)
    UC13(Abonelik paketini seç / öde)
  end

  REC --- UC1 & UC2 & UC7 & UC8 & UC9
  VET --- UC1 & UC2 & UC3 & UC4 & UC5 & UC6
  ADM --- UC10 & UC11 & UC12 & UC13
  UC5 -. "«include» stoktan düş (FEFO)" .-> UC7
  UC8 -. "«include» stok düşümü + komisyon" .-> UC7
  UC3 -. "«extend» randevuyu tamamla" .-> UC2
```

> Klinik yöneticisi personelin bütün yetkilerine sahiptir. Şube yöneticisi abonelik, şube açma ve klinik yöneticisi rolü verme dışındaki yönetim işlerini yapar.

### 5.2 Hayvan sahibi, platform yöneticisi ve sistem

```mermaid
flowchart LR
  OWN(["Hayvan sahibi (mobil)"])
  PLA(["Platform yöneticisi"])
  SYS(["Zamanlayıcı"])

  subgraph Mobil["VetClinic: mobil uygulama (/api/portal)"]
    direction TB
    UM0(Hesap aç / giriş: kartlar e-posta + telefonla bağlanır)
    UM1(Hayvan profilleri ve ziyaret özetleri)
    UM2(Aşı takvimini görüntüle)
    UM3(Randevu talep et / iptal et)
    UM4(Bildirimler, faturalar, klinik iletişim)
  end
  subgraph Platform["VetClinic: platform paneli (/api/platform)"]
    direction TB
    UP1(Klinik aboneliklerini yönet)
    UP2(Paket ve komisyon kuralı yönet)
    UP3(Gelir / komisyon raporu)
  end
  subgraph Sistem["Zamanlanmış görevler"]
    direction TB
    US1(Aşı hatırlatması: VaccineReminderJob 09:00)
    US2(Abonelik süresi: SubscriptionRenewalJob 01:00)
  end

  OWN --- UM0 & UM1 & UM2 & UM3 & UM4
  PLA --- UP1 & UP2 & UP3
  SYS --- US1 & US2
  UM1 -. "«include» giriş" .-> UM0
  US1 -. "«include» bildirim (uygulama içi + e-posta + push)" .-> UM4
```

---

## 6. Tasarım desenleri ve UML sınıf diyagramları (Class)

Proje dokümanının istediği dört desen (Factory Method, Template Method, Observer, Repository) ve kodda gerekçesiyle kullanılan diğer desenler:

| Desen | Nerede | Çözdüğü sorun |
|---|---|---|
| Template Method | `encounter.workflow.EncounterFlow`, `EncounterStep` | Muayene adımlarının sırası sabit, türe göre zorunlu alanlar değişir (FG-C1, FG-C2) |
| Factory Method | `vaccine.factory.VaccineScheduleFactory` ve tür fabrikaları | Türe göre aşı protokolü taslağı ve hasta takvimi (FG-D1, FG-D4) |
| Strategy | `commission.policy.CommissionPolicy`, `inventory.allocation.LotAllocationStrategy`, `user.service.RoleGrantPolicy` | Komisyon yöntemi, lot seçimi (FEFO), yetki verme kuralı |
| Adapter + DIP | `notification.channel.NotificationChannel`, `notification.push.PushGateway`, `portal.model.PortalVaccineScheduleMapper` | Dış servisleri (SMTP, Expo) ve farklı veri biçimlerini tek arayüzde toplamak |
| Observer | `common.event.DomainEvents`, `notification.event.NotificationEventListener` | İş işlemi bildirim kanallarını tanımadan bildirim tetiklemek (FG-I1, FG-I4) |
| Decorator | `user.service.StaffManagementService` → `UserService` | Kullanıcı işlemlerine yetki ve limit kurallarını değiştirmeden eklemek (FG-A5, FG-K1) |
| Facade | `organization.service.ClinicSignupService`, `report.service.DashboardService` | Çok adımlı işlemi tek çağrıda sunmak |
| Repository | `*JdbcRepository` sınıfları | SQL'i servisten ayırmak |
| Interceptor | `audit.web.AccessAuditInterceptor` | Kayıt görüntülemelerini controller'lara dokunmadan denetim izine yazmak (FG-J4) |

### 6.1 Template Method: muayene akışı

`EncounterFlow` iskeleti `final` metotlarda sabitler (`previousOf`, `completeStep`, `close`, `describe`). Alt sınıflar yalnız kancaları ezer: `steps()`, `fieldsFor()`, `requiredFor()`, `onStepCompleted()`, `beforeClose()`. `EncounterStep.execute()` her adımın ortak sırasını sabitler: kapalı mı → geçiş akışa göre geçerli mi → `validate` → `apply` → akışın zorunlu alan denetimi. `EncounterFlows.forType()` muayene türüne göre akışı seçer.

```mermaid
classDiagram
  class EncounterFlow {
    <<abstract>>
    +code()* String
    +label()* String
    +encounterTypes()* Set~String~
    #steps() List~EncounterStatus~
    #fieldsFor(step) Set~FlowField~
    #requiredFor(step)* Set~FlowField~
    #onStepCompleted(step, encounter) List~String~
    #beforeClose(encounter) List~String~
    +previousOf(target) EncounterStatus
    +completeStep(step, after) List~String~
    +close(current) List~String~
    +describe() EncounterFlowResponse
  }
  class GeneralEncounterFlow
  class VaccinationVisitFlow {
    #steps() List~EncounterStatus~
    #onStepCompleted(step, encounter) List~String~
  }
  class EmergencyEncounterFlow {
    #onStepCompleted(step, encounter) List~String~
  }
  class SurgeryEncounterFlow {
    #beforeClose(encounter) List~String~
  }
  EncounterFlow <|-- GeneralEncounterFlow
  EncounterFlow <|-- VaccinationVisitFlow
  EncounterFlow <|-- EmergencyEncounterFlow
  EncounterFlow <|-- SurgeryEncounterFlow

  class EncounterStep~I~ {
    <<abstract>>
    +execute(current, input, flow) EncounterResponse
    #targetStatus()* EncounterStatus
    #stepName()* String
    #validate(current, input)
    #apply(current, input)* EncounterResponse
  }
  class AdmissionStep
  class ExaminationStep
  class DiagnosisStep
  class PlanStep
  class CloseStep
  EncounterStep <|-- AdmissionStep
  EncounterStep <|-- ExaminationStep
  EncounterStep <|-- DiagnosisStep
  EncounterStep <|-- PlanStep
  EncounterStep <|-- CloseStep

  class EncounterFlows {
    +forType(encounterType) EncounterFlow
    +describeAll() List~EncounterFlowResponse~
  }
  class FlowField {
    <<enumeration>>
    CHIEF_COMPLAINT
    HISTORY
    WEIGHT
    TEMPERATURE
    EXAMINATION_SUMMARY
    ASSESSMENT
    TREATMENT_PLAN
    PROCEDURES
    VET_NOTES
    +isFilledIn(encounter) boolean
  }
  class EncounterService {
    +startWalkIn(request) EncounterResponse
    +startFromAppointment(appointmentId, request) EncounterResponse
    +examination(id, request) EncounterResponse
    +diagnosis(id, request) EncounterResponse
    +plan(id, request) EncounterResponse
    +close(id, request) EncounterResponse
  }
  EncounterFlows o-- EncounterFlow : 4 akış
  EncounterStep ..> EncounterFlow : previousOf / completeStep / close
  EncounterFlow ..> FlowField
  EncounterService --> EncounterFlows
  EncounterService --> AdmissionStep
  EncounterService --> ExaminationStep
  EncounterService --> DiagnosisStep
  EncounterService --> PlanStep
  EncounterService --> CloseStep
```

| Akış (`code()`) | Adımlar | Özelleştirme |
|---|---|---|
| `GeneralEncounterFlow` | Kabul → İnceleme → Tanı → Plan | Varsayılan zorunlu alanlar |
| `VaccinationVisitFlow` | Kabul → İnceleme → Plan (tanı yok) | `steps()` ve `fieldsFor()` ezilir, adım uyarısı |
| `EmergencyEncounterFlow` | Dört adım | Kabulde az zorunlu alan, adım sonrası uyarılar |
| `SurgeryEncounterFlow` | Dört adım | Planda "uygulanan işlem" zorunlu, kapatma öncesi uyarı |

Yeni bir muayene türü yeni bir `EncounterFlow` alt sınıfıyla eklenir; `EncounterService` değişmez (OCP).

### 6.2 Factory Method: aşı takvimi

`VaccineScheduleFactory` iki ürün üretir: türün varsayılan protokol taslağı (`createDraft`, onaysız) ve onaylı protokollerden hastaya özel takvim (`create`). `AbstractSpeciesScheduleFactory.createDraft()` ortak işi yapar (doğrulama, sıralama); hangi serilerin üretileceğine alt sınıfların ezdiği fabrika metodu `defaultSchedule()` karar verir. `VaccineScheduleFactories.forSpecies()` türe uygun fabrikayı seçer, uymazsa `GenericVaccineScheduleFactory` kullanılır. Taslaklar hekim onayı olmadan (`approve`) aşı kaydında kullanılamaz (FG-D2).

```mermaid
classDiagram
  class VaccineScheduleFactory {
    <<interface>>
    +supports(speciesCode) boolean
    +create(animal, approvedProtocols, today) VaccineScheduleTemplate
    +createDraft() List~ProtocolDraft~
  }
  class AbstractSpeciesScheduleFactory {
    <<abstract>>
    #minimumFirstDoseAgeDays()* int
    #defaultSchedule()* List~ProtocolDraft~
    +createDraft() List~ProtocolDraft~
    +create(animal, approvedProtocols, today) VaccineScheduleTemplate
  }
  class DogVaccineScheduleFactory
  class CatVaccineScheduleFactory
  class RabbitVaccineScheduleFactory
  class BirdVaccineScheduleFactory
  class GenericVaccineScheduleFactory
  class VaccineScheduleFactories {
    +forSpecies(speciesCode) VaccineScheduleFactory
  }
  class ProtocolDraft {
    <<record>>
    code
    vaccineName
    firstDoseAgeDays
    doseCount
    doseIntervalDays
    boosterIntervalDays
  }
  class VaccineScheduleCalculator {
    +calculate(template, given, today)$ Result
  }
  class NextDoseCalculator {
    +compute(administered, protocol, doseNumber)$ Optional~LocalDate~
  }
  class VaccineProtocolService {
    +generate(request) List~ProtocolResponse~
    +approve(id) ProtocolResponse
    +templateFor(animalId) VaccineScheduleTemplate
    +scheduleFor(animalId) AnimalVaccineScheduleResponse
  }
  class VaccinationService {
    +record(request) VaccineRecordResponse
  }
  VaccineScheduleFactory <|.. AbstractSpeciesScheduleFactory
  AbstractSpeciesScheduleFactory <|-- DogVaccineScheduleFactory
  AbstractSpeciesScheduleFactory <|-- CatVaccineScheduleFactory
  AbstractSpeciesScheduleFactory <|-- RabbitVaccineScheduleFactory
  AbstractSpeciesScheduleFactory <|-- BirdVaccineScheduleFactory
  AbstractSpeciesScheduleFactory <|-- GenericVaccineScheduleFactory
  VaccineScheduleFactories o-- VaccineScheduleFactory
  AbstractSpeciesScheduleFactory ..> ProtocolDraft : üretir
  VaccineProtocolService --> VaccineScheduleFactories
  VaccineProtocolService ..> VaccineScheduleCalculator
  VaccinationService ..> NextDoseCalculator
```

### 6.3 Strategy: komisyon, lot seçimi ve yetki verme

**Komisyon (FG-K4).** `CommissionPolicySelector` organizasyonun abonelik durumuna göre stratejiyi seçer: deneme (`TRIAL`) → `NoCommissionPolicy`, diğerleri → `PlatformRuleCommissionPolicy`. `BillingService.issue` politikanın `code()` değerini faturaya yazar (`invoices.commission_policy`). Tutarı aynı UPDATE içinde trigger hesaplar (`vet.post_invoice_inventory_and_commission`, V28). Böylece kesim atomik kalır ([ADR-0008](adr/0008-komisyon-strategy.md)).

```mermaid
classDiagram
  class CommissionPolicy {
    <<interface>>
    +code() String
    +chargesCommission() boolean
  }
  class PlatformRuleCommissionPolicy {
    +CODE = "PLATFORM_RULE"
  }
  class NoCommissionPolicy {
    +CODE = "NO_COMMISSION"
  }
  class CommissionPolicySelector {
    <<interface>>
    +select(subscriptionStatus) CommissionPolicy
  }
  class SubscriptionCommissionPolicySelector {
    +select(subscriptionStatus) CommissionPolicy
  }
  class CommissionService {
    +currentPolicy() CommissionPolicy
  }
  class CommissionJdbcRepository {
    +currentSubscriptionStatus() String
  }
  class BillingService {
    +issue(id) InvoiceResponse
  }
  CommissionPolicy <|.. PlatformRuleCommissionPolicy
  CommissionPolicy <|.. NoCommissionPolicy
  CommissionPolicySelector <|.. SubscriptionCommissionPolicySelector
  SubscriptionCommissionPolicySelector --> PlatformRuleCommissionPolicy
  SubscriptionCommissionPolicySelector --> NoCommissionPolicy
  CommissionService --> CommissionPolicySelector
  CommissionService --> CommissionJdbcRepository
  BillingService --> CommissionService
```

**Lot seçimi (FG-F4).** `LotAllocationStrategy` çıkış miktarının hangi lotlardan karşılanacağına karar verir. Tek uygulama `FefoAllocationStrategy`: son kullanma tarihi en yakın lottan başlar, süresi geçmiş lotları atlar. `StockLedger` (paket içi sınıf) stratejiyi arayüz üzerinden kullanır; yeni bir yöntem (ör. FIFO) `StockLedger`'ı değiştirmeden eklenir.

```mermaid
classDiagram
  class LotAllocationStrategy {
    <<interface>>
    +allocate(buckets, quantity, today) List~LotAllocation~
  }
  class FefoAllocationStrategy {
    +allocate(buckets, quantity, today) List~LotAllocation~
  }
  class StockBucket {
    <<record>>
    lotId
    lotNumber
    expiresAt
    receivedAt
    available
  }
  class StockLedger {
    ~allocate(clinicId, locationId, product, quantity) List~LotAllocation~
  }
  class StockConsumptionService {
    +allocateFefo(clinicId, productId, quantity) List~LotAllocation~
    +consume(clinicId, productId, quantity, referenceType, referenceId) ConsumptionResult
  }
  class InvoiceLotAllocator {
    ~allocate(invoiceId, clinicId)
  }
  class InventoryJdbcRepository {
    +buckets(locationId, productId) List~StockBucket~
  }
  LotAllocationStrategy <|.. FefoAllocationStrategy
  LotAllocationStrategy ..> StockBucket
  StockLedger --> LotAllocationStrategy
  StockLedger --> InventoryJdbcRepository
  StockConsumptionService --> StockLedger
  InvoiceLotAllocator --> StockConsumptionService
```

**Yetki verme (FG-A4, FG-A5).** `RoleGrantPolicy` yetki verme kurallarını tek yerde toplayan, DB'siz politika nesnesidir: klinik yöneticisi rolünü yalnız klinik yöneticisi verir; şube yöneticisi yalnız kendi şubelerine atama yapar. Davet (`StaffInvitationService`), rol atama ve pasifleştirme (`StaffManagementService`) aynı politikayı kullanır. Kural değişirse yalnız bu sınıf değişir.

```mermaid
classDiagram
  class RoleGrantPolicy {
    +CLINIC_ADMIN = "clinic_admin"
    +BRANCH_MANAGER = "branch_manager"
    +checkGrant(caller, roleCode, clinicIds)
    +checkManage(caller, targetIsClinicAdmin, targetClinicIds)
  }
  class Caller {
    <<record>>
    clinicAdmin
    branchManager
    clinicIds
    +branchScoped() boolean
  }
  class StaffAccessService {
    +currentCaller() Caller
  }
  class StaffManagementService
  class StaffInvitationService
  RoleGrantPolicy ..> Caller
  StaffAccessService ..> Caller : üretir
  StaffManagementService --> RoleGrantPolicy
  StaffManagementService --> StaffAccessService
  StaffInvitationService --> RoleGrantPolicy
```

### 6.4 Adapter + DIP: bildirim kanalları, push ve portal takvimi

`NotificationService` yalnız `NotificationChannel` arayüzünü bilir. Her kanal dış bir mekanizmayı bu arayüze uyarlar: `InAppChannel` (veritabanı gelen kutusu), `EmailChannel` (Spring `JavaMailSender`, SMTP), `PushChannel` (Expo). `PushChannel` de Expo'yu doğrudan çağırmaz, `PushGateway` arayüzüne bağımlıdır. `PushGatewayConfig` ortam değişkenine göre `ExpoPushGateway` (gerçek HTTP) ya da `DisabledPushGateway` (geliştirme ve test) üretir. Yeni kanal = yeni `NotificationChannel` bean'i; `NotificationChannelRegistry` onu otomatik toplar (OCP).

```mermaid
classDiagram
  class NotificationChannel {
    <<interface>>
    +type() NotificationChannelType
    +supports(recipient) boolean
    +deliver(notification) String
  }
  class InAppChannel
  class EmailChannel
  class PushChannel {
    +deliver(notification) String
  }
  class NotificationChannelRegistry {
    +channelsFor(type) List~NotificationChannel~
  }
  class NotificationService {
    +send(message) List~DeliveryReport~
  }
  class NotificationJdbcRepository
  class NotificationPreferenceService {
    +isEnabled(userId, type, channel) boolean
  }
  class PushGateway {
    <<interface>>
    +BATCH_LIMIT = 100
    +send(messages) List~PushTicket~
  }
  class ExpoPushGateway
  class DisabledPushGateway
  class PushGatewayConfig {
    +pushGateway(enabled, url, accessToken, builder) PushGateway
  }
  class PushDeviceService {
    +tokensOf(userId) List~String~
  }
  NotificationChannel <|.. InAppChannel
  NotificationChannel <|.. EmailChannel
  NotificationChannel <|.. PushChannel
  NotificationChannelRegistry o-- NotificationChannel
  NotificationService --> NotificationChannelRegistry
  NotificationService --> NotificationJdbcRepository : notification_outbox
  NotificationService --> NotificationPreferenceService
  PushGateway <|.. ExpoPushGateway
  PushGateway <|.. DisabledPushGateway
  PushChannel --> PushGateway
  PushChannel --> PushDeviceService
  PushGatewayConfig ..> PushGateway : üretir
```

**Portal aşı takvimi.** Web ve mobil aynı sonraki aşı tarihini göstermelidir. Hesap tek yerde yapılır (`VaccineProtocolService.scheduleFor` → `VaccineScheduleCalculator`). `PortalVaccineScheduleMapper` personel yanıtını (`AnimalVaccineScheduleResponse`) mobilin beklediği biçime (`PortalVaccineSchedule`) uyarlar.

```mermaid
classDiagram
  class PortalPetService
  class VaccineProtocolService {
    +scheduleFor(animalId) AnimalVaccineScheduleResponse
  }
  class PortalVaccineScheduleMapper {
    +from(schedule)$ PortalVaccineSchedule
    +nextDueDate(schedule)$ Optional~LocalDate~
  }
  class AnimalVaccineScheduleResponse {
    <<record>>
  }
  class PortalVaccineSchedule {
    <<record>>
  }
  PortalPetService --> VaccineProtocolService
  PortalPetService ..> PortalVaccineScheduleMapper
  PortalVaccineScheduleMapper ..> AnimalVaccineScheduleResponse : uyarlanan
  PortalVaccineScheduleMapper ..> PortalVaccineSchedule : hedef
```

### 6.5 Observer: alan olayları ve bildirimler

Servisler commit'ten önce `ApplicationEventPublisher.publishEvent` ile `DomainEvents` record'larını yayınlar. Olay yalnız kimlik taşır, tıbbi içerik taşımaz. `NotificationEventListener` `@TransactionalEventListener(phase = AFTER_COMMIT)` ile dinler: iş işlemi geri alınırsa bildirim gitmez. Her olay türü için bir `NotificationEventHandler` mesajı oluşturur; `NotificationDispatcher` gönderimi ayrı iş parçacığında yapar. Bildirim hatası iş işlemini bozmaz (FG-I4, [ADR-0006](adr/0006-olay-tabanli-bildirim.md)).

**Konu (subject) tarafı: olaylar ve yayınlayan servisler.**

```mermaid
classDiagram
  direction LR
  class VaccinationService
  class AppointmentService
  class BillingService
  class StockLedger
  class StaffInvitationService
  class EncounterService
  class VaccineRecordedEvent {
    <<record>>
    organizationId
    vaccineRecordId
    animalId
    encounterId
    clinicId
    nextDueAt
  }
  class AppointmentStatusChangedEvent {
    <<record>>
  }
  class AppointmentRescheduledEvent {
    <<record>>
  }
  class InvoiceIssuedEvent {
    <<record>>
  }
  class StockLowEvent {
    <<record>>
  }
  class StaffInvitedEvent {
    <<record>>
  }
  class EncounterClosedEvent {
    <<record>>
  }
  class DomainEvents {
    <<final>>
  }
  VaccinationService ..> VaccineRecordedEvent : yayınlar
  AppointmentService ..> AppointmentStatusChangedEvent : yayınlar
  AppointmentService ..> AppointmentRescheduledEvent : yayınlar
  BillingService ..> InvoiceIssuedEvent : yayınlar
  StockLedger ..> StockLowEvent : yayınlar
  StaffInvitationService ..> StaffInvitedEvent : yayınlar
  EncounterService ..> EncounterClosedEvent : yayınlar
  VaccineRecordedEvent --* DomainEvents
  AppointmentStatusChangedEvent --* DomainEvents
  AppointmentRescheduledEvent --* DomainEvents
  InvoiceIssuedEvent --* DomainEvents
  StockLowEvent --* DomainEvents
  StaffInvitedEvent --* DomainEvents
  EncounterClosedEvent --* DomainEvents
```

**Gözlemci (observer) tarafı: dinleyici, olay türü başına işleyici ve gönderim.** Her işleyicinin `eventType()` değeri yukarıdaki record'lardan biridir (ör. `VaccineRecordedNotificationHandler` → `VaccineRecordedEvent`).

```mermaid
classDiagram
  direction LR
  class NotificationEventListener {
    +onDomainEvent(event) AFTER_COMMIT
  }
  class NotificationEventHandler~E~ {
    <<interface>>
    +eventType() Class~E~
    +compose(event) Optional~NotificationMessage~
  }
  class VaccineRecordedNotificationHandler
  class AppointmentStatusNotificationHandler
  class AppointmentRescheduledNotificationHandler
  class InvoiceIssuedNotificationHandler
  class StockLowNotificationHandler
  class StaffInvitedNotificationHandler
  class NotificationDispatcher {
    +dispatch(description, composer)
  }
  class NotificationService {
    +send(message) List~DeliveryReport~
  }
  class VaccineReminderJob {
    +runDaily() 09:00
    +runForCurrentOrganization() ReminderRunResponse
  }
  NotificationEventListener o-- NotificationEventHandler
  NotificationEventHandler <|.. VaccineRecordedNotificationHandler
  NotificationEventHandler <|.. AppointmentStatusNotificationHandler
  NotificationEventHandler <|.. AppointmentRescheduledNotificationHandler
  NotificationEventHandler <|.. InvoiceIssuedNotificationHandler
  NotificationEventHandler <|.. StockLowNotificationHandler
  NotificationEventHandler <|.. StaffInvitedNotificationHandler
  NotificationEventListener --> NotificationDispatcher
  NotificationDispatcher --> NotificationService
  VaccineReminderJob --> NotificationService
```

> `EncounterClosedEvent` yayınlanır ama şu an onu dinleyen bir bildirim işleyicisi yoktur; listener işleyicisi olmayan olayı atlar. Yeni bir tepki (ör. kontrol hatırlatması) yeni bir `NotificationEventHandler` ile eklenir.

### 6.6 Decorator ve Facade

**Decorator.** `StaffManagementService`, `UserService`'in kullanıcı yönetimi işlemlerini değiştirmeden sarar. Her çağrıda önce `RoleGrantPolicy` (FG-A5), son klinik yöneticisi koruması ve `PlanLimitService.assertCanAddUser` (FG-K1) uygulanır, sonra asıl işlem `UserService`'e devredilir. İkisi aynı transaction'da çalışır. Java'da ortak arayüz yoktur; sarma bileşimle (composition) yapılır ve `UserController` yazma uçlarında sarmalayıcıyı, okuma uçlarında doğrudan `UserService`'i çağırır.

```mermaid
classDiagram
  class UserController
  class UserService {
    +create(request) UserResponse
    +list(query, active, pageable) PageResponse~UserResponse~
    +get(id) UserResponse
    +addClinicRole(id, request) UserResponse
    +endClinicRole(id, assignmentId) UserResponse
    +deactivate(id) UserResponse
    +activate(id) UserResponse
  }
  class StaffManagementService {
    -users UserService
    +create(request) UserResponse
    +addClinicRole(id, request) UserResponse
    +replaceClinicRoles(id, request) UserResponse
    +endClinicRole(id, assignmentId) UserResponse
    +deactivate(id) UserResponse
    +activate(id) UserResponse
  }
  class RoleGrantPolicy
  class PlanLimitService {
    +assertCanAddUser()
  }
  StaffManagementService o-- UserService : sarar
  StaffManagementService --> RoleGrantPolicy
  StaffManagementService --> PlanLimitService
  UserController --> StaffManagementService : yazma
  UserController --> UserService : okuma
```

**Facade.** `ClinicSignupService.signup` klinik açılışını tek çağrıda sunar: parola özeti (`PasswordEncoder`), `OrganizationJdbcRepository.registerClinic` (SECURITY DEFINER `vet.register_clinic`: organizasyon + klinik grubu + şube + sistem rolleri + yönetici + 14 günlük deneme aboneliği) ve oturum açma (`AuthService.loginResolved`). `DashboardService.dashboard` ana sayfa kartlarını üç kaynaktan derler (`ReportService`, `DashboardJdbcRepository`, `StockQueryService`) ve kullanıcının yetkisine göre bölümleri seçer.

```mermaid
classDiagram
  class ClinicSignupController
  class ClinicSignupService {
    +TRIAL_DAYS = 14
    +signup(request) AuthLoginResponse
  }
  class OrganizationJdbcRepository {
    +registerClinic(...) Registration
  }
  class PasswordEncoder {
    <<interface>>
  }
  class AuthService {
    +loginResolved(organizationId, userId, password) AuthLoginResponse
  }
  ClinicSignupController --> ClinicSignupService
  ClinicSignupService --> OrganizationJdbcRepository
  ClinicSignupService --> PasswordEncoder
  ClinicSignupService --> AuthService

  class DashboardController
  class DashboardService {
    +dashboard(permissions) Dashboard
  }
  class ReportService
  class DashboardJdbcRepository
  class StockQueryService
  DashboardController --> DashboardService
  DashboardService --> ReportService
  DashboardService --> DashboardJdbcRepository
  DashboardService --> StockQueryService
```

### 6.7 Repository: veri erişimi

Her modülün SQL'i kendi `@Repository` sınıfındadır ve Spring'in `JdbcTemplate`'ini kullanır ([ADR-0003](adr/0003-postgresql-flyway-jdbctemplate.md)). Servisler SQL bilmez; repository metotları iş diliyle adlandırılır. Tenant filtresi sorgulara yazılmaz, RLS uygular; bu yüzden unutulan bir `where organization_id = ?` veri sızdıramaz. Aşağıda yalnız ilgili metotlar gösterilmiştir.

```mermaid
classDiagram
  direction LR
  class JdbcTemplate {
    <<Spring>>
  }
  class ClientJdbcRepository {
    +insert(...)
    +findById(id) Optional~ClientResponse~
    +search(...) List
    +findDuplicates(...) List
  }
  class AnimalJdbcRepository {
    +insert(...)
    +findById(id) Optional~AnimalResponse~
    +findOwners(animalIds) Map
    +markDeceased(...)
  }
  class AppointmentJdbcRepository {
    +insert(...)
    +findById(id) Optional
    +reschedule(...)
    +markCancelled(...)
    +veterinarianActive(id) boolean
  }
  class EncounterJdbcRepository {
    +insert(...)
    +findByIdForUpdate(id) Optional
    +updateContent(encounter)
    +history(...) List
  }
  class VaccineJdbcRepository {
    +insertRecord(...)
    +findProtocolByDose(doseId) Optional
    +findDue(...) List
  }
  class InventoryJdbcRepository {
    +buckets(locationId, productId) List~StockBucket~
    +insertTransaction(...)
    +post(...)
  }
  class BillingJdbcRepository {
    +insertInvoice(...)
    +lock(id) Optional~InvoiceLock~
    +issue(invoiceId, invoiceNo, commissionPolicy, defaultLocationId)
    +insertPayment(...)
  }
  class SequenceCounterRepository {
    +next(organizationId, key) long
  }
  ClientJdbcRepository --> JdbcTemplate
  AnimalJdbcRepository --> JdbcTemplate
  AppointmentJdbcRepository --> JdbcTemplate
  EncounterJdbcRepository --> JdbcTemplate
  VaccineJdbcRepository --> JdbcTemplate
  InventoryJdbcRepository --> JdbcTemplate
  BillingJdbcRepository --> JdbcTemplate
  SequenceCounterRepository --> JdbcTemplate
  class ClientService
  class AnimalService
  class AppointmentService
  class EncounterService
  class VaccinationService
  class StockConsumptionService
  class BillingService
  ClientService --> ClientJdbcRepository
  AnimalService --> AnimalJdbcRepository
  AppointmentService --> AppointmentJdbcRepository
  EncounterService --> EncounterJdbcRepository
  VaccinationService --> VaccineJdbcRepository
  StockConsumptionService --> InventoryJdbcRepository
  BillingService --> BillingJdbcRepository
  BillingService --> SequenceCounterRepository
```

### 6.8 Interceptor: görüntüleme denetim izi

Değişiklikler serviste `AuditRecorder.record(action, entityType, entityId, clinicId)` ile yazılır. Kritik kayıt **görüntülemeleri** ise controller'lara dokunmadan `AccessAuditInterceptor` ile yazılır (FG-J4, FOG-13). Interceptor yalnız başarılı (2xx) `GET` isteklerinde ve `AccessAuditRule`'daki yollarda (hasta profili, hasta geçmişi, müşteri, muayene, ek dosya indirme) çalışır. `AccessAuditWriter` kaydı ayrı transaction'da (`REQUIRES_NEW`) yazar; hata yanıtı etkilemez ([ADR-0013](adr/0013-denetim-izi.md)).

```mermaid
classDiagram
  class HandlerInterceptor {
    <<interface>>
    +afterCompletion(request, response, handler, ex)
  }
  class AccessAuditInterceptor {
    +afterCompletion(request, response, handler, ex)
  }
  class AccessAuditRule {
    <<enumeration>>
    PATIENT_PROFILE
    ANIMAL_PROFILE
    PATIENT_HISTORY
    ANIMAL_HISTORY
    CLIENT_PROFILE
    ENCOUNTER_DETAIL
    ATTACHMENT_DOWNLOAD
    +match(path)$ Optional~Match~
  }
  class AccessAuditWriter {
    +write(entry) REQUIRES_NEW
  }
  class AuditLogJdbcRepository
  class AuditWebConfig {
    +addInterceptors(registry)
  }
  class AuditRecorder {
    +record(action, entityType, entityId, clinicId)
  }
  HandlerInterceptor <|.. AccessAuditInterceptor
  AuditWebConfig --> AccessAuditInterceptor : kaydeder
  AccessAuditInterceptor ..> AccessAuditRule
  AccessAuditInterceptor --> AccessAuditWriter
  AccessAuditWriter --> AuditLogJdbcRepository
```

### 6.9 Alan modeli (özet)

Kalıcı alan nesneleri `*/model` paketlerindeki `@Entity` sınıflarıdır (şemayı belgeler; veri erişimi JdbcTemplate ile yapılır). Cross-aggregate ilişkiler nesne referansı değil, düz `UUID` alanıdır (`organizationId`, `clinicId`, `animalId`...). Randevu için ayrı entity yoktur; satır `AppointmentJdbcRepository` ile okunur ve `AppointmentResponse` record'u olarak taşınır. Tam şema: [er-diagram.md](er-diagram.md).

```mermaid
classDiagram
  class Organization {
    UUID id
    Integer code
    String name
    String taxNumber
  }
  class ClinicGroup {
    UUID id
    UUID organizationId
    String name
  }
  class Clinic {
    UUID id
    UUID organizationId
    UUID clinicGroupId
    String name
    String city
  }
  class AppUser {
    UUID id
    UUID organizationId
    String email
    String passwordHash
  }
  class Client {
    UUID id
    UUID organizationId
    String displayName
    UUID appUserId
  }
  class AnimalOwners {
    UUID animalId
    UUID clientId
    Boolean isPrimaryContact
  }
  class Animal {
    UUID id
    String patientNo
    String name
    UUID speciesId
    LocalDate birthDate
    LocalDate deceasedAt
  }
  class AppointmentResponse {
    <<record>>
    UUID id
    String appointmentNo
    UUID clinicId
    UUID animalId
    String status
  }
  class AppointmentStatus {
    <<enumeration>>
    REQUESTED
    BOOKED
    CONFIRMED
    CHECKED_IN
    IN_PROGRESS
    COMPLETED
    CANCELLED
    NO_SHOW
  }
  class Encounter {
    UUID id
    UUID clinicId
    UUID animalId
    UUID appointmentId
    String encounterType
    String status
  }
  class VaccineProtocols {
    UUID id
    String code
    UUID speciesId
    UUID approvedBy
  }
  class VaccineRecords {
    UUID id
    UUID animalId
    UUID encounterId
    UUID lotId
    LocalDate nextDueAt
  }
  class Product {
    UUID id
    String barcode
    String productType
    BigDecimal salePrice
    BigDecimal taxRate
  }
  class InventoryLots {
    UUID id
    UUID productId
    String lotNumber
    LocalDate expiresAt
  }
  class Invoice {
    UUID id
    UUID clinicId
    UUID clientId
    String invoiceNo
    String status
  }
  class InvoiceLines {
    UUID invoiceId
    UUID productId
    UUID lotId
    BigDecimal quantity
    BigDecimal lineTotal
  }
  class CommissionRecords {
    UUID invoiceLineId
    BigDecimal eligibleAmount
    BigDecimal ratePercent
    BigDecimal commissionAmount
  }
  class OrganizationSubscriptions {
    UUID organizationId
    UUID planId
    String billingPeriod
    OffsetDateTime nextRenewalAt
  }
  class SubscriptionPlans {
    UUID id
    String code
    Integer maxBranches
    Integer maxUsers
  }
  class OwnerAccount {
    <<record>>
    UUID id
    String email
    String phone
  }
  class OwnerLink {
    <<record>>
    UUID organizationId
    UUID appUserId
  }
  Organization "1" -- "*" ClinicGroup
  ClinicGroup "1" -- "*" Clinic
  Organization "1" -- "*" AppUser
  Organization "1" -- "*" Client
  Client "1" -- "*" AnimalOwners
  Animal "1" -- "*" AnimalOwners
  Animal "1" -- "*" AppointmentResponse
  AppointmentResponse ..> AppointmentStatus
  Animal "1" -- "*" Encounter
  AppointmentResponse "1" -- "0..1" Encounter : açık muayene
  Encounter "1" -- "*" VaccineRecords
  VaccineProtocols "1" -- "*" VaccineRecords : doz
  Product "1" -- "*" InventoryLots
  InventoryLots "1" -- "*" VaccineRecords : FEFO lot
  Client "1" -- "*" Invoice
  Invoice "1" -- "*" InvoiceLines
  InvoiceLines "1" -- "0..1" CommissionRecords
  Organization "1" -- "*" OrganizationSubscriptions
  SubscriptionPlans "1" -- "*" OrganizationSubscriptions
  OwnerAccount "1" -- "*" OwnerLink
  OwnerLink "*" -- "1" AppUser : organizasyon başına
```

---

## 7. UML sıra diyagramları (Sequence)

### 7.1 Randevu oluşturma ve çakışma kontrolü (Senaryo 3, FG-E3)

Çakışma kontrolü uygulamada değil, veritabanındadır: `ex_appointments_vet_no_overlap` ve `ex_appointments_animal_no_overlap` `EXCLUDE USING gist` kısıtları aktif randevuların zamanda kesişmesini engeller. Eşzamanlı iki istekte biri başarılı olur, diğeri `23P01` hatası alır. Çalışma saati dışı randevuyu `trg_validate_appointment_working_hours` trigger'ı reddeder.

```mermaid
sequenceDiagram
  autonumber
  actor R as Resepsiyon (web)
  participant CT as AppointmentController
  participant S as AppointmentService
  participant SQ as SequenceCounterRepository
  participant AR as AppointmentJdbcRepository
  participant AU as AuditRecorder
  participant DB as PostgreSQL
  participant G as GlobalExceptionHandler
  R->>CT: POST /api/v1/appointments (X-Clinic-Id) [appointments.manage]
  CT->>S: create(request) [@Transactional]
  S->>S: validateRange(startsAt, endsAt)
  S->>AR: animalExists / animalDeceased
  alt hasta görünmüyor / vefat etmiş
    S-->>R: 404 / 409 PATIENT_DECEASED
  end
  S->>AR: veterinarianActive(veterinarianId), serviceActive(serviceId)
  S->>SQ: next(organizationId, "APPOINTMENT")
  SQ-->>S: A-000123
  S->>AR: insert(..., status BOOKED, startsAt, endsAt)
  AR->>DB: insert into vet.appointments
  DB->>DB: trg_validate_appointment_working_hours<br/>ex_appointments_vet_no_overlap (EXCLUDE)
  alt aynı hekimde kesişen aktif randevu
    DB-->>AR: SQLState 23P01
    AR-->>G: DataIntegrityViolationException
    G-->>R: 409 APPOINTMENT_TIME_CONFLICT
  else uygun
    DB-->>AR: ok
    S->>AU: record("APPOINTMENT_CREATE", "APPOINTMENT", id, clinicId)
    S-->>CT: AppointmentResponse
    CT-->>R: 201
  end
```

Mobil talepte (`POST /api/portal/appointments`) aynı kısıtlar geçerlidir; randevu `REQUESTED` durumunda oluşur. Resepsiyon `confirm` ile onaylar; `AppointmentService` `AppointmentStatusChangedEvent` yayınlar ve sahip bildirim alır (bkz. 7.4). Durum geçişleri `AppointmentStatus.canMoveTo` ile denetlenir, geçersiz geçiş 409 döner.

### 7.2 Muayene akışı (Senaryo 1, Template Method)

```mermaid
sequenceDiagram
  autonumber
  actor V as Veteriner hekim
  participant CT as EncounterController
  participant S as EncounterService
  participant FL as EncounterFlows
  participant ST as ExaminationStep
  participant F as EncounterFlow (ör. SurgeryEncounterFlow)
  participant ER as EncounterJdbcRepository
  participant DB as PostgreSQL
  V->>CT: POST /api/v1/appointments/{id}/encounter
  CT->>S: startFromAppointment(appointmentId, request)
  S->>FL: forType(encounterType)
  S->>S: admissionStep.execute(draft, input, flow)
  S->>ER: insert (status ADMISSION)
  S->>S: randevu IN_PROGRESS + publishEvent(AppointmentStatusChangedEvent)
  Note over DB: uq_encounters_one_open_per_appointment<br/>(ikinci açık muayene 409)
  V->>CT: POST /api/v1/encounters/{id}/examination
  CT->>S: examination(id, request)
  S->>ER: findByIdForUpdate(id)
  S->>FL: forType(current.encounterType())
  FL-->>S: flow
  S->>ST: execute(current, examinationSummary, flow)
  ST->>ST: guardNotClosed (CLOSED ise 409)
  ST->>F: previousOf(EXAMINATION)
  F-->>ST: ADMISSION (değilse 409 sıra dışı adım)
  ST->>ST: validate + apply
  ST->>F: completeStep(EXAMINATION, next)
  F->>F: requiredFor(EXAMINATION) dolu mu? (değilse 422)
  F->>F: onStepCompleted (uyarılar)
  F-->>ST: warnings
  ST-->>S: EncounterResponse (status EXAMINATION)
  S->>ER: updateContent(next)
  Note over V,DB: diagnosis → plan adımları aynı iskeletle
  V->>CT: POST /api/v1/encounters/{id}/close
  CT->>S: close(id, request)
  S->>S: closeStep.execute(current, vetNotes, flow)
  S->>F: close(current): tüm adımların zorunlu alanları + beforeClose
  S->>ER: updateContent(closed)
  S->>S: publishEvent(EncounterClosedEvent), randevu COMPLETED<br/>publishEvent(AppointmentStatusChangedEvent)
  Note over DB: trg_encounters_closed_immutable: kapalı muayene değişmez<br/>(düzeltme yalnız addendum)
```

### 7.3 Fatura kesimi: FEFO + trigger ile stok ve komisyon (Senaryo 4)

Kesim tek transaction'dır. Java tarafı lotları FEFO ile seçer, numara alır ve komisyon politikasını belirler. Stok düşümü ve komisyon kaydını tek UPDATE'in tetiklediği trigger yazar. Yetersiz stokta 409 döner ve hiçbir şey kalmaz: satır bölmesi, numara sayacı, stok hareketi, komisyon ([ADR-0005](adr/0005-kritik-kurallar-veritabaninda.md)).

```mermaid
sequenceDiagram
  autonumber
  actor R as Resepsiyon
  participant CT as BillingController
  participant S as BillingService
  participant LA as InvoiceLotAllocator
  participant SC as StockConsumptionService
  participant FE as FefoAllocationStrategy
  participant CS as CommissionService
  participant SQ as SequenceCounterRepository
  participant BR as BillingJdbcRepository
  participant DB as PostgreSQL (trigger)
  R->>CT: POST /api/v1/billing/invoices/{id}/issue [billing.manage]
  CT->>S: issue(id) [@Transactional]
  S->>BR: lock(id) (select ... for update)
  S->>S: requireDraft (taslak değilse 409)
  S->>LA: allocate(invoiceId, clinicId)
  loop lotu seçilmemiş her stok satırı
    LA->>SC: allocateFefo(clinicId, productId, quantity)
    SC->>FE: allocate(buckets, quantity, today) (StockLedger üzerinden)
    FE-->>SC: List of LotAllocation
    LA->>BR: allocateLine / insertSplitLine (lot satırları)
  end
  S->>CS: currentPolicy()
  CS-->>S: PLATFORM_RULE veya NO_COMMISSION (TRIAL)
  S->>SQ: next(organizationId, "INVOICE")
  SQ-->>S: F-000042
  S->>BR: issue(id, "F-000042", policy.code(), location)
  BR->>DB: update vet.invoices set status = 'ISSUED' ...
  DB->>DB: trg_invoice_post_inventory_commission<br/>(vet.post_invoice_inventory_and_commission)
  DB->>DB: inventory_transactions + lines (OUT) → POSTED
  DB->>DB: trg_a_inventory_stock_guard (advisory lock, eldeki miktar)
  alt stok yetersiz
    DB-->>BR: 23514 Yetersiz stok
    BR-->>S: DataAccessException
    S-->>R: 409 (InsufficientStockException), transaction geri alınır
  else yeterli
    DB->>DB: PLATFORM_RULE ise mama/ilaç satırlarına commission_records
    S->>S: audit.record("INVOICE_ISSUE", ...)
    S->>S: publishEvent(InvoiceIssuedEvent)
    S-->>R: 200 InvoiceResponse (status ISSUED)
  end
```

Numara sayacı satırı commit'e kadar kilitli olduğundan fatura numaraları organizasyonda boşluksuz ve sıralıdır (FG-G3). Eşzamanlı iki kesim aynı son lotu iki kez satamaz: stok guard'ı advisory lock ile sıraya sokar (FOG-3).

### 7.4 Aşı kaydı, stok ve bildirim (Senaryo 2)

```mermaid
sequenceDiagram
  autonumber
  actor V as Veteriner hekim
  participant CT as VaccineController
  participant VS as VaccinationService
  participant ES as EncounterService
  participant NC as NextDoseCalculator
  participant SC as StockConsumptionService
  participant VR as VaccineJdbcRepository
  participant EP as ApplicationEventPublisher
  participant L as NotificationEventListener
  participant H as VaccineRecordedNotificationHandler
  participant D as NotificationDispatcher
  participant N as NotificationService
  participant CH as InAppChannel / EmailChannel / PushChannel
  V->>CT: POST /api/v1/vaccinations [clinical.write]
  CT->>VS: record(request) [@Transactional]
  VS->>ES: loadForWrite(encounterId)
  VS->>VS: muayene kapalı mı / hasta vefat etmiş mi (409)
  VS->>VR: findProtocolByDose(protocolDoseId)
  VS->>VS: protokol APPROVED ve hastanın türünde mi (değilse 422)
  VS->>NC: compute(administered, protocol, doseNumber)
  NC-->>VS: nextDueAt (seri aralığı ya da rapel)
  opt ürün seçildiyse
    VS->>SC: consume(clinicId, productId, 1, ...)
    SC-->>VS: ConsumptionResult (FEFO lot) veya 409 yetersiz stok
  end
  VS->>VR: insertRecord(..., lotId, nextDue)
  VS->>EP: publishEvent(VaccineRecordedEvent)
  VS-->>V: 201 VaccineRecordResponse
  Note over EP,L: commit sonrası (AFTER_COMMIT)
  EP->>L: onDomainEvent(event)
  L->>D: dispatch("VaccineRecordedEvent", composer)
  D->>H: compose(event) (ayrı iş parçacığı, tenant bağlamıyla)
  H-->>D: NotificationMessage (sahip alıcıları)
  D->>N: send(message)
  loop her kanal ve alıcı (tercih açıksa)
    N->>N: notification_outbox kaydı
    N->>CH: deliver(notification)
    CH-->>N: ok veya hata (FAILED kaydı, iş işlemi etkilenmez)
  end
```

Hatırlatma: `VaccineReminderJob.runDaily()` her gün 09:00'da (Europe/Istanbul) yaklaşan (3 gün) ve geciken aşılar için `NotificationService.send` çağırır. Aynı doz için ikinci hatırlatmayı `vaccine_reminder_dispatches` tablosunun birincil anahtarı engeller (FG-D5).

### 7.5 Hayvan sahibi portalı: giriş ve kart bağlama (FG-B3, FG-H1)

Sahip hesabı organizasyonlardan bağımsız, global bir `owner_accounts` kaydıdır. Kayıt ve her girişte, kliniklerdeki **e-posta ve normalize telefonu eşleşen** müşteri kartları hesaba bağlanır ([ADR-0012](adr/0012-hayvan-sahibi-global-hesap.md)).

```mermaid
sequenceDiagram
  autonumber
  actor O as Hayvan sahibi (mobil)
  participant AC as PortalAuthController
  participant AS as OwnerAuthService
  participant OR as OwnerAccountRepository
  participant J as JwtTokenService
  participant DB as PostgreSQL (SECURITY DEFINER)
  participant F as OwnerAuthenticationFilter
  participant PC as PortalController
  participant PS as PortalPetService
  participant OO as OwnerOrganizations
  O->>AC: POST /api/portal/auth/login (email, password)
  AC->>AS: login(email, password)
  AS->>OR: findByEmail(email)
  OR->>DB: vet.portal_find_owner_by_email(email)
  AS->>AS: passwordEncoder.matches (BCrypt), değilse 401
  AS->>OR: linkCards(ownerAccountId)
  OR->>DB: vet.portal_link_owner_cards(id)
  DB->>DB: e-posta + vet.normalize_phone eşleşen client kartları<br/>→ owner_account_links + organizasyonda app_user + user_animal_access
  AS->>J: createOwnerAccessToken(ownerAccountId, email) (typ OWNER_ACCESS)
  AS->>OR: storeRefreshToken(id, hash, familyId, expiresAt)
  AS-->>O: OwnerAuthResponse (accessToken, refreshToken, profil)
  O->>F: GET /api/portal/pets (Bearer OWNER token)
  F->>J: parseOwnerToken(token)
  F->>PC: OwnerPrincipal
  PC->>PS: pets(ownerAccountId)
  PS->>OO: readAll(ownerAccountId, work)
  loop sahibin bağlı olduğu her organizasyon (OwnerLink)
    OO->>OO: TenantContext.withTenant(organizationId, appUserId, null)
    OO->>DB: transaction + set_config → owner_select_* RLS politikaları
    DB-->>OO: yalnız sahibe bağlı hayvanlar
  end
  PS-->>O: 200 hayvan listesi (hekim iç notları yok)
```

Personel token'ı (`TENANT_ACCESS`) portal uçlarında, sahip token'ı (`OWNER_ACCESS`) personel uçlarında geçersizdir (FG-H4). Başka sahibin hayvanına ID ile erişim 404 döner.

---

## 8. Kritik iş kuralları ve nerede garanti edildikleri

| Kural (proje dokümanı) | Garanti | Kanıtlayan test |
|---|---|---|
| Çakışan randevular engellenir | `ex_appointments_vet_no_overlap`, `ex_appointments_animal_no_overlap` (EXCLUDE) → 409 | `AppointmentRulesIT#concurrentConflictingRequestsForTheSameVet_onlyOneSucceeds`, `OwnerPortalIT#concurrentRequestsForTheSameSlotOnlyOneSucceeds` |
| Stok sıfırın altına inmez | `vet.guard_inventory_stock_before_posting` (advisory lock) → 409 | `InventoryIT#concurrentConsumption_neverDrivesStockNegative`, `InventoryIT#stockGuard_secondConcurrentPostOfLastUnitIsRejected` |
| Başka tenant kaydına ID ile erişim reddedilir | FORCE RLS + `vet_app` (NOBYPASSRLS) → 404 | `TenantRlsIT`, `TenantApiIT` ve modül IT'leri |
| Eşzamanlı satışlarda stok ve komisyon tutarlı | Kesim tek UPDATE + trigger, fatura satır kilidi, sayaç kilidi | `BillingSalesIT#concurrentIssuesOfLastUnits_onlyAvailableQuantitySucceeds_stockCommissionAndNumbersConsistent` |
| Kapalı muayene değişmez | Trigger + `EncounterStep.guardNotClosed` → 409 | `ExaminationFlowIT`, `EncounterIT` |
| Şube yöneticisi klinik yöneticisi yetkisi veremez | `RoleGrantPolicy` → 403 | `StaffManagementIT`, `RoleGrantPolicyTest` |

Testlerin tam listesi ve gereksinim eşlemesi: [requirements.md](requirements.md), [test-report.md](test-report.md).

## 9. Güvenlik özeti

- **Kimlik doğrulama:** JWT erişim token'ı (15 dk) + tek kullanımlık yenileme token'ı (14 gün, SHA-256 özetiyle saklanır, her kullanımda yenilenir). Üç token türü ayrı filtrelerde doğrulanır ([ADR-0010](adr/0010-jwt-uc-token-turu.md)).
- **Parolalar:** BCrypt (`BCryptPasswordEncoder`, `SecurityConfig#passwordEncoder`).
- **Yetki:** her uç nokta `@PreAuthorize("hasAuthority('" + Permission.X + "')")`; rol → yetki eşlemesi veritabanında (`vet.seed_system_roles`). Matris: [permission-matrix.md](permission-matrix.md).
- **Tenant izolasyonu:** RLS (bölüm 4); hata yanıtı 404.
- **HTTPS:** Docker'da Caddy (`tls internal`, HSTS).
- **Denetim izi:** değişiklikler `AuditRecorder`, görüntülemeler `AccessAuditInterceptor`; `audit_logs` trigger ile değiştirilemez.
- **KVKK:** olaylar tıbbi içerik taşımaz; portal ziyaret özetinde hekim iç notları yoktur; ek dosyalar yalnız kendi kliniğinden indirilir.
