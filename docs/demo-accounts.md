# Demo hesapları

> Bu dosya `npm run seed` tarafından otomatik üretilir — elle düzenlemeyin.
> Seed geliştirme veritabanını (`veterinery`) **sıfırlar**, Flyway migration'larını uygular ve aşağıdaki demo verisini API üzerinden yeniden oluşturur.
> Tarihler seed'in çalıştırıldığı güne göre görelidir (geçmiş ~3 ay, bugün, önümüzdeki 7 gün); sayılar seed'in konsol çıktısında yazar.

**Tüm hesapların parolası: `Demo12345!`** (personel ve platform: web paneli `/api/auth/sign-in`; hayvan sahibi: mobil uygulama `/api/portal/auth/login`)

| Rol | Klinik | Şube | E-posta | Açıklama |
|---|---|---|---|---|
| Platform yöneticisi | — | — | `admin@vetclinic.local` | Paketler, komisyon kuralları, klinik listesi, gelir ve komisyon raporları |
| Klinik yöneticisi | Pati Dostu | Tümü | `yonetici@patidostu.local` | Selin Aydın — Tüm şubeler, abonelik, personel, raporlar, komisyon dökümü |
| Veteriner hekim | Pati Dostu | Kadıköy | `mehmet.yilmaz@patidostu.local` | Dr. Mehmet Yılmaz — Kadıköy hekimi; aynı klinik grubundaki Beşiktaş kayıtlarını da görür (salt okunur) |
| Veteriner hekim | Pati Dostu | Beşiktaş | `zeynep.demir@patidostu.local` | Dr. Zeynep Demir — Beşiktaş hekimi; Kadıköy kayıtlarını okur, değiştiremez (403) |
| Resepsiyon | Pati Dostu | Kadıköy | `ayse.kara@patidostu.local` | Ayşe Kara — Randevu, kayıt, stok, satış — Kadıköy; `clinical.read` yetkisi yok |
| Resepsiyon | Pati Dostu | Beşiktaş | `burak.sahin@patidostu.local` | Burak Şahin — Randevu, kayıt, stok, satış — Beşiktaş; `clinical.read` yetkisi yok |
| Şube yöneticisi | Pati Dostu | Beşiktaş | `can.ozturk@patidostu.local` | Can Öztürk — Beşiktaş şube yöneticisi; stok girişi, personel, raporlar |
| Klinik yöneticisi | Can Dostlar | Çankaya | `yonetici@candostlar.local` | Hakan Çelik — Deneme (TRIAL) aboneliği, self-servis kayıt |
| Veteriner hekim | Can Dostlar | Çankaya | `elif.arslan@candostlar.local` | Dr. Elif Arslan — Çankaya hekimi |
| Resepsiyon | Can Dostlar | Çankaya | `gamze.koc@candostlar.local` | Gamze Koç — Randevu, kayıt, stok, satış — Çankaya |
| Hayvan sahibi (mobil) | Pati Dostu + Can Dostlar | — | `sahip@demo.local` | Deniz Yıldız — 3 hasta, 2 klinik, aşı hatırlatmaları, randevu talepleri |

## Klinikler

| Klinik | Paket | Abonelik | Şubeler |
|---|---|---|---|
| Pati Dostu Veteriner Kliniği | Profesyonel (3 şube / 15 kullanıcı) | Aktif — 1 simüle ödeme | Kadıköy Şubesi, Beşiktaş Şubesi (aynı klinik grubu) |
| Can Dostlar Veteriner Polikliniği | Başlangıç (1 şube / 5 kullanıcı) | Deneme (14 gün, self-servis kayıt) | Çankaya Şubesi |

## Hangi hesapla ne gösterilir?

| Kabul kriteri | Nasıl gösterilir |
|---|---|
| En az 2 klinik, birinde 2 şube | `admin@vetclinic.local` → Klinikler listesi; `yonetici@patidostu.local` → Şubeler |
| Örnek sahipler ve hastalar | Pati Dostu: 10 sahip / 15 hasta (köpek, kedi, tavşan, kuş; mikroçip, alerji kayıtları — Boncuk: penisilin, Rocky: tavuk proteini). Can Dostlar: 4 sahip / 5 hasta |
| Randevu çakışma kontrolü | `ayse.kara@patidostu.local` → Dr. Mehmet Yılmaz'ın dolu saatine randevu → **409** (mobil talepte de 409). Seed bunu kendisi dener ("✓ Çakışan randevu engellendi") |
| Aşı hatırlatması | Hatırlatma görevi seed sonunda iki klinik için çalıştırıldı (`POST /api/v1/notifications/run-vaccine-reminders`): `sahip@demo.local` mobilde Karamel, Mırmır ve Şans hatırlatmalarını görür, diğer sahiplere de bildirim düşer; e-postalar Mailpit'te (http://localhost:8025). `GET /api/v1/vaccinations/due?days=3` 3 gün içindeki ve gecikmiş aşıları listeler |
| Stoktan satış ve fatura taslağı | `ayse.kara@patidostu.local` → Faturalar: ödendi / kısmi ödendi / ödenmemiş durumlarında kesilmiş faturalar (stok FEFO ile düşer, numara `F-000001`…) ve 1 taslak (Tarçın). Stoktan fazla satış **409**. Kadıköy'de *Kulak Damlası* kritik stokta, *Kuduz Aşısı KDZ-2612* partisinin SKT'si 30 gün içinde |
| Şubeler arası yetkili erişim | Karamel (Kadıköy) Beşiktaş'ta acil muayene oldu. Kadıköy ve Beşiktaş aynı klinik grubunda olduğu için veriyi paylaşır: `zeynep.demir@patidostu.local` Karamel'in geçmişinde iki şubenin muayenesini görür, ancak başka şubenin kaydını değiştiremez (Kadıköy'deki açık muayene → **403**). Yetkisiz çalışan = `clinical.read` yetkisi olmayan rol: `ayse.kara@patidostu.local` (resepsiyon) Karamel'in geçmişinde yalnız randevuları görür; muayene ve aşı satırları gizlidir, geçmiş ekranında türe göre gizli kayıt sayısı gösterilir (`GET /api/v1/patients/{id}/history` → `clinicalAccess: false`, `hiddenCount`), muayene kaydını açmak **403** |
| Tenant dışı erişim reddi | `yonetici@candostlar.local` ile Pati Dostu'nun hasta/sahip/muayene/fatura kimlikleri → **404**; mobil sahip başkasının hastası → **404** |
| Abonelik ve komisyon kayıtları | `admin@vetclinic.local` → Gelir raporu (abonelik ödemesi + komisyon); `yonetici@patidostu.local` → Abonelik ve Komisyon dökümü (mama %5, ilaç %3; toplam 918,05 TL). Can Dostlar deneme aboneliğinde olduğu için komisyon alınmaz |
| Mobil uygulama | `sahip@demo.local` → 2 klinik, 3 hasta (Karamel, Mırmır, Şans), ziyaret geçmişi, aşı takvimi, 2 randevu talebi (onay bekliyor), faturalar |

Ek demo durumları: Kadıköy'de bugün başlamış, *tanı* adımında bekleyen bir muayene (Boncuk, durum `EXAMINATION`); kuş aşı şablonu hekim onayı bekliyor; gelmedi ve iptal edilmiş randevular; Can Dostlar ikinci şube açmaya çalışınca paket limiti (**409**).
