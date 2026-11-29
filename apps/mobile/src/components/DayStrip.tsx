import { Pressable, ScrollView, Text } from 'react-native';
import { clinicDays } from '@/lib/format';
import { colors } from './ui';

/** Önümüzdeki günler için yatay gün şeridi (native tarih seçici yerine). */
export function DayStrip({
  value,
  onChange,
  days = 14,
}: {
  value?: string;
  onChange: (date: string) => void;
  days?: number;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
    >
      {clinicDays(days).map((d) => {
        const selected = d.date === value;
        return (
          <Pressable
            key={d.date}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChange(d.date)}
            style={{
              width: 62,
              paddingVertical: 10,
              borderRadius: 12,
              alignItems: 'center',
              borderWidth: 1,
              borderColor: selected ? colors.primary : colors.border,
              backgroundColor: selected ? colors.primary : '#fff',
            }}
          >
            <Text style={{ fontSize: 12, color: selected ? '#e6fcf5' : colors.muted }}>{d.weekday}</Text>
            <Text style={{ fontSize: 20, fontWeight: '700', color: selected ? '#fff' : colors.text }}>{d.day}</Text>
            <Text style={{ fontSize: 12, color: selected ? '#e6fcf5' : colors.muted }}>{d.month}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
