# VetClinic

Veteriner klinikleri için çok kiracılı (multi-tenant) yönetim platformu: hasta hayvan, muayene, aşı takvimi, randevu, stok, satış/fatura, abonelik ve komisyon. Grup 16 projesi.

| Bileşen | Klasör | Teknoloji |
|---|---|---|
| Backend (REST API) | `apps/api` | Spring Boot 3.4 / Java 21, Spring Security (JWT), JdbcTemplate, Flyway, springdoc-openapi |
| Veritabanı | Docker `db` | PostgreSQL 17, şema `vet`, FORCE RLS, `vet_app` rolü |
| Klinik web paneli + platform paneli | `apps/web` | React 19, Vite, Mantine, TanStack Query |
| Hayvan sahibi mobil uygulaması | `apps/mobile` | Expo SDK 58 (React Native), Expo Router |
| Dokümanlar | `docs/` | Gereksinimler, mimari ve UML, ADR, ER, yetki matrisi, OpenAPI, test raporu, PDF rapor |

## Gereksinimler

- **Node.js 24+** (LTS): https://nodejs.org
- **Docker Desktop** (Windows'ta WSL2 ile): PostgreSQL ve e-posta test sunucusu (Mailpit) için
- **Git**
- Mobil için telefonda **Expo Go** uygulaması (Play Store / App Store)

## Kurulum (ilk kez)

Backend (`apps/api`, Spring Boot 3) için ayrıca **JDK 21** gerekir. `JAVA_HOME` tanımlı değilse Windows'ta
`C:\Program Files\{Microsoft,Eclipse Adoptium,Java}\jdk-21*` klasörleri otomatik bulunur. Gradle wrapper repoda
olduğu için ayrı Gradle kurulumu gerekmez.

```bash
git clone <repo-adresi> vetclinic
cd vetclinic
npm install                       # web + mobil bağımlılıkları (npm workspaces)
cp apps/api/.env.example apps/api/.env
npm run db:up                     # PostgreSQL + Mailpit (Docker); ilk açılışta veterinery veritabanı ve vet_app rolü kurulur
npm run db:setup                  # (yalnız mevcut Docker volume'ü varsa) veterinery veritabanını ve vet_app rolünü hazırlar
npm run seed                      # veterinery'yi sıfırlar, API'yi açıp Flyway migration'larını uygular, demo verisini yükler, API'yi kapatır
npm run api                       # API: http://localhost:3000
npm run test:api                  # backend testleri (entegrasyon testleri geçici vet_it_* veritabanı açıp siler)
```

> `npm run seed` çalışırken 3000 portunda başka bir API açık olmamalıdır (seed kendi API'sini başlatır ve sonunda kapatır).
> Demo hesapları ve senaryolar: [docs/demo-accounts.md](docs/demo-accounts.md) (seed tarafından üretilir).
> `apps/api/.env` içindeki `JWT_SECRET`'ı üretimde mutlaka değiştirin (en az 32 karakter).

## Çalıştırma

Üç ayrı terminalde:

```bash
npm run api       # http://localhost:3000/api   ·  Swagger: http://localhost:3000/swagger-ui.html
npm run web       # http://localhost:5173
npm run mobile    # QR kodu Expo Go ile okutun
```

- **E-postalar** (randevu onayı, aşı hatırlatması): http://localhost:8025 (Mailpit)
- **Demo hesapları:** [docs/demo-accounts.md](docs/demo-accounts.md). Tüm parolalar `Demo12345!`.

### Tüm sistemi Docker ile çalıştırmak (geliştirme ortamı kurmadan)

```bash
docker compose --profile app up -d --build
```

| Servis | Adres |
|---|---|
| Web paneli (HTTPS) | https://localhost:8443. Yerel sertifika olduğu için tarayıcı ilk açılışta uyarı verebilir. |
| Web paneli (HTTP) | http://localhost:8080 |
| API + Swagger | http://localhost:3000/swagger-ui.html |
| E-postalar (Mailpit) | http://localhost:8025 |

API konteyneri açılırken migration'ları otomatik uygular. Demo verisi için ardından `npm run seed` çalıştırın (Node.js gerekir), ya da web panelinden `/signup` ile yeni klinik açın.

### Mobil uygulamayı telefonda açmak

1. Telefon ve bilgisayar **aynı Wi-Fi ağında** olmalı.
2. `npm run mobile` → terminaldeki QR kodu Expo Go ile okutun.
3. Uygulama API adresini otomatik olarak bilgisayarın IP'sinden türetir (`http://<bilgisayar-ip>:3000/api`). Profil ekranında görünür.
4. Bağlanamıyorsa Windows Güvenlik Duvarı 3000 portunu engelliyordur. Yönetici PowerShell'de:
   ```powershell
   New-NetFirewallRule -DisplayName "VetClinic API" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
   ```
5. Farklı bir adres gerekiyorsa `apps/mobile/.env` dosyasına `EXPO_PUBLIC_API_URL=http://192.168.1.20:3000/api` yazın.

## Testler

```bash
npm test                          # backend birim + entegrasyon (Gradle) ve web birim (Vitest) testleri
```

Backend entegrasyon testleri (`*IT`) Docker'daki PostgreSQL'de her koşuda geçici bir `vet_it_*` veritabanı açar ve sonunda siler. Tek sınıf: `node scripts/gradle.mjs test --tests "*BillingSalesIT"`. Kapsam ve sonuçlar: [docs/test-report.md](docs/test-report.md).

Diğer kontroller:

```bash
cd apps/web    && npx tsc -b && npx vite build
cd apps/mobile && npx tsc --noEmit && npx expo-doctor
```

## Veritabanı

| Komut | Ne yapar |
|---|---|
| `npm run db:up` / `npm run db:down` | Docker konteynerlerini (PostgreSQL 17 + Mailpit) başlatır / durdurur |
| `npm run db:setup` | `veterinery` veritabanını, `vet` şemasını ve RLS'e tabi `vet_app` rolünü hazırlar (`apps/api/db/dev-setup.sql`, tekrar çalıştırılabilir) |
| `npm run seed` | `veterinery`'yi siler ve yeniden kurar, API'yi başlatıp migration'ları uygular, demo verisini API üzerinden yükler, `docs/demo-accounts.md`'yi üretir |
| `npm run api` | API'yi başlatır; Flyway bekleyen migration'ları yönetici kullanıcıyla (`FLYWAY_USER`) uygular |
| `npm run test:api` | Backend birim + entegrasyon testleri (her koşu geçici `vet_it_*` veritabanı kullanır) |

- Migration'lar: `apps/api/src/main/resources/db/migration` (`V<numara>__<ad>.sql`, Flyway). Uygulanmış migration dosyası değiştirilmez; değişiklik yeni bir migration ile yapılır.
- Uygulama veritabanına RLS'e tabi `vet_app` rolüyle bağlanır; migration'lar ve seed'in SQL adımları yönetici kullanıcı `vet` ile çalışır. Bağlantı ayarları `apps/api/.env`.

### Yedekleme

```bash
npm run db:backup                                        # backups/vetclinic-<tarih>.dump
npm run db:restore -- backups/vetclinic-20261110-2150.dump   # mevcut veriyi yedektekiyle değiştirir
```

## Proje yapısı

```
apps/api/                               Spring Boot backend (Gradle)
  src/main/java/org/codeflow/veterineryproject/
    <modül>/controller|service|repository|dto|model
                                        modüller: organization, clinic, user, staff, client, animal, patient,
                                        appointment, encounter, prescription, vaccine, product, inventory, billing,
                                        commission, subscription, notification, portal, platform, report, audit, search
    encounter/workflow/                 Template Method: muayene akışları (EncounterFlow, *Step)
    vaccine/factory/                    Factory Method: tür bazlı aşı takvimi
    commission/policy/                  Strategy: komisyon politikası
    inventory/allocation/               Strategy: FEFO lot seçimi
    notification/channel|push|event/    Observer + Adapter: olay → bildirim kanalları (uygulama içi, e-posta, push)
    common/                             tenant bağlamı (TenantContext, TenantAwareTransactionManager), hata eşleme,
                                        denetim (AuditRecorder), olaylar (DomainEvents), sayfalama, dosya deposu
    auth/                               JWT, güvenlik filtreleri, Permission sabitleri
  src/main/resources/db/migration/      Flyway migration'ları (V1–V31: şema, RLS, trigger'lar, SECURITY DEFINER fonksiyonlar)
  src/test/java/...                     birim (*Test) ve gerçek PostgreSQL entegrasyon (*IT) testleri
  db/dev-setup.sql                      veritabanı ve vet_app rolü hazırlığı
  docs/                                 backend kuralları ve API sözleşmeleri (ARCHITECTURE.md, DEVELOPMENT.md, API.md)
apps/web/src/
  lib/                                  API istemcisi, oturum, şube seçimi, biçimlendirme
  layout/, pages/, components/
apps/mobile/src/
  app/                                  Expo Router ekranları
  lib/, components/
scripts/                                gradle.mjs (backend çalıştırıcı), veritabanı hazırlığı ve yedekleme betikleri
docs/                                   gereksinimler, mimari, ADR, ER, yetki matrisi, OpenAPI, test raporu
  scripts/                              doküman üreteçleri (gen-er, export-openapi, test-report)
```

## Dokümanlar

- **Proje raporu (PDF):** [docs/VetClinic_Proje_Raporu.pdf](docs/VetClinic_Proje_Raporu.pdf). Aşağıdakilerin hepsi, diyagramlar çizilmiş halde.
- [Gereksinim analizi ve izlenebilirlik](docs/requirements.md) (FG/FOG gereksinimleri → test sınıfı ve metodu)
- [Mimari ve tasarım](docs/architecture.md): UML bileşen, dağıtım, use case, class ve sequence diyagramları, tasarım desenleri, çok kiracılık ve RLS
- [Mimari karar kayıtları (ADR)](docs/adr/README.md)
- [SOLID ve nesne yönelimli tasarım](docs/solid.md)
- [ER diyagramı](docs/er-diagram.md) ve [rol / şube / tenant yetki matrisi](docs/permission-matrix.md): veritabanından üretilir
- [REST API (OpenAPI)](docs/openapi.json); canlı: <http://localhost:3000/swagger-ui.html>
- [Test raporu](docs/test-report.md) (birim + entegrasyon + web)
- [Diyagram görselleri (PNG)](docs/diagrams/README.md)
- [Demo hesapları ve senaryolar](docs/demo-accounts.md), [sunum rehberi](docs/sunum-rehberi.md)

Hepsini yeniden üretmek için (Docker açık; internet gerekir, diyagramlar Mermaid CDN ile çizilir):

```bash
npm run api       # bir terminalde: migration'ları uygular; OpenAPI çalışan API'den alınır
npm run docs      # başka bir terminalde: ER + yetki matrisi, OpenAPI, testler + test raporu, PNG'ler, PDF
```

Tek tek: `node docs/scripts/gen-er.mjs` (veritabanı), `node docs/scripts/export-openapi.mjs` (çalışan API), `node docs/scripts/test-report.mjs` (testleri koşar; `--skip-api` mevcut backend sonuçlarını kullanır), `node docs/render-diagrams.mjs`, `node docs/build-pdf.mjs`.

## Katkı

Ekip çalışma akışı (Issue → branch → PR → review), branch adları ve kurallar: [CONTRIBUTING.md](CONTRIBUTING.md).
