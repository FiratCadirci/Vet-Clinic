import { useState } from 'react';
import { ScrollView } from 'react-native';
import { Button, Card, ErrorText, Field, Muted } from '@/components/ui';
import { useAuth } from '@/lib/auth';

export default function RegisterScreen() {
  const { register } = useAuth();
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await register({ ...form, email: form.email.trim(), phone: form.phone.replace(/\s/g, '') });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Card>
        <Muted>
          Kliniğinize verdiğiniz e-posta ve telefon numarasıyla kayıt olursanız hayvanlarınızın kayıtları hesabınıza
          otomatik bağlanır.
        </Muted>
      </Card>
      <Field label="Ad soyad" value={form.fullName} onChangeText={set('fullName')} />
      <Field label="E-posta" value={form.email} onChangeText={set('email')} autoCapitalize="none" keyboardType="email-address" />
      <Field label="Telefon" value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" placeholder="05xx xxx xx xx" />
      <Field label="Parola (en az 8 karakter)" value={form.password} onChangeText={set('password')} secureTextEntry />
      <ErrorText>{error}</ErrorText>
      <Button title="Kayıt ol" onPress={submit} loading={busy} />
    </ScrollView>
  );
}
