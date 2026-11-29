import { Linking, Text, View } from 'react-native';
import { appointmentStatus, formatDateTime } from '@/lib/format';
import type { Appointment } from '@/lib/types';
import { Badge, Button, Card, colors, Muted } from './ui';

export function AppointmentCard({
  appt,
  onCancel,
  cancelling,
}: {
  appt: Appointment;
  onCancel?: () => void;
  cancelling?: boolean;
}) {
  const status = appointmentStatus[appt.status];
  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, flex: 1 }}>
          {formatDateTime(appt.startsAt)}
        </Text>
        <Badge label={status.label} color={status.color} />
      </View>
      <Text style={{ color: colors.text }}>
        🐾 {appt.petName} · {appt.serviceName}
      </Text>
      <Muted>
        {appt.clinicName} — {appt.branchName}
      </Muted>
      <Muted>👩‍⚕️ {appt.vetName}</Muted>
      {appt.note ? <Muted>Not: {appt.note}</Muted> : null}
      {appt.status === 'cancelled' && appt.cancelReason ? <Muted>İptal nedeni: {appt.cancelReason}</Muted> : null}
      {onCancel ? (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
          {appt.branchPhone ? (
            <View style={{ flex: 1 }}>
              <Button
                title="📞 Ara"
                variant="outline"
                onPress={() => void Linking.openURL(`tel:${appt.branchPhone}`)}
              />
            </View>
          ) : null}
          <View style={{ flex: 1 }}>
            <Button title="İptal et" variant="danger" onPress={onCancel} loading={cancelling} />
          </View>
        </View>
      ) : null}
    </Card>
  );
}
