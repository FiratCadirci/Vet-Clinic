import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { colors } from '@/components/ui';
import { useNotifications } from '@/lib/queries';

function TabIcon({ emoji }: { emoji: string }) {
  return <Text style={{ fontSize: 20 }}>{emoji}</Text>;
}
const icon = (emoji: string) =>
  function Icon() {
    return <TabIcon emoji={emoji} />;
  };

export default function TabsLayout() {
  const unread = useNotifications().data?.unreadCount ?? 0;
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: colors.primaryDark, headerTintColor: colors.primaryDark }}>
      <Tabs.Screen name="index" options={{ title: 'Hayvanlarım', tabBarIcon: icon('🐾') }} />
      <Tabs.Screen name="appointments" options={{ title: 'Randevular', tabBarIcon: icon('📅') }} />
      <Tabs.Screen
        name="notifications"
        options={{
          title: 'Bildirimler',
          tabBarIcon: icon('🔔'),
          tabBarBadge: unread > 0 ? (unread > 99 ? '99+' : unread) : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.danger },
        }}
      />
      <Tabs.Screen name="profile" options={{ title: 'Profil', tabBarIcon: icon('👤') }} />
    </Tabs>
  );
}
