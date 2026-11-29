# Rol / yetki matrisi

> `docs/scripts/gen-er.mjs` ile **veritabanından üretildi** (16.11.2026 00:44:58): roller `vet.seed_system_roles` (V22), açıklamalar `vet.permissions`, kullanım yerleri `Permission.java` sabitlerinin controller'lardaki `@PreAuthorize` kullanımından. Elle düzenlemeyin.

Her organizasyon açılırken dört sistem rolü oluşturulur. Rol, kullanıcıya **şube bazında** atanır (`user_clinic_roles`). Giriş anında kullanıcının yetkileri JWT'ye (`perms`) yazılır, uç noktalar `@PreAuthorize("hasAuthority('" + Permission.X + "')")` ile denetler. Yetkisi olmayan istek **403** döner. Web paneli menü ve butonları aynı kodlarla gizler (`can('clients.write')`).

| Yetki | Açıklama | Klinik yöneticisi | Şube yöneticisi | Veteriner hekim | Resepsiyon | Kullanan controller'lar |
|---|---|:-:|:-:|:-:|:-:|---|
| `appointments.manage` | Randevuları yönetme | Evet | Evet | Evet | Evet | AppointmentAvailabilityController, AppointmentController, WorkingHoursController |
| `audit.read` | Denetim kayıtlarını görüntüleme | Evet | Evet | — | — | AuditLogController, NotificationController |
| `billing.manage` | Fatura ve tahsilat yönetimi | Evet | Evet | — | Evet | BillingController |
| `branches.manage` | Klinik ve şube yönetimi | Evet | — | — | — | BranchController, OrganizationProfileController |
| `clients.read` | Müşteri ve hayvan kayıtlarını görüntüleme | Evet | Evet | Evet | Evet | AnimalController, AnimalHealthController, SpeciesController, ClientController, PatientController, GlobalSearchController |
| `clients.write` | Müşteri ve hayvan kayıtlarını oluşturma/güncelleme | Evet | Evet | Evet | Evet | AnimalController, AnimalHealthController, ClientController |
| `clinical.delete` | Klinik kayıtları (muayene, tedavi, aşı) silme | Evet | — | Evet | — | AttachmentController, EncounterController, VaccineController |
| `clinical.read` | Klinik kayıtları görüntüleme | Evet | Evet | Evet | — | AppointmentClinicalController, AttachmentController, EncounterController, PatientController, PrescriptionController, VaccineController |
| `clinical.write` | Muayene ve tedavi kayıtlarını yönetme | Evet | Evet | Evet | — | AppointmentController, AttachmentController, EncounterController, PrescriptionController, VaccineController |
| `clinic_roles.manage` | Şube bazlı kullanıcı rol atamalarını yönetme | Evet | Evet | — | — | — |
| `commissions.read` | Komisyon kayıtlarını görüntüleme | Evet | — | — | — | CommissionController |
| `diagnostics.manage` | Laboratuvar ve radyoloji işlemlerini yönetme | Evet | Evet | Evet | — | — |
| `inventory.read` | Stok durumunu görüntüleme | Evet | Evet | Evet | Evet | InventoryController, ProductController |
| `inventory.write` | Stok hareketlerini yönetme | Evet | Evet | — | Evet | InventoryController, ProductController |
| `reports.read` | Raporları görüntüleme | Evet | Evet | Evet | — | ReportController |
| `schedule.manage` | Hekim çalışma saatlerini yönetme | Evet | Evet | — | — | WorkingHoursController |
| `services.manage` | Klinik hizmetlerini ve fiyatlarını yönetme | Evet | Evet | — | — | ServiceCatalogController |
| `subscriptions.manage` | Abonelik paketini yönetme | Evet | — | — | — | SubscriptionController |
| `subscriptions.read` | Abonelik durumunu görüntüleme | Evet | — | — | — | SubscriptionController |
| `users.manage` | Kullanıcı ve rol yönetimi | Evet | Evet | — | — | NotificationController, StaffInvitationController, RoleController, UserController |
| `vaccine_protocols.manage` | Klinik onaylı aşı protokollerini yönetme | Evet | Evet | Evet | — | VaccineController |
| **Toplam** | | **21** | **16** | **10** | **6** | |

`clinic_roles.manage`, `diagnostics.manage`: şemada tanımlı, rollere atanmış; ama ilk sürümde hiçbir uç nokta bu yetkiyi istemiyor (laboratuvar/görüntüleme API'si yok, rol atamaları `users.manage` ile yapılıyor).

## Kapsam kuralları (rolden bağımsız)

| Kural | Uygulandığı yer |
|---|---|
| **Tenant izolasyonu.** Kullanıcı yalnız kendi organizasyonunun verisini görür. Organizasyon kimliği JWT'den gelir, istekten asla alınmaz. Her transaction başında `app.organization_id` oturuma yazılır; `tenant_isolation` RLS politikaları satırları süzer. Başka organizasyonun kaydı ID ile istenirse **404** döner. | `JwtAuthenticationFilter` → `TenantContext` → `TenantAwareTransactionManager` (`set_config`); RLS politikaları (V1); uygulama rolü `vet_app` (NOBYPASSRLS) |
| **Şube seçimi.** İstek `X-Clinic-Id` başlığıyla şube seçer. Şube JWT'deki `clinics` listesinde değilse **403**. Yazma uçlarında başlık zorunludur. | `JwtAuthenticationFilter.resolveActiveClinicId`, `@RequestHeader("X-Clinic-Id")` |
| **Klinik grubu paylaşımı.** Aynı klinik grubundaki kardeş şubeler, kullanıcının yetkisi varsa birbirinin hasta ve muayene kayıtlarını görür. Başka grubun kaydı görünmez (404). | `vet.current_user_has_clinic_group_access`, `vet.clinics_in_same_group` (V8–V12) |
| **Yetki verme.** Klinik yöneticisi rolünü yalnız klinik yöneticisi verir. Şube yöneticisi yalnız kendi şubelerine atama yapar ve yalnız kendi şubelerindeki personeli yönetir. Son aktif klinik yöneticisi pasifleştirilemez. | `RoleGrantPolicy`, `StaffManagementService` |
| **Paket limiti.** Aktif şube ve kullanıcı sayısı abonelik paketini aşamaz (409). | `PlanLimitService` (V23) |
| **Hayvan sahibi (mobil).** `OWNER_ACCESS` token'ı yalnız `/api/portal/**` uçlarında geçerlidir. Sahip yalnız kartına bağlı hayvanları görür; ziyaret özetinde hekim iç notları yoktur. Başkasının hayvanı 404. | `OwnerAuthenticationFilter`, `OwnerOrganizations`, `owner_select_*` RLS politikaları (`user_animal_access`) |
| **Platform yöneticisi.** `PLATFORM_ACCESS` token'ı yalnız `/api/platform/**` uçlarında geçerlidir (ayrı güvenlik zinciri). Uçlar abonelik, paket, komisyon kuralı ve gelir raporuyla sınırlıdır. Veritabanında tenant tablolarını yalnız okuyabilir; yazabildiği tek yerler abonelik satırı ve platform kataloğudur. Her yazması kayıt altına alınır. | `PlatformSecurityConfig`, `PlatformAuthenticationFilter`; `platform_admin_select` (V4), salt okuma (V10), dar yazma (V29), `platform_admin_access_log` (V6) |
| **Personel ve sahip ayrımı.** Personel token'ı portal uçlarında, sahip token'ı personel uçlarında geçersizdir (401). | `JwtTokenService.parseAccessToken` / `parseOwnerToken` (`typ` kontrolü) |
