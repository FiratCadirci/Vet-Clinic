# Sunum rehberi (7–8 dakika)

Hesaplar ve parolalar: [demo-accounts.md](demo-accounts.md). Diyagramlar: [diagrams/](diagrams/README.md). Ayrıntı: [architecture.md](architecture.md), [ADR'ler](adr/README.md).

Hazırlık: `npm run db:up`, `npm run api`, `npm run web`; telefonda Expo Go ile `npm run mobile`. Mailpit açık olsun (http://localhost:8025).

## Akış

| Süre | Bölüm | Ne söylenir / gösterilir |
|---|---|---|
| 0:00–0:45 | **Amaç** | Veteriner kliniklerinin hasta, muayene, aşı, randevu, stok ve faturayı tek yerden yönettiği çok kiracılı platform. Üç arayüz: klinik web, platform paneli, hayvan sahibi mobil. Tek ve çok şubeli klinik; klinikler arası veri kesin ayrı. |
| 0:45–1:45 | **İşlevler** | Modüller A–L tek cümleyle. Kabul kriterleri: iki klinik (birinde iki şube), çakışma kontrolü, aşı hatırlatması, stoktan satış ve fatura, şube yetkisi ve tenant dışı erişim reddi, abonelik ve komisyon. Gereksinim → test izlenebilirliği: [requirements.md](requirements.md). |
| 1:45–3:15 | **Mimari** | Bileşen diyagramı: katmanlı modüler monolit (Spring Boot 3 / Java 21; React web, Expo mobil, PostgreSQL 17). Katmanlar: controller → service → repository → PostgreSQL. Dağıtım diyagramı: Docker Compose (db, mail, api, web/nginx, Caddy HTTPS). Çok kiracılık sıra diyagramı: JWT → `JwtAuthenticationFilter` → `TenantContext` → `TenantAwareTransactionManager` → `set_config` → RLS; başka tenant kaydı 404. |
| 3:15–4:30 | **Tasarım kararları** | Desenler: Template Method (muayene akışı, `EncounterFlow`), Factory Method (tür bazlı aşı takvimi), Observer (olay → bildirim, AFTER_COMMIT), Repository (JdbcTemplate); ek olarak Strategy (komisyon, FEFO), Adapter (bildirim kanalları, push). Kararlar: kritik kurallar veritabanında (EXCLUDE, stok guard, fatura trigger'ı), Spring Boot gerekçesi (ADR-0002), para `numeric` (ADR-0009). Tek slaytta SOLID örneği: yeni kanal ya da muayene türü mevcut kodu değiştirmeden eklenir. |
| 4:30–7:00 | **Demo** | Aşağıdaki kısa akış. |
| 7:00–7:30 | **Test ve kapanış** | Test raporu: birim + gerçek PostgreSQL üzerinde entegrasyon testleri, eşzamanlılık testleri ([test-report.md](test-report.md)). Bilinen sınırlar: tahsilat simülasyon, fatura PDF taslak, laboratuvar/görüntüleme şemada hazır ama API yok. |

## Kısa demo akışı (yaklaşık 2,5 dakika)

1. **Resepsiyon** olarak giriş → takvimde dolu bir saate aynı hekime randevu ver → **409 çakışma** mesajı.
2. **Hekim** olarak randevudan muayene başlat → kabul, inceleme, tanı, plan adımları → sıra dışı adımın reddedildiğini göster → muayene açıkken onaylı protokolden aşı kaydet (stoktan FEFO ile düşer) → kapat.
3. **Resepsiyon**: satış taslağına mama ve ilaç ekle → faturayı kes → stok düştü, fatura numarası verildi; PDF'i aç. Stoktan fazla satışta 409.
4. **Mobil (hayvan sahibi)**: hayvan profili, aşı takvimi, aşı bildirimi; boş saat seçip randevu talep et. Web'de resepsiyon talebi onaylar, sahibe bildirim düşer.
5. **Tenant ve şube**: başka kliniğin yöneticisiyle aynı hasta kimliğini aç → 404. Aynı klinik grubundaki kardeş şube kaydı görünür; şube token'da yoksa (`X-Clinic-Id`) 403.
6. **Platform yöneticisi**: klinikler, paketler, komisyon kuralları ve gelir/komisyon raporu.

Zaman kalmazsa 5 ve 6'yı tek cümleyle anlatıp ilgili testleri göster (`TenantApiIT`, `BillingSalesIT`).
