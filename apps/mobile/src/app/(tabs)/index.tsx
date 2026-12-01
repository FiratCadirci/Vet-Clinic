import { useRouter } from 'expo-router';
import { Text } from 'react-native';
import { PetCard } from '@/components/PetCard';
import { Card, colors, Loading, Muted, QueryError, ScrollScreen } from '@/components/ui';
import { usePets } from '@/lib/queries';

export default function PetsScreen() {
  const router = useRouter();
  const { data, isLoading, error, refetch, isRefetching } = usePets();

  return (
    <ScrollScreen refreshing={isRefetching} onRefresh={() => void refetch()}>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <QueryError error={error} onRetry={() => void refetch()} />
      ) : data && data.length > 0 ? (
        data.map((pet) => (
          <PetCard
            key={pet.id}
            pet={pet}
            onPress={() => router.push({ pathname: '/pets/[id]', params: { id: pet.id } })}
          />
        ))
      ) : (
        <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 28 }}>
          <Text style={{ fontSize: 44 }}>🐾</Text>
          <Text style={{ fontSize: 17, fontWeight: '700', color: colors.text }}>Henüz kayıtlı hayvanınız yok</Text>
          <Muted>
            Hayvanlarınız, kliniğiniz onları sisteme kaydettiğinde burada görünür. Klinikte verdiğiniz e-posta ve
            telefon numarası bu hesaptakiyle aynı olmalıdır. Kayıt yapıldıysa aşağı çekerek yenileyin.
          </Muted>
        </Card>
      )}
    </ScrollScreen>
  );
}
