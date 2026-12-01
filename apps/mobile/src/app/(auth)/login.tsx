import { Link } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, colors, ErrorText, Field, Muted } from '@/components/ui';
import { useAuth } from '@/lib/auth';

export default function LoginScreen() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await login(email.trim(), password);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.primaryLight }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 16 }}>
          <View style={{ alignItems: 'center', gap: 4, marginBottom: 12 }}>
            <Text style={{ fontSize: 44 }}>🐾</Text>
            <Text style={{ fontSize: 28, fontWeight: '700', color: colors.primaryDark }}>VetClinic</Text>
            <Muted>Dostunuzun sağlığı cebinizde</Muted>
          </View>
          <Field
            label="E-posta"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />
          <Field label="Parola" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
          <ErrorText>{error}</ErrorText>
          <Button title="Giriş yap" onPress={submit} loading={busy} />
          <Link href="/register" style={{ textAlign: 'center', color: colors.primaryDark, padding: 8 }}>
            Hesabınız yok mu? Kayıt olun
          </Link>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
