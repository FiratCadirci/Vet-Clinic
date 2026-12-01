import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from 'react-native';
import { ClinicsSection, InvoicesSection, PreferencesSection, PushStatusSection } from '@/components/ProfileSections';
import { Button, Card, Muted, ScrollScreen, SectionTitle, Title } from '@/components/ui';
import { API_URL } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function ProfileScreen() {
  const { user, logout } = useAuth();
  const qc = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await qc.invalidateQueries();
    setRefreshing(false);
  };

  const confirmLogout = () =>
    Alert.alert('Çıkış yap', 'Hesabınızdan çıkmak istiyor musunuz?', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Çıkış yap', style: 'destructive', onPress: () => void logout() },
    ]);

  return (
    <ScrollScreen refreshing={refreshing} onRefresh={() => void refresh()}>
      <Card>
        <Title>{user?.fullName}</Title>
        <Muted>{user?.email}</Muted>
      </Card>

      <SectionTitle>Kliniklerim</SectionTitle>
      <ClinicsSection />

      <SectionTitle>Faturalarım</SectionTitle>
      <InvoicesSection />

      <SectionTitle>Bildirim tercihleri</SectionTitle>
      <PushStatusSection />
      <PreferencesSection />

      <Button title="Çıkış yap" variant="outline" onPress={confirmLogout} />
      <Muted>Sunucu: {API_URL}</Muted>
    </ScrollScreen>
  );
}
