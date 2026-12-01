# Mimari karar kayıtları (ADR)

Her kayıt bir mimari kararı, bağlamını, gerekçesini, sonuçlarını ve kodda nerede uygulandığını belgeler. Biçim: kısa MADR. Yollar `apps/api/src/main/java/org/codeflow/veterineryproject/` köküne göredir; migration'lar `apps/api/src/main/resources/db/migration/` altındadır.

| No | Karar | Durum |
|---|---|---|
| [ADR-0001](0001-katmanli-moduler-monolit.md) | Katmanlı modüler monolit | Kabul edildi |
| [ADR-0002](0002-spring-boot-java21.md) | Backend için Spring Boot 3 ve Java 21 | Kabul edildi |
| [ADR-0003](0003-postgresql-flyway-jdbctemplate.md) | PostgreSQL, Flyway migration'ları ve JdbcTemplate repository'leri | Kabul edildi |
| [ADR-0004](0004-tenant-izolasyonu-rls.md) | Tenant izolasyonu: PostgreSQL RLS, `vet_app` rolü ve 404 yanıtı | Kabul edildi |
| [ADR-0005](0005-kritik-kurallar-veritabaninda.md) | Kritik iş kurallarını veritabanında garanti etmek | Kabul edildi |
| [ADR-0006](0006-olay-tabanli-bildirim.md) | Olay tabanlı bildirim (Observer), kanal adaptörleri ve hata yalıtımı | Kabul edildi |
| [ADR-0007](0007-expo-react-native-mobil.md) | Hayvan sahibi mobil uygulaması için Expo (React Native) | Kabul edildi |
| [ADR-0008](0008-komisyon-strategy.md) | Komisyon: Strategy ile politika seçimi, hesap fatura trigger'ında | Kabul edildi |
| [ADR-0009](0009-para-numeric-bigdecimal.md) | Para tutarları `numeric` / `BigDecimal`, satır bazında yuvarlama | Kabul edildi |
| [ADR-0010](0010-jwt-uc-token-turu.md) | JWT erişim + yenileme token'ı, üç token türü ve ayrı doğrulama filtreleri | Kabul edildi |
| [ADR-0011](0011-test-stratejisi.md) | Test stratejisi: gerçek PostgreSQL'de entegrasyon, desenlere birim testi | Kabul edildi |
| [ADR-0012](0012-hayvan-sahibi-global-hesap.md) | Hayvan sahibi için global hesap, organizasyon başına `app_user` ve kart bağlama | Kabul edildi |
| [ADR-0013](0013-denetim-izi.md) | Denetim izi: değişiklikler serviste, görüntülemeler interceptor'da, kayıtlar değişmez | Kabul edildi |

İlk prototipte (NestJS) alınan iki karar değişti: backend çerçevesi (ADR-0002) ve paranın kuruş tam sayı olarak tutulması (ADR-0009). Yeni kayıtlar bu değişiklikleri ve nedenlerini açıklar.
