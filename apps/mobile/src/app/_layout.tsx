import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from '@/lib/auth';
import { Loading } from '@/components/ui';
import { PushProvider } from '@/lib/push';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 15_000 } } });

function RootNavigator() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  return (
    <PushProvider userId={user?.id ?? null}>
      <Stack screenOptions={{ headerTintColor: '#087f5b' }}>
        {/* Açılış adresi "/" korumalı sekmelere gider: giriş yoksa /login'e, giriş varsa /login'den ana sayfaya yönlendir. */}
        <Stack.Protected guard={!user} redirectTo="/">
          <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={Boolean(user)} redirectTo="/login">
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Geri' }} />
          <Stack.Screen name="pets/[id]" options={{ title: 'Hayvan profili' }} />
          <Stack.Screen name="new-appointment" options={{ title: 'Yeni randevu' }} />
          <Stack.Screen name="invoices/[id]" options={{ title: 'Fatura' }} />
        </Stack.Protected>
      </Stack>
    </PushProvider>
  );
}

export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <StatusBar style="dark" />
        <RootNavigator />
      </AuthProvider>
    </QueryClientProvider>
  );
}
