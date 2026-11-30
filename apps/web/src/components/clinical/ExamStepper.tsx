import { ActionIcon, Alert, Button, Group, NumberInput, Paper, SimpleGrid, Stack, Stepper, Text, TextInput, Textarea, Tooltip } from '@mantine/core';
import { useForm } from '@mantine/form';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { IconAlertTriangle, IconCheck, IconLock, IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAuth } from '../../lib/auth';
import { notifyError, notifySuccess } from '../../lib/notify';
import { addProcedure, closeExam, completeStep, deleteTreatment, type Exam } from './examApi';
import { FIELD_LABELS, NUMERIC_FIELDS } from './labels';
import type { ExamField, FlowStep } from './types';
import { InfoRow } from './ui';

const isNumeric = (f: ExamField) => NUMERIC_FIELDS.includes(f);
const filled = (v: string | null | undefined) => typeof v === 'string' && v.trim() !== '';
/** "Uygulanan işlemler" metin alanı değil, muayenenin işlem (PROCEDURE) kalemleridir. */
const PROCEDURES: ExamField = 'procedures';

function showWarnings(warnings: string[] | undefined) {
  for (const w of warnings ?? []) {
    notifications.show({ color: 'yellow', title: 'Uyarı', message: w, autoClose: 10_000, icon: <IconAlertTriangle size={16} /> });
  }
}

function useInvalidateExam(exam: Exam) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['examination', exam.id] });
    qc.invalidateQueries({ queryKey: ['examinations'] });
    qc.invalidateQueries({ queryKey: ['pet-history', exam.petId] });
  };
}

/** Bir adımın alanlarını salt okunur gösterir. */
function StepValues({ exam, step }: { exam: Exam; step: FlowStep }) {
  const shown = step.fields.filter((f) => filled(exam[f]));
  if (!shown.length) return <Text size="sm" c="dimmed">Bu adımda girilmiş bilgi yok.</Text>;
  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }}>
      {shown.map((f) => (
        <InfoRow key={f} label={FIELD_LABELS[f]}>
          <span style={{ whiteSpace: 'pre-wrap' }}>{exam[f]}</span>
        </InfoRow>
      ))}
    </SimpleGrid>
  );
}

/** Uygulanan işlemler: işlem kalemleri listesi + ekleme (POST /treatments). */
function ProceduresField({ exam, required, error }: { exam: Exam; required: boolean; error?: string }) {
  const { can } = useAuth();
  const invalidate = useInvalidateExam(exam);
  const [name, setName] = useState('');
  const procedures = exam.treatments.filter((t) => t.itemType === 'PROCEDURE');
  const add = useMutation({
    mutationFn: () => addProcedure(exam.id, name.trim()),
    onSuccess: () => {
      setName('');
      invalidate();
    },
    onError: notifyError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteTreatment(exam.id, id),
    onSuccess: invalidate,
    onError: notifyError,
  });
  return (
    <Stack gap={4}>
      <Text size="sm" fw={500}>
        {FIELD_LABELS.procedures}
        {required && <span style={{ color: 'var(--mantine-color-red-6)' }}> *</span>}
      </Text>
      {procedures.map((p) => (
        <Group key={p.id} gap={6} wrap="nowrap">
          <Text size="sm">• {p.name}</Text>
          {can('clinical.delete') && (
            <Tooltip label="Kaldır">
              <ActionIcon size="sm" variant="subtle" color="red" aria-label="İşlemi kaldır" loading={remove.isPending && remove.variables === p.id} onClick={() => remove.mutate(p.id)}>
                <IconTrash size={14} />
              </ActionIcon>
            </Tooltip>
          )}
        </Group>
      ))}
      <Group gap="xs" align="flex-start">
        <TextInput
          style={{ flex: 1 }}
          placeholder="ör. Yara pansumanı"
          value={name}
          maxLength={200}
          onChange={(e) => setName(e.currentTarget.value)}
          error={procedures.length ? undefined : error}
        />
        <Button variant="light" leftSection={<IconPlus size={14} />} disabled={!name.trim()} loading={add.isPending} onClick={() => add.mutate()}>
          İşlem ekle
        </Button>
      </Group>
    </Stack>
  );
}

type StepValuesForm = Record<string, string | number>;

/** Aktif adımın formu: adım ucu (+ yan alanlar PATCH); son adımda kapatma da buradan. */
function StepForm({ exam, step, isLast, onDone }: { exam: Exam; step: FlowStep; isLast: boolean; onDone: () => void }) {
  const invalidate = useInvalidateExam(exam);
  const inputs = step.fields.filter((f) => f !== PROCEDURES);
  const [procError, setProcError] = useState<string>();
  const proceduresOk = !step.required.includes(PROCEDURES) || exam.treatments.some((t) => t.itemType === 'PROCEDURE');
  const form = useForm<StepValuesForm>({
    initialValues: Object.fromEntries(
      inputs.map((f) => [f, isNumeric(f) ? (filled(exam[f]) ? Number(exam[f]) : '') : (exam[f] ?? '')]),
    ),
    validate: Object.fromEntries(
      step.required
        .filter((f) => f !== PROCEDURES)
        .map((f) => [f, (v: string | number) => (String(v ?? '').trim() === '' ? `${FIELD_LABELS[f]} zorunlu` : null)]),
    ),
  });

  const save = useMutation({
    mutationFn: async ({ v, close }: { v: StepValuesForm; close: boolean }) => {
      showWarnings(await completeStep(exam, step.step, v));
      if (!close) return { closed: false };
      showWarnings(await closeExam(exam.id, String(v.vetNotes ?? '').trim() || null));
      return { closed: true };
    },
    onSuccess: ({ closed }) => {
      invalidate();
      notifySuccess(closed ? 'Muayene kapatıldı' : isLast ? 'Tedavi planı kaydedildi' : `${step.label} adımı tamamlandı`);
      onDone();
    },
    onError: (err) => {
      invalidate(); // adım kaydedilip kapatma başarısız olduysa güncel durumu göster
      notifyError(err);
    },
  });

  /** Form doğrulaması + işlem kalemi zorunluluğu (kalemler formun dışında, muayene kaydında tutulur). */
  const valid = () => {
    const formOk = !form.validate().hasErrors;
    setProcError(proceduresOk ? undefined : 'En az bir uygulanan işlem ekleyin');
    return formOk && proceduresOk;
  };

  const confirmClose = (v: StepValuesForm) =>
    modals.openConfirmModal({
      title: 'Muayeneyi kapat',
      children: (
        <Text size="sm">
          Muayene kapatıldıktan sonra kayıt düzenlenemez, reçete ve dosya eklenemez. Bağlı randevu "tamamlandı" olur.
        </Text>
      ),
      labels: { confirm: 'Kaydet ve kapat', cancel: 'Vazgeç' },
      confirmProps: { color: 'teal' },
      onConfirm: () => save.mutate({ v, close: true }),
    });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid()) save.mutate({ v: form.values, close: false });
      }}
    >
      <Stack>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          {inputs.map((f) => {
            const required = step.required.includes(f);
            if (isNumeric(f)) {
              return (
                <NumberInput
                  key={f}
                  label={FIELD_LABELS[f]}
                  withAsterisk={required}
                  decimalSeparator=","
                  decimalScale={2}
                  min={f === 'temperatureC' ? 25 : 0.01}
                  max={f === 'temperatureC' ? 46 : 2000}
                  {...form.getInputProps(f)}
                />
              );
            }
            return null;
          })}
        </SimpleGrid>
        {inputs
          .filter((f) => !isNumeric(f))
          .map((f) => (
            <Textarea
              key={f}
              label={FIELD_LABELS[f]}
              withAsterisk={step.required.includes(f)}
              autosize
              minRows={f === 'vetNotes' ? 2 : 3}
              {...form.getInputProps(f)}
            />
          ))}
        {step.fields.includes(PROCEDURES) && (
          <ProceduresField exam={exam} required={step.required.includes(PROCEDURES)} error={proceduresOk ? undefined : procError} />
        )}
        <Group justify="flex-end">
          {isLast ? (
            <>
              <Button type="submit" variant="default" loading={save.isPending && !save.variables?.close}>
                Planı kaydet
              </Button>
              <Button
                leftSection={<IconCheck size={16} />}
                loading={save.isPending && save.variables?.close}
                onClick={() => {
                  if (valid()) confirmClose(form.values);
                }}
              >
                Kaydet ve muayeneyi kapat
              </Button>
            </>
          ) : (
            <Button type="submit" loading={save.isPending}>
              {step.label} adımını tamamla
            </Button>
          )}
        </Group>
      </Stack>
    </form>
  );
}

/**
 * Template Method akışının arayüzü: adımlar API'nin döndürdüğü akış tanımından çizilir
 * (muayene türüne göre adım sayısı, alanlar ve zorunlu alanlar değişir). Kabul adımı muayene açılırken tamamlanır;
 * durum son tamamlanan adımdır, doldurulacak adım ondan sonrakidir.
 */
export function ExamStepper({ exam, editable }: { exam: Exam; editable: boolean }) {
  const steps = exam.flow.steps;
  const closed = exam.status === 'closed';
  const doneIdx = steps.findIndex((s) => s.step === exam.status);
  const currentIdx = closed ? steps.length : Math.min(doneIdx + 1, steps.length - 1);
  const [viewIdx, setViewIdx] = useState<number | null>(null);
  const shownIdx = viewIdx ?? Math.min(currentIdx, steps.length - 1);
  const shown = steps[shownIdx];
  const isCurrent = !closed && shownIdx === currentIdx;

  return (
    <Stack>
      <Stepper
        active={currentIdx}
        onStepClick={(i) => setViewIdx(i === currentIdx ? null : i)}
        allowNextStepsSelect={false}
        size="sm"
        wrap
      >
        {steps.map((s, i) => (
          <Stepper.Step
            key={s.step}
            label={s.label}
            description={s.required.length ? `Zorunlu: ${s.required.map((f) => FIELD_LABELS[f]).join(', ')}` : 'Zorunlu alan yok'}
            color={i === shownIdx && i < currentIdx ? 'blue' : undefined}
          />
        ))}
      </Stepper>

      {closed && (
        <Alert color="green" icon={<IconLock size={18} />} title="Muayene kapatıldı">
          Kayıt salt okunurdur. Adımlara tıklayarak girilen bilgileri görebilirsiniz.
        </Alert>
      )}

      <Paper withBorder p="md" bg={isCurrent && editable ? undefined : 'gray.0'}>
        <Stack gap="sm">
          <Group justify="space-between">
            <Text fw={600}>
              {shownIdx + 1}. {shown.label}
            </Text>
            {!isCurrent && !closed && (
              <Button size="xs" variant="subtle" onClick={() => setViewIdx(null)}>
                Sıradaki adıma dön
              </Button>
            )}
          </Group>
          {isCurrent && editable ? (
            <StepForm
              key={`${exam.id}-${shown.step}-${exam.status}`}
              exam={exam}
              step={shown}
              isLast={shownIdx === steps.length - 1}
              onDone={() => setViewIdx(null)}
            />
          ) : (
            <>
              {!closed && shownIdx < currentIdx && (
                <Text size="xs" c="dimmed">
                  Tamamlanan adım (salt okunur). Akış adımları sırayla ilerler, geri dönülmez.
                </Text>
              )}
              <StepValues exam={exam} step={shown} />
            </>
          )}
        </Stack>
      </Paper>
    </Stack>
  );
}
