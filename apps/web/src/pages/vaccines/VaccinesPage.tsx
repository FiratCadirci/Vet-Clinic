import { Anchor, Badge, Button, Card, Group, Paper, ScrollArea, SegmentedControl, SimpleGrid, Stack, Table, Tabs, Text } from '@mantine/core';
import { IconBell, IconCalendarDue, IconFileCertificate, IconPlus, IconSparkles } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { SPECIES_OPTIONS } from '../../components/clinical/labels';
import { listSpecies, speciesKey } from '../../components/clinical/patientApi';
import type { Species } from '../../components/clinical/types';
import { EmptyRow, EmptyText, SkeletonBlock, SkeletonRows, SpeciesBadge } from '../../components/clinical/ui';
import { VaccinationModal, type VaccinationTarget } from '../../components/clinical/VaccinationModal';
import { VaccineTemplateEditor } from '../../components/clinical/VaccineTemplateEditor';
import { generateTemplateDraft, listDue, listTemplates } from '../../components/clinical/vaccineApi';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useBranch } from '../../lib/branch';
import { date, dateTime } from '../../lib/format';
import { notifyError, notifySuccess } from '../../lib/notify';

// ---------------------------------------------------------------- yaklaşan / geciken
function DueTab() {
  const { can } = useAuth();
  const { branchId } = useBranch();
  const [days, setDays] = useState('30');
  const [target, setTarget] = useState<{ pet: VaccinationTarget; vaccineName: string } | null>(null);

  // Klinik grubundaki (kardeş şubeler dahil) hastaların geciken ve önümüzdeki N gündeki aşıları.
  const { data = [], isLoading } = useQuery({
    queryKey: ['vaccinations', 'due', { branchId, days }],
    queryFn: () => listDue(Number(days)),
    enabled: !!branchId,
  });
  const overdue = data.filter((d) => d.overdue).length;
  const write = can('clinical.write');
  const cols = write ? 7 : 6;

  return (
    <Stack>
      <Group justify="space-between">
        <Group gap="xs">
          <Text size="sm" c="dimmed">
            Önümüzdeki
          </Text>
          <SegmentedControl
            size="xs"
            value={days}
            onChange={setDays}
            data={[
              { value: '7', label: '7 gün' },
              { value: '30', label: '30 gün' },
              { value: '90', label: '90 gün' },
            ]}
          />
        </Group>
        <Group gap="xs">
          <Badge color="red" variant="light">
            {overdue} gecikmiş
          </Badge>
          <Badge color="yellow" variant="light">
            {data.length - overdue} yaklaşan
          </Badge>
        </Group>
      </Group>
      <ScrollArea>
        <Table highlightOnHover verticalSpacing="sm" miw={820}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Hasta</Table.Th>
              <Table.Th>Sahip</Table.Th>
              <Table.Th>Aşı</Table.Th>
              <Table.Th>Son doz</Table.Th>
              <Table.Th>Sıradaki doz</Table.Th>
              <Table.Th>Hatırlatma</Table.Th>
              {write && <Table.Th />}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {isLoading ? (
              <SkeletonRows cols={cols} />
            ) : data.length === 0 ? (
              <EmptyRow cols={cols}>Bu aralıkta yaklaşan veya geciken aşı yok</EmptyRow>
            ) : (
              data.map((d) => (
                <Table.Tr key={d.id}>
                  <Table.Td>
                    <Group gap={6} wrap="nowrap">
                      <Anchor component={Link} to={`/patients/${d.petId}`} fw={600} size="sm">
                        {d.petName}
                      </Anchor>
                      <SpeciesBadge species={d.species} />
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{d.ownerName}</Text>
                    <Text size="xs" c="dimmed">
                      {d.ownerPhone}
                    </Text>
                  </Table.Td>
                  <Table.Td>{d.vaccineName}</Table.Td>
                  <Table.Td>
                    {d.doseNumber > 0 && `${d.doseNumber}. doz · `}
                    {date(d.administeredAt)}
                  </Table.Td>
                  <Table.Td>
                    <Group gap={6} wrap="nowrap">
                      <Text size="sm">{date(d.nextDueAt)}</Text>
                      <Badge color={d.overdue ? 'red' : 'yellow'} size="sm">
                        {d.overdue ? 'Gecikti' : 'Yaklaşıyor'}
                      </Badge>
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <Text size="xs" c={d.reminderSentAt ? undefined : 'dimmed'}>
                      {d.reminderSentAt ? `Gönderildi ${dateTime(d.reminderSentAt)}` : 'Gönderilmedi'}
                    </Text>
                  </Table.Td>
                  {write && (
                    <Table.Td ta="right">
                      <Button
                        size="xs"
                        variant="light"
                        color="grape"
                        onClick={() =>
                          setTarget({ pet: { id: d.petId, name: d.petName, species: d.species }, vaccineName: d.vaccineName })
                        }
                      >
                        Aşı uygula
                      </Button>
                    </Table.Td>
                  )}
                </Table.Tr>
              ))
            )}
          </Table.Tbody>
        </Table>
      </ScrollArea>
      <VaccinationModal
        opened={!!target}
        onClose={() => setTarget(null)}
        pet={target?.pet}
        vaccineName={target?.vaccineName}
      />
    </Stack>
  );
}

// ---------------------------------------------------------------- şablonlar
function TemplatesTab() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const [selected, setSelected] = useState<string | null>(null);
  const { data = [], isLoading } = useQuery({
    queryKey: ['vaccine-templates'],
    queryFn: listTemplates,
  });
  const species = useQuery({ queryKey: ['species'], queryFn: listSpecies, staleTime: 300_000 });
  const speciesId = (s: Species) => species.data?.find((x) => speciesKey(x.code) === s && (s !== 'other' || x.code === 'OTHER'))?.id;

  // Factory Method: backend türün fabrikasından onaysız taslak protokoller üretir; hazır takvimi olmayan türde boş şablon açılır.
  const generate = useMutation({
    mutationFn: async (s: Species) => {
      const id = speciesId(s);
      if (!id) throw new Error('Tür bulunamadı');
      return { id, ...(await generateTemplateDraft(id)) };
    },
    onSuccess: ({ id, empty }) => {
      qc.invalidateQueries({ queryKey: ['vaccine-templates'] });
      setSelected(id);
      notifySuccess(
        empty
          ? 'Bu tür için hazır takvim yok. Aşıları elle ekleyip kaydedin, ardından onaylayın.'
          : 'Taslak takvim oluşturuldu. Kontrol edip onaylayın.',
      );
    },
    onError: notifyError,
  });

  if (isLoading) return <SkeletonBlock />;
  const bySpecies = new Map(data.map((t) => [t.species, t]));
  const activeId = selected ?? data[0]?.id ?? null;

  return (
    <Stack>
      <Text size="sm" c="dimmed">
        Her hayvan türü için bir aşı takvimi şablonu tutulur. Sistem türe göre bir taslak önerir (Factory Method); tıbbi
        takvim klinik tarafından doğrulanır ve hekim onayından sonra kullanılır.
      </Text>
      <SimpleGrid cols={{ base: 2, sm: 3, lg: 5 }}>
        {SPECIES_OPTIONS.map((s) => {
          const t = bySpecies.get(s.value as Species);
          // Kalemi henüz olmayan (elle doldurulan) tür de seçili görünür.
          const active = (t?.id ?? speciesId(s.value as Species)) === activeId;
          return (
            <Card
              key={s.value}
              withBorder
              padding="sm"
              style={{
                cursor: t ? 'pointer' : undefined,
                borderColor: active ? 'var(--mantine-color-teal-5)' : undefined,
              }}
              onClick={() => t && setSelected(t.id)}
            >
              <Stack gap={6}>
                <Text fw={600}>{s.label}</Text>
                {t ? (
                  <>
                    <Text size="xs" c="dimmed">
                      {t.itemCount} aşı
                    </Text>
                    <Badge size="sm" color={t.approvedAt ? 'green' : 'yellow'} variant="light">
                      {t.approvedAt ? 'Onaylı' : 'Onay bekliyor'}
                    </Badge>
                  </>
                ) : can('vaccine_protocols.manage') ? (
                  <Button
                    size="xs"
                    variant="light"
                    leftSection={<IconSparkles size={14} />}
                    loading={generate.isPending && generate.variables === s.value}
                    onClick={() => generate.mutate(s.value as Species)}
                  >
                    Taslak oluştur
                  </Button>
                ) : (
                  <Text size="xs" c="dimmed">
                    Şablon yok
                  </Text>
                )}
              </Stack>
            </Card>
          );
        })}
      </SimpleGrid>
      {activeId ? (
        <Paper withBorder p="md">
          <VaccineTemplateEditor templateId={activeId} />
        </Paper>
      ) : (
        <EmptyText>Henüz aşı takvimi şablonu yok. Bir tür seçip taslak oluşturun.</EmptyText>
      )}
    </Stack>
  );
}

// ---------------------------------------------------------------- sayfa
export function VaccinesPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'templates' ? 'templates' : 'due';
  const [recordOpen, setRecordOpen] = useState(false);

  const remind = useMutation({
    mutationFn: () => api.post<{ processed: number }>('/v1/notifications/run-vaccine-reminders'),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['vaccinations'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
      notifySuccess(r.processed ? `${r.processed} hatırlatma gönderildi` : 'Gönderilecek yeni hatırlatma yok');
    },
    onError: notifyError,
  });

  return (
    <>
      <PageHeader
        title="Aşılar"
        description="Yaklaşan ve geciken aşılar, tür bazında aşı takvimleri"
        actions={
          <>
            {can('users.manage') && (
              <Button variant="default" leftSection={<IconBell size={16} />} loading={remind.isPending} onClick={() => remind.mutate()}>
                Hatırlatmaları şimdi gönder
              </Button>
            )}
            {can('clinical.write') && (
              <Button leftSection={<IconPlus size={16} />} onClick={() => setRecordOpen(true)}>
                Aşı uygula
              </Button>
            )}
          </>
        }
      />
      <Paper withBorder p="md">
        <Tabs value={tab} onChange={(v) => setParams(v === 'templates' ? { tab: 'templates' } : {}, { replace: true })}>
          <Tabs.List mb="md">
            <Tabs.Tab value="due" leftSection={<IconCalendarDue size={16} />}>
              Yaklaşan / geciken
            </Tabs.Tab>
            <Tabs.Tab value="templates" leftSection={<IconFileCertificate size={16} />}>
              Aşı takvimi şablonları
            </Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="due">
            <DueTab />
          </Tabs.Panel>
          <Tabs.Panel value="templates">
            <TemplatesTab />
          </Tabs.Panel>
        </Tabs>
      </Paper>
      <VaccinationModal opened={recordOpen} onClose={() => setRecordOpen(false)} />
    </>
  );
}

