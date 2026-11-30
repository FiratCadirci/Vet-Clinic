import { ActionIcon, Button, Grid, NumberInput, ScrollArea, Select, Table, TextInput, Tooltip } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/auth';
import { notifyError, notifySuccess } from '../../lib/notify';
import { addPrescription, deletePrescription, type Exam } from './examApi';
import { EmptyRow, Section } from './ui';
import { useProductOptions } from './vaccineApi';

/** Reçete kalemleri: ilaç, stoktaki ilaç ürün kartlarından seçilir (reçete kalemi ürüne bağlıdır). */
export function ExamPrescriptions({ exam, editable }: { exam: Exam; editable: boolean }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const drugs = useProductOptions('MEDICATION');
  const refresh = () => qc.invalidateQueries({ queryKey: ['examination', exam.id] });

  const form = useForm({
    initialValues: { productId: null as string | null, dosage: '', durationDays: '' as number | string, instructions: '' },
    validate: {
      productId: (v) => (v ? null : 'İlaç seçin'),
      dosage: (v) => (v.trim() ? null : 'Doz girin'),
    },
  });

  const add = useMutation({
    mutationFn: (v: typeof form.values) =>
      addPrescription(exam.id, {
        productId: v.productId!,
        frequencyText: v.dosage.trim(),
        durationDays: v.durationDays === '' ? null : Number(v.durationDays),
        instructions: v.instructions.trim() || null,
      }),
    onSuccess: () => {
      refresh();
      form.reset();
      notifySuccess('Reçeteye eklendi');
    },
    onError: notifyError,
  });

  const remove = useMutation({
    mutationFn: (itemId: string) => deletePrescription(exam.id, itemId),
    onSuccess: refresh,
    onError: notifyError,
  });

  const cols = editable ? 5 : 4;

  return (
    <Section title="Reçete">
      <ScrollArea>
        <Table verticalSpacing="xs" miw={520}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>İlaç</Table.Th>
              <Table.Th>Doz</Table.Th>
              <Table.Th>Süre</Table.Th>
              <Table.Th>Kullanım</Table.Th>
              {editable && <Table.Th />}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {exam.prescriptions.length === 0 ? (
              <EmptyRow cols={cols}>Reçete kalemi yok</EmptyRow>
            ) : (
              exam.prescriptions.map((p) => (
                <Table.Tr key={p.id}>
                  <Table.Td fw={500}>{p.drugName}</Table.Td>
                  <Table.Td>{p.dosage}</Table.Td>
                  <Table.Td>{p.durationDays ? `${p.durationDays} gün` : '—'}</Table.Td>
                  <Table.Td>{p.instructions ?? '—'}</Table.Td>
                  {editable && (
                    <Table.Td ta="right">
                      <Tooltip label="Kaldır">
                        <ActionIcon
                          variant="subtle"
                          color="red"
                          loading={remove.isPending && remove.variables === p.id}
                          onClick={() => remove.mutate(p.id)}
                          aria-label="Reçete kalemini kaldır"
                        >
                          <IconTrash size={16} />
                        </ActionIcon>
                      </Tooltip>
                    </Table.Td>
                  )}
                </Table.Tr>
              ))
            )}
          </Table.Tbody>
        </Table>
      </ScrollArea>

      {editable && (
        <form onSubmit={form.onSubmit((v) => add.mutate(v))}>
          <Grid align="flex-end" gap="xs">
            <Grid.Col span={{ base: 12, sm: 4 }}>
              <Select
                label="İlaç"
                placeholder={!can('inventory.read') ? 'Ürün listesi için stok görüntüleme yetkisi gerekir' : drugs.isLoading ? 'Yükleniyor…' : 'Stoktaki ilaçlardan seçin'}
                searchable
                nothingFoundMessage="İlaç bulunamadı"
                data={(drugs.data ?? []).map((p) => ({ value: p.id, label: p.name }))}
                {...form.getInputProps('productId')}
              />
            </Grid.Col>
            <Grid.Col span={{ base: 12, sm: 3 }}>
              <TextInput label="Doz" placeholder="ör. 2x1 tablet" maxLength={150} {...form.getInputProps('dosage')} />
            </Grid.Col>
            <Grid.Col span={{ base: 6, sm: 2 }}>
              <NumberInput label="Süre (gün)" min={1} max={365} allowDecimal={false} {...form.getInputProps('durationDays')} />
            </Grid.Col>
            <Grid.Col span={{ base: 6, sm: 3 }}>
              <TextInput label="Kullanım notu" placeholder="ör. tok karnına" {...form.getInputProps('instructions')} />
            </Grid.Col>
            <Grid.Col span={12}>
              <Button type="submit" size="xs" variant="light" leftSection={<IconPlus size={14} />} loading={add.isPending}>
                Reçeteye ekle
              </Button>
            </Grid.Col>
          </Grid>
        </form>
      )}
    </Section>
  );
}
