import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, TextInput, Alert } from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

// Mobile parity catch-up (deployment-readiness gap-analysis item):
// buyer-side quotation negotiation, plus the sample-request flow's first
// real UI trigger (api.requestSample/mySamples were added to the client
// two phases ago with nothing calling them, since this screen — the
// natural place a sample request belongs, same as the web app's
// RequestSampleButton sitting inside BuyerDashboard's Inquiries tab —
// didn't exist yet).
export default function InquiryThreadScreen({ route }) {
  const { inquiryId } = route?.params || {};
  const { token } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [thread, setThread] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const [showCounterForm, setShowCounterForm] = useState(false);
  const [unitPrice, setUnitPrice] = useState('');
  const [moq, setMoq] = useState('');
  const [deliveryTimeDays, setDeliveryTimeDays] = useState('');
  const [terms, setTerms] = useState('');

  const [sample, setSample] = useState('loading'); // 'loading' | 'none' | the sample object
  const [sampleType, setSampleType] = useState('FREE');
  const [showSampleForm, setShowSampleForm] = useState(false);

  const load = useCallback(async () => {
    if (!token || !inquiryId) {
      setLoading(false);
      return;
    }
    setErrorMsg('');
    try {
      const quotations = await api.inquiryQuotations(token, inquiryId);
      if (quotations.length === 0) {
        setThread([]);
      } else {
        // Quotations come back newest-first across every thread this
        // inquiry has ever had; the most recent one's own /thread call
        // returns that specific negotiation fully ordered oldest-first —
        // see quotation.routes.ts's GET /:id/thread, which resolves
        // "any id in the thread" to the whole chain via threadRootId.
        const full = await api.quotationThread(token, quotations[0].id);
        setThread(full);
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to load negotiation thread.');
    } finally {
      setLoading(false);
    }
  }, [token, inquiryId]);

  useEffect(() => {
    load();
    if (!token || !inquiryId) {
      setSample('none');
      return;
    }
    api
      .mySamples(token)
      .then((samples) => {
        const match = samples.find((s) => s.inquiryId === inquiryId);
        setSample(match ?? 'none');
      })
      .catch(() => setSample('none'));
  }, [load, inquiryId, token]);

  const latest = thread[thread.length - 1];
  // Deriving isMyTurn requires knowing whether the caller is the buyer or
  // seller on this thread — mobile is buyer-only (see InquiriesScreen.js's
  // comment), so this simplifies to "the latest offer wasn't proposed by
  // me" rather than the two-way isBuyer/isSeller check the web app needs.
  const isMyTurn = latest && latest.status === 'PENDING' && latest.proposedBy !== 'BUYER';

  async function act(action) {
    setBusy(true);
    try {
      if (action === 'accept') await api.acceptQuotation(token, latest.id);
      else if (action === 'reject') await api.rejectQuotation(token, latest.id);
      await load();
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitCounter() {
    if (!unitPrice || !moq || !deliveryTimeDays) {
      Alert.alert('Missing details', 'Price, MOQ, and delivery time are all required.');
      return;
    }
    setBusy(true);
    try {
      const validUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(); // 7 days out, matching a typical quote validity window
      await api.counterQuotation(token, latest.id, {
        unitPrice: Number(unitPrice),
        moq: Number(moq),
        deliveryTimeDays: Number(deliveryTimeDays),
        validUntil,
        terms: terms || undefined,
      });
      setShowCounterForm(false);
      setUnitPrice('');
      setMoq('');
      setDeliveryTimeDays('');
      setTerms('');
      await load();
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitSampleRequest() {
    setBusy(true);
    try {
      const created = await api.requestSample(token, inquiryId, sampleType, 1);
      setSample(created);
      setShowSampleForm(false);
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!token || !inquiryId) return <Text style={[styles.empty, { marginTop: 40 }]}>Sign in or select an inquiry to view negotiations.</Text>;
  if (loading) return <Text style={[styles.empty, { marginTop: 40 }]}>Loading…</Text>;
  if (errorMsg) return <Text style={[styles.empty, { marginTop: 40, color: '#DC2626' }]}>{errorMsg}</Text>;

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
      <Text style={styles.sectionTitle}>Quotation Negotiation</Text>
      {thread.length === 0 ? (
        <Text style={styles.empty}>No quotation yet — the seller hasn't responded with a price.</Text>
      ) : (
        thread.map((q) => (
          <View key={q.id} style={[styles.offerCard, q.proposedBy === 'BUYER' ? styles.offerMine : styles.offerTheirs]}>
            <Text style={styles.offerAuthor}>{q.proposedBy === 'BUYER' ? 'Your offer' : 'Seller offer'}</Text>
            <Text style={styles.offerPrice}>
              ₹{q.unitPrice}/unit · MOQ {q.moq} · {q.deliveryTimeDays} days delivery
            </Text>
            {q.terms && <Text style={styles.offerTerms}>{q.terms}</Text>}
            <Text style={styles.offerStatus}>{q.status}</Text>
          </View>
        ))
      )}

      {isMyTurn && !showCounterForm && (
        <View style={styles.actionRow}>
          <TouchableOpacity style={styles.acceptButton} onPress={() => act('accept')} disabled={busy}>
            <Text style={styles.acceptButtonText}>Accept</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.counterButton} onPress={() => setShowCounterForm(true)} disabled={busy}>
            <Text style={styles.counterButtonText}>Counter</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.rejectButton} onPress={() => act('reject')} disabled={busy}>
            <Text style={styles.rejectButtonText}>Reject</Text>
          </TouchableOpacity>
        </View>
      )}

      {isMyTurn && showCounterForm && (
        <View style={styles.formCard}>
          <TextInput style={styles.input} placeholder="Your price per unit (₹)" keyboardType="numeric" value={unitPrice} onChangeText={setUnitPrice} placeholderTextColor={theme.textMuted} />
          <TextInput style={styles.input} placeholder="MOQ (units)" keyboardType="numeric" value={moq} onChangeText={setMoq} placeholderTextColor={theme.textMuted} />
          <TextInput style={styles.input} placeholder="Delivery time (days)" keyboardType="numeric" value={deliveryTimeDays} onChangeText={setDeliveryTimeDays} placeholderTextColor={theme.textMuted} />
          <TextInput style={styles.input} placeholder="Terms (optional)" value={terms} onChangeText={setTerms} placeholderTextColor={theme.textMuted} />
          <View style={styles.actionRow}>
            <TouchableOpacity style={styles.acceptButton} onPress={submitCounter} disabled={busy}>
              <Text style={styles.acceptButtonText}>{busy ? 'Sending…' : 'Send counter'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.counterButton} onPress={() => setShowCounterForm(false)}>
              <Text style={styles.counterButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <Text style={[styles.sectionTitle, { marginTop: 24 }]}>Sample Request</Text>
      {sample === 'loading' ? (
        <Text style={styles.empty}>Loading…</Text>
      ) : sample === 'none' ? (
        !showSampleForm ? (
          <TouchableOpacity style={styles.counterButton} onPress={() => setShowSampleForm(true)}>
            <Text style={styles.counterButtonText}>Request a sample</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.formCard}>
            <View style={styles.actionRow}>
              {['FREE', 'PAID'].map((t) => (
                <TouchableOpacity
                  key={t}
                  onPress={() => setSampleType(t)}
                  style={[styles.counterButton, sampleType === t && { backgroundColor: theme.blue }]}
                >
                  <Text style={sampleType === t ? styles.acceptButtonText : styles.counterButtonText}>
                    {t === 'FREE' ? 'Free sample' : 'Paid sample'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity style={[styles.acceptButton, { marginTop: 10 }]} onPress={submitSampleRequest} disabled={busy}>
              <Text style={styles.acceptButtonText}>{busy ? 'Sending…' : 'Send request'}</Text>
            </TouchableOpacity>
          </View>
        )
      ) : (
        <Text style={styles.empty}>
          Sample {sample.status.toLowerCase()} {sample.trackingNumber ? `· Tracking: ${sample.trackingNumber}` : ''}
        </Text>
      )}
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    sectionTitle: { fontWeight: '800', fontSize: 16, color: theme.text, marginBottom: 10 },
    empty: { color: theme.textMuted, textAlign: 'center', marginTop: 10 },
    offerCard: { borderRadius: 12, padding: 12, marginBottom: 10, maxWidth: '90%' },
    offerMine: { backgroundColor: theme.blue + '22', alignSelf: 'flex-end' },
    offerTheirs: { backgroundColor: theme.card, alignSelf: 'flex-start' },
    offerAuthor: { fontSize: 11, color: theme.textMuted, marginBottom: 4 },
    offerPrice: { fontWeight: '700', color: theme.text },
    offerTerms: { color: theme.text, fontSize: 13, marginTop: 4 },
    offerStatus: { fontSize: 11, color: theme.blue, fontWeight: '600', marginTop: 6 },
    actionRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
    acceptButton: { flex: 1, backgroundColor: theme.green || '#2E7D32', borderRadius: 10, padding: 12, alignItems: 'center' },
    acceptButtonText: { color: '#fff', fontWeight: '700' },
    counterButton: { flex: 1, backgroundColor: theme.surface2, borderRadius: 10, padding: 12, alignItems: 'center' },
    counterButtonText: { color: theme.text, fontWeight: '700' },
    rejectButton: { flex: 1, backgroundColor: theme.red, borderRadius: 10, padding: 12, alignItems: 'center' },
    rejectButtonText: { color: '#fff', fontWeight: '700' },
    formCard: { backgroundColor: theme.card, borderRadius: 12, padding: 14, marginTop: 8 },
    input: {
      backgroundColor: theme.surface2,
      borderRadius: 10,
      padding: 12,
      color: theme.text,
      marginBottom: 8,
      borderWidth: 1,
      borderColor: theme.border,
    },
  });
}
