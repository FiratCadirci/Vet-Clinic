# ADR-0006: Olay tabanlı bildirim (Observer), kanal adaptörleri ve hata yalıtımı

- **Durum:** Kabul edildi

## Bağlam

Randevu onayı/iptali, aşı kaydı, yaklaşan aşı, kritik stok, fatura ve personel daveti olaylarında uygulama içi, e-posta ve push bildirimi gitmeli (FG-I1). Kullanıcı tercihleri dikkate alınmalı (FG-I2), her gönderim kaydedilmeli (FG-I3). Proje dokümanı bunun için Observer desenini öneriyor. Bildirim hatası iş işlemini bozmamalı (FG-I4, FOG-4). Geri alınan bir işlem için de bildirim gitmemeli.

## Karar

- **Olaylar.** İş modülleri bildirimden habersizdir. Yalnız `common/event/DomainEvents` içindeki bir `record`'u `ApplicationEventPublisher.publishEvent` ile yayınlar: `AppointmentStatusChangedEvent`, `AppointmentRescheduledEvent`, `VaccineRecordedEvent`, `StockLowEvent`, `InvoiceIssuedEvent`, `StaffInvitedEvent`, `EncounterClosedEvent`. Olay yalnız kimlik taşır (organizasyon, kayıt kimlikleri); tıbbi içerik taşımaz.
- **Commit sonrası dinleme.** `NotificationEventListener.onDomainEvent` `@TransactionalEventListener(phase = AFTER_COMMIT, fallbackExecution = true)` ile çalışır. İş transaction'ı geri alınırsa olay hiç işlenmez.
- **Olay başına işleyici.** Her bildirim türü bir `NotificationEventHandler<E>` bileşenidir (`eventType()`, `compose(E)`): `AppointmentStatusNotificationHandler`, `AppointmentRescheduledNotificationHandler`, `VaccineRecordedNotificationHandler`, `StockLowNotificationHandler`, `InvoiceIssuedNotificationHandler`, `StaffInvitedNotificationHandler`. Dinleyici işleyicileri Spring'den liste olarak alır ve olay sınıfına göre gruplar. Yeni bildirim = yeni işleyici; dinleyici değişmez. `EncounterClosedEvent` yayınlanır ama şu an bildirimi yoktur.
- **Arka plan kuyruğu.** `NotificationDispatcher` işi küçük bir `ThreadPoolTaskExecutor` kuyruğuna verir (2–4 iş parçacığı). Olayı yayınlayanın tenant bağlamı işe taşınır (`TenantContext.withTenant`); RLS altında çalışmaya devam eder. Kuyruk doluysa ya da mesaj üretilemezse hata loglanır, dışarı taşmaz. Kapanışta kuyruktaki işlerin bitmesi beklenir.
- **Gönderim hattı.** `NotificationService` her alıcı × kanal için tercihe bakar, denemeyi `notification_outbox`'a `PENDING` ya da `SKIPPED` olarak yazar, commit sonrası kanala teslim eder, sonucu `SENT` / `FAILED` (hata metniyle) işaretler. Kanal hatası yakalanır.
- **Kanallar (Adapter).** `NotificationChannel` arayüzü: `InAppChannel`, `EmailChannel` (Spring Mail), `PushChannel`. `NotificationChannelRegistry` hepsini toplar. `PushChannel` HTTP bilmez, `PushGateway` arayüzünü kullanır: `ExpoPushGateway` (`app.push.enabled=true`) ya da `DisabledPushGateway` (`PushGatewayConfig`). Türün izin verdiği kanallar `NotificationType` kataloğundadır.
- **Zamanlanmış hatırlatma.** `VaccineReminderJob` her gün 09:00'da (`Europe/Istanbul`, `app.notifications.vaccine-reminder-cron`) tüm organizasyonları dolaşır. Her organizasyon için ayrı tenant bağlamı kurar; 3 gün içinde vadesi gelen ya da geciken aşıları `vet.vaccine_reminder_candidates` fonksiyonundan alır. Tekrar gönderimi `vaccine_reminder_dispatches` tablosunun birincil anahtarı `(organization_id, vaccine_record_id, reminder_kind)` engeller: satır önce yazılır, yazılamazsa bildirim gitmez.

## Gerekçe

- Observer, iş modüllerini bildirim ayrıntılarından ayırır (DIP, OCP). Randevu servisi e-posta, push ya da tercih bilmez.
- `AFTER_COMMIT`, hayalet bildirimi (geri alınmış işlem için mesaj) önler.
- Arka plan kuyruğu, SMTP veya Expo gecikmesinin HTTP yanıtını bekletmesini önler.
- Tekilliğin veritabanı anahtarıyla sağlanması, zamanlanmış görev ile elle tetikleme çakışsa bile tek bildirim garanti eder.

## Sonuçlar ve ödünleşimler

- Kuyruk bellek içidir. Uygulama çökerse kuyruktaki bildirim kaybolabilir; `notification_outbox`'ta `PENDING` kalır. Bu ölçekte kabul edildi; kalıcı mesaj kuyruğu eklenmedi.
- Bildirim gecikmeli gelir (milisaniyeler). Testler bunu bekleyerek doğrular.
- Gerçek telefonda push için Expo development build ve FCM/APNs yapılandırması gerekir. Geliştirmede push varsayılan olarak kapalıdır (`PUSH_ENABLED=false`).

## Değerlendirilen alternatifler

- **Servisten doğrudan bildirim çağrısı:** iş servisi kanal ve tercih ayrıntısına bağımlı olurdu, hata iş işlemine taşınırdı.
- **Harici mesaj kuyruğu (RabbitMQ, Kafka):** daha dayanıklı, ama ek altyapı. Proje kapsamı için fazla.

## Kodda nerede

- `common/event/DomainEvents.java`
- `notification/event/*` (dinleyici, işleyiciler, `NotificationTexts`, `OwnerRecipients`)
- `notification/service/NotificationDispatcher.java`, `NotificationService.java`, `VaccineReminderJob.java`
- `notification/channel/*`, `notification/push/*`, `notification/model/NotificationType.java`
- Migration: `V25__notifications.sql`
- Testler: `notification/NotificationDispatcherTest`, `NotificationServiceTest`, `PushChannelTest`, `ExpoPushGatewayTest`, `NotificationDeliveryIT`, `NotificationPreferenceIT`, `VaccineReminderIT`
