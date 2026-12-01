# ADR-0012: Hayvan sahibi için global hesap, organizasyon başına `app_user` ve kart bağlama

- **Durum:** Kabul edildi

## Bağlam

Hayvan sahibi tek bir mobil uygulama kullanır ama hayvanları birden fazla klinik işletmesinde (farklı tenant'larda) kayıtlı olabilir. Sahip kaydını klinik açar (müşteri kartı); sahip daha sonra mobil hesap açar. Sahip yalnız kendi hayvanlarını, ziyaret özetlerini ve faturalarını görmeli (FG-H1, FG-H3). Başkasının hayvanına kimlikle erişim reddedilmeli. Tenant izolasyonu ([ADR-0004](0004-tenant-izolasyonu-rls.md)) bozulmamalı: sahip hesabı bir tenant'a ait değildir, oysa tüm klinik verisi tenant kapsamlıdır.

## Karar

- **Global sahip hesabı.** `vet.owner_accounts` (e-posta, telefon, normalize telefon, BCrypt parola özeti) ve `vet.owner_refresh_tokens` organizasyonsuz tablolardır (V30). RLS açıktır ve politika her şeyi reddeder (`definer_functions_only`: `USING (false)`). Uygulama rolü bu tablolara yalnız `SECURITY DEFINER` fonksiyonlarla erişir: `vet.portal_register_owner`, `vet.portal_find_owner_by_email`, `vet.portal_find_owner`, `vet.portal_store_refresh_token`, `vet.portal_rotate_refresh_token`, `vet.portal_revoke_refresh_token`.
- **Organizasyon başına kimlik.** Sahibin her organizasyonda bir `app_user` satırı vardır (rolsüz, şubesiz, kullanılamaz parola: personel girişi yapamaz). Eşleme `vet.owner_account_links (owner_account_id, organization_id, app_user_id)` tablosundadır ve tenant kapsamlıdır. Müşteri kartı bu kullanıcıya `clients.app_user_id` ile bağlanır. Böylece V1'deki sahip RLS politikaları (`owner_select_appointments`, `owner_insert_appointment_request` …) ve `vet.grant_owner_user_animal_access` trigger'ı değişmeden çalışır.
- **Kart bağlama kuralı (FG-B3).** `vet.portal_link_owner_cards`: hesabın e-postası **ve** normalize telefonu (yalnız rakamlar, son 10 hane; `vet.normalize_phone`) eşleşen, henüz başka hesaba bağlanmamış aktif müşteri kartları hesaba bağlanır. Kayıtta ve her girişte çalışır; klinik sonradan açtığı kartlar da bağlanır. Başka hesaba bağlı kart atlanır.
- **İstek başına tenant bağlamı.** Token (`OWNER_ACCESS`) yalnız sahip hesabı kimliğini taşır. `OwnerOrganizations` hesabın bağlı organizasyonlarını veritabanından çözer (`vet.portal_owner_links`) ve her organizasyon için `TenantContext` (organizasyon + oradaki `app_user`, şube yok) kurup ayrı transaction açar. Okuma ve randevu talebi yalnız sahip RLS politikalarının izin verdiği satırları görür. Bir organizasyondaki hata diğerini etkilemez.
- **Veri minimizasyonu.** Portal DTO'ları hekim iç notlarını içermez (`portal/dto/PortalVisitResponse`). Başkasının hayvanı ya da faturası görünmez; servis 404 döner.

## Gerekçe

- Sahip tek hesapla tüm kliniklerini görür; klinikler arasında veri paylaşılmaz, her organizasyon ayrı bağlamda okunur.
- Mevcut sahip RLS politikaları ve trigger'ları yeniden yazılmadan kullanılır; izolasyon yine veritabanında zorlanır.
- E-posta + telefon birlikte eşleşmesi, yalnız e-postayı bilen birinin başkasının kartını sahiplenmesini zorlaştırır.

## Sonuçlar ve ödünleşimler

- Sahibin her organizasyonda bir `app_user` satırı olur; personel kullanıcı listelerinde rolsüz olduğu için görünmez.
- Birden çok organizasyonlu sahipte istek, organizasyon sayısı kadar transaction açar.
- Kartta e-posta veya telefon yanlışsa bağlama olmaz; klinik kartı düzeltince bir sonraki girişte bağlanır.

## Değerlendirilen alternatifler

- **Organizasyon başına ayrı sahip hesabı:** sahip her klinik için ayrı kayıt olurdu.
- **Organizasyonlar arası okuyan tek SECURITY DEFINER sorgu:** RLS'i fiilen deler; her yeni ekran için yeni ayrıcalıklı fonksiyon gerekirdi.

## Kodda nerede

- `V30__owner_portal.sql`
- `portal/service/OwnerAuthService.java`, `OwnerOrganizations.java`, `PortalPetService.java`, `PortalAppointmentService.java`, `PortalInvoiceService.java`, `PortalNotificationService.java`
- `portal/repository/OwnerAccountRepository.java`, `PortalReadRepository.java`; `portal/model/OwnerAccount.java`, `OwnerLink.java`
- `auth/security/OwnerAuthenticationFilter.java`, `auth/service/JwtTokenService.java` (`OWNER_ACCESS`)
- Testler: `portal/OwnerPortalIT`
