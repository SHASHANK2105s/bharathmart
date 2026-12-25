import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';

export default function ReturnsWarrantyScreen({ route }) {
  const prefillOrderItemId = route?.params?.orderItemId || '';
  const prefillMaxQty = route?.params?.maxQty || 1;
  const prefillProductName = route?.params?.productName || '';
  const { token } = useAuth();
  const { theme } = useTheme();

  const [tab, setTab] = useState('RETURNS'); // RETURNS | WARRANTY
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [returnsList, setReturnsList] = useState([]);
  const [warrantyRegs, setWarrantyRegs] = useState([]);
  const [warrantyClaims, setWarrantyClaims] = useState([]);

  // Return form state
  const [orderItemId, setOrderItemId] = useState(prefillOrderItemId);
  const [qty, setQty] = useState(String(prefillMaxQty || 1));
  const [claimType, setClaimType] = useState('RETURN');
  const [reason, setReason] = useState('');

  // Warranty claim state
  const [serialNumber, setSerialNumber] = useState('');
  const [issueDesc, setIssueDesc] = useState('');
  const [regId, setRegId] = useState('');

  async function loadAll() {
    if (!token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const [retRes, warRes] = await Promise.all([
        api.getMyReturns(token).catch(() => []),
        api.getMyWarranty(token).catch(() => ({ registrations: [], claims: [] })),
      ]);
      setReturnsList(Array.isArray(retRes) ? retRes : retRes?.returns || []);
      const regs = Array.isArray(warRes?.registrations) ? warRes.registrations : [];
      setWarrantyRegs(regs);
      if (regs[0]?.id && !regId) setRegId(regs[0].id);
      setWarrantyClaims(Array.isArray(warRes?.claims) ? warRes.claims : []);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [token]);

  async function handleSubmitRma() {
    if (!orderItemId.trim() || reason.trim().length < 5) {
      return Alert.alert('Required Details', 'Enter an Order Item ID and a valid reason (min 5 chars).');
    }
    try {
      const created = await api.requestReturnWithDetails(token, {
        orderItemId: orderItemId.trim(),
        quantity: Math.max(1, Number(qty) || 1),
        claimType,
        resolutionType: claimType === 'REPLACEMENT' || claimType === 'EXCHANGE' ? claimType : 'REFUND',
        reason: reason.trim(),
      });
      Alert.alert('RMA Submitted', `RMA #${created?.rmaNumber || created?.id} created.`);
      setReason('');
      loadAll();
    } catch (err) {
      Alert.alert('RMA Error', err?.message || 'Could not submit return request.');
    }
  }

  async function handleSubmitWarrantyClaim() {
    if (issueDesc.trim().length < 5 || (!regId && !serialNumber.trim())) {
      return Alert.alert('Required Details', 'Select a registered product or enter serial number and issue summary.');
    }
    try {
      await api.submitWarrantyClaim(token, {
        registrationId: regId || undefined,
        serialNumber: serialNumber.trim() || undefined,
        claimType: 'WARRANTY_REPAIR',
        issueDescription: issueDesc.trim(),
      });
      Alert.alert('Claim Filed', 'Warranty service claim submitted to seller & support.');
      setIssueDesc('');
      loadAll();
    } catch (err) {
      Alert.alert('Warranty Claim Error', err?.message || 'Could not submit warranty claim.');
    }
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
      <View style={styles.tabRow}>
        {[
          { id: 'RETURNS', label: `Returns & RMA (${returnsList.length})` },
          { id: 'WARRANTY', label: `Warranty Claims (${warrantyClaims.length})` },
        ].map((t) => (
          <TouchableOpacity key={t.id} onPress={() => setTab(t.id)} style={[styles.tabBtn, tab === t.id && styles.tabBtnActive]}>
            <Text style={{ color: tab === t.id ? '#fff' : theme.text, fontWeight: '700', fontSize: 12 }}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {tab === 'RETURNS' ? (
        <>
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.heading, { color: theme.text }]}>
              Submit RMA Return / Replacement {prefillProductName ? `(${prefillProductName})` : ''}
            </Text>
            <TextInput
              value={orderItemId}
              onChangeText={setOrderItemId}
              placeholder="Order Item ID"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, borderColor: theme.border }]}
            />
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              <TextInput
                value={qty}
                onChangeText={setQty}
                keyboardType="numeric"
                placeholder="Qty"
                style={[styles.input, { flex: 1, color: theme.text, borderColor: theme.border }]}
              />
              {['RETURN', 'REPLACEMENT', 'EXCHANGE'].map((ct) => (
                <TouchableOpacity
                  key={ct}
                  onPress={() => setClaimType(ct)}
                  style={[styles.chip, claimType === ct && { backgroundColor: '#1A3FA0', borderColor: '#1A3FA0' }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: claimType === ct ? '#fff' : theme.text }}>{ct}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="Describe defect / return reason..."
              placeholderTextColor={theme.textMuted}
              multiline
              style={[styles.input, { color: theme.text, borderColor: theme.border, marginTop: 8 }]}
            />
            <TouchableOpacity onPress={handleSubmitRma} style={styles.primaryBtn}>
              <Text style={styles.btnText}>Submit RMA Request</Text>
            </TouchableOpacity>
          </View>

          {returnsList.map((r) => (
            <View key={r.id} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={{ fontWeight: '800', color: theme.text }}>{r.rmaNumber || r.id.slice(-8)} · {r.claimType}</Text>
              <Text style={{ fontSize: 12, color: '#F97316', fontWeight: '700', marginTop: 2 }}>
                Status: {r.status} · Qty: {r.quantity}
              </Text>
              <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 4 }}>{r.reason}</Text>
            </View>
          ))}
        </>
      ) : (
        <>
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.heading, { color: theme.text }]}>File Warranty Claim</Text>
            {warrantyRegs.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                {warrantyRegs.map((w) => (
                  <TouchableOpacity
                    key={w.id}
                    onPress={() => setRegId(w.id)}
                    style={[styles.chip, regId === w.id && { backgroundColor: '#1A3FA0', borderColor: '#1A3FA0' }]}
                  >
                    <Text style={{ fontSize: 11, color: regId === w.id ? '#fff' : theme.text }}>
                      {w.product?.name || w.serialNumber || w.id.slice(-6)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
            <TextInput
              value={serialNumber}
              onChangeText={setSerialNumber}
              placeholder="Machine / Product Serial Number"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, borderColor: theme.border }]}
            />
            <TextInput
              value={issueDesc}
              onChangeText={setIssueDesc}
              placeholder="Describe hardware or warranty fault..."
              placeholderTextColor={theme.textMuted}
              multiline
              style={[styles.input, { color: theme.text, borderColor: theme.border, marginTop: 8 }]}
            />
            <TouchableOpacity onPress={handleSubmitWarrantyClaim} style={styles.primaryBtn}>
              <Text style={styles.btnText}>Submit Warranty Claim</Text>
            </TouchableOpacity>
          </View>

          {warrantyClaims.map((c) => (
            <View key={c.id} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={{ fontWeight: '800', color: theme.text }}>Claim #{c.id.slice(-6)} · {c.status}</Text>
              <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 4 }}>{c.issueDescription}</Text>
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  tabRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  tabBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center', borderWidth: 1, borderColor: '#CBD5E1' },
  tabBtnActive: { backgroundColor: '#1A3FA0', borderColor: '#1A3FA0' },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 12 },
  heading: { fontSize: 14, fontWeight: '800', marginBottom: 8 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13 },
  chip: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: '#CBD5E1', marginRight: 6 },
  primaryBtn: { backgroundColor: '#1A3FA0', borderRadius: 10, paddingVertical: 11, alignItems: 'center', marginTop: 10 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
});
