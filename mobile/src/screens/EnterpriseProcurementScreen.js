import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';

export default function EnterpriseProcurementScreen() {
  const { token } = useAuth();
  const { theme } = useTheme();
  const [ctx, setCtx] = useState(null);
  const [requisitions, setRequisitions] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [tab, setTab] = useState('REQS');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  async function loadAll() {
    if (!token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const [c, r, po] = await Promise.all([
        api.getProcurementContext(token).catch(() => null),
        api.getProcurementRequisitions(token).catch(() => []),
        api.getProcurementPurchaseOrders(token).catch(() => []),
      ]);
      setCtx(c);
      setRequisitions(Array.isArray(r) ? r : []);
      setPurchaseOrders(Array.isArray(po) ? po : []);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [token]);

  async function decideReq(id, decision) {
    try {
      await api.decideProcurementRequisition(token, id, decision, `${decision} via Mobile Procurement`);
      Alert.alert('Updated', `Requisition ${decision}`);
      loadAll();
    } catch (err) {
      Alert.alert('Action Failed', err?.message || 'Could not update requisition');
    }
  }

  async function convertToPo(id) {
    try {
      await api.convertRequisitionToPo(token, id);
      Alert.alert('PO Created', 'Requisition converted into B2B Purchase Order.');
      setTab('POS');
      loadAll();
    } catch (err) {
      Alert.alert('Conversion Failed', err?.message || 'Could not convert requisition');
    }
  }

  async function confirmGrn(poId, poNum) {
    try {
      await api.reconcileProcurementPo(token, poId, `GRN-${poNum}`);
      Alert.alert('GRN Confirmed', `Goods Receipt reconciled for ${poNum}.`);
      loadAll();
    } catch (err) {
      Alert.alert('GRN Failed', err?.message || 'Could not confirm receipt');
    }
  }

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: theme.bg }]}>
        <ActivityIndicator size="large" color="#1A3FA0" />
      </View>
    );
  }

  const canApprove = ['PROCUREMENT_ADMIN', 'APPROVER'].includes(ctx?.currentUserRole || 'PROCUREMENT_ADMIN');

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.bg }]}
      contentContainerStyle={{ padding: 16 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadAll(); }} />}
    >
      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={{ fontWeight: '800', fontSize: 15, color: theme.text }}>
          {ctx?.company?.businessName || 'Enterprise Procurement'}
        </Text>
        <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 2 }}>
          Role: {ctx?.currentUserRole || 'BUYER'} · Departments: {ctx?.departments?.length || 0}
        </Text>
      </View>

      <View style={styles.tabRow}>
        <TouchableOpacity onPress={() => setTab('REQS')} style={[styles.tabBtn, tab === 'REQS' && styles.tabBtnActive]}>
          <Text style={{ color: tab === 'REQS' ? '#fff' : theme.text, fontWeight: '700', fontSize: 12 }}>
            Requisitions ({requisitions.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setTab('POS')} style={[styles.tabBtn, tab === 'POS' && styles.tabBtnActive]}>
          <Text style={{ color: tab === 'POS' ? '#fff' : theme.text, fontWeight: '700', fontSize: 12 }}>
            Purchase Orders ({purchaseOrders.length})
          </Text>
        </TouchableOpacity>
      </View>

      {tab === 'REQS'
        ? requisitions.map((r) => (
            <View key={r.id} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={{ fontWeight: '800', color: theme.text }}>{r.requisitionNumber} — {r.title}</Text>
              <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 2 }}>
                Status: {r.status} · ₹{Number(r.estimatedTotalInr || 0).toLocaleString('en-IN')}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                {canApprove && r.status === 'PENDING_APPROVAL' && (
                  <>
                    <TouchableOpacity onPress={() => decideReq(r.id, 'APPROVED')} style={styles.btn}>
                      <Text style={styles.btnText}>Approve</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => decideReq(r.id, 'REJECTED')} style={[styles.btn, { backgroundColor: '#DC2626' }]}>
                      <Text style={styles.btnText}>Reject</Text>
                    </TouchableOpacity>
                  </>
                )}
                {canApprove && r.status === 'APPROVED' && (
                  <TouchableOpacity onPress={() => convertToPo(r.id)} style={[styles.btn, { backgroundColor: '#059669' }]}>
                    <Text style={styles.btnText}>Convert to PO</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ))
        : purchaseOrders.map((po) => (
            <View key={po.id} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={{ fontWeight: '800', color: theme.text }}>{po.poNumber} · {po.seller?.companyName || 'Supplier'}</Text>
              <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 2 }}>
                Status: {po.status} · ₹{Number(po.totalAmountInr || 0).toLocaleString('en-IN')}
              </Text>
              {!po.invoiceReconciled && (po.status === 'ISSUED' || po.status === 'PARTIALLY_FULFILLED' || po.supplierStatus === 'ACCEPTED') && (
                <TouchableOpacity onPress={() => confirmGrn(po.id, po.poNumber)} style={[styles.btn, { backgroundColor: '#059669', marginTop: 10, alignSelf: 'flex-start' }]}>
                  <Text style={styles.btnText}>Confirm GRN & Reconcile</Text>
                </TouchableOpacity>
              )}
              {po.invoiceReconciled && (
                <Text style={{ color: '#059669', fontSize: 12, fontWeight: '700', marginTop: 6 }}>✓ GRN & Invoice Reconciled</Text>
              )}
            </View>
          ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 10 },
  tabRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  tabBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center', borderWidth: 1, borderColor: '#CBD5E1' },
  tabBtnActive: { backgroundColor: '#1A3FA0', borderColor: '#1A3FA0' },
  btn: { backgroundColor: '#1A3FA0', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  btnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
});
