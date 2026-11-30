import { Button, Group, Paper, ScrollArea, SegmentedControl, Table, Text } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { StartExamModal } from '../../components/clinical/StartExamModal';
import { listExams } from '../../components/clinical/examApi';
import { useVets } from '../../components/clinical/hooks';
import type { ExamStatus } from '../../components/clinical/types';
import { EmptyRow, ExamKindBadge, ExamStatusBadge, SkeletonRows } from '../../components/clinical/ui';
import { useAuth } from '../../lib/auth';
import { useBranch } from '../../lib/branch';
import { dateTime } from '../../lib/format';

const STATUS_FILTERS = [
  { value: 'all', label: 'Tümü' },
  { value: 'intake', label: 'Kabul' },
  { value: 'examination', label: 'İnceleme' },
  { value: 'diagnosis', label: 'Tanı' },
  { value: 'plan', label: 'Plan' },
  { value: 'closed', label: 'Kapandı' },
];

export function ExaminationsPage() {
  const { can } = useAuth();
  const { branchId, branch } = useBranch();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'all';
  // Randevu / hasta ekranından "Muayene başlat": /examinations?start=1&appointmentId=…&petId=…
  const startOpen = params.get('start') === '1';
  const startPetId = params.get('petId') ?? undefined;
  const startAppointmentId = params.get('appointmentId') ?? undefined;

  const setParam = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };

  // Liste klinik grubundaki muayeneleri döner; ekran seçili şubeninkileri gösterir.
  const { data: all = [], isLoading } = useQuery({
    queryKey: ['examinations', { status }],
    queryFn: () => listExams({ status: status === 'all' ? undefined : (status as ExamStatus) }),
    enabled: !!branchId,
    placeholderData: keepPreviousData,
  });
  const data = all.filter((e) => e.branchId === branchId);
  const { vets } = useVets(branchId);
  const vetName = (id: string) => vets.find((v) => v.id === id)?.fullName ?? '—';

  return (
    <>
      <PageHeader
        title="Muayeneler"
        description={branch ? `${branch.name} muayene kayıtları` : undefined}
        actions={
          can('clinical.write') && (
            <Button leftSection={<IconPlus size={16} />} onClick={() => setParam({ start: '1' })}>
              Muayene başlat
            </Button>
          )
        }
      />
      <Paper withBorder p="md">
        <Group justify="space-between" mb="md">
          <ScrollArea type="never">
            <SegmentedControl
              value={status}
              onChange={(v) => setParam({ status: v === 'all' ? null : v })}
              data={STATUS_FILTERS}
            />
          </ScrollArea>
          <Text size="sm" c="dimmed">
            {data.length} kayıt
          </Text>
        </Group>
        <ScrollArea>
          <Table highlightOnHover verticalSpacing="sm" miw={820}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Başlangıç</Table.Th>
                <Table.Th>Hasta</Table.Th>
                <Table.Th>Hekim</Table.Th>
                <Table.Th>Şikayet</Table.Th>
                <Table.Th>Tanı</Table.Th>
                <Table.Th>Durum</Table.Th>
                <Table.Th>Kapanış</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {isLoading ? (
                <SkeletonRows cols={7} />
              ) : data.length === 0 ? (
                <EmptyRow cols={7}>Bu filtreyle muayene kaydı yok</EmptyRow>
              ) : (
                data.map((e) => (
                  <Table.Tr key={e.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`/examinations/${e.id}`)}>
                    <Table.Td>{dateTime(e.startedAt)}</Table.Td>
                    <Table.Td>
                      <Group gap={6} wrap="nowrap">
                        <Text size="sm" fw={600}>
                          {e.petName}
                        </Text>
                        {e.patientNo && (
                          <Text size="xs" c="dimmed">
                            {e.patientNo}
                          </Text>
                        )}
                        <ExamKindBadge kind={e.kind} />
                      </Group>
                    </Table.Td>
                    <Table.Td>{vetName(e.vetId)}</Table.Td>
                    <Table.Td maw={220}>
                      <Text size="sm" lineClamp={1}>
                        {e.complaint ?? '—'}
                      </Text>
                    </Table.Td>
                    <Table.Td maw={220}>
                      <Text size="sm" lineClamp={1}>
                        {e.diagnosis ?? '—'}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <ExamStatusBadge status={e.status} />
                    </Table.Td>
                    <Table.Td>{dateTime(e.closedAt)}</Table.Td>
                  </Table.Tr>
                ))
              )}
            </Table.Tbody>
          </Table>
        </ScrollArea>
      </Paper>

      {can('clinical.write') && (
        <StartExamModal
          opened={startOpen}
          onClose={() => setParam({ start: null, petId: null, appointmentId: null })}
          petId={startPetId}
          appointmentId={startAppointmentId}
        />
      )}
    </>
  );
}
