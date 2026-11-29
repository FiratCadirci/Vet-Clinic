import { Text, View } from 'react-native';
import { ageLabel, dueState, formatDate, speciesEmoji, speciesLabel } from '@/lib/format';
import type { PetSummary } from '@/lib/types';
import { Badge, colors, Muted, PressableCard } from './ui';

export function DueBadge({ iso }: { iso: string | null | undefined }) {
  const state = dueState(iso);
  if (state === 'overdue') return <Badge label="Gecikti" color={colors.danger} />;
  if (state === 'soon') return <Badge label="Yaklaşıyor" color={colors.warning} />;
  return null;
}

export function PetCard({ pet, onPress }: { pet: PetSummary; onPress: () => void }) {
  const details = [speciesLabel[pet.species], pet.breed, ageLabel(pet.birthDate)].filter(Boolean).join(' · ');
  return (
    <PressableCard onPress={onPress} style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: colors.primaryLight,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ fontSize: 30 }}>{speciesEmoji[pet.species]}</Text>
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ fontSize: 18, fontWeight: '700', color: colors.text }}>{pet.name}</Text>
          {pet.deceased ? <Badge label="Vefat" color={colors.muted} /> : null}
        </View>
        <Muted>{details}</Muted>
        <Muted>🏥 {pet.clinicName}</Muted>
        {pet.nextVaccineAt && !pet.deceased ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2, flexWrap: 'wrap' }}>
            <Text style={{ fontSize: 13, color: colors.text }}>💉 Sonraki aşı: {formatDate(pet.nextVaccineAt)}</Text>
            <DueBadge iso={pet.nextVaccineAt} />
          </View>
        ) : null}
      </View>
      <Text style={{ color: colors.muted, fontSize: 22 }}>›</Text>
    </PressableCard>
  );
}
