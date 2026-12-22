import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert, ActivityIndicator, RefreshControl } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';

export default function ServiceBookingsScreen() {
  const { theme } = useTheme();
  const { user, token } = useAuth();
  const [mode, setMode] = useState(user?.role === 'SELLER' ? 'PROVIDER' : 'BUYER');
  const [items, setItems] = useState([]);
  const [techJobs, setTechJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  async function loadJobs(activeMode = mode) {
    if (!token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    setErrorMsg('');
    try {
      const [mainData, techData] = await Promise.all([
        activeMode === 'PROVIDER' ? api.getProviderServiceBookings(token) : api.getMyServiceBookings(token),
        api.getTechnicianWorkOrders(token).catch(() => []),
      ]);
      setItems(Array.isArray(mainData) ? mainData : []);
      setTechJobs(Array.isArray(techData) ? techData : []);
    } catch (err) {
      setItems([]);
      setErrorMsg(err?.message || 'Unable to load service bookings.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    setLoading(true);
    loadJobs(mode);
  }, [mode, token]);

  async function transitionWorkOrder(workOrderId, status) {
    try {
      await api.transitionWorkOrder(token, workOrderId, {
        status,
        ...(status === 'CUSTOMER_APPROVED' ? { customerSignoffName: user?.name || 'Customer Approved' } : {}),
        ...(status === 'COMPLETED' ? { completionReport: 'Completed via technician mobile console.' } : {}),
      });
      Alert.alert('Updated', `Work Order updated to ${status}`);
      loadJobs(mode);
    } catch (err) {
      Alert.alert('Error', err?.message || 'Could not update work order status.');
    }
  }

  if (!token) {
    return (
      <View style={[styles.container, { backgroundColor: theme.bg, justifyContent: 'center', alignItems: 'center', padding: 24 }]}>
        <Text style={{ color: theme.text, fontWeight: '700', fontSize: 15, textAlign: 'center' }}>
          Sign in to view your service bookings and technician work orders.
        </Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.bg }]}
      contentContainerStyle={{ padding: 16 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            loadJobs(mode);
          }}
        />
      }
    >
      <View style={styles.tabRow}>
        {['BUYER', 'PROVIDER'].map((m) => (
          <TouchableOpacity key={m} onPress={() => setMode(m)} style={[styles.tabBtn, mode === m && styles.tabBtnActive]}>
            <Text style={{ color: mode === m ? '#fff' : theme.text, fontWeight: '700', fontSize: 12 }}>
              {m === 'BUYER' ? 'My Service Bookings' : 'Provider Jobs'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {errorMsg ? (
        <View style={[styles.card, { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' }]}>
          <Text style={{ color: '#991B1B', fontSize: 12 }}>{errorMsg}</Text>
        </View>
      ) : null}

      {loading ? (
        <ActivityIndicator style={{ marginTop: 28 }} color="#1A3FA0" />
      ) : items.length === 0 ? (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={{ color: theme.textMuted, fontSize: 13, textAlign: 'center' }}>
            {mode === 'BUYER' ? 'No service bookings found yet.' : 'No incoming provider jobs assigned yet.'}
          </Text>
        </View>
      ) : items.map((b) => {
        const wo = b.workOrder;
        return (
          <View key={b.id} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={{ color: theme.text, fontWeight: '700', fontSize: 15 }}>{b.serviceListing?.title}</Text>
            <Text style={{ color: theme.textMuted, fontSize: 12, marginTop: 2 }}>
              #{b.bookingNumber} · WO Status: {wo?.status || b.status}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {mode === 'BUYER' && wo?.status === 'COMPLETED' && (
                <TouchableOpacity onPress={() => transitionWorkOrder(wo.id, 'CUSTOMER_APPROVED')} style={styles.actionBtn}>
                  <Text style={styles.actionText}>Approve Completion</Text>
                </TouchableOpacity>
              )}
              {mode === 'PROVIDER' && wo?.status === 'REQUESTED' && (
                <TouchableOpacity onPress={() => transitionWorkOrder(wo.id, 'SCHEDULED')} style={styles.actionBtn}>
                  <Text style={styles.actionText}>Schedule Job</Text>
                </TouchableOpacity>
              )}
              {mode === 'PROVIDER' && ['SCHEDULED', 'ASSIGNED'].includes(wo?.status) && (
                <TouchableOpacity onPress={() => transitionWorkOrder(wo.id, 'IN_PROGRESS')} style={styles.actionBtn}>
                  <Text style={styles.actionText}>Start Work</Text>
                </TouchableOpacity>
              )}
              {mode === 'PROVIDER' && wo?.status === 'IN_PROGRESS' && (
                <TouchableOpacity onPress={() => transitionWorkOrder(wo.id, 'COMPLETED')} style={styles.actionBtn}>
                  <Text style={styles.actionText}>Complete Job</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        );
      })}

      {techJobs.length > 0 && (
        <View style={{ marginTop: 14 }}>
          <Text style={{ color: theme.text, fontWeight: '800', fontSize: 15, marginBottom: 8 }}>
            Assigned Technician Work Orders ({techJobs.length})
          </Text>
          {techJobs.map((wo) => (
            <View key={wo.id} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={{ color: theme.text, fontWeight: '700' }}>{wo.workOrderNumber} · {wo.booking?.serviceListing?.title}</Text>
              <Text style={{ color: theme.textMuted, fontSize: 12 }}>Status: {wo.status}</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                {['SCHEDULED', 'ASSIGNED'].includes(wo.status) && (
                  <TouchableOpacity onPress={() => transitionWorkOrder(wo.id, 'IN_PROGRESS')} style={styles.actionBtn}>
                    <Text style={styles.actionText}>Start Field Work</Text>
                  </TouchableOpacity>
                )}
                {wo.status === 'IN_PROGRESS' && (
                  <TouchableOpacity onPress={() => transitionWorkOrder(wo.id, 'COMPLETED')} style={styles.actionBtn}>
                    <Text style={styles.actionText}>Mark Work Completed</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  tabRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  tabBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center', borderWidth: 1, borderColor: '#CBD5E1' },
  tabBtnActive: { backgroundColor: '#1A3FA0', borderColor: '#1A3FA0' },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 10 },
  actionBtn: { backgroundColor: '#059669', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  actionText: { color: '#fff', fontSize: 12, fontWeight: '700' },
});
