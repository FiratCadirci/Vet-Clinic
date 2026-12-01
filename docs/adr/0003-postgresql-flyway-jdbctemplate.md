# ADR-0003: PostgreSQL, Flyway migration'ları ve JdbcTemplate repository'leri

- **Durum:** Kabul edildi

## Bağlam

Proje dokümanı PostgreSQL, `tenant_id`/`branch_id` ile erişim kapsamı ve işlemsel tutarlılık istiyor. Kritik kurallar (randevu çakışması, eksi stok, fatura kesimi) eşzamanlı isteklerde de doğru kalmalı. Şema satır düzeyi güvenlik (RLS), `EXCLUDE` kısıtları, trigger'lar ve `SECURITY DEFINER` fonksiyonları kullanıyor. Bunları bir ORM'in şema üretimine bırakmak mümkün değil.

## Karar

- Veritabanı **PostgreSQL 17**, tüm nesneler `vet` şemasında.
- Şema yalnız **Flyway** migration'larıyla değişir: `apps/api/src/main/resources/db/migration/V1__baseline.sql` … `V31__reporting_and_audit_indexes.sql`. V20 ve V27 numaraları kullanılmadı; Flyway sıra boşluğunu sorun etmez. Uygulanmış migration değiştirilmez, düzeltme yeni migration'la yapılır.
- Migration'lar yönetici kullanıcıyla (`FLYWAY_USER`), uygulama RLS'e tabi `vet_app` rolüyle çalışır ([ADR-0004](0004-tenant-izolasyonu-rls.md)). `spring.jpa.hibernate.ddl-auto: none`: Hibernate şemaya dokunmaz.
- Veri erişimi çoğunlukla **`JdbcTemplate`** ile yazılmış repository sınıflarıdır (ör. `BillingJdbcRepository`, `AppointmentJdbcRepository`, `InventoryJdbcRepository`, `VaccineJdbcRepository`). SQL yalnız repository'dedir; servis SQL bilmez.
- Basit, tek tabloluk kimlik kayıtları için az sayıda Spring Data JPA repository'si vardır: `AppUserRepository`, `OrganizationRepository`, `ClinicRepository`, `ClinicGroupRepository`, `RefreshTokenRepository`, `PlatformAdminRepository`, `PlatformRefreshTokenRepository`, `ProductRepository`, `AuditLogRepository`.
- `*/model` altındaki `@Entity` sınıflarının çoğu (82 sınıftan 73'ü) hiçbir repository tarafından kullanılmaz. Bunlar şemanın Java tarafındaki eşlemesidir ve tabloları belgeler; davranış taşımaz. Okuma/yazma, ilgili JdbcTemplate repository'sinde açık SQL ile yapılır.
- Para alanları `numeric` ([ADR-0009](0009-para-numeric-bigdecimal.md)), zaman alanları `timestamptz`.

## Gerekçe

- PostgreSQL; `EXCLUDE USING gist`, RLS politikaları, trigger, advisory lock ve `numeric` tiplerinin hepsini sunar. Kritik kurallar veritabanında garanti edilir ([ADR-0005](0005-kritik-kurallar-veritabaninda.md)).
- Açık SQL; kilitleme (`FOR UPDATE`), RLS altında hangi satırın görüneceği ve trigger'ın hangi ifadede çalışacağı üzerinde tam kontrol verir. ORM'in ürettiği sorgular bu kuralları gizleyebilirdi.
- Sürümlü migration'lar, veritabanını her ortamda (geliştirme, Docker, test) aynı sırayla kurar. Entegrasyon testleri her koşuda boş veritabanına tüm migration'ları uygular ([ADR-0011](0011-test-stratejisi.md)).

## Sonuçlar ve ödünleşimler

- SQL elle yazılır; tablo değişikliği repository'lerde de güncellenmelidir. Entegrasyon testleri bu kaymayı yakalar.
- Kullanılmayan entity sınıfları kodda yer kaplar ve şemayla elle senkron tutulmalıdır. Silinmedi, çünkü ekip üyesinin kodunda şema dokümanı görevi görüyor.
- Kuralın bir kısmı PL/pgSQL'dedir; Java'yı okuyan kişi migration'ı da okumalıdır. Servislerde ilgili trigger Javadoc'ta adıyla anılır.

## Değerlendirilen alternatifler

- **Yalnız JPA/Hibernate:** RLS ve trigger tabanlı kurallarla birlikte, ilişki eşlemesinin ürettiği örtük sorgular hata ayıklamayı zorlaştırırdı.
- **Hibernate `ddl-auto` ile şema üretimi:** RLS, `EXCLUDE` ve fonksiyonları üretemez.

## Kodda nerede

- Migration'lar: `apps/api/src/main/resources/db/migration/`
- Flyway ayarı: `application.yml` → `spring.flyway.*`
- JdbcTemplate repository'leri: `*/repository/*JdbcRepository.java`, `common/sequence/SequenceCounterRepository.java`
- Yerel kurulum: `apps/api/db/dev-setup.sql`, `scripts/db-setup.mjs`
