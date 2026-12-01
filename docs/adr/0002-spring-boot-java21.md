# ADR-0002: Backend için Spring Boot 3 ve Java 21

- **Durum:** Kabul edildi (ilk prototipteki NestJS kararının yerine)

## Bağlam

Proje dokümanı backend için "REST API; ASP.NET Core, NestJS veya FastAPI; katmanlı iş kuralları" bekliyor. Web için React, mobil için Flutter veya eşdeğerini öneriyor.

Projenin ilk iskeleti NestJS (TypeScript) ile kuruldu. Ekip, önceki proje çalışmasında backend'i Java 21 ve Spring Boot 3 ile ayrıca geliştirmişti: Flyway migration'ları, PostgreSQL RLS, kimlik doğrulama, müşteri/hayvan, randevu, muayene ve aşı modülleri. Ekip iki backend'i birlikte sürdürmek yerine birini seçmek zorundaydı.

## Karar

- Backend **Spring Boot 3.4 / Java 21** ile yazılır (`apps/api`). NestJS backend kaldırıldı; eksik modüller aynı kurallarla Java'da tamamlandı.
- Web (`apps/web`, React 19 + TypeScript) ve mobil (`apps/mobile`, Expo + TypeScript) değişmedi. Backend ile yalnız REST/JSON sözleşmesi üzerinden konuşurlar.
- Kullanılan Spring bileşenleri: Spring Web MVC (REST), Spring Security (JWT filtreleri, `@PreAuthorize`), Bean Validation (`@Valid`, Türkçe alan mesajları), Spring transaction yönetimi (`@Transactional`), `JdbcTemplate`, springdoc-openapi (`/v3/api-docs`, Swagger UI), Spring Mail, `@Scheduled` görevler. Derleme Gradle ile yapılır.

## Gerekçe

- **Eşdeğer çerçeve.** Spring Boot, dokümanda sayılan çerçevelerle aynı sınıftadır: katmanlı REST uygulaması, bağımlılık enjeksiyonu, doğrulama, transaction yönetimi, güvenlik ve OpenAPI dokümanı hazır gelir. Dokümanın asıl beklentisi olan "REST API ve katmanlı iş kuralları" aynen karşılanır. Liste bir öneri olarak okundu; seçilen çerçeve bu listede yoktur ve bunu açıkça kaydediyoruz.
- **Var olan iş.** Java backend'inde çok kiracılı veritabanı tasarımı (FORCE RLS, `vet_app` rolü, tenant bağlamlı transaction yöneticisi) ve ilk modüller hazırdı. Bunları korumak, NestJS'e taşımaktan daha az riskliydi.
- **Ders kapsamı.** Not kriterleri OOP, SOLID ve tasarım desenlerini öne çıkarıyor. Java'nın sınıf, arayüz, `abstract`/`final` metot ve erişim belirleyicileri bu desenleri (Template Method, Factory Method, Strategy, Adapter, Decorator) kodda açıkça gösterir.
- **Tip güvenliği ve olgun ekosistem.** Derleme zamanı tip denetimi, `record` DTO'lar, PostgreSQL sürücüsü, Flyway ve Testcontainers ile gerçek veritabanı testleri olgun ve iyi belgelenmiş araçlardır.

## Sonuçlar ve ödünleşimler

- Backend ile istemciler farklı dildedir. Tipler paylaşılamaz; web tarafında DTO tipleri elle tutulur. Sözleşme `docs/openapi.json` ile belgelenir.
- Fiyat hesabı gibi iki tarafta da gereken kurallar iki dilde yazılır. Eşliği ortak test vektörleri kanıtlar (`billing/pricing-vectors.json`: `LinePricingTest`, web `pricing.test.ts`). Bkz. [ADR-0009](0009-para-numeric-bigdecimal.md).
- Geliştirme ortamı için JDK 21 gerekir. `scripts/gradle.mjs` JDK'yı bulup Gradle'ı çalıştırır (`npm run api`, `npm run test:api`).
- NestJS sürümündeki iş kuralları ve e2e senaryoları işlevsel referans olarak kullanıldı; davranışlar Java testleriyle yeniden kanıtlandı.

## Değerlendirilen alternatifler

- **NestJS'te kalmak:** tek dil avantajı vardı. Ancak Java backend'indeki RLS tasarımı ve modüllerin taşınması gerekecekti.
- **ASP.NET Core / FastAPI:** ekipte bu çerçevelerle hazır bir kod tabanı yoktu.

## Kodda nerede

- `apps/api/build.gradle` (Spring Boot 3.4.2, Java toolchain 21, springdoc, jjwt, Flyway, Testcontainers)
- `apps/api/src/main/java/org/codeflow/veterineryproject/VeterineryProjectApplication.java`
- `apps/api/src/main/resources/application.yml`
- `scripts/gradle.mjs`, `apps/api/Dockerfile`
