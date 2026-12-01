# ADR-0010: JWT erişim + yenileme token'ı, üç token türü ve ayrı doğrulama filtreleri

- **Durum:** Kabul edildi

## Bağlam

Sistemin üç ayrı kullanıcı kitlesi var: klinik personeli (web paneli), platform yöneticisi (platform paneli) ve hayvan sahibi (mobil). Proje dokümanı güvenli parola saklama, RBAC ve tenant izolasyonu istiyor. Personel hesabı mobil API'yi, sahip hesabı personel API'sini kullanamamalı (FG-H4). API durumsuz (stateless) olmalı; web ve mobil aynı API'yi kullanır.

## Karar

- **Durumsuz JWT.** HMAC-SHA ile imzalı erişim token'ı (`jjwt`, `JwtTokenService`), süresi 15 dakika (`JWT_ACCESS_TOKEN_TTL_SECONDS=900`). Oturum tutulmaz (`SessionCreationPolicy.STATELESS`).
- **Yenileme token'ı.** Rastgele, tek kullanımlık, süresi 14 gün (`JWT_REFRESH_TOKEN_TTL_SECONDS=1209600`). Veritabanında yalnız SHA-256 özeti saklanır. Her kullanımda döndürülür (eski iptal, yeni aynı aileye yazılır). İptal edilmiş token yeniden kullanılırsa (çalınma belirtisi) tüm aile iptal edilir. Üç ayrı tablo: `refresh_tokens` (V7, personel, organizasyon kapsamlı), `platform_refresh_tokens` (V16), `owner_refresh_tokens` (V30, yalnız SECURITY DEFINER fonksiyonlarla).
- **Üç token türü** (`typ` claim'i):
  - `TENANT_ACCESS` (personel): `sub`, `org`, `clinics` (yetkili şubeler), `perms` (yetki kodları), `mcp` (ilk girişte parola değiştirme zorunlu).
  - `PLATFORM_ACCESS` (platform yöneticisi): `sub`, `email`, `role=PLATFORM_ADMIN`.
  - `OWNER_ACCESS` (hayvan sahibi): `sub` (global sahip hesabı), `email`. Organizasyon taşımaz; her istekte veritabanından çözülür ([ADR-0012](0012-hayvan-sahibi-global-hesap.md)).
  Her ayrıştırıcı (`parseAccessToken`, `parsePlatformToken`, `parseOwnerToken`) yalnız kendi türünü kabul eder; yanlış tür 401'dir.
- **Ayrı filtre zincirleri.**
  - `PlatformSecurityConfig` (`@Order(1)`, `securityMatcher("/api/platform/**")`): yalnız `PlatformAuthenticationFilter`, tüm uçlar `PLATFORM_ADMIN` yetkisi ister. Bağlam `TenantContext.setPlatformAdmin` ile kurulur.
  - `SecurityConfig` (geri kalan her şey): `OwnerAuthenticationFilter` yalnız `/api/portal/**` yollarında çalışır ve `PORTAL_OWNER` yetkisi verir; `JwtAuthenticationFilter` personel yollarında çalışır, `X-Clinic-Id`'yi doğrular, `TenantContext`'i kurar ve `perms` listesini Spring yetkisine çevirir. Her filtre diğerlerinin yollarını atlar.
- **Yetkilendirme.** Uçlar `@PreAuthorize("hasAuthority('" + Permission.X + "')")` ile korunur (`@EnableMethodSecurity`). Yetki kodları `auth/security/Permission.java`'dadır (21 kod, ör. `clients.write`, `clinical.write`, `billing.manage`, `users.manage`). Rol → yetki eşlemesi veritabanındadır (`vet.seed_system_roles`, V22). Açık listede olmayan her uç kimlik doğrulama ister (varsayılan reddet).
- **Parolalar** `BCryptPasswordEncoder` ile saklanır (personel, platform ve sahip hesapları aynı `PasswordEncoder` bean'ini kullanır).
- **Çıkış.** Yenileme token ailesi iptal edilir; erişim token'ının `jti`'si süresi dolana kadar bellek içi iptal listesine alınır. Kullanıcı pasifleştirilince tüm yenileme token'ları iptal edilir (`UserService.deactivate`).
- **Birleşik giriş.** `/api/auth/sign-in` ve `/api/auth/organizations` (`UnifiedAuthController`) e-postadan uygun organizasyon/panel adaylarını SECURITY DEFINER fonksiyonla bulur (V17, V19).

## Gerekçe

- Durumsuz token, web ve mobil için aynı biçimde çalışır; sunucuda oturum deposu gerekmez.
- Kısa erişim süresi, sızan token'ın zararını sınırlar; döndürülen yenileme token'ı ve aile iptali çalınmayı fark eder.
- Token türlerinin ve filtre zincirlerinin ayrılması, bir kitlenin token'ının başka kitlenin uçlarında kazara kabul edilmesini yapı gereği engeller (FG-H4).
- Yetkilerin token'da taşınması, her istekte rol sorgusu yapmadan `@PreAuthorize` denetimini mümkün kılar.

## Sonuçlar ve ödünleşimler

- Rol ya da yetki değişikliği, mevcut erişim token'ının süresi dolana kadar (en çok 15 dakika) yansımaz.
- Erişim token iptal listesi bellek içidir: tek instance için geçerli, yeniden başlatmada sıfırlanır. Birden çok instance'ta paylaşılan bir depo gerekir.
- `JWT_SECRET` üretimde en az 32 karakterlik gizli değerle değiştirilmelidir.

## Değerlendirilen alternatifler

- **Sunucu oturumu (cookie + session):** mobil istemci ve yatay ölçekleme için daha zahmetli.
- **Tek token türü + rol claim'i:** bir filtre hatasında personel token'ı portal uçlarında geçerli sayılabilirdi.

## Kodda nerede

- `auth/config/SecurityConfig.java`, `auth/config/PlatformSecurityConfig.java`
- `auth/security/JwtAuthenticationFilter.java`, `PlatformAuthenticationFilter.java`, `OwnerAuthenticationFilter.java`, `Permission.java`
- `auth/service/JwtTokenService.java`, `RefreshTokenService.java`, `PlatformRefreshTokenService.java`, `portal/service/OwnerAuthService.java`
- `application.yml` → `app.security.jwt.*`; migration'lar `V7`, `V16`, `V22`, `V30`
- Testler: `JwtTokenServiceTest`, `JwtAuthenticationFilterTest`, `OwnerAuthenticationFilterTest`, `RefreshTokenServiceTest`, `portal/OwnerPortalIT` (token türü çapraz kullanım)
