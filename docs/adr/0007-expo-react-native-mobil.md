# ADR-0007: Hayvan sahibi mobil uygulaması için Expo (React Native)

- **Durum:** Kabul edildi

## Bağlam

Proje dokümanı hayvan sahibi uygulaması için "Flutter veya eşdeğeri; Android/iOS için tek kod tabanı" istiyor. Uygulama hayvan profillerini, ziyaret özetlerini, aşı takvimini, randevu talebini, bildirimleri, faturaları ve klinik iletişim bilgilerini göstermeli (FG-H1…H3). Push bildirimi gerekiyor (FG-I1). Ekibin web tarafı React ve TypeScript ile yazılıyor.

## Karar

- Mobil uygulama **Expo SDK 58** (React Native 0.88, React 19) ile yazılır: `apps/mobile`.
- Ekran yönlendirmesi **Expo Router** (dosya tabanlı): `src/app/(auth)/login.tsx`, `register.tsx`; `src/app/(tabs)/index.tsx` (hayvanlar), `appointments.tsx`, `notifications.tsx`, `profile.tsx`; `pets/[id].tsx`, `invoices/[id].tsx`, `new-appointment.tsx`.
- Veri katmanı web ile aynı yaklaşım: TanStack Query + `fetch` tabanlı istemci (`src/lib/api.ts`). Uygulama yalnız portal API'sini (`/api/portal/**`) kullanır.
- Oturum: kısa ömürlü erişim token'ı ve tek kullanımlık yenileme token'ı `expo-secure-store`'da tutulur ([ADR-0010](0010-jwt-uc-token-turu.md), [ADR-0012](0012-hayvan-sahibi-global-hesap.md)).
- Push: `expo-notifications` ile Expo push token'ı alınır ve API'ye kaydedilir (`src/lib/push.tsx`). Backend `ExpoPushGateway` üzerinden gönderir.
- Geliştirmede uygulama Expo Go ile açılır; API adresi bilgisayarın yerel IP'sinden türetilir ya da `EXPO_PUBLIC_API_URL` ile verilir.

## Gerekçe

- React Native, Flutter'ın "eşdeğeri" sınıfındadır: tek kod tabanından Android ve iOS uygulaması üretir.
- Web ile aynı dil (TypeScript) ve aynı kütüphaneler (React, TanStack Query) kullanılır. Ekip iki istemci arasında bilgi ve kalıp paylaşır.
- Expo; derleme, push token'ı ve güvenli depolama gibi yerel işleri hazır modüllerle çözer. Expo Go ile telefonda hemen denenebilir.

## Sonuçlar ve ödünleşimler

- Gerçek cihazda push bildirimi için EAS development build ve FCM/APNs yapılandırması gerekir. Expo Go ile push sınırlıdır.
- Backend Java olduğu için mobil ile backend arasında tip paylaşımı yoktur; sözleşme portal DTO'larıyla belgelenir (`portal/dto/*`).
- Mobil uygulama için otomatik UI testi yoktur. Portal davranışı backend tarafında `portal/OwnerPortalIT` ile test edilir.

## Değerlendirilen alternatifler

- **Flutter:** dokümanda önerilen; Dart ile ikinci bir dil ve ayrı UI kütüphanesi gerektirirdi.
- **Yalnız mobil uyumlu web:** push bildirimi ve uygulama mağazası dağıtımı zayıf kalırdı.

## Kodda nerede

- `apps/mobile/package.json` (expo ~58.0.23, react-native 0.88.1, expo-router, expo-notifications, expo-secure-store)
- `apps/mobile/src/app/*`, `apps/mobile/src/lib/api.ts`, `apps/mobile/src/lib/push.tsx`
- Backend: `portal/controller/*`, `notification/push/ExpoPushGateway.java`
