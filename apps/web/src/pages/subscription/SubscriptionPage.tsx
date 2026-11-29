import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  List,
  Modal,
  Progress,
  SegmentedControl,
  SimpleGrid,
  Skeleton,
  Stack,
  Table,
  Text,
  ThemeIcon,
  Title,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconAlertTriangle, IconCheck, IconCreditCard, IconInfoCircle, IconReceipt } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader';
import { PERIOD, SUBSCRIPTION_STATUS } from '../../components/admin/labels';
import {
  subscriptionApi,
  type ClinicSubscription,
  type PlanGroup,
  type PlanOffer,
} from '../../components/admin/subscriptionApi';
import type { BillingPeriod } from '../../components/admin/types';
import { DataTable, ErrorAlert, StatusBadge } from '../../components/admin/ui';
import { useAuth } from '../../lib/auth';
import { date, dateTime, money } from '../../lib/format';
import { notifyError, notifySuccess } from '../../lib/notify';

const offerOf = (p: PlanGroup, period: BillingPeriod): PlanOffer | null => (period === 'monthly' ? p.monthly : p.yearly);

function UsageBar({ label, used, max }: { label: string; used: number; max: number }) {
  const pct = max ? Math.min(100, (used / max) * 100) : 0;
  return (
    <Stack gap={4}>
      <Group justify="space-between">
        <Text size="sm" fw={500}>
          {label}
        </Text>
        <Text size="sm" c={used >= max ? 'red' : 'dimmed'}>
          {used} / {max}
        </Text>
      </Group>
      <Progress value={pct} color={pct >= 100 ? 'red' : pct >= 80 ? 'orange' : 'teal'} size="lg" radius="xl" />
    </Stack>
  );
}

export function SubscriptionPage() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const canManage = can('subscriptions.manage');
  const [period, setPeriod] = useState<BillingPeriod | null>(null);
  const [changeTo, setChangeTo] = useState<PlanGroup | null>(null);
  const paymentsQuery = useQuery({
    queryKey: ['subscription', 'payments'],
    queryFn: subscriptionApi.payments,
  });
  const payments = paymentsQuery.data ?? [];

  const current = useQuery({
    queryKey: ['subscription'],
    queryFn: subscriptionApi.current,
  });
  const plans = useQuery({
    queryKey: ['plans'],
    queryFn: subscriptionApi.plans,
  });

  const onChanged = (data: ClinicSubscription) => {
    qc.setQueryData(['subscription'], data);
    void qc.invalidateQueries({ queryKey: ['clinic'] });
  };

  const change = useMutation({
    mutationFn: (planId: string) => subscriptionApi.change(planId),
    onSuccess: (d) => {
      onChanged(d);
      setChangeTo(null);
      notifySuccess('Paket değiştirildi. Yeni fiyat bir sonraki ödemede uygulanır.');
    },
    onError: notifyError,
  });
  const pay = useMutation({
    mutationFn: subscriptionApi.pay,
    onSuccess: ({ payment, current: d }) => {
      onChanged(d);
      void qc.invalidateQueries({ queryKey: ['subscription', 'payments'] });
      notifySuccess(`Ödeme alındı (simülasyon): ${money(payment.amountKurus)}`);
    },
    onError: notifyError,
  });
  const cancel = useMutation({
    mutationFn: subscriptionApi.cancel,
    onSuccess: (d) => {
      onChanged(d);
      notifySuccess(d.subscription?.cancelAtPeriodEnd ? 'Abonelik dönem sonunda iptal edilecek' : 'Abonelik iptal edildi');
    },
    onError: notifyError,
  });

  if (current.isLoading) return <Skeleton h={400} />;
  if (current.error || !current.data) return <ErrorAlert error={current.error} />;

  const { subscription: sub, usage } = current.data;
  const viewPeriod: BillingPeriod = period ?? sub?.period ?? 'monthly';
  const daysLeft = sub ? dayjs(sub.renewsAt).diff(dayjs(), 'day') : 0;

  const confirmPay = () =>
    modals.openConfirmModal({
      title: 'Ödeme yap (simülasyon)',
      children: (
        <Text size="sm">
          {sub?.planName} paketi için {PERIOD[sub?.period ?? 'monthly'].toLowerCase()} {money(sub?.priceKurus ?? 0)}{' '}
          tutarında ödeme simüle edilecek. Gerçek bir tahsilat yapılmaz; abonelik bir dönem uzatılır.
        </Text>
      ),
      labels: { confirm: 'Ödemeyi onayla', cancel: 'Vazgeç' },
      onConfirm: () => pay.mutate(),
    });

  const confirmCancel = () =>
    modals.openConfirmModal({
      title: 'Aboneliği iptal et',
      children: (
        <Text size="sm">
          İptal dönem sonunda ({date(sub?.renewsAt)}) gerçekleşir; o tarihe kadar abonelik kullanılabilir ve yenilenmez.
          Sonrasında yeni şube ve kullanıcı eklenemez. Mevcut verileriniz korunur; tekrar ödeme yapıldığında abonelik yeniden
          aktifleşir.
        </Text>
      ),
      labels: { confirm: 'İptal et', cancel: 'Vazgeç' },
      confirmProps: { color: 'red' },
      onConfirm: () => cancel.mutate(),
    });

  return (
    <>
      <PageHeader title="Abonelik" description="Paket, kullanım limitleri ve ödemeler" />
      <Stack gap="lg">
        {sub?.status === 'past_due' && (
          <Alert color="orange" icon={<IconAlertTriangle size={18} />} title="Ödeme gecikmiş">
            Yenileme tarihi geçti. Hizmetin kesintisiz sürmesi için ödeme yapın.
          </Alert>
        )}
        {sub?.status === 'cancelled' && (
          <Alert color="red" icon={<IconAlertTriangle size={18} />} title="Abonelik iptal edildi">
            Yeni şube ve kullanıcı eklenemez. Ödeme yaparak aboneliği yeniden etkinleştirebilirsiniz.
          </Alert>
        )}

        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
          <Card withBorder radius="md" padding="lg">
            <Group justify="space-between" align="flex-start">
              <Stack gap={2}>
                <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
                  Mevcut paket
                </Text>
                <Title order={3}>{sub?.planName ?? 'Paket yok'}</Title>
              </Stack>
              {sub && <StatusBadge map={SUBSCRIPTION_STATUS} value={sub.status} />}
            </Group>
            {sub ? (
              <Stack gap={6} mt="md">
                <Text size="sm">
                  <b>{money(sub.priceKurus)}</b> / {PERIOD[sub.period].toLowerCase()}
                </Text>
                <Text size="sm" c="dimmed">
                  Başlangıç: {date(sub.startedAt)}
                </Text>
                <Text size="sm" c={daysLeft < 0 ? 'red' : daysLeft <= 7 ? 'orange' : undefined}>
                  {sub.status === 'trial' ? 'Deneme bitişi' : 'Yenileme'}: {date(sub.renewsAt)}
                  {daysLeft >= 0 ? ` (${daysLeft} gün kaldı)` : ` (${-daysLeft} gün geçti)`}
                </Text>
                {sub.cancelledAt && (
                  <Text size="sm" c="red">
                    {sub.cancelAtPeriodEnd
                      ? `Dönem sonunda iptal edilecek (iptal isteği: ${date(sub.cancelledAt)})`
                      : `İptal tarihi: ${date(sub.cancelledAt)}`}
                  </Text>
                )}
                {canManage && (
                  <Group mt="sm" gap="sm">
                    <Button leftSection={<IconCreditCard size={16} />} onClick={confirmPay} loading={pay.isPending}>
                      Ödeme yap (simülasyon)
                    </Button>
                    {sub.status !== 'cancelled' && !sub.cancelAtPeriodEnd && (
                      <Button variant="light" color="red" onClick={confirmCancel} loading={cancel.isPending}>
                        Aboneliği iptal et
                      </Button>
                    )}
                  </Group>
                )}
              </Stack>
            ) : (
              <Text size="sm" mt="md">
                Kliniğinize tanımlı bir abonelik bulunamadı. Platform yöneticisiyle iletişime geçin.
              </Text>
            )}
          </Card>
          <Card withBorder radius="md" padding="lg">
            <Text size="xs" c="dimmed" tt="uppercase" fw={600} mb="md">
              Kullanım
            </Text>
            <Stack>
              <UsageBar label="Şubeler" used={usage.branches} max={usage.maxBranches} />
              <UsageBar label="Aktif kullanıcılar" used={usage.users} max={usage.maxUsers} />
              <Text size="xs" c="dimmed">
                Limit dolduğunda yeni şube açılamaz veya personel davet edilemez; daha büyük pakete geçebilirsiniz.
              </Text>
            </Stack>
          </Card>
        </SimpleGrid>

        <Stack gap="sm">
          <Group justify="space-between">
            <Title order={4}>Paketler</Title>
            <SegmentedControl
              value={viewPeriod}
              onChange={(v) => setPeriod(v as BillingPeriod)}
              data={[
                { value: 'monthly', label: 'Aylık' },
                { value: 'yearly', label: 'Yıllık' },
              ]}
            />
          </Group>
          {plans.isLoading ? (
            <Skeleton h={220} />
          ) : (
            <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
              {plans.data?.map((p) => {
                const offer = offerOf(p, viewPeriod);
                const isCurrent = offer !== null && sub?.planId === offer.id;
                const isCurrentPlan = sub !== null && [p.monthly?.id, p.yearly?.id].includes(sub.planId);
                const fits = usage.branches <= p.maxBranches && usage.users <= p.maxUsers;
                const yearlySaving = p.monthly && p.yearly ? p.monthly.priceKurus * 12 - p.yearly.priceKurus : 0;
                return (
                  <Card
                    key={p.key}
                    withBorder
                    radius="md"
                    padding="lg"
                    style={
                      isCurrent
                        ? {
                            borderColor: 'var(--mantine-color-teal-6)',
                            borderWidth: 2,
                          }
                        : undefined
                    }
                  >
                    <Group justify="space-between">
                      <Text fw={700} size="lg">
                        {p.name}
                      </Text>
                      {isCurrent && <Badge>Mevcut</Badge>}
                    </Group>
                    <Text fz={28} fw={700} mt="xs">
                      {offer ? money(offer.priceKurus) : '—'}
                      <Text span size="sm" c="dimmed" fw={400}>
                        {' '}
                        / {viewPeriod === 'monthly' ? 'ay' : 'yıl'}
                      </Text>
                    </Text>
                    {viewPeriod === 'yearly' && yearlySaving > 0 && (
                      <Text size="xs" c="teal.8">
                        Aylığa göre {money(yearlySaving)} tasarruf
                      </Text>
                    )}
                    <List
                      spacing={4}
                      size="sm"
                      mt="md"
                      icon={
                        <ThemeIcon size={18} radius="xl" variant="light">
                          <IconCheck size={12} />
                        </ThemeIcon>
                      }
                    >
                      <List.Item>En fazla {p.maxBranches} şube</List.Item>
                      <List.Item>En fazla {p.maxUsers} kullanıcı</List.Item>
                    </List>
                    <Button
                      fullWidth
                      mt="lg"
                      variant={isCurrent ? 'default' : 'filled'}
                      disabled={isCurrent || !fits || !offer || !canManage || !sub}
                      onClick={() => setChangeTo(p)}
                    >
                      {isCurrent
                        ? 'Mevcut paketiniz'
                        : !offer
                          ? 'Bu dönemde sunulmuyor'
                          : fits
                            ? isCurrentPlan
                              ? 'Dönemi değiştir'
                              : 'Bu pakete geç'
                            : 'Kullanımınız limiti aşıyor'}
                    </Button>
                  </Card>
                );
              })}
            </SimpleGrid>
          )}
        </Stack>

        <Stack gap="sm">
          <Title order={4}>Ödemeler</Title>
          <Alert color="gray" variant="light" icon={<IconInfoCircle size={16} />}>
            Ödemeler simülasyondur: gerçek tahsilat yapılmaz, kayıt oluşturulur.
          </Alert>
          <DataTable
            head={['Ödeme no', 'Ödeme tarihi', 'Dönem', 'Tutar', '']}
            empty={payments.length === 0}
            emptyText="Henüz ödeme yok"
            minWidth={500}
          >
            {payments.map((p) => (
              <Table.Tr key={p.id}>
                <Table.Td>{p.eventNo}</Table.Td>
                <Table.Td>{dateTime(p.paidAt)}</Table.Td>
                <Table.Td>
                  {date(p.periodStart)} – {date(p.periodEnd)}
                </Table.Td>
                <Table.Td fw={600}>{money(p.amountKurus)}</Table.Td>
                <Table.Td>
                  <Badge variant="light" color="gray" leftSection={<IconReceipt size={12} />}>
                    {p.simulated ? 'Simülasyon' : 'Gerçek'}
                  </Badge>
                </Table.Td>
              </Table.Tr>
            ))}
          </DataTable>
        </Stack>
      </Stack>

      <Modal opened={changeTo !== null} onClose={() => setChangeTo(null)} title="Paket değişikliği">
        {changeTo && offerOf(changeTo, viewPeriod) && (
          <Stack>
            <Text size="sm">
              <b>{changeTo.name}</b> paketine {PERIOD[viewPeriod].toLowerCase()} ödeme dönemiyle geçilecek:{' '}
              <b>{money(offerOf(changeTo, viewPeriod)?.priceKurus)}</b> / {viewPeriod === 'monthly' ? 'ay' : 'yıl'}.
            </Text>
            <Text size="sm" c="dimmed">
              Yenileme tarihi değişmez; yeni limitler hemen, yeni fiyat bir sonraki ödemede uygulanır.
            </Text>
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setChangeTo(null)}>
                Vazgeç
              </Button>
              <Button loading={change.isPending} onClick={() => change.mutate(offerOf(changeTo, viewPeriod)!.id)}>
                Onayla
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </>
  );
}
