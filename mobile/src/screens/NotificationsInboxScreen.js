import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';

export default function NotificationsInboxScreen() {
  const { token } = useAuth();
  const { theme } = useTheme();
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  async function loadAll() {
    if (!token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const data = await api.getMyNotifications(token);
      setItems(Array.isArray(data?.notifications) ? data.notifications : []);
      setUnreadCount(Number(data?.unreadCount || 0));
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [token]);

  async function markOne(id) {
    try {
      await api.markNotificationRead(token, id);
      loadAll();
    } catch {}
  }

  async function markAll() {
    try {
      await api.markAllNotificationsRead(token);
      loadAll();
    } catch {}
  }

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: theme.bg }]}>
        <ActivityIndicator size="large" color="#1A3FA0" />
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.bg }]}
      contentContainerStyle={{ padding: 16 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadAll(); }} />}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Text style={{ fontWeight: '800', fontSize: 16, color: theme.text }}>
          Notifications ({unreadCount} unread)
        </Text>
        {unreadCount > 0 && (
          <TouchableOpacity onPress={markAll} style={styles.markAllBtn}>
            <Text style={{ color: '#1A3FA0', fontWeight: '700', fontSize: 12 }}>Mark All Read</Text>
          </TouchableOpacity>
        )}
      </View>

      {items.length === 0 ? (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={{ color: theme.textMuted, textAlign: 'center', fontSize: 13 }}>No notifications yet.</Text>
        </View>
      ) : (
        items.map((n) => (
          <TouchableOpacity
            key={n.id}
            onPress={() => !n.read && markOne(n.id)}
            style={[
              styles.card,
              {
                backgroundColor: n.read ? theme.surface : theme.mode === 'dark' ? '#172554' : '#EFF6FF',
                borderColor: n.read ? theme.border : '#3B82F6',
              },
            ]}
          >
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#F97316' }}>{n.type}</Text>
            <Text style={{ fontSize: 13, color: theme.text, marginTop: 3, fontWeight: n.read ? '500' : '700' }}>
              {n.message}
            </Text>
            <Text style={{ fontSize: 11, color: theme.textMuted, marginTop: 4 }}>
              {new Date(n.createdAt).toLocaleString('en-IN')} {n.read ? '· Read' : '· Tap to mark read'}
            </Text>
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  markAllBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#EFF6FF' },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 10 },
});
