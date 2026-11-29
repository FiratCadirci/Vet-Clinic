import { Text, View } from 'react-native';
import { formatDate } from '@/lib/format';
import type { Visit } from '@/lib/types';
import { Card, colors, InfoRow, Muted } from './ui';

export function VisitCard({ visit }: { visit: Visit }) {
  return (
    <Card>
      <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>{formatDate(visit.date)}</Text>
      <Muted>
        {visit.branchName} · {visit.vetName}
      </Muted>
      <View style={{ gap: 4, marginTop: 4 }}>
        <InfoRow label="Şikâyet" value={visit.complaint} />
        <InfoRow label="Tanı" value={visit.diagnosis} />
        <InfoRow label="Yapılanlar" value={visit.procedures} />
        <InfoRow label="Tedavi planı" value={visit.treatmentPlan} />
        <InfoRow label="Kilo" value={visit.weightKg ? `${visit.weightKg} kg` : null} />
      </View>
      {visit.prescriptions.length > 0 ? (
        <View style={{ marginTop: 6, gap: 6, backgroundColor: colors.primaryLight, borderRadius: 10, padding: 10 }}>
          <Text style={{ fontWeight: '700', color: colors.primaryDark }}>💊 Reçete</Text>
          {visit.prescriptions.map((p, i) => (
            <View key={`${p.drugName}-${i}`}>
              <Text style={{ fontWeight: '600', color: colors.text }}>{p.drugName}</Text>
              <Text style={{ color: colors.text, fontSize: 13 }}>
                {p.dosage}
                {p.durationDays ? ` · ${p.durationDays} gün` : ''}
              </Text>
              {p.instructions ? <Muted>{p.instructions}</Muted> : null}
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}
