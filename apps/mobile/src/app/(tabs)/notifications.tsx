import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, Text, View } from 'react-native';
import { colors, Empty, Loading, Muted, PressableCard, QueryError, ScrollScreen } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { openNotificationTarget } from '@/lib/notification-target';
import { useMarkAllRead, useMarkRead, useNotifications } from '@/lib/queries';
import type { AppNotification } from '@/lib/types';

const typeEmoji: Record<string, string> = {
  'appointment.requested': '📨',
  'appointment.confirmed': '✅',
  'appointment.cancelled': '❌',
  'appointment.rescheduled': '🔁',
  'vaccination.recorded': '💉',
  'vaccine.due': '⏰',
  'sale.issued': '🧾',
};

export default function NotificationsScreen() {
  const { data, isLoading, error, refetch, isRefetching } = useNotifications();
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();

  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );

  const open = (n: AppNotification) => {
    if (!n.readAt) markRead.mutate(n.id);
    openNotificationTarget(n.data);
  };

  const unread = data?.unreadCount ?? 0;

  return (
    <ScrollScreen refreshing={isRefetching} onRefresh={() => void refetch()}>
      {unread > 0 ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Muted>{unread} okunmamış bildirim</Muted>
          <Pressable
            accessibilityRole="button"
            onPress={() => markAll.mutate()}
            disabled={markAll.isPending}
            hitSlop={8}
          >
            <Text style={{ color: colors.primaryDark, fontWeight: '600' }}>Tümünü okundu yap</Text>
          </Pressable>
        </View>
      ) : null}
      {isLoading ? (
        <Loading />
      ) : error ? (
        <QueryError error={error} onRetry={() => void refetch()} />
      ) : !data || data.items.length === 0 ? (
        <Empty text="Henüz bildiriminiz yok." />
      ) : (
        data.items.map((n) => {
          const isUnread = !n.readAt;
          return (
            <PressableCard
              key={n.id}
              onPress={() => open(n)}
              style={{
                flexDirection: 'row',
                gap: 12,
                ...(isUnread ? { borderColor: colors.primary, backgroundColor: '#f4fdf9' } : null),
              }}
            >
              <Text style={{ fontSize: 22 }}>{typeEmoji[n.type] ?? '🔔'}</Text>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ fontSize: 15, color: colors.text, fontWeight: isUnread ? '700' : '400' }}>
                  {n.title}
                </Text>
                <Text style={{ fontSize: 14, color: isUnread ? colors.text : colors.muted }}>{n.body}</Text>
                <Muted>{formatDateTime(n.createdAt)}</Muted>
              </View>
              {isUnread ? (
                <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary, marginTop: 6 }} />
              ) : null}
            </PressableCard>
          );
        })
      )}
    </ScrollScreen>
  );
}
