import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

// Dispute resolution / buyer protection (mobile parity catch-up) — mirrors
// InquiriesScreen.js's list pattern. Disputes are opened from
// OrdersScreen.js (via the "Report a problem" button on an order), not
// from here — this is just the list of ones already opened, same
// relationship InquiriesScreen has with ProductDetailScreen's "Get Best
// Price".
export default function DisputesScreen({ navigation }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);
  const [disputes, setDisputes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const load = useCallback(async () => {
    if (!token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    setErrorMsg('');
    try {
      const data = await api.myDisputes(token);
      setDisputes(Array.isArray(data) ? data : []);
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to load disputes.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  if (!token) return <Text style={[styles.empty, { marginTop: 40 }]}>Please sign in to view your disputes.</Text>;
  if (loading) return <Text style={[styles.empty, { marginTop: 40 }]}>Loading…</Text>;
  if (errorMsg) return <Text style={[styles.empty, { marginTop: 40, color: '#DC2626' }]}>{errorMsg}</Text>;

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={{ padding: 12 }}
      data={disputes}
      keyExtractor={(d) => d.id}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            load();
          }}
        />
      }
      renderItem={({ item }) => (
        <TouchableOpacity
          style={styles.card}
          onPress={() => navigation.navigate('DisputeDetail', { disputeId: item.id, orderId: item.orderId })}
        >
          <View style={styles.row}>
            <Text style={styles.orderId}>Order #{item.orderId.slice(-8)}</Text>
            <Text style={styles.status}>{item.status.replace('_', ' ')}</Text>
          </View>
          <Text style={styles.reason} numberOfLines={2}>
            {item.reason}
          </Text>
        </TouchableOpacity>
      )}
      ListEmptyComponent={
        <Text style={styles.empty}>
          No disputes. If there's a problem with an order, open one from your Orders screen.
        </Text>
      }
    />
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    card: { backgroundColor: theme.card, borderRadius: 12, padding: 14, marginBottom: 10 },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    orderId: { fontWeight: '700', color: theme.text },
    status: { color: theme.blue, fontWeight: '600', fontSize: 12 },
    reason: { color: theme.text, fontSize: 13, marginTop: 6 },
    empty: { textAlign: 'center', color: theme.textMuted, marginTop: 40, paddingHorizontal: 20 },
  });
}
