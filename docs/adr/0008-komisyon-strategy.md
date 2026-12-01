# ADR-0008: Komisyon: Strategy ile politika seçimi, hesap fatura trigger'ında

- **Durum:** Kabul edildi

## Bağlam

Platform, üzerinden yapılan uygun mama ve ilaç satışlarından tanımlanabilir oranda komisyon alır; komisyon raporu tutulur (proje dokümanı, modül K). Komisyon, eşzamanlı satışlarda stokla tutarlı kalmalıdır (kritik doğrulama). İş kuralları:

- "Uygun satış" = ürün tipi mama (`FOOD`) ya da ilaç (`MEDICATION`) olan fatura kalemi.
- Oranı platform yöneticisi belirler (`commission_rules`, ürün tipi başına, geçerlilik tarihli). Klinik bunu değiştiremez; ürün kartında komisyonu kapatan alan yoktur (FG-K4).
- Deneme (TRIAL) aboneliğindeki klinikten komisyon alınmaz.

## Karar

- **Strategy (Java).** `CommissionPolicy` arayüzü (`code()`, `chargesCommission()`) ve iki strateji:
  - `PlatformRuleCommissionPolicy` (`PLATFORM_RULE`): aktif platform kuralının oranı uygulanır.
  - `NoCommissionPolicy` (`NO_COMMISSION`): komisyon yazılmaz.
- **Seçici.** `CommissionPolicySelector` arayüzü, `SubscriptionCommissionPolicySelector` uygulaması: abonelik `TRIAL` ise `NoCommissionPolicy`, diğer tüm durumlarda (ACTIVE, PAST_DUE, iptal, aboneliksiz) `PlatformRuleCommissionPolicy`. Aboneliği bırakmak komisyondan kaçmanın yolu değildir.
- **Kesimde faturaya yazılır.** `BillingService.issue` kesim anında `CommissionService.currentPolicy()` ile stratejiyi seçer ve kodunu tek `UPDATE` ile faturaya yazar (`invoices.commission_policy`, V28).
- **Hesap trigger'da.** `vet.post_invoice_inventory_and_commission` (V28) aynı `UPDATE`'te stoğu düşer ve politika kodu `NO_COMMISSION` değilse komisyon kayıtlarını yazar: uygun satırın KDV hariç net tutarı × kesim anında geçerli kuralın oranı, `round(..., 2)`. Kod boşsa platform kuralı uygulanır.
- Komisyon kayıtları `commission_records`'tadır; klinik `commissions.read` yetkisiyle kendi kayıtlarını, platform yöneticisi organizasyonlar arası raporu görür.

## Gerekçe

- Tutar hesabı tek yerde (trigger) olduğu için stok düşümüyle atomiktir. Eşzamanlı kesimlerde komisyon ve stok birlikte yazılır ya da birlikte geri alınır.
- "Hangi yöntem uygulanacak" kararı abonelik durumuna bağlı bir iş kararıdır ve Java'da Strategy olarak açıkça modellenir. Yeni yöntem (ör. kampanya dönemi indirimli oran) = yeni strateji sınıfı + kod + trigger'da dal; `BillingService` değişmez (OCP).
- Politika kodu faturada kalır. Hangi faturaya neden komisyon yazılmadığı sonradan izlenebilir.

## Sonuçlar ve ödünleşimler

- Kural iki yere bölünür: seçim Java'da, tutar SQL'de. Javadoc ve migration yorumları birbirine atıf yapar.
- Yeni strateji eklemek migration gerektirir (`commission_policy` CHECK kısıtı ve trigger dalı).
- Platform kuralları organizasyonsuz katalog tablosudur; herkes okur, yalnız platform yöneticisi yazar (V29).

## Değerlendirilen alternatifler

- **Komisyonu tamamen Java'da hesaplamak:** stok trigger'ından ayrı ikinci bir yazma olurdu; atomiklik için ek kilit gerekirdi.
- **Ürün kartında "komisyona tabi" alanı:** klinik komisyonu kendisi kapatabilirdi (FG-K4'e aykırı).

## Kodda nerede

- `commission/policy/CommissionPolicy.java`, `PlatformRuleCommissionPolicy.java`, `NoCommissionPolicy.java`, `CommissionPolicySelector.java`, `SubscriptionCommissionPolicySelector.java`
- `commission/service/CommissionService.java` (`currentPolicy`), `billing/service/BillingService.java` (`issue`)
- `V28__billing_pricing_commission_policy.sql` (kolon + trigger), `V29__subscription_management_and_platform_panel.sql` (kural yönetimi)
- Platform: `platform/service/PlatformCommissionRuleService.java`, `platform/service/PlatformReportService.java`
- Testler: `commission/policy/CommissionPolicySelectorTest`, `billing/BillingSalesIT`
