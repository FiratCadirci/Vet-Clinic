import { Alert, Anchor, Badge, Button, Grid, Group, Stack, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconAlertTriangle, IconArrowLeft, IconVaccine } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { ExamAttachments } from '../../components/clinical/ExamAttachments';
import { ExamPrescriptions } from '../../components/clinical/ExamPrescriptions';
import { ExamStepper } from '../../components/clinical/ExamStepper';
import { getExam, type Exam } from '../../components/clinical/examApi';
import { useVets } from '../../components/clinical/hooks';
import { getPetDetail } from '../../components/clinical/patientApi';
import { ExamKindBadge, ExamStatusBadge, InfoRow, Section, SkeletonBlock, SpeciesBadge } from '../../components/clinical/ui';
import { VaccinationModal } from '../../components/clinical/VaccinationModal';
import { useAuth } from '../../lib/auth';
import { useBranch } from '../../lib/branch';
import { SEX, ageFrom, dateTime } from '../../lib/format';

function PatientPanel({ exam }: { exam: Exam }) {
  const { can } = useAuth();
  const { allBranches } = useBranch();
  const pet = useQuery({
    queryKey: ['pet', exam.petId],
    queryFn: () => getPetDetail(exam.petId),
    enabled: can('clients.read'),
  });
  // Detay yanıtında hekim adı yok; muayenenin açıldığı şubenin hekim listesinden çözülür.
  const { vets } = useVets(exam.branchId);
  const vetName = vets.find((v) => v.id === exam.vetId)?.fullName;
  const p = pet.data;

  return (
    <Section title="Hasta">
      {p ? (
        <>
          <Group gap="xs">
            <Anchor component={Link} to={`/patients/${p.id}`} fw={600}>
              {p.name}
            </Anchor>
            <SpeciesBadge species={p.species} />
          </Group>
          <Text size="sm" c="dimmed">
            {[p.breed, SEX[p.sex], ageFrom(p.birthDate)].filter(Boolean).join(' · ')}
          </Text>
          {p.owner && (
            <InfoRow label="Sahip">
              <Anchor component={Link} to={`/owners/${p.owner.id}`} size="sm">
                {p.owner.fullName}
              </Anchor>{' '}
              · {p.owner.phone}
            </InfoRow>
          )}
          {p.allergies && (
            <Alert color="red" variant="light" p="xs" icon={<IconAlertTriangle size={16} />} title="Alerji">
              {p.allergies}
            </Alert>
          )}
        </>
      ) : can('clients.read') ? (
        <SkeletonBlock h={60} />
      ) : (
        <Text size="sm">
          {exam.petName} {exam.patientNo && `· ${exam.patientNo}`}
        </Text>
      )}
      <InfoRow label="Hekim">{vetName}</InfoRow>
      <InfoRow label="Muayene no">{exam.encounterNo}</InfoRow>
      <InfoRow label="Şube">{allBranches.find((b) => b.id === exam.branchId)?.name ?? 'Diğer şube'}</InfoRow>
      <InfoRow label="Başlangıç">{dateTime(exam.startedAt)}</InfoRow>
      {exam.closedAt && <InfoRow label="Kapanış">{dateTime(exam.closedAt)}</InfoRow>}
      {exam.appointmentId && (
        <Badge variant="light" color="blue">
          Randevulu muayene
        </Badge>
      )}
    </Section>
  );
}

export function ExaminationDetailPage() {
  const { id = '' } = useParams();
  const { can, user } = useAuth();
  const [vacOpen, vac] = useDisclosure();
  const { branchId } = useBranch();
  const { data: exam, isError, error } = useQuery({
    queryKey: ['examination', id],
    queryFn: () => getExam(id),
  });
  const pet = useQuery({
    queryKey: ['pet', exam?.petId],
    queryFn: () => getPetDetail(exam!.petId),
    enabled: !!exam && can('clients.read'),
  });

  if (isError) {
    return (
      <Alert color="red" title="Muayene açılamadı">
        {error.message}
      </Alert>
    );
  }
  if (!exam) return <SkeletonBlock h={320} />;

  const closed = exam.status === 'closed';
  // Kapalı muayene ve başka şubenin muayenesi (yalnızca görüntüleme yetkisi) düzenlenemez.
  // Yazma, muayenenin açıldığı şubeden yapılır (backend X-Clinic-Id ile denetler).
  const editable = !closed && can('clinical.write') && !!user?.branchIds.includes(exam.branchId) && branchId === exam.branchId;

  return (
    <>
      <Anchor component={Link} to="/examinations" size="sm" c="dimmed">
        <Group gap={4}>
          <IconArrowLeft size={14} /> Muayeneler
        </Group>
      </Anchor>
      <PageHeader
        title={`${exam.flow.label}${pet.data ? ` — ${pet.data.name}` : ''}`}
        description="Adımlar muayene türüne göre değişir: kabul → inceleme → tanı → tedavi planı → kapatma"
        actions={
          <>
            <ExamKindBadge kind={exam.kind} />
            <ExamStatusBadge status={exam.status} />
            {editable && pet.data && !pet.data.deceased && (
              <Button size="xs" variant="light" color="grape" leftSection={<IconVaccine size={14} />} onClick={vac.open}>
                Aşı uygula
              </Button>
            )}
          </>
        }
      />
      {!closed && !editable && (
        <Alert color="gray" mb="md">
          Bu muayeneyi yalnızca görüntüleyebilirsiniz.
        </Alert>
      )}
      <Grid>
        <Grid.Col span={{ base: 12, lg: 8 }}>
          <Stack>
            <Section title="Muayene akışı">
              <ExamStepper exam={exam} editable={editable} />
            </Section>
            <ExamPrescriptions exam={exam} editable={editable} />
          </Stack>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 4 }}>
          <Stack>
            <PatientPanel exam={exam} />
            <ExamAttachments exam={exam} editable={editable} />
          </Stack>
        </Grid.Col>
      </Grid>
      {pet.data && (
        <VaccinationModal
          opened={vacOpen}
          onClose={vac.close}
          pet={{ id: pet.data.id, name: pet.data.name, species: pet.data.species }}
          examinationId={exam.id}
        />
      )}
    </>
  );
}
