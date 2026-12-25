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
  Linking,
  RefreshControl,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';

const DEFAULT_CHECKLIST = [
  'Site power & earthing safety check',
  'Equipment alignment & mechanical fastening',
  'Sensor / PLC calibration test run',
  'Customer operator handover walkthrough',
];

export default function TechnicianWorkOrderScreen({ route }) {
  const workOrderIdParam = route?.params?.workOrderId;
  const { token, user } = useAuth();
  const { theme } = useTheme();
  const [jobs, setJobs] = useState([]);
  const [selectedJob, setSelectedJob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [workNotes, setWorkNotes] = useState('');
  const [labourHours, setLabourHours] = useState('2');
  const [materialsText, setMaterialsText] = useState('');
  const [afterPhotoUrl, setAfterPhotoUrl] = useState('');
  const [signoffName, setSignoffName] = useState('');
  const [checkedSteps, setCheckedSteps] = useState({});

  async function loadJobs() {
    if (!token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      if (workOrderIdParam) {
        const detail = await api.getWorkOrderDetail(token, workOrderIdParam);
        setJobs(detail ? [detail] : []);
        hydrateJob(detail);
      } else {
        const list = await api.getTechnicianWorkOrders(token).catch(() => []);
        const arr = Array.isArray(list) ? list : [];
        setJobs(arr);
        if (arr[0]) {
          const detail = await api.getWorkOrderDetail(token, arr[0].id).catch(() => arr[0]);
          hydrateJob(detail);
        } else {
          setSelectedJob(null);
        }
      }
    } catch (err) {
      Alert.alert('Work Orders', err?.message || 'Unable to load work order details');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  function hydrateJob(wo) {
    setSelectedJob(wo);
    if (!wo) return;
    setWorkNotes(wo.workNotes || '');
    setLabourHours(wo.labourHours != null ? String(wo.labourHours) : '2');
    setSignoffName(wo.customerSignoffName || '');
    const initChecks = {};
    if (Array.isArray(wo.checklistJson)) {
      wo.checklistJson.forEach((c) => {
        if (c?.label) initChecks[c.label] = Boolean(c.done);
      });
    }
    setCheckedSteps(initChecks);
  }

  useEffect(() => {
    loadJobs();
  }, [token, workOrderIdParam]);

  async function selectWorkOrder(woId) {
    setLoading(true);
    try {
      const detail = await api.getWorkOrderDetail(token, woId);
      hydrateJob(detail);
    } catch (err) {
      Alert.alert('Error', err?.message || 'Could not load work order');
    } finally {
      setLoading(false);
    }
  }

  async function updateStatus(nextStatus) {
    if (!selectedJob) return;
    const checklistJson = DEFAULT_CHECKLIST.map((label) => ({
      label,
      done: Boolean(checkedSteps[label]),
    }));
    const materialsUsedJson = materialsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => ({ item: name, qty: 1 }));

    try {
      await api.transitionWorkOrder(token, selectedJob.id, {
        status: nextStatus,
        workNotes: workNotes.trim() || undefined,
        labourHours: Number(labourHours) || undefined,
        checklistJson,
        ...(materialsUsedJson.length > 0 ? { materialsUsedJson } : {}),
        ...(afterPhotoUrl.trim() ? { afterPhotos: [afterPhotoUrl.trim()] } : {}),
        ...(nextStatus === 'COMPLETED'
          ? { completionReport: workNotes.trim() || 'Field checklist verified & job completed.' }
          : {}),
        ...(nextStatus === 'CUSTOMER_APPROVED'
          ? { customerSignoffName: signoffName.trim() || selectedJob.buyer?.name || 'Customer Signoff' }
          : {}),
      });
      Alert.alert('Updated', `Work Order ${selectedJob.workOrderNumber} -> ${nextStatus}`);
      loadJobs();
    } catch (err) {
      Alert.alert('Transition Blocked', err?.message || 'Could not update work order status');
    }
  }

  const addr = selectedJob?.booking?.serviceAddressJson || {};
  const addrString = [addr.street, addr.city, addr.state, addr.pincode].filter(Boolean).join(', ');

  if (loading && !selectedJob) {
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
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadJobs(); }} />
      }
    >
      <Text style={[styles.header, { color: theme.text }]}>Field Technician Work Orders ({jobs.length})</Text>
      <Text style={{ color: theme.textMuted, fontSize: 12, marginBottom: 12 }}>
        Logged in as {user?.name || 'Technician'} ({user?.role})
      </Text>

      {jobs.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
          {jobs.map((j) => (
            <TouchableOpacity
              key={j.id}
              onPress={() => selectWorkOrder(j.id)}
              style={[
                styles.chip,
                { borderColor: theme.border, backgroundColor: selectedJob?.id === j.id ? '#1A3FA0' : theme.surface },
              ]}
            >
              <Text style={{ color: selectedJob?.id === j.id ? '#fff' : theme.text, fontSize: 12, fontWeight: '700' }}>
                {j.workOrderNumber} ({j.status})
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {!selectedJob ? (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={{ color: theme.textMuted, textAlign: 'center', fontSize: 13 }}>
            No technician work orders are currently assigned to your account.
          </Text>
        </View>
      ) : (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={{ color: theme.text, fontWeight: '800', fontSize: 16 }}>
            {selectedJob.workOrderNumber} · {selectedJob.booking?.serviceListing?.title || 'Field Job'}
          </Text>
          <Text style={{ color: '#F97316', fontWeight: '700', marginTop: 2, fontSize: 12 }}>
            Status: {selectedJob.status} · Scheduled:{' '}
            {selectedJob.scheduledAt ? new Date(selectedJob.scheduledAt).toLocaleString('en-IN') : 'TBD'}
          </Text>

          {/* Customer Site & Contact Info */}
          <View style={[styles.subBox, { borderColor: theme.border }]}>
            <Text style={[styles.subTitle, { color: theme.text }]}>Customer & Site Location</Text>
            <Text style={{ color: theme.text, fontSize: 13, fontWeight: '600' }}>
              {selectedJob.buyer?.name || 'Customer'}
            </Text>
            {addrString ? <Text style={{ color: theme.textMuted, fontSize: 12, marginTop: 2 }}>{addrString}</Text> : null}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              {selectedJob.buyer?.phone ? (
                <TouchableOpacity
                  onPress={() => Linking.openURL(`tel:${selectedJob.buyer.phone}`).catch(() => {})}
                  style={styles.miniBtn}
                >
                  <Text style={styles.miniBtnText}>📞 Call Customer</Text>
                </TouchableOpacity>
              ) : null}
              {addrString ? (
                <TouchableOpacity
                  onPress={() =>
                    Linking.openURL(`https://maps.google.com/?q=${encodeURIComponent(addrString)}`).catch(() => {})
                  }
                  style={styles.miniBtn}
                >
                  <Text style={styles.miniBtnText}>🗺️ Open Map</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          {/* Scope & Interactive Job Checklist */}
          <View style={[styles.subBox, { borderColor: theme.border }]}>
            <Text style={[styles.subTitle, { color: theme.text }]}>Job Checklist & Scope</Text>
            <Text style={{ color: theme.textMuted, fontSize: 12, marginBottom: 8 }}>{selectedJob.scopeOfWork}</Text>
            {DEFAULT_CHECKLIST.map((item) => (
              <TouchableOpacity
                key={item}
                onPress={() => setCheckedSteps((prev) => ({ ...prev, [item]: !prev[item] }))}
                style={styles.checkRow}
              >
                <Text style={{ fontSize: 14 }}>{checkedSteps[item] ? '☑' : '☐'}</Text>
                <Text style={{ color: theme.text, fontSize: 12.5, flex: 1 }}>{item}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Execution Notes, Materials, Photo & Signoff */}
          <Text style={[styles.label, { color: theme.text }]}>Work Notes & Completion Summary</Text>
          <TextInput
            value={workNotes}
            onChangeText={setWorkNotes}
            placeholder="Observations, fault diagnosis, tests verified..."
            placeholderTextColor={theme.textMuted}
            multiline
            style={[styles.input, { color: theme.text, borderColor: theme.border }]}
          />

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.label, { color: theme.text }]}>Labour Hours</Text>
              <TextInput
                value={labourHours}
                onChangeText={setLabourHours}
                keyboardType="numeric"
                style={[styles.input, { color: theme.text, borderColor: theme.border }]}
              />
            </View>
            <View style={{ flex: 2 }}>
              <Text style={[styles.label, { color: theme.text }]}>Materials / Spares Used</Text>
              <TextInput
                value={materialsText}
                onChangeText={setMaterialsText}
                placeholder="e.g. Sensor, Belt"
                placeholderTextColor={theme.textMuted}
                style={[styles.input, { color: theme.text, borderColor: theme.border }]}
              />
            </View>
          </View>

          <Text style={[styles.label, { color: theme.text }]}>After-Work Evidence Photo URL (Optional)</Text>
          <TextInput
            value={afterPhotoUrl}
            onChangeText={setAfterPhotoUrl}
            placeholder="https://..."
            placeholderTextColor={theme.textMuted}
            style={[styles.input, { color: theme.text, borderColor: theme.border }]}
          />

          <Text style={[styles.label, { color: theme.text }]}>Customer Sign-Off Name</Text>
          <TextInput
            value={signoffName}
            onChangeText={setSignoffName}
            placeholder="Plant Manager / Buyer Name"
            placeholderTextColor={theme.textMuted}
            style={[styles.input, { color: theme.text, borderColor: theme.border }]}
          />

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            {['SCHEDULED', 'ASSIGNED', 'ON_HOLD'].includes(selectedJob.status) && (
              <TouchableOpacity onPress={() => updateStatus('IN_PROGRESS')} style={styles.primaryBtn}>
                <Text style={styles.btnText}>Start Field Work</Text>
              </TouchableOpacity>
            )}
            {selectedJob.status === 'IN_PROGRESS' && (
              <>
                <TouchableOpacity onPress={() => updateStatus('ON_HOLD')} style={[styles.primaryBtn, { backgroundColor: '#D97706' }]}>
                  <Text style={styles.btnText}>Pause / On Hold</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => updateStatus('COMPLETED')} style={[styles.primaryBtn, { backgroundColor: '#059669' }]}>
                  <Text style={styles.btnText}>Complete & Submit Report</Text>
                </TouchableOpacity>
              </>
            )}
            {selectedJob.status === 'COMPLETED' && (
              <TouchableOpacity onPress={() => updateStatus('CUSTOMER_APPROVED')} style={[styles.primaryBtn, { backgroundColor: '#1A3FA0' }]}>
                <Text style={styles.btnText}>Record Customer Sign-Off</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { fontSize: 18, fontWeight: '800', marginBottom: 4 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, marginRight: 8 },
  card: { borderWidth: 1, borderRadius: 14, padding: 16, marginBottom: 14 },
  subBox: { borderTopWidth: 1, paddingTop: 10, marginTop: 12 },
  subTitle: { fontSize: 13, fontWeight: '700', marginBottom: 4 },
  miniBtn: { backgroundColor: '#EFF6FF', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  miniBtnText: { color: '#1A3FA0', fontWeight: '700', fontSize: 12 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  label: { fontSize: 12, fontWeight: '700', marginTop: 10, marginBottom: 4 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13 },
  primaryBtn: { backgroundColor: '#1A3FA0', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
});
