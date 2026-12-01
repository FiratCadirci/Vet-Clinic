import { Stack, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';
import { Badge, Card, colors, Loading, Muted, QueryError, ScrollScreen, SectionTitle } from '@/components/ui';
import { formatDate, formatMoney, paymentStatus } from '@/lib/format';
import { useInvoice } from '@/lib/queries';

function TotalRow({ label, kurus, bold }: { label: string; kurus: number; bold?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text
        style={{ color: bold ? colors.text : colors.muted, fontWeight: bold ? '700' : '400', fontSize: bold ? 16 : 14 }}
      >
        {label}
      </Text>
      <Text style={{ color: colors.text, fontWeight: bold ? '700' : '400', fontSize: bold ? 16 : 14 }}>
        {formatMoney(kurus)}
      </Text>
    </View>
  );
}

export default function InvoiceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isLoading, error, refetch, isRefetching } = useInvoice(id);

  if (isLoading) return <Loading />;
  if (error || !data) return <QueryError error={error ?? 'Bulunamadı'} onRetry={() => void refetch()} />;
  const { sale, items } = data;
  const st = paymentStatus[sale.paymentStatus];
  const remaining = sale.totalKurus - sale.paidKurus;

  return (
    <ScrollScreen refreshing={isRefetching} onRefresh={() => void refetch()}>
      <Stack.Screen options={{ title: sale.number }} />
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 18, fontWeight: '700', color: colors.text }}>🧾 {sale.number}</Text>
          <Badge label={st.label} color={st.color} />
        </View>
        <Muted>
          {data.clinicName} — {data.branchName}
        </Muted>
        <Muted>Düzenlenme: {formatDate(sale.issuedAt)}</Muted>
      </Card>

      <SectionTitle>Kalemler</SectionTitle>
      <Card>
        {items.map((it, i) => (
          <View
            key={`${it.description}-${i}`}
            style={{ paddingVertical: 6, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ flex: 1, color: colors.text, fontWeight: '600' }}>{it.description}</Text>
              <Text style={{ color: colors.text, fontWeight: '600' }}>{formatMoney(it.lineTotalKurus)}</Text>
            </View>
            <Muted>
              {it.quantity} × {formatMoney(it.unitPriceKurus)}
              {it.discountKurus ? ` · indirim ${formatMoney(it.discountKurus)}` : ''}
              {it.taxKurus ? ` · KDV ${formatMoney(it.taxKurus)}` : ''}
            </Muted>
          </View>
        ))}
      </Card>

      <Card>
        <TotalRow label="Ara toplam (KDV hariç)" kurus={sale.subtotalKurus} />
        {sale.discountKurus ? <TotalRow label="İndirim" kurus={-sale.discountKurus} /> : null}
        <TotalRow label="KDV" kurus={sale.taxKurus} />
        <TotalRow label="Toplam" kurus={sale.totalKurus} bold />
        <TotalRow label="Ödenen" kurus={sale.paidKurus} />
        {remaining > 0 ? <TotalRow label="Kalan" kurus={remaining} bold /> : null}
      </Card>
    </ScrollScreen>
  );
}
