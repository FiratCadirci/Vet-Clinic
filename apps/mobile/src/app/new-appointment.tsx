import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Alert, Text, View } from 'react-native';
import { DayStrip } from '@/components/DayStrip';
import {
  Button,
  Card,
  Chip,
  colors,
  ErrorText,
  Field,
  Loading,
  Muted,
  Notice,
  QueryError,
  ScrollScreen,
  SectionTitle,
} from '@/components/ui';
import { ApiError } from '@/lib/api';
import { clinicDays, errorMessage, formatDateTime, formatMoney, speciesEmoji } from '@/lib/format';
import { useAvailability, useBookingOptions, usePets, useRequestAppointment } from '@/lib/queries';

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <SectionTitle>
        {n}. {title}
      </SectionTitle>
      {children}
    </View>
  );
}

const Wrap = ({ children }: { children: ReactNode }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>
);

export default function NewAppointmentScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ petId?: string }>();
  const pets = usePets();

  const [petSel, setPetSel] = useState<string | undefined>(params.petId);
  const [branchSel, setBranchSel] = useState<string>();
  const [serviceId, setServiceId] = useState<string>();
  const [vetSel, setVetSel] = useState<string>();
  const [date, setDate] = useState(() => clinicDays(1)[0].date);
  const [startsAt, setStartsAt] = useState<string>();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const activePets = (pets.data ?? []).filter((p) => !p.deceased);
  const petId = petSel ?? (activePets.length === 1 ? activePets[0].id : undefined);
  const pet = activePets.find((p) => p.id === petId);
  const tenantId = pet?.tenantId;

  const options = useBookingOptions(tenantId);
  const branches = options.data?.branches ?? [];
  const branchId = branchSel ?? (branches.length === 1 ? branches[0].id : undefined);

  const vets = useMemo(() => {
    const list = (options.data?.vets ?? []).filter((v) => v.branchId === branchId);
    return list.filter((v, i) => list.findIndex((x) => x.id === v.id) === i);
  }, [options.data, branchId]);
  const vetId = vetSel ?? (vets.length === 1 ? vets[0].id : undefined);
  const service = options.data?.services.find((s) => s.id === serviceId);

  const availability = useAvailability({ tenantId, branchId, vetId, serviceId, date });
  const request = useRequestAppointment();

  // Üstteki bir seçim değişince alttaki seçimler sıfırlanır.
  const resetSlot = () => {
    setStartsAt(undefined);
    setError(null);
  };
  const choosePet = (id: string) => {
    if (activePets.find((p) => p.id === id)?.tenantId !== tenantId) {
      setBranchSel(undefined);
      setServiceId(undefined);
      setVetSel(undefined);
    }
    setPetSel(id);
    resetSlot();
  };
  const chooseBranch = (id: string) => {
    setBranchSel(id);
    setVetSel(undefined);
    resetSlot();
  };

  const submit = () => {
    if (!tenantId || !branchId || !vetId || !serviceId || !petId || !startsAt) return;
    setError(null);
    request.mutate(
      { tenantId, branchId, vetId, serviceId, petId, startsAt, note: note.trim() || null },
      {
        onSuccess: () => setDone(startsAt),
        onError: (e) => {
          if (e instanceof ApiError && e.status === 409) {
            setStartsAt(undefined);
            void availability.refetch();
            Alert.alert(
              'Saat dolu',
              'Seçtiğiniz saat az önce başka bir randevuya verildi. Lütfen başka bir saat seçin.',
            );
          } else {
            setError(errorMessage(e));
          }
        },
      },
    );
  };

  if (done) {
    return (
      <ScrollScreen>
        <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 28 }}>
          <Text style={{ fontSize: 52 }}>✅</Text>
          <Text style={{ fontSize: 20, fontWeight: '700', color: colors.text }}>Randevu talebiniz alındı</Text>
          <Text style={{ textAlign: 'center', color: colors.text }}>
            {pet?.name} · {service?.name}
            {'\n'}
            {formatDateTime(done)}
          </Text>
          <Muted>
            Talebiniz kliniğe iletildi. Klinik onayladığında size bildirim gelecek; o zamana kadar randevunuz “Onay
            bekliyor” olarak görünür.
          </Muted>
        </Card>
        <Button title="Randevularıma git" onPress={() => router.replace('/appointments')} />
        <Button title="Kapat" variant="outline" onPress={() => router.back()} />
      </ScrollScreen>
    );
  }

  if (pets.isLoading) return <Loading />;
  if (pets.error) return <QueryError error={pets.error} onRetry={() => void pets.refetch()} />;
  if (activePets.length === 0) {
    return (
      <ScrollScreen>
        <Notice>Randevu alabilmek için kliniğinizin hayvanınızı sisteme kaydetmiş olması gerekir.</Notice>
      </ScrollScreen>
    );
  }

  const slots = availability.data?.slots ?? [];

  return (
    <ScrollScreen>
      <Step n={1} title="Hayvan">
        <Wrap>
          {activePets.map((p) => (
            <Chip
              key={p.id}
              label={`${speciesEmoji[p.species]} ${p.name}`}
              sublabel={p.clinicName}
              selected={p.id === petId}
              onPress={() => choosePet(p.id)}
            />
          ))}
        </Wrap>
      </Step>

      {pet ? (
        options.isLoading ? (
          <Loading />
        ) : options.error ? (
          <QueryError error={options.error} onRetry={() => void options.refetch()} />
        ) : (
          <>
            <Muted>🏥 Klinik: {pet.clinicName}</Muted>
            <Step n={2} title="Şube">
              {branches.length === 0 ? <Muted>Klinikte aktif şube yok.</Muted> : null}
              <Wrap>
                {branches.map((b) => (
                  <Chip key={b.id} label={b.name} selected={b.id === branchId} onPress={() => chooseBranch(b.id)} />
                ))}
              </Wrap>
            </Step>

            <Step n={3} title="Hizmet">
              <Wrap>
                {options.data?.services.map((s) => (
                  <Chip
                    key={s.id}
                    label={s.name}
                    sublabel={`${s.durationMinutes} dk · ${formatMoney(s.priceKurus)}`}
                    selected={s.id === serviceId}
                    onPress={() => {
                      setServiceId(s.id);
                      resetSlot();
                    }}
                  />
                ))}
              </Wrap>
            </Step>

            {branchId ? (
              <Step n={4} title="Hekim">
                {vets.length === 0 ? <Muted>Bu şubede çalışma saati tanımlı hekim yok.</Muted> : null}
                <Wrap>
                  {vets.map((v) => (
                    <Chip
                      key={v.id}
                      label={v.fullName}
                      selected={v.id === vetId}
                      onPress={() => {
                        setVetSel(v.id);
                        resetSlot();
                      }}
                    />
                  ))}
                </Wrap>
              </Step>
            ) : null}

            {branchId && serviceId && vetId ? (
              <>
                <Step n={5} title="Gün">
                  <DayStrip
                    value={date}
                    onChange={(d) => {
                      setDate(d);
                      resetSlot();
                    }}
                  />
                </Step>
                <Step n={6} title="Saat">
                  {availability.isLoading ? (
                    <Loading />
                  ) : availability.error ? (
                    <QueryError error={availability.error} onRetry={() => void availability.refetch()} />
                  ) : slots.length === 0 ? (
                    <Muted>Bu gün için boş saat yok. Başka bir gün seçin.</Muted>
                  ) : (
                    <Wrap>
                      {slots.map((s) => (
                        <Chip
                          key={s.startsAt}
                          label={s.time}
                          selected={s.startsAt === startsAt}
                          onPress={() => setStartsAt(s.startsAt)}
                        />
                      ))}
                    </Wrap>
                  )}
                </Step>
                <Step n={7} title="Not (isteğe bağlı)">
                  <Field
                    label="Kliniğe iletmek istediğiniz not"
                    value={note}
                    onChangeText={setNote}
                    placeholder="Örn. son günlerde iştahı azaldı"
                    multiline
                    maxLength={500}
                    style={{ minHeight: 80, textAlignVertical: 'top' }}
                  />
                </Step>
              </>
            ) : null}

            <ErrorText>{error}</ErrorText>
            <Button title="Randevu talebi gönder" onPress={submit} loading={request.isPending} disabled={!startsAt} />
          </>
        )
      ) : (
        <Muted>Randevu almak için önce hayvanınızı seçin.</Muted>
      )}
    </ScrollScreen>
  );
}
