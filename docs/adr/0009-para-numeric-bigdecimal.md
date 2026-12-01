# ADR-0009: Para tutarları `numeric` / `BigDecimal`, satır bazında yuvarlama

- **Durum:** Kabul edildi (ilk prototipteki "kuruş cinsinden tam sayı" kararının yerine)

## Bağlam

Satışta KDV, indirim ve toplam doğru hesaplanmalı (FG-G1). Fiyatlar KDV hariç girilir. Kayan noktalı sayı (`double`) para için güvenilir değildir: 0,1 + 0,2 tam 0,3 etmez. İlk NestJS prototipi parayı kuruş cinsinden tam sayı tutuyordu. Java backend'inin şeması ise başından beri parayı PostgreSQL `numeric(14,2)` olarak tanımlıyor.

## Karar

- **Veritabanı:** para kolonları `numeric(14,2)` (ör. `invoice_lines.unit_price`, `products.sale_price`, `service_catalog.default_price`), miktar `numeric(14,3)`, oranlar yüzde olarak `numeric`.
- **Java:** para ve oranlar `BigDecimal`. DTO'larda `@DecimalMin` ile doğrulanır. `double` kullanılmaz.
- **Satır fiyatlama kuralı (V28).** Fiyatlar KDV hariçtir:
  - brüt = round(miktar × birim fiyat, 2)
  - indirim tutar olarak (TL) tutulur (`discount_amount`); brütü aşamaz (`ck_invoice_lines_discount_le_gross`)
  - net = brüt − indirim
  - KDV = round(net × KDV oranı / 100, 2), **satır bazında**
  - satır toplamı = net + KDV; fatura toplamları satırların toplamıdır
  - Yuvarlama iki ondalığa, yarım kuruş sıfırdan uzağa (`RoundingMode.HALF_UP`; PostgreSQL `round(numeric, 2)` ile aynı)
- Kural üç yerde aynıdır: `invoice_lines` üretilmiş kolonları (`net_amount`, `tax_amount`, `line_total`; saklanan değer bunlardır), Java `LinePricing` (indirimi üretir, doğrular) ve web canlı önizlemesi (`apps/web/src/components/admin/pricing.ts`).
- **Web:** API'den gelen TL değeri sınırda kuruş tam sayısına çevrilir (`lib/format.ts` → `toKurus`, `components/admin/salesApi.ts`); önizleme hesabı tam sayıyla yapılır, ekranda `money()` ile "1.234,50 ₺" biçiminde gösterilir.
- Komisyon da aynı biçimde hesaplanır: round(net × oran / 100, 2) ([ADR-0008](0008-komisyon-strategy.md)).

## Gerekçe

- `numeric` ve `BigDecimal` ondalığı tam tutar; kuruş kaybı olmaz.
- Hesabın veritabanında üretilmiş kolon olması, tutarın uygulamadan bağımsız tek kaynağını verir. Fatura trigger'ı ve raporlar bu değerleri okur.
- V28'den önceki ifade KDV'yi yuvarlanmamış net üzerinden hesapladığı için satır toplamı net + KDV'den 1 kuruş sapabiliyordu. Satır bazında yuvarlama bu sapmayı kaldırır ve ekranda görülen satır toplamıyla birebir aynıdır.

## Sonuçlar ve ödünleşimler

- Aynı formül üç dilde (SQL, Java, TypeScript) vardır. Eşlik ortak test vektörleriyle kanıtlanır: `apps/api/src/test/resources/billing/pricing-vectors.json` dosyasını hem `LinePricingTest` hem web `pricing.test.ts` okur; `BillingSalesIT` aynı değerleri veritabanında doğrular.
- JSON'da para sayı olarak taşınır; istemci her zaman sınırda kuruşa çevirmelidir.

## Değerlendirilen alternatifler

- **Kuruş tam sayı (bigint):** prototipte kullanıldı. Java şeması `numeric` olduğu için şemayı değiştirmek yerine `numeric` korundu.
- **Fatura toplamında tek seferde KDV yuvarlama:** satır toplamlarının toplamı fatura toplamını tutmayabilirdi.

## Kodda nerede

- `billing/service/LinePricing.java`, `billing/dto/BillingDto.java`
- `V1__baseline.sql` (para kolonları), `V28__billing_pricing_commission_policy.sql` (fiyatlama ifadeleri)
- Web: `apps/web/src/components/admin/pricing.ts`, `pricing.test.ts`, `salesApi.ts`, `apps/web/src/lib/format.ts`
- Testler: `billing/service/LinePricingTest`, `billing/BillingSalesIT`
