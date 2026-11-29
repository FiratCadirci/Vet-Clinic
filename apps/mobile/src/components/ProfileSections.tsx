import { useRouter } from 'expo-router';
import { Linking, Pressable, Switch, Text, View } from 'react-native';
import { formatDate, formatMoney, paymentStatus } from '@/lib/format';
import { useClinics, useInvoices, usePreferences, useUpdatePreferences } from '@/lib/queries';
import { usePush } from '@/lib/push';
import type { NotificationPreference } from '@/lib/types';
import { Badge, Card, colors, ErrorText, Loading, Muted, PressableCard, QueryError } from './ui';

function PhoneLink({ phone }: { phone: string }) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => void Linking.openURL(`tel:${phone.replace(/\s/g, '')}`)}
      hitSlop={6}
    >
      <Text style={{ color: colors.primaryDark, fontWeight: '600' }}>📞 {phone}</Text>
    </Pressable>
  );
}

export function ClinicsSection() {
  const { data, isLoading, error, refetch } = useClinics();
  if (isLoading) return <Loading />;
  if (error) return <QueryError error={error} onRetry={() => void refetch()} />;
  if (!data?.length) return <Muted>Henüz bir kliniğe kayıtlı değilsiniz.</Muted>;
  return (
    <>
      {data.map((c) => (
        <Card key={c.tenantId}>
          <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>🏥 {c.name}</Text>
          {c.address ? <Muted>{c.address}</Muted> : null}
          {c.phone ? <PhoneLink phone={c.phone} /> : null}
          {c.email ? (
            <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`mailto:${c.email}`)}>
              <Text style={{ color: colors.primaryDark }}>✉️ {c.email}</Text>
            </Pressable>
          ) : null}
          {c.branches.map((b) => (
            <View
              key={b.id}
              style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, marginTop: 4, gap: 2 }}
            >
              <Text style={{ fontWeight: '600', color: colors.text }}>{b.name}</Text>
              {b.address ? <Muted>{b.address}</Muted> : null}
              {b.phone ? <PhoneLink phone={b.phone} /> : null}
            </View>
          ))}
        </Card>
      ))}
    </>
  );
}

export function InvoicesSection() {
  const router = useRouter();
  const { data, isLoading, error, refetch } = useInvoices();
  if (isLoading) return <Loading />;
  if (error) return <QueryError error={error} onRetry={() => void refetch()} />;
  if (!data?.length) return <Muted>Henüz faturanız yok.</Muted>;
  return (
    <>
      {data.map((inv) => {
        const st = paymentStatus[inv.paymentStatus];
        return (
          <PressableCard
            key={inv.id}
            onPress={() => router.push({ pathname: '/invoices/[id]', params: { id: inv.id } })}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>🧾 {inv.number}</Text>
              <Text style={{ fontWeight: '700', color: colors.text }}>{formatMoney(inv.totalKurus)}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Muted>
                {formatDate(inv.issuedAt)} · {inv.clinicName}
                {inv.petName ? ` · ${inv.petName}` : ''}
              </Muted>
              <Badge label={st.label} color={st.color} />
            </View>
          </PressableCard>
        );
      })}
    </>
  );
}

type PrefField = 'inApp' | 'email' | 'push';
const PREF_COLUMNS: { field: PrefField; label: string }[] = [
  { field: 'inApp', label: 'Uygulama' },
  { field: 'email', label: 'E-posta' },
  { field: 'push', label: 'Push' },
];
const COL = 58;

/** Personel türü bildirimler (stok) ve sahibin kendi tetiklediği talep bildirimi gösterilmez. */
const HIDDEN_TYPES = new Set(['stock.low', 'appointment.requested']);

export function PreferencesSection() {
  const { data, isLoading, error, refetch } = usePreferences();
  const update = useUpdatePreferences();
  if (isLoading) return <Loading />;
  if (error) return <QueryError error={error} onRetry={() => void refetch()} />;
  const prefs = (data ?? []).filter((p) => !HIDDEN_TYPES.has(p.type));

  const toggle = (p: NotificationPreference, field: PrefField, value: boolean) =>
    update.mutate([{ type: p.type, inApp: p.inApp, email: p.email, push: p.push, [field]: value }]);

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }} />
        {PREF_COLUMNS.map((c) => (
          <Text key={c.field} style={{ width: COL, textAlign: 'center', fontSize: 12, color: colors.muted }}>
            {c.label}
          </Text>
        ))}
      </View>
      {prefs.map((p) => (
        <View key={p.type} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 2 }}>
          <Text style={{ flex: 1, color: colors.text }}>{p.label}</Text>
          {PREF_COLUMNS.map(({ field }) => (
            <View key={field} style={{ width: COL, alignItems: 'center' }}>
              <Switch
                value={p[field]}
                onValueChange={(v) => toggle(p, field, v)}
                trackColor={{ true: colors.primary, false: colors.border }}
                thumbColor="#fff"
              />
            </View>
          ))}
        </View>
      ))}
      <ErrorText>{update.error ? 'Tercih kaydedilemedi, tekrar deneyin.' : null}</ErrorText>
    </Card>
  );
}

/** Bu cihazın push kayıt durumu (Expo Go / izin / projectId bilgisi). */
export function PushStatusSection() {
  const { status, retry } = usePush();
  const text =
    status.state === 'registered'
      ? '✅ Bu cihaz push bildirimleri için kayıtlı.'
      : status.state === 'registering' || status.state === 'idle'
        ? 'Push kaydı yapılıyor…'
        : status.message;
  return (
    <Card>
      <Text style={{ fontWeight: '600', color: colors.text }}>🔔 Push bildirimleri</Text>
      <Muted>{text}</Muted>
      {status.state === 'denied' ? (
        <Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()} hitSlop={6}>
          <Text style={{ color: colors.primaryDark, fontWeight: '600' }}>Ayarları aç</Text>
        </Pressable>
      ) : null}
      {status.state === 'denied' || status.state === 'error' ? (
        <Pressable accessibilityRole="button" onPress={retry} hitSlop={6}>
          <Text style={{ color: colors.primaryDark, fontWeight: '600' }}>Tekrar dene</Text>
        </Pressable>
      ) : null}
    </Card>
  );
}
