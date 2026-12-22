import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, RefreshControl } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api, rawRequest } from '../api/client';
import { enqueueOfflineAction, flushOfflineQueue, getOfflineQueue } from '../lib/offlineQueue';

export default function SellerTasksScreen({ navigation }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const [summary, setSummary] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [queuedCount, setQueuedCount] = useState(0);

  async function load() {
    if (!token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      await flushOfflineQueue(rawRequest, token);
      const q = await getOfflineQueue();
      setQueuedCount(q.length);
      const res = await api.getSellerTasks(token, 'OPEN');
      setSummary(res.summary);
      setTasks(res.tasks || []);
    } catch (e) {
      if (e?.isOffline) {
        const q = await getOfflineQueue();
        setQueuedCount(q.length);
      } else {
        setErrorMsg(e?.message || 'Unable to load seller tasks.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    load();
  }, [token]);

  async function markDone(task) {
    try {
      await api.updateSellerTask(token, task.id, { status: 'DONE' });
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
    } catch (err) {
      if (err?.isOffline) {
        const res = await enqueueOfflineAction({
          path: `/api/seller-tasks/${task.id}`,
          method: 'PATCH',
          body: { status: 'DONE' },
          dedupKey: `seller_task_done_${task.id}`,
          label: `Complete task ${task.title}`,
        });
        setQueuedCount(res.queueLength);
        setTasks((prev) => prev.filter((t) => t.id !== task.id));
        Alert.alert('Queued Offline', 'Task completion queued and will sync automatically when online.');
      } else {
        Alert.alert('Error', err?.message || 'Could not update task');
      }
    }
  }

  const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    card: { backgroundColor: theme.surface, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: theme.border },
    title: { fontSize: 15, fontWeight: '700', color: theme.text },
    sub: { fontSize: 12, color: theme.textMuted, marginTop: 4 },
    badge: { fontSize: 11, fontWeight: '700', color: '#DC2626', marginBottom: 4 },
    btn: { marginTop: 10, backgroundColor: '#1A3FA0', paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
    btnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
    banner: { backgroundColor: '#FEF3C7', padding: 10, borderRadius: 8, marginBottom: 12 },
  });

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ padding: 16 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            load();
          }}
        />
      }
    >
      {errorMsg ? (
        <View style={[styles.banner, { backgroundColor: '#FEF2F2', borderColor: '#FECACA', borderWidth: 1 }]}>
          <Text style={{ fontSize: 12, color: '#991B1B', fontWeight: '600' }}>{errorMsg}</Text>
        </View>
      ) : null}
      {queuedCount > 0 && (
        <View style={styles.banner}>
          <Text style={{ fontSize: 12, color: '#92400E', fontWeight: '600' }}>
            {queuedCount} offline action(s) queued — pull down or tap Refresh to sync safely.
          </Text>
          <TouchableOpacity onPress={load} style={{ marginTop: 6 }}>
            <Text style={{ fontSize: 12, color: '#1A3FA0', fontWeight: '700' }}>↻ Refresh Now</Text>
          </TouchableOpacity>
        </View>
      )}

      {summary && (
        <View style={styles.card}>
          <Text style={styles.title}>Today&apos;s Operations Summary</Text>
          <Text style={styles.sub}>
            Open: {summary.totalOpen} · Urgent: {summary.urgentCount} · High: {summary.highCount} · Completed: {summary.completedCount}
          </Text>
          <TouchableOpacity style={[styles.btn, { backgroundColor: '#0F766E' }]} onPress={() => navigation.navigate('SellerOperations')}>
            <Text style={styles.btnText}>Open Inventory / CRM / Finance Hub</Text>
          </TouchableOpacity>
        </View>
      )}

      {loading ? (
        <ActivityIndicator style={{ marginTop: 24 }} />
      ) : tasks.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.title}>All caught up for today!</Text>
          <Text style={styles.sub}>No pending orders, low stock alerts, or unanswered leads.</Text>
        </View>
      ) : (
        tasks.map((t) => (
          <View key={t.id} style={styles.card}>
            <Text style={styles.badge}>{t.priority} · {t.taskType}</Text>
            <Text style={styles.title}>{t.title}</Text>
            <Text style={styles.sub}>{t.description}</Text>
            <TouchableOpacity style={styles.btn} onPress={() => markDone(t)}>
              <Text style={styles.btnText}>Mark Done</Text>
            </TouchableOpacity>
          </View>
        ))
      )}
    </ScrollView>
  );
}
