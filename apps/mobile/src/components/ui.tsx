import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

export const colors = {
  primary: '#0ca678',
  primaryDark: '#087f5b',
  primaryLight: '#e6fcf5',
  text: '#212529',
  muted: '#868e96',
  border: '#dee2e6',
  bg: '#f8f9fa',
  card: '#ffffff',
  danger: '#e03131',
  warning: '#f08c00',
  dangerLight: '#fff5f5',
  warningLight: '#fff9db',
};

export function Screen({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.screen, style]}>{children}</View>;
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={styles.title}>{children}</Text>;
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={styles.muted}>{children}</Text>;
}

export function Button({
  title,
  onPress,
  loading,
  variant = 'primary',
  disabled,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  variant?: 'primary' | 'outline' | 'danger';
  disabled?: boolean;
}) {
  const outline = variant === 'outline';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={loading || disabled}
      style={({ pressed }) => [
        styles.button,
        outline && styles.buttonOutline,
        variant === 'danger' && { backgroundColor: colors.danger },
        (pressed || disabled) && { opacity: 0.7 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={outline ? colors.primary : '#fff'} />
      ) : (
        <Text style={[styles.buttonText, outline && { color: colors.primary }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Field({ label, style, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.muted} style={[styles.input, style]} {...props} />
    </View>
  );
}

export function Badge({ label, color = colors.primary }: { label: string; color?: string }) {
  return (
    <View style={[styles.badge, { backgroundColor: `${color}22` }]}>
      <Text style={{ color, fontSize: 12, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <Text style={{ color: colors.danger }}>{children}</Text> : null;
}

export function Loading() {
  return (
    <View style={{ padding: 32 }}>
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <View style={{ padding: 32, alignItems: 'center' }}>
      <Text style={styles.muted}>{text}</Text>
    </View>
  );
}

/** Kaydırılabilir ekran; `onRefresh` verilirse aşağı çekerek yenileme. */
export function ScrollScreen({
  children,
  refreshing = false,
  onRefresh,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
      <Text style={styles.section}>{children}</Text>
      {right}
    </View>
  );
}

/** Seçilebilir hap (şube, hizmet, saat…). */
export function Chip({
  label,
  sublabel,
  selected,
  onPress,
  disabled,
}: {
  label: string;
  sublabel?: string;
  selected?: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.chip, selected && styles.chipSelected, (pressed || disabled) && { opacity: 0.6 }]}
    >
      <Text style={[styles.chipText, selected && { color: '#fff' }]}>{label}</Text>
      {sublabel ? <Text style={[styles.chipSub, selected && { color: '#e6fcf5' }]}>{sublabel}</Text> : null}
    </Pressable>
  );
}

/** Etiket — değer satırı. */
export function InfoRow({ label, value, color }: { label: string; value: ReactNode; color?: string }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <Text style={[styles.muted, { width: 110 }]}>{label}</Text>
      <Text style={{ flex: 1, color: color ?? colors.text, fontSize: 14 }}>{value}</Text>
    </View>
  );
}

/** Renkli bilgi kutusu (uyarı, alerji, bekleyen onay…). */
export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warning' | 'danger' }) {
  const palette = {
    info: [colors.primaryLight, colors.primaryDark],
    warning: [colors.warningLight, '#e67700'],
    danger: [colors.dangerLight, colors.danger],
  }[tone];
  return (
    <View
      style={{
        backgroundColor: palette[0],
        borderRadius: 10,
        padding: 12,
        borderLeftWidth: 4,
        borderLeftColor: palette[1],
      }}
    >
      <Text style={{ color: palette[1], fontSize: 14, lineHeight: 20 }}>{children}</Text>
    </View>
  );
}

/** Dokunulabilir kart. */
export function PressableCard({
  children,
  onPress,
  style,
}: {
  children: ReactNode;
  onPress: () => void;
  style?: ViewStyle;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, style, pressed && { opacity: 0.75 }]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { fontSize: 17, fontWeight: '700', color: colors.text },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
  },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 14 },
  chipSub: { color: colors.muted, fontSize: 11, marginTop: 1 },
  screen: { flex: 1, backgroundColor: colors.bg, padding: 16, gap: 12 },
  card: {
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 16,
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  title: { fontSize: 22, fontWeight: '700', color: colors.text },
  muted: { color: colors.muted, fontSize: 14 },
  label: { fontSize: 14, fontWeight: '500', color: colors.text },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    backgroundColor: '#fff',
    color: colors.text,
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  buttonOutline: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.primary },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 16 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
});

/** Sorgu hatası + tekrar dene. */
export function QueryError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <View style={{ padding: 24, gap: 12, alignItems: 'stretch' }}>
      <ErrorText>{error instanceof Error ? error.message : String(error)}</ErrorText>
      <Button title="Tekrar dene" variant="outline" onPress={onRetry} />
    </View>
  );
}
