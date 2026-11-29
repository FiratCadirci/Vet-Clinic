import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  Modal,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Table,
  Text,
} from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { useForm } from '@mantine/form';
import { IconEdit, IconInfoCircle, IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader';
import {
  COMMISSION_PRODUCT_TYPE,
  platformApi,
  type CommissionProductType,
  type PlatformCommissionRule,
} from '../../components/admin/subscriptionApi';
import { DataTable, PercentInput } from '../../components/admin/ui';
import { bpToPercent, num } from '../../components/admin/utils';
import { date, dateTime, percent } from '../../lib/format';
import { notifyError, notifySuccess } from '../../lib/notify';

const PRODUCT_TYPES = Object.keys(COMMISSION_PRODUCT_TYPE) as CommissionProductType[];

/** Fatura kesim trigger'ıyla aynı seçim: tipteki geçerli kurallardan en son başlayanı; oran %0 ise komisyon yok. */
function effectiveRule(rules: PlatformCommissionRule[], type: CommissionProductType) {
  const rule = rules
    .filter((r) => r.productType === type && r.inEffect)
    .sort((a, b) => dayjs(b.validFrom).valueOf() - dayjs(a.validFrom).valueOf())[0];
  return rule && rule.rateBasisPoints > 0 ? rule : null;
}

const validity = (r: PlatformCommissionRule) => `${date(r.validFrom)} – ${r.validTo ? date(r.validTo) : 'süresiz'}`;

export function CommissionRulesPage() {
  const [editing, setEditing] = useState<PlatformCommissionRule | 'new' | null>(null);
  const rules = useQuery({
    queryKey: ['platform-commission-rules'],
    queryFn: platformApi.rules,
  });

  return (
    <>
      <PageHeader
        title="Komisyon kuralları"
        description="Klinik satışlarından alınan platform komisyon oranları"
        actions={
          <Button leftSection={<IconPlus size={16} />} onClick={() => setEditing('new')}>
            Yeni kural
          </Button>
        }
      />
      <Stack gap="sm">
        <Alert color="blue" variant="light" icon={<IconInfoCircle size={16} />}>
          <Stack gap={6}>
            <Text size="sm">
              <b>Komisyona tabi olmayı bu kurallar belirler, klinikler değil.</b> <b>Mama</b> ve <b>ilaç</b> ürün
              satışlarının KDV hariç net tutarına, fatura kesildiği anda geçerli olan kural uygulanır; geçerli kural yoksa
              veya oran %0 ise komisyon alınmaz. Aşı, sarf malzemesi ve hizmetler komisyonsuzdur. Deneme (trial) süresindeki
              kliniklerden komisyon alınmaz.
            </Text>
            <Text size="sm">
              Aynı ürün tipinde birden çok geçerli kural varsa en son başlayan uygulanır. Değişiklik yalnızca bundan sonra
              kesilen faturaları etkiler.
            </Text>
            {rules.data && (
              <Group gap="xs">
                <Text size="sm" fw={500}>
                  Şu an geçerli:
                </Text>
                {PRODUCT_TYPES.map((t) => {
                  const rule = effectiveRule(rules.data, t);
                  return (
                    <Badge key={t} variant="light" color={rule ? 'indigo' : 'gray'}>
                      {COMMISSION_PRODUCT_TYPE[t]}: {rule ? percent(rule.rateBasisPoints) : 'komisyon yok'}
                    </Badge>
                  );
                })}
              </Group>
            )}
          </Stack>
        </Alert>
        <DataTable
          head={['Ürün tipi', 'Oran', 'Geçerlilik', 'Durum', 'Oluşturma', '']}
          loading={rules.isLoading}
          error={rules.error}
          empty={!rules.data?.length}
          emptyText="Komisyon kuralı yok (komisyon alınmaz)"
          minWidth={700}
        >
          {rules.data?.map((r) => (
            <Table.Tr key={r.id} opacity={r.active ? 1 : 0.6}>
              <Table.Td fw={500}>
                {COMMISSION_PRODUCT_TYPE[r.productType] ?? r.productType}
                <Text size="xs" c="dimmed">
                  {r.name}
                </Text>
              </Table.Td>
              <Table.Td fw={600}>{percent(r.rateBasisPoints)}</Table.Td>
              <Table.Td>{validity(r)}</Table.Td>
              <Table.Td>
                <Badge color={r.inEffect ? 'green' : r.active ? 'yellow' : 'gray'} variant="light">
                  {r.inEffect ? 'Geçerli' : r.active ? 'Aktif (dönem dışı)' : 'Pasif'}
                </Badge>
              </Table.Td>
              <Table.Td>{dateTime(r.createdAt)}</Table.Td>
              <Table.Td>
                <ActionIcon variant="subtle" onClick={() => setEditing(r)} aria-label="Düzenle">
                  <IconEdit size={16} />
                </ActionIcon>
              </Table.Td>
            </Table.Tr>
          ))}
        </DataTable>
      </Stack>
      <Modal
        opened={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Yeni komisyon kuralı' : 'Kuralı düzenle'}
      >
        {editing && <RuleForm rule={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
      </Modal>
    </>
  );
}

const day = (d: string | null | undefined) => (d ? dayjs(d).format('YYYY-MM-DD') : null);

function RuleForm({ rule, onDone }: { rule: PlatformCommissionRule | null; onDone: () => void }) {
  const qc = useQueryClient();
  const form = useForm({
    initialValues: {
      productType: (rule?.productType ?? 'FOOD') as CommissionProductType,
      rate: (rule ? bpToPercent(rule.rateBasisPoints) : '') as number | string,
      validFrom: day(rule?.validFrom) ?? dayjs().format('YYYY-MM-DD'),
      validTo: day(rule?.validTo),
      active: rule?.active ?? true,
    },
    validate: {
      rate: (v) => (v === '' || num(v) < 0 || num(v) > 100 ? 'Oran %0–100 arası olmalı' : null),
      validFrom: (v) => (v ? null : 'Başlangıç tarihi zorunlu'),
      validTo: (v, values) =>
        v && values.validFrom && !dayjs(v).isAfter(dayjs(values.validFrom)) ? 'Bitiş başlangıçtan sonra olmalı' : null,
    },
  });
  const mutation = useMutation({
    mutationFn: (v: typeof form.values) => {
      // Başlangıç bugünse kural hemen geçerli olsun (gün başı geçmişte kalır); bitiş seçilen günün sonudur.
      const body = {
        ratePercent: num(v.rate),
        validFrom: dayjs(v.validFrom).startOf('day').format('YYYY-MM-DDTHH:mm:ssZ'),
        validTo: v.validTo ? dayjs(v.validTo).endOf('day').format('YYYY-MM-DDTHH:mm:ssZ') : null,
        active: v.active,
      };
      return rule ? platformApi.updateRule(rule.id, body) : platformApi.createRule({ ...body, productType: v.productType });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['platform-commission-rules'] });
      notifySuccess(rule ? 'Kural güncellendi' : 'Kural oluşturuldu');
      onDone();
    },
    onError: notifyError,
  });

  return (
    <form onSubmit={form.onSubmit((v) => mutation.mutate(v))}>
      <Stack>
        <Select
          label="Ürün tipi"
          allowDeselect={false}
          disabled={Boolean(rule)}
          description={
            rule ? 'Ürün tipi sonradan değiştirilemez; yeni kural oluşturun.' : 'Komisyon yalnız mama ve ilaçtan alınır.'
          }
          data={PRODUCT_TYPES.map((t) => ({
            value: t,
            label: COMMISSION_PRODUCT_TYPE[t],
          }))}
          {...form.getInputProps('productType')}
        />
        <PercentInput label="Komisyon oranı" required description="ör. 2,5 → %2,5" {...form.getInputProps('rate')} />
        <SimpleGrid cols={2}>
          <DatePickerInput
            label="Geçerlilik başlangıcı"
            required
            valueFormat="DD.MM.YYYY"
            {...form.getInputProps('validFrom')}
          />
          <DatePickerInput
            label="Geçerlilik bitişi"
            clearable
            placeholder="Süresiz"
            valueFormat="DD.MM.YYYY"
            {...form.getInputProps('validTo')}
          />
        </SimpleGrid>
        <Switch label="Aktif" {...form.getInputProps('active', { type: 'checkbox' })} />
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
