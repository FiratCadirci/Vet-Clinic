import {
  ActionIcon,
  Badge,
  Button,
  Group,
  Modal,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { useForm } from '@mantine/form';
import { IconAdjustments, IconSearch } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader';
import { PERIOD, SUBSCRIPTION_STATUS, toOptions } from '../../components/admin/labels';
import { platformApi, type PlatformTenant } from '../../components/admin/subscriptionApi';
import type { SubscriptionStatus } from '../../components/admin/types';
import { DataTable, StatusBadge } from '../../components/admin/ui';
import { date, money } from '../../lib/format';
import { notifyError, notifySuccess } from '../../lib/notify';

export function TenantsPage() {
  const [overriding, setOverriding] = useState<PlatformTenant | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const tenants = useQuery({
    queryKey: ['platform-tenants'],
    queryFn: platformApi.tenants,
  });

  const q = search.trim().toLocaleLowerCase('tr-TR');
  const rows = (tenants.data ?? []).filter(
    (t) =>
      (!q ||
        t.name.toLocaleLowerCase('tr-TR').includes(q) ||
        t.slug.includes(q) ||
        (t.email ?? '').toLowerCase().includes(q)) &&
      (!status || (status === 'none' ? !t.subscription?.status : t.subscription?.status === status)),
  );

  return (
    <>
      <PageHeader title="Klinikler" description="Platformdaki klinikler, abonelikleri ve gelirleri" />
      <Stack gap="sm">
        <Group gap="sm" wrap="wrap">
          <TextInput
            placeholder="Ad, klinik kodu veya e-posta ara"
            leftSection={<IconSearch size={16} />}
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
            w={{ base: '100%', sm: 300 }}
          />
          <Select
            placeholder="Abonelik durumu"
            clearable
            data={[...toOptions(SUBSCRIPTION_STATUS), { value: 'none', label: 'Aboneliği yok' }]}
            value={status}
            onChange={setStatus}
            w={200}
          />
        </Group>
        <DataTable
          head={['Klinik', 'Paket', 'Durum', 'Yenileme', 'Şube', 'Kullanıcı', 'Abonelik geliri', 'Komisyon', '']}
          loading={tenants.isLoading}
          error={tenants.error}
          empty={rows.length === 0}
          emptyText="Klinik bulunamadı"
          minWidth={1100}
        >
          {rows.map((t) => {
            const overBranches = t.plan && t.branchCount > t.plan.maxBranches;
            const overUsers = t.plan && t.userCount > t.plan.maxUsers;
            return (
              <Table.Tr key={t.id}>
                <Table.Td>
                  <Text size="sm" fw={500}>
                    {t.name}
                  </Text>
                  <Text size="xs" c="dimmed">
                    Kod {t.slug}
                    {t.email ? ` · ${t.email}` : ''} · {date(t.createdAt)}
                  </Text>
                </Table.Td>
                <Table.Td>
                  {t.plan ? (
                    <>
                      <Text size="sm">{t.plan.name}</Text>
                      <Text size="xs" c="dimmed">
                        {t.subscription ? PERIOD[t.subscription.period] : ''}
                      </Text>
                    </>
                  ) : (
                    '—'
                  )}
                </Table.Td>
                <Table.Td>
                  {t.subscription ? (
                    <StatusBadge map={SUBSCRIPTION_STATUS} value={t.subscription.status} />
                  ) : (
                    <Badge color="gray" variant="outline">
                      Yok
                    </Badge>
                  )}
                </Table.Td>
                <Table.Td>
                  <Text size="sm" c={t.subscription && dayjs(t.subscription.renewsAt).isBefore(dayjs()) ? 'red' : undefined}>
                    {date(t.subscription?.renewsAt)}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Text size="sm" c={overBranches ? 'red' : undefined}>
                    {t.branchCount}
                    {t.plan ? ` / ${t.plan.maxBranches}` : ''}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Text size="sm" c={overUsers ? 'red' : undefined}>
                    {t.userCount}
                    {t.plan ? ` / ${t.plan.maxUsers}` : ''}
                  </Text>
                </Table.Td>
                <Table.Td fw={600}>{money(t.subscriptionRevenueKurus)}</Table.Td>
                <Table.Td>{money(t.commissionRevenueKurus)}</Table.Td>
                <Table.Td>
                  <Tooltip label="Aboneliğe müdahale et">
                    <ActionIcon variant="subtle" onClick={() => setOverriding(t)} aria-label="Abonelik">
                      <IconAdjustments size={16} />
                    </ActionIcon>
                  </Tooltip>
                </Table.Td>
              </Table.Tr>
            );
          })}
        </DataTable>
      </Stack>

      <Modal opened={overriding !== null} onClose={() => setOverriding(null)} title={`Abonelik: ${overriding?.name ?? ''}`}>
        {overriding && <OverrideForm tenant={overriding} onDone={() => setOverriding(null)} />}
      </Modal>
    </>
  );
}

const usePlans = () => useQuery({ queryKey: ['platform-plans'], queryFn: platformApi.plans });

/** Platform müdahalesi: paket (dönemiyle), durum (askıya alma: gecikmiş / iptal) ve dönem sonu. */
function OverrideForm({ tenant, onDone }: { tenant: PlatformTenant; onDone: () => void }) {
  const qc = useQueryClient();
  const plans = usePlans();
  const sub = tenant.subscription;
  const form = useForm({
    initialValues: {
      status: (sub?.status ?? 'active') as SubscriptionStatus,
      planId: tenant.planId,
      renewsAt: sub?.renewsAt ? dayjs(sub.renewsAt).format('YYYY-MM-DD') : (null as string | null),
    },
  });

  const mutation = useMutation({
    mutationFn: (v: typeof form.values) => {
      const body: {
        planId?: string;
        status?: SubscriptionStatus;
        currentPeriodEnd?: string;
      } = {};
      if (sub && v.status !== sub.status) body.status = v.status;
      if (v.planId && v.planId !== tenant.planId) body.planId = v.planId;
      if (v.renewsAt && (!sub || v.renewsAt !== dayjs(sub.renewsAt).format('YYYY-MM-DD'))) {
        body.currentPeriodEnd = dayjs(v.renewsAt).endOf('day').format('YYYY-MM-DDTHH:mm:ssZ');
      }
      if (!Object.keys(body).length) return Promise.reject(new Error('Değiştirilecek alan yok'));
      return platformApi.updateSubscription(tenant.id, body);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['platform-tenants'] });
      notifySuccess('Abonelik güncellendi');
      onDone();
    },
    onError: notifyError,
  });

  if (!sub) {
    return (
      <Text size="sm" c="dimmed">
        Bu kliniğin aboneliği yok.
      </Text>
    );
  }

  return (
    <form onSubmit={form.onSubmit((v) => mutation.mutate(v))}>
      <Stack>
        <Text size="sm" c="dimmed">
          Platform müdahalesinde paket limit kontrolü yapılmaz. Mevcut kullanım: {tenant.branchCount} şube,{' '}
          {tenant.userCount} kullanıcı. Askıya almak için durumu "Ödeme gecikmiş" veya "İptal edildi" yapın.
        </Text>
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            Durum
          </Text>
          <SegmentedControl fullWidth data={toOptions(SUBSCRIPTION_STATUS)} {...form.getInputProps('status')} />
        </Stack>
        <Select
          label="Paket"
          allowDeselect={false}
          data={(plans.data ?? []).map((p) => ({
            value: p.id,
            label: `${p.name} (${PERIOD[p.period].toLowerCase()}) · ${money(p.priceKurus)} · ${p.maxBranches} şube / ${p.maxUsers} kullanıcı${p.active ? '' : ' (pasif)'}`,
          }))}
          {...form.getInputProps('planId')}
        />
        <DatePickerInput label="Dönem sonu (yenileme tarihi)" valueFormat="DD.MM.YYYY" {...form.getInputProps('renewsAt')} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onDone}>
            Vazgeç
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            Kaydet
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
