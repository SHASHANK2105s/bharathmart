import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, RefreshControl } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api, rawRequest } from '../api/client';
import { enqueueOfflineAction, flushOfflineQueue } from '../lib/offlineQueue';

const ALLOWED_ADMIN_ROLES = [
  'ADMIN',
  'SUPER_ADMIN',
  'FINANCE_ADMIN',
  'FINANCE_OFFICER',
  'DEVOPS_ENGINEER',
  'SECURITY_OFFICER',
  'COMPLIANCE_OFFICER',
  'SUPPORT_AGENT',
  'CATALOGUE_MANAGER',
  'LOGISTICS_MANAGER',
  'WAREHOUSE_MANAGER',
  'PROCUREMENT_MANAGER',
  'INTEGRATION_MANAGER',
  'CUSTOMER_SUCCESS_MANAGER',
  'MARKETING_MANAGER',
];

export default function AdminOpsScreen() {
  const { user, token } = useAuth();
  const { theme } = useTheme();
  const [snapshot, setSnapshot] = useState(null);
  const [approvals, setApprovals] = useState([]);
  const [serviceOverview, setServiceOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const isAuthorizedAdmin = ALLOWED_ADMIN_ROLES.includes(user?.role);

  async function load() {
    if (!isAuthorizedAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      await flushOfflineQueue(rawRequest, token);
      const [cc, appRes, svcRes] = await Promise.all([
        api.getCommandCenter(token),
        api.getTeamApprovals(token, 'PENDING').catch(() => []),
        api.getAdminServiceOverview(token).catch(() => null),
      ]);
      setSnapshot(cc);
      setApprovals(appRes || []);
      setServiceOverview(svcRes);
    } catch (e) {
      Alert.alert('Load Notice', e?.message || 'Unable to load admin operations');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function handleVerifyProvider(providerId, status) {
    try {
      await api.verifyServiceProvider(token, providerId, status);
      Alert.alert('Provider Updated', `Provider verification set to ${status}.`);
      load();
    } catch (err) {
      Alert.alert('Error', err?.message || 'Could not update service provider.');
    }
  }

  useEffect(() => {
    load();
  }, [token]);

  async function acknowledge(alert) {
    try {
      await api.ackOpsAlert(token, alert.id);
      load();
    } catch (err) {
      if (err?.isOffline) {
        await enqueueOfflineAction({
          path: `/api/admin/v3/command-center/alerts/${alert.id}/acknowledge`,
          method: 'PATCH',
          body: {},
          dedupKey: `ack_alert_${alert.id}`,
          label: `Acknowledge ${alert.title}`,
        });
        Alert.alert('Queued Offline', 'Alert acknowledgement queued for sync.');
      }
    }
  }

  async function decideApproval(item, decision) {
    try {
      await api.decideApproval(token, item.id, decision, `${decision} via Mobile Ops`);
      load();
    } catch (err) {
      Alert.alert('Approval Guard', err?.message || 'Could not process approval');
    }
  }

  const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    card: { backgroundColor: theme.surface, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: theme.border },
    heading: { fontSize: 16, fontWeight: '800', color: theme.text, marginBottom: 8 },
    title: { fontSize: 14, fontWeight: '700', color: theme.text },
    sub: { fontSize: 12, color: theme.textMuted, marginTop: 4 },
    row: { flexDirection: 'row', gap: 8, marginTop: 10 },
    btn: { flex: 1, backgroundColor: '#1A3FA0', paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
    btnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  });

  if (!isAuthorizedAdmin) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center', padding: 24 }]}>
        <Text style={styles.heading}>Access Restricted</Text>
        <Text style={[styles.sub, { textAlign: 'center' }]}>
          Admin mobile operations are restricted to authorized ADMIN or Operations staff accounts.
        </Text>
      </View>
    );
  }

  if (loading && !snapshot) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  const m = snapshot?.metrics;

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
      {m && (
        <View style={styles.card}>
          <Text style={styles.heading}>Platform Health Snapshot</Text>
          <Text style={styles.sub}>
            DB: {m.databaseHealth?.status} ({m.databaseHealth?.latencyMs}ms) · Integration Outages: {m.integrationOutages}
          </Text>
          <Text style={styles.sub}>
            Failed Orders: {m.failedOrders} · Open Disputes: {m.openDisputes} · Failed Jobs: {m.failedBackgroundJobs} · Security Alerts: {m.criticalSecurityAlerts}
          </Text>
        </View>
      )}

      <Text style={styles.heading}>Pending Approval Requests ({approvals.length})</Text>
      {approvals.map((a) => (
        <View key={a.id} style={styles.card}>
          <Text style={styles.title}>{a.title}</Text>
          <Text style={styles.sub}>{a.actionType} · {a.description}</Text>
          <View style={styles.row}>
            <TouchableOpacity style={[styles.btn, { backgroundColor: '#059669' }]} onPress={() => decideApproval(a, 'APPROVED')}>
              <Text style={styles.btnText}>Approve</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.btn, { backgroundColor: '#DC2626' }]} onPress={() => decideApproval(a, 'REJECTED')}>
              <Text style={styles.btnText}>Reject</Text>
            </TouchableOpacity>
          </View>
        </View>
      ))}

      <Text style={styles.heading}>Service Providers Verification ({serviceOverview?.providers?.length || 0})</Text>
      {(serviceOverview?.providers || []).slice(0, 10).map((sp) => (
        <View key={sp.id} style={styles.card}>
          <Text style={styles.title}>{sp.businessName || sp.user?.name || 'Service Provider'}</Text>
          <Text style={styles.sub}>Status: {sp.verificationStatus} · City: {sp.baseCity || 'N/A'}</Text>
          {sp.verificationStatus !== 'APPROVED' && (
            <View style={styles.row}>
              <TouchableOpacity style={[styles.btn, { backgroundColor: '#059669' }]} onPress={() => handleVerifyProvider(sp.id, 'APPROVED')}>
                <Text style={styles.btnText}>Approve Provider</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, { backgroundColor: '#DC2626' }]} onPress={() => handleVerifyProvider(sp.id, 'REJECTED')}>
                <Text style={styles.btnText}>Reject</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      ))}

      <Text style={styles.heading}>Active Exception Alerts ({snapshot?.exceptionQueue?.length || 0})</Text>
      {(snapshot?.exceptionQueue || []).slice(0, 15).map((al) => (
        <View key={al.id} style={styles.card}>
          <Text style={{ fontSize: 11, fontWeight: '700', color: '#DC2626' }}>{al.severity} · {al.category} · {al.status}</Text>
          <Text style={styles.title}>{al.title}</Text>
          <Text style={styles.sub}>{al.description}</Text>
          {al.status === 'OPEN' && (
            <TouchableOpacity style={[styles.btn, { marginTop: 10 }]} onPress={() => acknowledge(al)}>
              <Text style={styles.btnText}>Acknowledge Alert</Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
    </ScrollView>
  );
}
