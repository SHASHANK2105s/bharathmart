import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Modal,
  TextInput,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';

export default function ServiceBookingsScreen({ navigation }) {
  const { theme } = useTheme();
  const { user, token } = useAuth();
  const [mode, setMode] = useState(user?.role === 'SELLER' ? 'PROVIDER' : 'BUYER');
  const [items, setItems] = useState([]);
  const [techJobs, setTechJobs] = useState([]);
  const [technicians, setTechnicians] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [quoteModalBooking, setQuoteModalBooking] = useState(null);
  const [labourFee, setLabourFee] = useState('1500');
  const [materialFee, setMaterialFee] = useState('0');
  const [travelFee, setTravelFee] = useState('250');
  const [scopeNotes, setScopeNotes] = useState('Standard inspection and scheduled service execution.');
  const [submittingQuote, setSubmittingQuote] = useState(false);

  async function loadJobs(activeMode = mode) {
    if (!token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    setErrorMsg('');
    try {
      const [mainData, techData, techList] = await Promise.all([
        activeMode === 'PROVIDER' ? api.getProviderServiceBookings(token) : api.getMyServiceBookings(token),
        api.getTechnicianWorkOrders(token).catch(() => []),
        activeMode === 'PROVIDER' ? api.getServiceTechnicians(token).catch(() => []) : Promise.resolve([]),
      ]);
      setItems(Array.isArray(mainData) ? mainData : []);
      setTechJobs(Array.isArray(techData) ? techData : []);
      setTechnicians(Array.isArray(techList) ? techList : []);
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

  async function handleRespondQuote(quotationId, action) {
    try {
      await api.respondServiceQuotation(token, quotationId, action);
      Alert.alert('Quotation Updated', `Service quotation ${action === 'ACCEPT' ? 'accepted' : 'rejected'}.`);
      loadJobs(mode);
    } catch (err) {
      Alert.alert('Error', err?.message || 'Could not respond to quotation.');
    }
  }

  async function handlePayWorkOrder(woId) {
    try {
      await api.payServiceWorkOrder(token, woId, {});
      Alert.alert('Payment Settled', 'Service work order payment recorded.');
      loadJobs(mode);
    } catch (err) {
      Alert.alert('Payment Notice', err?.message || 'Could not complete work order payment.');
    }
  }

  async function handleCancelBooking(bookingId) {
    try {
      await api.cancelServiceBooking(token, bookingId, 'Cancelled via mobile customer workspace');
      Alert.alert('Booking Cancelled', 'Your service booking has been cancelled.');
      loadJobs(mode);
    } catch (err) {
      Alert.alert('Cancellation Failed', err?.message || 'Could not cancel booking.');
    }
  }

  async function handleSendServiceQuote() {
    if (!quoteModalBooking) return;
    setSubmittingQuote(true);
    try {
      await api.sendServiceQuotation(token, {
        bookingId: quoteModalBooking.id,
        labourCharge: Number(labourFee) || 0,
        materialCharge: Number(materialFee) || 0,
        travelCharge: Number(travelFee) || 0,
        deliverables: scopeNotes,
        validityDays: 14,
      });
      Alert.alert('Quotation Sent', 'Itemized service quotation sent to the buyer.');
      setQuoteModalBooking(null);
      loadJobs(mode);
    } catch (err) {
      Alert.alert('Quotation Failed', err?.message || 'Could not send service quotation.');
    } finally {
      setSubmittingQuote(false);
    }
  }

  async function handleAssignTech(woId, tech) {
    try {
      await api.assignWorkOrderTechnician(token, woId, { technicianId: tech.id });
      Alert.alert('Technician Assigned', `Assigned ${tech.name} to work order.`);
      loadJobs(mode);
    } catch (err) {
      Alert.alert('Assignment Notice', err?.message || 'Could not assign technician.');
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
        const pendingQuote = (b.quotations || []).find((q) => q.status === 'SENT');
        return (
          <View key={b.id} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={{ color: theme.text, fontWeight: '700', fontSize: 15 }}>{b.serviceListing?.title}</Text>
            <Text style={{ color: theme.textMuted, fontSize: 12, marginTop: 2 }}>
              #{b.bookingNumber} · Booking: {b.status} · WO: {wo?.status || 'N/A'}
            </Text>
            {pendingQuote ? (
              <View style={{ marginTop: 6, padding: 8, borderRadius: 8, backgroundColor: '#EFF6FF' }}>
                <Text style={{ color: '#1E3A8A', fontSize: 12, fontWeight: '700' }}>
                  Pending Quote v{pendingQuote.version || 1}: ₹{Number(pendingQuote.totalAmount || pendingQuote.labourCharge || 0).toLocaleString('en-IN')}
                </Text>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {wo?.id && navigation?.navigate && (
                <TouchableOpacity
                  onPress={() => navigation.navigate('TechnicianWorkOrder', { workOrderId: wo.id })}
                  style={[styles.actionBtn, { backgroundColor: '#1A3FA0' }]}
                >
                  <Text style={styles.actionText}>Open Work Order</Text>
                </TouchableOpacity>
              )}
              {mode === 'BUYER' && pendingQuote && (
                <>
                  <TouchableOpacity onPress={() => handleRespondQuote(pendingQuote.id, 'ACCEPT')} style={styles.actionBtn}>
                    <Text style={styles.actionText}>Accept Quote</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => handleRespondQuote(pendingQuote.id, 'REJECT')} style={[styles.actionBtn, { backgroundColor: '#DC2626' }]}>
                    <Text style={styles.actionText}>Reject</Text>
                  </TouchableOpacity>
                </>
              )}
              {mode === 'BUYER' && wo?.status === 'COMPLETED' && (
                <TouchableOpacity onPress={() => transitionWorkOrder(wo.id, 'CUSTOMER_APPROVED')} style={styles.actionBtn}>
                  <Text style={styles.actionText}>Approve Completion</Text>
                </TouchableOpacity>
              )}
              {mode === 'BUYER' && wo?.id && ['COMPLETED', 'CUSTOMER_APPROVED'].includes(wo?.status) && (
                <TouchableOpacity onPress={() => handlePayWorkOrder(wo.id)} style={[styles.actionBtn, { backgroundColor: '#D97706' }]}>
                  <Text style={styles.actionText}>Pay Work Order</Text>
                </TouchableOpacity>
              )}
              {mode === 'BUYER' && ['REQUESTED', 'QUOTED', 'CONFIRMED'].includes(b.status) && (
                <TouchableOpacity onPress={() => handleCancelBooking(b.id)} style={[styles.actionBtn, { backgroundColor: '#64748B' }]}>
                  <Text style={styles.actionText}>Cancel</Text>
                </TouchableOpacity>
              )}
              {mode === 'PROVIDER' && (
                <TouchableOpacity onPress={() => setQuoteModalBooking(b)} style={[styles.actionBtn, { backgroundColor: '#0284C7' }]}>
                  <Text style={styles.actionText}>Send Quote</Text>
                </TouchableOpacity>
              )}
              {mode === 'PROVIDER' && wo?.id && !wo?.technicianId && technicians.length > 0 && (
                <TouchableOpacity onPress={() => handleAssignTech(wo.id, technicians[0])} style={[styles.actionBtn, { backgroundColor: '#7C3AED' }]}>
                  <Text style={styles.actionText}>Assign {technicians[0].name}</Text>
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
                {navigation?.navigate && (
                  <TouchableOpacity
                    onPress={() => navigation.navigate('TechnicianWorkOrder', { workOrderId: wo.id })}
                    style={[styles.actionBtn, { backgroundColor: '#1A3FA0' }]}
                  >
                    <Text style={styles.actionText}>Job Console</Text>
                  </TouchableOpacity>
                )}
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

      <Modal visible={!!quoteModalBooking} transparent animationType="slide">
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'center', padding: 18 }}>
          <View style={{ backgroundColor: theme.surface, borderRadius: 14, padding: 16 }}>
            <Text style={{ color: theme.text, fontSize: 16, fontWeight: '800', marginBottom: 4 }}>
              Send Service Quotation
            </Text>
            <Text style={{ color: theme.textMuted, fontSize: 12, marginBottom: 12 }}>
              {quoteModalBooking?.serviceListing?.title} (#{quoteModalBooking?.bookingNumber})
            </Text>
            <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700', marginBottom: 4 }}>Labour Charge (₹)</Text>
            <TextInput
              style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 8, padding: 8, color: theme.text, marginBottom: 8 }}
              value={labourFee}
              onChangeText={setLabourFee}
              keyboardType="numeric"
            />
            <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700', marginBottom: 4 }}>Material Charge (₹)</Text>
            <TextInput
              style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 8, padding: 8, color: theme.text, marginBottom: 8 }}
              value={materialFee}
              onChangeText={setMaterialFee}
              keyboardType="numeric"
            />
            <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700', marginBottom: 4 }}>Travel Charge (₹)</Text>
            <TextInput
              style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 8, padding: 8, color: theme.text, marginBottom: 8 }}
              value={travelFee}
              onChangeText={setTravelFee}
              keyboardType="numeric"
            />
            <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700', marginBottom: 4 }}>Deliverables / Scope</Text>
            <TextInput
              style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 8, padding: 8, color: theme.text, marginBottom: 12, minHeight: 54 }}
              value={scopeNotes}
              onChangeText={setScopeNotes}
              multiline
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setQuoteModalBooking(null)}
                style={{ flex: 1, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: theme.border, alignItems: 'center' }}
              >
                <Text style={{ color: theme.text, fontWeight: '700' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSendServiceQuote}
                disabled={submittingQuote}
                style={{ flex: 1, padding: 10, borderRadius: 8, backgroundColor: '#1A3FA0', alignItems: 'center' }}
              >
                <Text style={{ color: '#fff', fontWeight: '800' }}>{submittingQuote ? 'Sending...' : 'Send Quote'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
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
