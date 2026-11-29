import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { api } from './api';
import { openNotificationTarget } from './notification-target';

/**
 * Push bildirimleri (expo-notifications):
 * - Girişten sonra izin istenir, Expo push token alınır ve `POST /portal/notifications/devices` ile kaydedilir
 *   (sunucu cihazı sahibin bağlı olduğu her klinikteki hesabına bağlar).
 * - Çıkışta `DELETE /portal/notifications/devices/:token` (auth.tsx → unregisterPushDeviceAsync).
 * - Bildirime dokunulunca uygulama içi listeyle aynı ekrana gidilir.
 *
 * Expo Go (Android) SDK 53'ten beri uzak push desteklemez; orada kayıt atlanır ve Profil'de bilgi gösterilir.
 * Token almak için EAS `projectId` gerekir (`npx eas-cli@latest init`); yoksa kayıt atlanır.
 */

export type PushStatus =
  | { state: 'idle' }
  | { state: 'registering' }
  | { state: 'registered'; token: string }
  | { state: 'unsupported'; message: string }
  | { state: 'no-project'; message: string }
  | { state: 'denied'; message: string }
  | { state: 'error'; message: string };

const PUSH_TOKEN_KEY = 'vet.pushToken';
/** API mesajlarında `channelId: 'default'`; app.json'daki `defaultChannel` ile aynı. */
const ANDROID_CHANNEL_ID = 'default';

// Uygulama açıkken gelen bildirim de banner olarak gösterilsin.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function easProjectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return Constants.easConfig?.projectId ?? extra?.eas?.projectId ?? undefined;
}

/** Bu ortamda uzak push mümkün değilse kullanıcıya gösterilecek açıklama. */
function unsupportedReason(): string | null {
  if (Platform.OS === 'web') return 'Push bildirimleri web sürümünde desteklenmiyor.';
  if (isRunningInExpoGo() && Platform.OS === 'android') {
    return 'Push bildirimleri bu sürümde desteklenmiyor (Expo Go). Bildirim almak için geliştirme derlemesi (development build) kullanın.';
  }
  if (!Device.isDevice) return 'Push bildirimleri yalnızca gerçek cihazda çalışır (emülatör/simülatör değil).';
  return null;
}

export async function registerForPushAsync(): Promise<PushStatus> {
  const reason = unsupportedReason();
  if (reason) return { state: 'unsupported', message: reason };

  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
        name: 'Bildirimler',
        importance: AndroidImportance.MAX,
        lightColor: '#087f5b',
      });
    }

    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) {
      return { state: 'denied', message: 'Bildirim izni verilmedi. Telefon ayarlarından izin verebilirsiniz.' };
    }

    const projectId = easProjectId();
    if (!projectId) {
      console.warn('[push] EAS projectId yok; push kaydı atlandı. `npx eas-cli@latest init` çalıştırın.');
      return {
        state: 'no-project',
        message: 'Push için EAS proje kimliği (projectId) yapılandırılmamış. Geliştirici: `npx eas-cli@latest init`.',
      };
    }

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.post('/portal/notifications/devices', { expoPushToken: token, platform: Platform.OS === 'ios' ? 'ios' : 'android' });
    await SecureStore.setItemAsync(PUSH_TOKEN_KEY, token);
    return { state: 'registered', token };
  } catch (err) {
    console.warn('[push] kayıt başarısız', err);
    return { state: 'error', message: `Push kaydı yapılamadı: ${(err as Error)?.message ?? String(err)}` };
  }
}

/** Çıkışta çağrılır: bu cihaz artık bu hesaba bildirim almasın. Hata/zaman aşımı çıkışı engellemez. */
export async function unregisterPushDeviceAsync(): Promise<void> {
  const token = await SecureStore.getItemAsync(PUSH_TOKEN_KEY).catch(() => null);
  if (!token) return;
  await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY).catch(() => undefined);
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, 3000));
  await Promise.race([api.delete(`/portal/notifications/devices/${encodeURIComponent(token)}`).catch(() => undefined), timeout]);
}

interface PushState {
  status: PushStatus;
  retry: () => void;
}

const PushContext = createContext<PushState>({ status: { state: 'idle' }, retry: () => undefined });

/** Oturum açıkken (`userId`) push kaydını yapar ve bildirime dokunmayı yönlendirmeye çevirir. */
export function PushProvider({ userId, children }: { userId: string | null; children: ReactNode }) {
  const enabled = userId !== null;
  const [attempt, setAttempt] = useState(0);
  // Sonuç, ait olduğu denemeyle (kullanıcı + deneme no) birlikte saklanır; yeni denemede "kaydediliyor" görünür.
  const [result, setResult] = useState<{ key: string; status: PushStatus } | null>(null);
  const key = `${userId}:${attempt}`;
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void registerForPushAsync().then((status) => {
      if (!cancelled) setResult({ key, status });
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, key]);

  useEffect(() => {
    // Web'de bildirim yanıtı API'si yok (bkz. pushUnsupportedReason).
    if (!enabled || Platform.OS === 'web') return;
    const open = (response: Notifications.NotificationResponse | null) => {
      if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      const id = response.notification.request.identifier;
      if (handled.current === id) return;
      handled.current = id;
      // Navigator bağlandıktan sonra yönlendir.
      setTimeout(() => openNotificationTarget(response.notification.request.content.data), 0);
    };
    // Uygulama kapalıyken dokunulan bildirim (soğuk başlatma).
    open(Notifications.getLastNotificationResponse());
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [enabled]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const value = useMemo<PushState>(() => {
    const status: PushStatus = !enabled
      ? { state: 'idle' }
      : result?.key === key
        ? result.status
        : { state: 'registering' };
    return { status, retry };
  }, [enabled, result, key, retry]);
  return <PushContext.Provider value={value}>{children}</PushContext.Provider>;
}

export const usePush = () => useContext(PushContext);
