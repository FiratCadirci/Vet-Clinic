# ADR-0001: Katmanlı modüler monolit

- **Durum:** Kabul edildi

## Bağlam

Proje dokümanı sunum, uygulama servisleri, alan modeli ve veri erişimi katmanlarından oluşan katmanlı modüler monolit öneriyor. Klinik, hasta, muayene, aşı, randevu, stok, faturalama ve abonelik modülleri belirgin sınırlarla ayrılmalı. Ekip küçük, teslim süresi kısa. Modüller arasında sık işlemsel tutarlılık gerekiyor (ör. fatura kesimi stoğu ve komisyonu aynı anda yazar).

## Karar

- Backend tek bir Spring Boot uygulamasıdır (`apps/api`), tek PostgreSQL veritabanı kullanır.
- Her iş alanı ayrı bir pakettir: `org.codeflow.veterineryproject.<modül>`. Modül içinde katmanlar alt paketlerdir:
  - `controller`: REST uçları, `@PreAuthorize` ile yetki, istek doğrulama (`@Valid`).
  - `service`: iş kuralları ve transaction sınırı (`@Transactional`).
  - `repository`: SQL yalnız burada (çoğunlukla `JdbcTemplate`).
  - `dto`: API'ye giren ve çıkan `record` tipleri. Entity API'den dönmez.
  - `model`: alan nesneleri ve tablo eşlemeleri.
- Desen sınıfları ilgili modülde kendi alt paketindedir: `encounter/workflow`, `vaccine/factory`, `commission/policy`, `inventory/allocation`, `notification/channel`, `notification/push`, `notification/event`.
- Ortak altyapı `common` paketindedir: tenant bağlamı (`common/tenant`), hata yönetimi (`common/api`), denetim izi (`common/audit`), olaylar (`common/event`), sayfalama, tarih, sıra numarası, dosya depolama.
- Modüller arası ilişki düz `UUID` alanlarıyla kurulur; bir modül başka modülün tablosuna kendi repository'sinden yazmaz, onun servisini çağırır (ör. `billing` → `inventory/service/StockConsumptionService`).
- Bildirim gibi yan etkiler doğrudan çağrı yerine olayla tetiklenir ([ADR-0006](0006-olay-tabanli-bildirim.md)).

## Gerekçe

- Tek dağıtım birimi ve tek veritabanı: modüller arası işlemler tek transaction'da kalır, dağıtık işlem gerekmez.
- Paket sınırı, mikroservise gerek kalmadan modül sınırını görünür kılar.
- Katmanlar arası bağımlılık tek yönlüdür: controller → service → repository → PostgreSQL.

## Sonuçlar ve ödünleşimler

- Modüller tek süreçte çalışır; bir modül yük altında kalırsa ayrı ölçeklenemez. Bu ölçekte sorun değil.
- Paket sınırını derleyici zorlamaz; kurala uyum kod incelemesiyle korunur.
- Döngüsel bağımlılıktan kaçınmak için birleştirici servisler bilinçli olarak bir modüle konur. Örnek: randevu klinik özeti (`appointment/service/AppointmentClinicalService`) hem muayene hem aşı servisini kullanır.

## Değerlendirilen alternatifler

- **Mikroservisler:** her modül ayrı servis. Dağıtık işlem, ağ hatası ve işletim yükü getirir. Ekip ve süre için fazla.
- **Katmansız tek paket:** hızlı başlar ama modül sınırları kaybolur, desen ve SOLID anlatımı zorlaşır.

## Kodda nerede

- Paket düzeni: `apps/api/src/main/java/org/codeflow/veterineryproject/*`
- Örnek modül: `billing/{controller,service,repository,dto,model,pdf}`
- Ortak altyapı: `common/*`
- Kurallar: `apps/api/docs/ARCHITECTURE.md`, `apps/api/docs/DEVELOPMENT.md`
