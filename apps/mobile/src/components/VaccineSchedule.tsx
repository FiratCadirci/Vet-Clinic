import { Text, View } from 'react-native';
import { formatDate } from '@/lib/format';
import type { PetSchedule } from '@/lib/types';
import { DueBadge } from './PetCard';
import { Card, colors, Muted, Notice } from './ui';

type Item = PetSchedule['items'][number];

function DoseRow({ dose }: { dose: Item['doses'][number] }) {
  const done = dose.status === 'done';
  const overdue = dose.status === 'overdue';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text style={{ width: 22, fontSize: 15, color: done ? colors.primary : overdue ? colors.danger : colors.muted }}>
        {done ? '✓' : overdue ? '!' : '○'}
      </Text>
      <Text style={{ flex: 1, fontSize: 14, color: overdue ? colors.danger : colors.text }}>
        {dose.doseNumber}. doz
        {done
          ? ` — yapıldı ${formatDate(dose.administeredAt)}`
          : dose.plannedAt
            ? ` — ${overdue ? 'gecikti, planlanan' : 'planlanan'} ${formatDate(dose.plannedAt)}`
            : dose.doseNumber > 1
              ? ' — önceki doz yapılınca planlanacak'
              : ' — tarih klinikçe belirlenecek'}
      </Text>
    </View>
  );
}

function ScheduleItem({ item }: { item: Item }) {
  return (
    <Card style={item.next?.overdue ? { borderColor: colors.danger, borderWidth: 1 } : undefined}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, flex: 1 }}>{item.vaccineName}</Text>
        <Muted>{item.doseCount} doz</Muted>
      </View>
      {item.doses.map((d) => (
        <DoseRow key={d.doseNumber} dose={d} />
      ))}
      {item.next ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
          <Text style={{ fontWeight: '600', color: item.next.overdue ? colors.danger : colors.primaryDark }}>
            Sıradaki: {item.next.booster ? 'rapel' : `${item.next.doseNumber}. doz`} —{' '}
            {item.next.dueAt ? formatDate(item.next.dueAt) : 'tarih belirlenecek'}
          </Text>
          <DueBadge iso={item.next.dueAt} />
        </View>
      ) : null}
    </Card>
  );
}

export function VaccineSchedule({ schedule }: { schedule: PetSchedule }) {
  return (
    <View style={{ gap: 10 }}>
      {schedule.templatePendingApproval ? (
        <Notice tone="warning">
          Kliniğinizin aşı şablonu hekim onayı bekliyor. Onaylandığında aşı takvimi burada görünecek.
        </Notice>
      ) : null}
      {schedule.nextDue ? (
        <Notice tone={schedule.nextDue.overdue ? 'danger' : 'info'}>
          {schedule.nextDue.overdue ? '⚠️ Gecikmiş aşı: ' : '💉 En yakın aşı: '}
          {schedule.nextDue.vaccineName} ({schedule.nextDue.doseNumber}. doz) — {formatDate(schedule.nextDue.dueAt)}
        </Notice>
      ) : null}
      {schedule.items.map((item) => (
        <ScheduleItem key={item.templateItemId} item={item} />
      ))}
      {!schedule.template && !schedule.templatePendingApproval ? (
        <Muted>Kliniğiniz bu tür için henüz bir aşı takvimi tanımlamamış.</Muted>
      ) : null}
      {schedule.template && !schedule.birthDate ? (
        <Muted>Doğum tarihi bilinmediği için ilk doz tarihleri hesaplanamadı.</Muted>
      ) : null}
    </View>
  );
}
