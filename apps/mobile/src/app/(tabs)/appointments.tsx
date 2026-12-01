import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Alert } from 'react-native';
import { AppointmentCard } from '@/components/AppointmentCard';
import { Button, Empty, Loading, Muted, QueryError, ScrollScreen, SectionTitle } from '@/components/ui';
import { errorMessage } from '@/lib/format';
import { useAppointments, useCancelAppointment } from '@/lib/queries';
import type { Appointment } from '@/lib/types';

const isUpcoming = (a: Appointment) =>
  (a.status === 'requested' || a.status === 'confirmed') && new Date(a.startsAt).getTime() > Date.now();

export default function AppointmentsScreen() {
  const router = useRouter();
  const { data, isLoading, error, refetch, isRefetching } = useAppointments();
  const cancel = useCancelAppointment();

  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );

  const confirmCancel = (a: Appointment) =>
    Alert.alert('Randevuyu iptal et', `${a.petName} için ${a.serviceName} randevusu iptal edilsin mi?`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'İptal et',
        style: 'destructive',
        onPress: () => cancel.mutate(a.id, { onError: (e) => Alert.alert('İptal edilemedi', errorMessage(e)) }),
      },
    ]);

  // API en yeniden eskiye sıralar; yaklaşanlar en yakın tarih önce gösterilsin.
  const upcoming = (data ?? []).filter(isUpcoming).reverse();
  const past = (data ?? []).filter((a) => !isUpcoming(a));

  return (
    <ScrollScreen refreshing={isRefetching} onRefresh={() => void refetch()}>
      <Button title="＋ Yeni randevu" onPress={() => router.push('/new-appointment')} />
      {isLoading ? (
        <Loading />
      ) : error ? (
        <QueryError error={error} onRetry={() => void refetch()} />
      ) : (
        <>
          <SectionTitle>Yaklaşan randevular</SectionTitle>
          {upcoming.length === 0 ? (
            <Empty text="Yaklaşan randevunuz yok." />
          ) : (
            upcoming.map((a) => (
              <AppointmentCard
                key={a.id}
                appt={a}
                onCancel={() => confirmCancel(a)}
                cancelling={cancel.isPending && cancel.variables === a.id}
              />
            ))
          )}
          {upcoming.some((a) => a.status === 'requested') ? (
            <Muted>“Onay bekliyor” randevular klinik onayladığında bildirim alırsınız.</Muted>
          ) : null}
          <SectionTitle>Geçmiş randevular</SectionTitle>
          {past.length === 0 ? (
            <Empty text="Geçmiş randevu yok." />
          ) : (
            past.map((a) => <AppointmentCard key={a.id} appt={a} />)
          )}
        </>
      )}
    </ScrollScreen>
  );
}
