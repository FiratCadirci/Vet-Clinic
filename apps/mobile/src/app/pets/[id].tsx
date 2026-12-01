import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { VaccineSchedule } from '@/components/VaccineSchedule';
import { VisitCard } from '@/components/VisitCard';
import {
  Badge,
  Button,
  Card,
  colors,
  InfoRow,
  Loading,
  Muted,
  Notice,
  QueryError,
  ScrollScreen,
  SectionTitle,
} from '@/components/ui';
import { ageLabel, formatDate, sexLabel, speciesEmoji, speciesLabel } from '@/lib/format';
import { usePet } from '@/lib/queries';

export default function PetDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { data: pet, isLoading, error, refetch, isRefetching } = usePet(id);

  if (isLoading) return <Loading />;
  if (error || !pet) return <QueryError error={error ?? 'Bulunamadı'} onRetry={() => void refetch()} />;

  return (
    <ScrollScreen refreshing={isRefetching} onRefresh={() => void refetch()}>
      <Stack.Screen options={{ title: pet.name }} />

      <Card style={{ alignItems: 'center', gap: 4 }}>
        <Text style={{ fontSize: 52 }}>{speciesEmoji[pet.species]}</Text>
        <Text style={{ fontSize: 24, fontWeight: '700', color: colors.text }}>{pet.name}</Text>
        <Muted>{[speciesLabel[pet.species], pet.breed, sexLabel[pet.sex]].filter(Boolean).join(' · ')}</Muted>
        {pet.deceased ? <Badge label="Vefat" color={colors.muted} /> : null}
      </Card>

      <Card>
        <InfoRow label="Klinik" value={pet.clinicName} />
        <InfoRow
          label="Doğum tarihi"
          value={
            pet.birthDate
              ? `${formatDate(pet.birthDate)}${ageLabel(pet.birthDate) ? ` (${ageLabel(pet.birthDate)})` : ''}`
              : null
          }
        />
        <InfoRow label="Mikroçip" value={pet.microchipNo ?? 'Yok'} />
        <InfoRow label="Sağlık notu" value={pet.healthNotes} />
      </Card>

      {pet.allergies ? <Notice tone="danger">⚠️ Alerjiler: {pet.allergies}</Notice> : null}

      {!pet.deceased ? (
        <Button
          title="📅 Randevu al"
          onPress={() => router.push({ pathname: '/new-appointment', params: { petId: pet.id } })}
        />
      ) : null}

      <SectionTitle>Aşı takvimi</SectionTitle>
      <VaccineSchedule schedule={pet.schedule} />

      <SectionTitle>Aşı geçmişi</SectionTitle>
      {pet.vaccinations.length === 0 ? (
        <Muted>Henüz aşı kaydı yok.</Muted>
      ) : (
        <Card>
          {pet.vaccinations.map((v, i) => (
            <View
              key={v.id}
              style={{
                paddingVertical: 6,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: colors.border,
                gap: 2,
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ fontWeight: '600', color: colors.text, flex: 1 }}>
                  ✓ {v.vaccineName} ({v.doseNumber}. doz)
                </Text>
                <Text style={{ color: colors.text }}>{formatDate(v.administeredAt)}</Text>
              </View>
              <Muted>
                {v.branchName}
                {v.nextDueAt ? ` · sonraki: ${formatDate(v.nextDueAt)}` : ''}
              </Muted>
            </View>
          ))}
        </Card>
      )}

      <SectionTitle>Ziyaret özetleri</SectionTitle>
      {pet.visits.length === 0 ? (
        <Muted>Tamamlanmış muayene kaydı yok.</Muted>
      ) : (
        pet.visits.map((v) => <VisitCard key={v.id} visit={v} />)
      )}
    </ScrollScreen>
  );
}
