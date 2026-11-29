import {
  ActionIcon,
  Badge,
  Button,
  Group,
  Modal,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { modals } from '@mantine/modals';
import { IconEdit, IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader';
import { PERIOD, toOptions } from '../../components/admin/labels';
import { platformApi, type PlatformPlan } from '../../components/admin/subscriptionApi';
import type { BillingPeriod } from '../../components/admin/types';
import { DataTable, MoneyInput } from '../../components/admin/ui';
import { kurusToTl, num } from '../../components/admin/utils';
import { money } from '../../lib/format';
import { notifyError, notifySuccess } from '../../lib/notify';

/** Aynı ad ve limitlerdeki aylık paketin 12 aylık tutarına göre yıllık indirim oranı. */
function yearlyDiscount(p: PlatformPlan, all: PlatformPlan[]) {
  if (p.period !== 'yearly') return null;
  const monthly = all.find(
    (m) => m.period === 'monthly' && m.name === p.name && m.maxBranches === p.maxBranches && m.maxUsers === p.maxUsers,
  );
  if (!monthly || monthly.priceKurus * 12 <= p.priceKurus) return null;
  return Math.round((1 - p.priceKurus / (monthly.priceKurus * 12)) * 100);
}

export function PlansPage() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<PlatformPlan | 'new' | null>(null);
  const plans = useQuery({
    queryKey: ['platform-plans'],
    queryFn: platformApi.plans,
  });

  const remove = useMutation({
    mutationFn: (p: PlatformPlan) => platformApi.deletePlan(p.id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['platform-plans'] });
      notifySuccess('Paket silindi');
    },
    onError: notifyError,
  });
  const confirmDelete = (p: PlatformPlan) =>
    modals.openConfirmModal({
      title: 'Paketi sil',
      children: (
        <Text size="sm">
          <b>{p.name}</b> ({PERIOD[p.period].toLowerCase()}) paketi silinecek. Kullanılan paketler silinemez,
          pasifleştirilir.
        </Text>
      ),
      labels: { confirm: 'Sil', cancel: 'Vazgeç' },
      confirmProps: { color: 'red' },
      onConfirm: () => remove.mutate(p),
    });

  return (
    <>
      <PageHeader
        title="Paketler"
        description="Kliniklere sunulan abonelik paketleri ve limitleri"
        actions={
          <Button leftSection={<IconPlus size={16} />} onClick={() => setEditing('new')}>
            Yeni paket
          </Button>
        }
      />
      <DataTable
        head={['Paket', 'Kod', 'Dönem', 'Fiyat', 'Şube limiti', 'Kullanıcı limiti', 'Abone', 'Durum', '']}
        loading={plans.isLoading}
        error={plans.error}
        empty={!plans.data?.length}
        emptyText="Henüz paket tanımlanmadı"
        minWidth={900}
      >
        {plans.data?.map((p) => {
          const discount = yearlyDiscount(p, plans.data);
          return (
            <Table.Tr key={p.id} opacity={p.active ? 1 : 0.6}>
              <Table.Td fw={600}>{p.name}</Table.Td>
              <Table.Td>
                <Text size="sm" ff="monospace">
                  {p.code}
                </Text>
              </Table.Td>
              <Table.Td>{PERIOD[p.period]}</Table.Td>
              <Table.Td>
                {money(p.priceKurus)}
                {discount !== null && (
                  <Text size="xs" c="teal.8">
                    %{discount} indirimli
                  </Text>
                )}
              </Table.Td>
              <Table.Td>{p.maxBranches}</Table.Td>
              <Table.Td>{p.maxUsers}</Table.Td>
              <Table.Td>{p.subscriptionCount}</Table.Td>
              <Table.Td>
                <Badge color={p.active ? 'green' : 'gray'} variant="light">
                  {p.active ? 'Satışta' : 'Pasif'}
                </Badge>
              </Table.Td>
              <Table.Td>
                <Group gap={4} wrap="nowrap">
                  <ActionIcon variant="subtle" onClick={() => setEditing(p)} aria-label="Düzenle">
                    <IconEdit size={16} />
                  </ActionIcon>
                  {p.subscriptionCount === 0 && (
                    <ActionIcon variant="subtle" color="red" onClick={() => confirmDelete(p)} aria-label="Sil">
                      <IconTrash size={16} />
                    </ActionIcon>
                  )}
                </Group>
              </Table.Td>
            </Table.Tr>
          );
        })}
      </DataTable>
      <Modal
        opened={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Yeni paket' : 'Paketi düzenle'}
      >
        {editing && <PlanForm plan={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
      </Modal>
    </>
  );
}

function PlanForm({ plan, onDone }: { plan: PlatformPlan | null; onDone: () => void }) {
  const qc = useQueryClient();
  const form = useForm({
    initialValues: {
      code: plan?.code ?? '',
      name: plan?.name ?? '',
      period: (plan?.period ?? 'monthly') as BillingPeriod,
      price: (plan ? kurusToTl(plan.priceKurus) : '') as number | string,
      maxBranches: (plan?.maxBranches ?? 1) as number | string,
      maxUsers: (plan?.maxUsers ?? 5) as number | string,
      active: plan?.active ?? true,
    },
    validate: {
      code: (v) => (/^[a-z0-9-]{2,50}$/.test(v.trim()) ? null : 'Kod 2–50 karakter; küçük harf, rakam ve tire'),
      name: (v) => (v.trim().length >= 2 ? null : 'Paket adı en az 2 karakter olmalı'),
      price: (v) => (v === '' ? 'Fiyat zorunlu' : null),
      maxBranches: (v) => (num(v) >= 1 ? null : 'En az 1'),
      maxUsers: (v) => (num(v) >= 1 ? null : 'En az 1'),
    },
  });

  const mutation = useMutation({
    mutationFn: (v: typeof form.values) => {
      const common = {
        name: v.name.trim(),
        price: num(v.price),
        maxBranches: Math.trunc(num(v.maxBranches)),
        maxUsers: Math.trunc(num(v.maxUsers)),
        active: v.active,
      };
      return plan
        ? platformApi.updatePlan(plan.id, common)
        : platformApi.createPlan({
            ...common,
            code: v.code.trim(),
            period: v.period,
          });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['platform-plans'] });
      void qc.invalidateQueries({ queryKey: ['platform-tenants'] });
      void qc.invalidateQueries({ queryKey: ['plans'] });
      notifySuccess(plan ? 'Paket güncellendi' : 'Paket oluşturuldu');
      onDone();
    },
    onError: notifyError,
  });

  return (
    <form onSubmit={form.onSubmit((v) => mutation.mutate(v))}>
      <Stack>
        <SimpleGrid cols={2}>
          <TextInput label="Paket adı" required placeholder="ör. Profesyonel" {...form.getInputProps('name')} />
          <TextInput
            label="Kod"
            required
            placeholder="ör. profesyonel-aylik"
            disabled={Boolean(plan)}
            description={plan ? 'Kod sonradan değiştirilemez' : 'Paket seçiminde kullanılan benzersiz kod'}
            {...form.getInputProps('code')}
          />
          <Select
            label="Dönem"
            allowDeselect={false}
            disabled={Boolean(plan)}
            data={toOptions(PERIOD)}
            {...form.getInputProps('period')}
          />
          <MoneyInput label="Fiyat" required {...form.getInputProps('price')} />
          <NumberInput label="Şube limiti" required min={1} allowDecimal={false} {...form.getInputProps('maxBranches')} />
          <NumberInput label="Kullanıcı limiti" required min={1} allowDecimal={false} {...form.getInputProps('maxUsers')} />
        </SimpleGrid>
        <Text size="xs" c="dimmed">
          Fiyat ve limit değişikliği mevcut aboneliklere yansımaz; abonelikler seçildikleri andaki değerleri saklar.
        </Text>
        <Switch label="Satışta (kliniklerin seçebileceği paket)" {...form.getInputProps('active', { type: 'checkbox' })} />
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
