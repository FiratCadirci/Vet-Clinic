# ADR-0013: Denetim izi: değişiklikler serviste, görüntülemeler interceptor'da, kayıtlar değişmez

- **Durum:** Kabul edildi

## Bağlam

Kayıt görüntüleme ve değişiklikler denetim izine yazılmalı (FG-J4), kritik değişiklikler filtrelenebilir şekilde izlenmeli (FG-L2). KVKK ilkeleri erişimin kayıt altına alınmasını ve veri minimizasyonunu gerektiriyor (FOG-13). Platform yöneticisinin klinik verisine dokunuşu da izlenmeli.

## Karar

- **Değişiklikler: servis katmanında açık çağrı.** Kritik işlemler `AuditRecorder.record(action, entityType, entityId, clinicId)` çağırır (ör. `INVOICE_ISSUE`, `INVOICE_VOID`). Kayıt aynı iş transaction'ında yazılır; işlem geri alınırsa denetim kaydı da kalmaz. Kayıt kim, ne, ne zaman ve kayıt kimliğini tutar; kişisel veri ya da tıbbi içerik yazılmaz.
- **Görüntülemeler: `AccessAuditInterceptor` (Interceptor).** `AuditWebConfig` interceptor'ı yalnız personel API'sine (`/api/v1/**`) bağlar. Hangi uçların izleneceği `AccessAuditRule` kataloğundadır: hasta/hayvan profili, hasta geçmişi, müşteri profili, muayene detayı, ek dosya indirme. Yalnız başarılı (2xx) GET istekleri kaydedilir; 403/404 kaydedilmez. Yanıt gönderildikten sonra çalıştığı için kayıt `AccessAuditWriter` ile ayrı transaction'da (`REQUIRES_NEW`) yazılır; yazılamazsa hata loglanır, istek etkilenmez. Controller'lara dokunulmaz.
- **Değişmezlik.** `audit_logs` tablosu yalnız eklemeye açıktır: `trg_audit_logs_immutable` güncelleme ve silmeyi reddeder (V1).
- **Platform yöneticisi.** Platform yöneticisinin tenant tablolarına her yazması `vet.log_platform_admin_write` trigger'ıyla eski/yeni satırla birlikte `platform_admin_access_log`'a düşer (V6, V29).
- **Okuma ekranı.** `GET /api/v1/audit-logs` (`audit.read` yetkisi): eylem, kayıt türü, kayıt kimliği ve tarihle filtrelenir, en fazla 500 kayıt döner (`AuditLogFilter.MAX_LIMIT`), kullanıcının şubeleriyle sınırlıdır. İndeksler V31'dedir.

## Gerekçe

- Değişiklik kaydını serviste açıkça yazmak, hangi işlemin "kritik" olduğunu iş kodunda görünür kılar ve transaction ile tutarlı tutar.
- Görüntüleme kaydı enine kesen (cross-cutting) bir ilgidir; interceptor ile tek yerde uygulanır, her controller'a kod eklemek gerekmez.
- Veritabanı trigger'ı, uygulamada hata olsa bile geçmiş kaydın değiştirilmesini engeller.

## Sonuçlar ve ödünleşimler

- Yeni kritik işlem eklenirken `AuditRecorder` çağrısını eklemek geliştiricinin sorumluluğundadır.
- Görüntüleme kaydı istek yoluna göre eşleşir; uç yolu değişirse `AccessAuditRule` de güncellenmelidir.
- Görüntüleme kaydı yanıttan sonra yazıldığı için nadiren eksik kalabilir (veritabanı o an erişilemezse). Yanıtı bozmamak tercih edildi.

## Kodda nerede

- `common/audit/AuditRecorder.java`, `common/audit/AuditService.java`
- `audit/web/AccessAuditInterceptor.java`, `audit/web/AccessAuditRule.java`, `audit/config/AuditWebConfig.java`, `audit/service/AccessAuditWriter.java`
- `audit/controller/AuditLogController.java`, `audit/service/AuditLogQueryService.java`, `audit/model/AuditLogFilter.java`
- Migration'lar: `V1__baseline.sql` (`trg_audit_logs_immutable`), `V6__platform_admin_access_log.sql`, `V31__reporting_and_audit_indexes.sql`
- Testler: `audit/AuditTrailIT`, `audit/web/AccessAuditRuleTest`
