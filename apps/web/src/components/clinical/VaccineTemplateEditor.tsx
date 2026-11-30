import { ActionIcon, Alert, Badge, Button, Group, NumberInput, ScrollArea, Stack, Table, Text, TextInput, Tooltip } from '@mantine/core';
import { useForm } from '@mantine/form';
import { modals } from '@mantine/modals';
import { IconCheck, IconDeviceFloppy, IconInfoCircle, IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/auth';
import { dateTime } from '../../lib/format';
import { notifyError, notifySuccess } from '../../lib/notify';
import { EmptyRow, SkeletonBlock } from './ui';
import { approveTemplate, getTemplate, saveTemplate, type TemplateDetail } from './vaccineApi';

interface ItemRow {
  id?: string;
  vaccineName: string;
  firstDoseAgeWeeks: number | string;
  doseCount: number | string;
  doseIntervalDays: number | string;
  boosterIntervalDays: number | string;
}

/** templateId: tür kimliği (şablon = türün emekliye ayrılmamış aşı protokolleri). */
export function VaccineTemplateEditor({ templateId }: { templateId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['vaccine-template', templateId],
    queryFn: () => getTemplate(templateId),
  });
  if (isLoading || !data) return <SkeletonBlock h={200} />;
  // Kayıttan sonra sunucudan gelen yeni hâl formu baştan kursun.
  return <Editor key={JSON.stringify([data.id, data.approvedAt, data.protocols.map((p) => [p.id, p.status])])} template={data} />;
}

function Editor({ template }: { template: TemplateDetail }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const manage = can('vaccine_protocols.manage');

  const form = useForm<{ name: string; items: ItemRow[] }>({
    initialValues: {
      name: template.name,
      items: template.items.map(({ id, vaccineName, firstDoseAgeWeeks, doseCount, doseIntervalDays, boosterIntervalDays }) => ({
        id,
        vaccineName,
        firstDoseAgeWeeks,
        doseCount,
        doseIntervalDays,
        boosterIntervalDays,
      })),
    },
    validate: {
      name: (v) => (v.trim().length < 2 ? 'Şablon adı en az 2 karakter' : null),
      items: {
        vaccineName: (v) => (v.trim().length < 2 ? 'Aşı adı girin' : null),
        firstDoseAgeWeeks: (v) => (v === '' ? 'Zorunlu' : null),
        doseCount: (v) => (v === '' || Number(v) < 1 ? 'En az 1' : null),
        doseIntervalDays: (v) => (v === '' || Number(v) < 1 ? 'En az 1' : null),
        boosterIntervalDays: (v) => (v === '' || Number(v) < 1 ? 'En az 1' : null),
      },
    },
  });

  const onSaved = () => {
    qc.invalidateQueries({ queryKey: ['vaccine-template', template.id] });
    qc.invalidateQueries({ queryKey: ['vaccine-templates'] });
    qc.invalidateQueries({ queryKey: ['vaccine-schedule'] });
    qc.invalidateQueries({ queryKey: ['vaccine-protocols'] });
  };

  // Her kalem bir protokoldür: değişen kalem yeni taslak sürüm olur (onay sıfırlanır), kaldırılan kalem silinir/emekliye ayrılır.
  const save = useMutation({
    mutationFn: (v: typeof form.values) =>
      saveTemplate(
        template,
        v.items.map((i) => ({
          id: i.id,
          vaccineName: i.vaccineName.trim(),
          firstDoseAgeWeeks: Number(i.firstDoseAgeWeeks),
          doseCount: Number(i.doseCount),
          doseIntervalDays: Number(i.doseIntervalDays),
          boosterIntervalDays: Number(i.boosterIntervalDays),
        })),
      ),
    onSuccess: () => {
      onSaved();
      notifySuccess('Şablon kaydedildi. Değişiklik sonrası yeniden hekim onayı gerekir.');
    },
    onError: (e) => {
      onSaved();
      notifyError(e);
    },
  });

  const approve = useMutation({
    mutationFn: () => approveTemplate(template),
    onSuccess: () => {
      onSaved();
      notifySuccess('Aşı takvimi onaylandı; aşı kayıtlarında kullanılabilir.');
    },
    onError: (e) => {
      onSaved();
      notifyError(e);
    },
  });

  const confirmApprove = () =>
    modals.openConfirmModal({
      title: 'Aşı takvimini onayla',
      children: (
        <Text size="sm">
          Takvimdeki aşıları, ilk doz yaşlarını ve aralıkları kontrol ettiğinizi onaylıyor musunuz? Onaylanan takvim aşı
          kayıtlarında ve sahiplere giden hatırlatmalarda kullanılır.
        </Text>
      ),
      labels: { confirm: 'Onayla', cancel: 'Vazgeç' },
      onConfirm: () => approve.mutate(),
    });

  const dirty = form.isDirty();
  const editable = manage;
  const num = (path: string, min: number) => (
    <NumberInput size="xs" min={min} allowDecimal={false} hideControls disabled={!editable} {...form.getInputProps(path)} />
  );

  return (
    <form onSubmit={form.onSubmit((v) => save.mutate(v))}>
      <Stack>
        <Alert color="blue" variant="light" icon={<IconInfoCircle size={18} />} title="Tıbbi takvim klinik tarafından doğrulanır">
          {template.notice} Değerler sistemin önerdiği taslaktır; hekim kontrol edip onaylamadan aşı kaydında kullanılamaz.
          Kalemlerde yapılan her değişiklik onayı sıfırlar.
        </Alert>

        <Group justify="space-between" align="flex-end">
          <TextInput label="Şablon adı" w={{ base: '100%', sm: 320 }} disabled {...form.getInputProps('name')} />
          {template.approved ? (
            <Badge color="green" size="lg" variant="light" leftSection={<IconCheck size={14} />}>
              Onaylı · {dateTime(template.approvedAt)}
            </Badge>
          ) : (
            <Badge color="yellow" size="lg" variant="light">
              Hekim onayı bekliyor
            </Badge>
          )}
        </Group>

        <ScrollArea>
          <Table verticalSpacing={6} miw={720}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Aşı</Table.Th>
                <Table.Th w={120}>İlk doz yaşı (hafta)</Table.Th>
                <Table.Th w={100}>Doz sayısı</Table.Th>
                <Table.Th w={130}>Doz arası (gün)</Table.Th>
                <Table.Th w={130}>Rapel aralığı (gün)</Table.Th>
                {editable && <Table.Th w={40} />}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {form.values.items.length === 0 ? (
                <EmptyRow cols={editable ? 6 : 5}>Şablonda aşı yok</EmptyRow>
              ) : (
                form.values.items.map((item, i) => (
                  <Table.Tr key={item.id ?? `new-${i}`}>
                    <Table.Td>
                      <TextInput size="xs" disabled={!editable} {...form.getInputProps(`items.${i}.vaccineName`)} />
                    </Table.Td>
                    <Table.Td>{num(`items.${i}.firstDoseAgeWeeks`, 0)}</Table.Td>
                    <Table.Td>{num(`items.${i}.doseCount`, 1)}</Table.Td>
                    <Table.Td>{num(`items.${i}.doseIntervalDays`, 1)}</Table.Td>
                    <Table.Td>{num(`items.${i}.boosterIntervalDays`, 1)}</Table.Td>
                    {editable && (
                      <Table.Td>
                        <Tooltip label="Satırı sil">
                          <ActionIcon variant="subtle" color="red" onClick={() => form.removeListItem('items', i)} aria-label="Satırı sil">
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
          <Group justify="space-between">
            <Button
              variant="subtle"
              size="xs"
              leftSection={<IconPlus size={14} />}
              onClick={() =>
                form.insertListItem('items', {
                  vaccineName: '',
                  firstDoseAgeWeeks: 8,
                  doseCount: 1,
                  doseIntervalDays: 21,
                  boosterIntervalDays: 365,
                } satisfies ItemRow)
              }
            >
              Aşı ekle
            </Button>
            <Group gap="xs">
              <Button
                type="submit"
                variant="default"
                leftSection={<IconDeviceFloppy size={16} />}
                disabled={!dirty}
                loading={save.isPending}
              >
                Değişiklikleri kaydet
              </Button>
              {!template.approved && (
                <Tooltip label="Önce değişiklikleri kaydedin" disabled={!dirty}>
                  <Button
                    color="green"
                    leftSection={<IconCheck size={16} />}
                    disabled={dirty || template.items.length === 0}
                    loading={approve.isPending}
                    onClick={confirmApprove}
                  >
                    Hekim onayı ver
                  </Button>
                </Tooltip>
              )}
            </Group>
          </Group>
        )}
      </Stack>
    </form>
  );
}
