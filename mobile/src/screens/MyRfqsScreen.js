import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';

const TABS = ['ALL', 'OPEN', 'QUOTED', 'DRAFT', 'EXPIRED'];

export default function MyRfqsScreen({ navigation }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [rfqs, setRfqs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState('ALL');
  const [selectedRfq, setSelectedRfq] = useState(null);
  const [quotes, setQuotes] = useState([]);
  const [loadingQuotes, setLoadingQuotes] = useState(false);
  const [actionBusyId, setActionBusyId] = useState(null);

  const loadRfqs = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const data = await api.myBuyRequirements(token);
      setRfqs(Array.isArray(data) ? data : data?.items || []);
    } catch (err) {
      Alert.alert('Load Error', err.message || 'Could not load RFQs');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    loadRfqs();
  }, [loadRfqs]);

  async function openQuotesModal(rfq) {
    setSelectedRfq(rfq);
    setLoadingQuotes(true);
    try {
      const list = await api.getBuyReqQuotations(token, rfq.id);
      setQuotes(Array.isArray(list) ? list : list?.quotations || []);
    } catch (err) {
      setQuotes(rfq.quotations || []);
    } finally {
      setLoadingQuotes(false);
    }
  }

  async function handleAccept(quoteId) {
    setActionBusyId(quoteId);
    try {
      await api.acceptQuotationV2(token, quoteId);
      Alert.alert('Accepted', 'Quotation accepted! You can now convert it to a binding order.');
      if (selectedRfq) await openQuotesModal(selectedRfq);
      loadRfqs();
    } catch (err) {
      Alert.alert('Accept Failed', err.message);
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleReject(quoteId) {
    setActionBusyId(quoteId);
    try {
      await api.rejectQuotationV2(token, quoteId);
      if (selectedRfq) await openQuotesModal(selectedRfq);
      loadRfqs();
    } catch (err) {
      Alert.alert('Reject Failed', err.message);
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleConvertOrder(quoteId) {
    setActionBusyId(quoteId);
    try {
      const res = await api.convertQuotationToOrder(token, quoteId, { paymentMethod: 'COD' });
      setSelectedRfq(null);
      Alert.alert('Order Created', `Converted quotation to Order #${String(res.order?.id || res.id || '').slice(-8)}.`, [
        { text: 'View Orders', onPress: () => navigation.navigate('Orders') },
        { text: 'OK' },
      ]);
      loadRfqs();
    } catch (err) {
      Alert.alert('Conversion Failed', err.message || 'Please ensure a default delivery address is saved on your account.');
    } finally {
      setActionBusyId(null);
    }
  }

  const filtered = rfqs.filter((r) => {
    if (filter === 'ALL') return true;
    if (filter === 'QUOTED') return (r.quotations?.length || r._count?.quotations || 0) > 0;
    return r.status === filter;
  });

  if (loading) {
    return (
      <View style={[styles.container, styles.center]}>
        <ActivityIndicator size="large" color={theme.blue} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.topBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {TABS.map((t) => (
            <TouchableOpacity
              key={t}
              style={[styles.tabChip, filter === t && styles.tabChipActive]}
              onPress={() => setFilter(t)}
            >
              <Text style={[styles.tabText, filter === t && styles.tabTextActive]}>{t}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <TouchableOpacity style={styles.newBtn} onPress={() => navigation.navigate('PostRfq')}>
          <Text style={styles.newBtnText}>+ Post RFQ</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 12, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadRfqs(); }} />}
        ListEmptyComponent={
          <View style={[styles.center, { paddingVertical: 48 }]}>
            <Text style={styles.emptyText}>No RFQs found in {filter} status.</Text>
            <TouchableOpacity style={styles.newBtn} onPress={() => navigation.navigate('PostRfq')}>
              <Text style={styles.newBtnText}>Create Buy Requirement</Text>
            </TouchableOpacity>
          </View>
        }
        renderItem={({ item }) => {
          const quoteCount = item.quotations?.length ?? item._count?.quotations ?? 0;
          return (
            <TouchableOpacity style={styles.card} onPress={() => openQuotesModal(item)} activeOpacity={0.85}>
              <View style={styles.rowBetween}>
                <Text style={styles.title} numberOfLines={1}>
                  {item.category?.name || item.description?.slice(0, 42) || 'Buy Requirement'}
                </Text>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{item.status}</Text>
                </View>
              </View>
              <Text style={styles.meta} numberOfLines={2}>
                {item.description}
              </Text>
              <Text style={styles.meta}>
                Qty: {item.quantity || '-'} {item.unitOfMeasurement || ''} · Target:{' '}
                {item.targetPrice ? `₹${item.targetPrice}/unit` : item.budget || 'Open'} ·{' '}
                {item.deliveryCity || 'India'}
              </Text>
              <View style={[styles.rowBetween, { marginTop: 10 }]}>
                <Text style={styles.quoteLink}>
                  {quoteCount} Quotation{quoteCount === 1 ? '' : 's'} Received ➔
                </Text>
                <Text style={styles.dateText}>
                  {item.createdAt ? new Date(item.createdAt).toLocaleDateString('en-IN') : ''}
                </Text>
              </View>
            </TouchableOpacity>
          );
        }}
      />

      <Modal visible={Boolean(selectedRfq)} animationType="slide" onRequestClose={() => setSelectedRfq(null)}>
        <View style={styles.modalWrap}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle} numberOfLines={1}>{selectedRfq?.title || 'Quotations'}</Text>
            <TouchableOpacity onPress={() => setSelectedRfq(null)}>
              <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 15 }}>Close</Text>
            </TouchableOpacity>
          </View>

          {loadingQuotes ? (
            <View style={[styles.center, { flex: 1 }]}>
              <ActivityIndicator size="large" color={theme.blue} />
            </View>
          ) : (
            <ScrollView contentContainerStyle={{ padding: 14 }}>
              {quotes.length === 0 ? (
                <Text style={styles.emptyText}>No vendor quotations received yet for this RFQ.</Text>
              ) : (
                quotes.map((q) => (
                  <View key={q.id} style={styles.quoteCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.sellerName}>{q.seller?.companyName || q.sellerName || 'Verified Seller'}</Text>
                      <View style={styles.badge}>
                        <Text style={styles.badgeText}>{q.status}</Text>
                      </View>
                    </View>
                    <Text style={styles.quotePrice}>
                      ₹{Number(q.unitPrice || 0).toLocaleString('en-IN')} / unit · Total ₹{Number(q.totalAmount || q.unitPrice * (selectedRfq?.quantity || 1)).toLocaleString('en-IN')}
                    </Text>
                    <Text style={styles.meta}>
                      MOQ: {q.moq || 1} · Lead Time: {q.deliveryTimeDays || '-'} days · Tax: {q.taxRate ?? 18}% · Shipping: ₹{q.shippingCost || 0}
                    </Text>
                    {q.warranty && <Text style={styles.meta}>Warranty: {q.warranty}</Text>}
                    {q.paymentTerms && <Text style={styles.meta}>Terms: {q.paymentTerms}</Text>}

                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                      {(q.status === 'SENT' || q.status === 'REVISED' || q.status === 'PENDING') && (
                        <>
                          <TouchableOpacity
                            style={[styles.actionBtn, { backgroundColor: '#059669' }]}
                            disabled={actionBusyId === q.id}
                            onPress={() => handleAccept(q.id)}
                          >
                            <Text style={styles.actionBtnText}>Accept</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.actionBtn, { backgroundColor: '#DC2626' }]}
                            disabled={actionBusyId === q.id}
                            onPress={() => handleReject(q.id)}
                          >
                            <Text style={styles.actionBtnText}>Reject</Text>
                          </TouchableOpacity>
                        </>
                      )}
                      {q.status === 'ACCEPTED' && (
                        <TouchableOpacity
                          style={[styles.actionBtn, { backgroundColor: '#1A3FA0', flex: 1 }]}
                          disabled={actionBusyId === q.id}
                          onPress={() => handleConvertOrder(q.id)}
                        >
                          <Text style={styles.actionBtnText}>Convert to Order</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
          )}
        </View>
      </Modal>
    </View>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    center: { justifyContent: 'center', alignItems: 'center' },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 12,
      paddingVertical: 10,
      backgroundColor: theme.surface,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      gap: 8,
    },
    tabChip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 14,
      backgroundColor: theme.surface2,
      marginRight: 6,
    },
    tabChipActive: { backgroundColor: '#1A3FA0' },
    tabText: { fontSize: 11.5, fontWeight: '700', color: theme.textMuted },
    tabTextActive: { color: '#FFFFFF' },
    newBtn: { backgroundColor: '#FF9900', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
    newBtnText: { color: '#111827', fontWeight: '800', fontSize: 12 },
    card: {
      backgroundColor: theme.surface,
      borderRadius: 12,
      padding: 14,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    title: { fontSize: 15, fontWeight: '800', color: theme.text, flex: 1 },
    badge: { backgroundColor: theme.surface2, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
    badgeText: { fontSize: 10.5, fontWeight: '800', color: theme.text },
    meta: { fontSize: 12, color: theme.textMuted, marginTop: 4 },
    quoteLink: { fontSize: 12.5, fontWeight: '800', color: '#1A3FA0' },
    dateText: { fontSize: 11, color: theme.textMuted },
    emptyText: { fontSize: 13.5, color: theme.textMuted, marginBottom: 12, textAlign: 'center' },
    modalWrap: { flex: 1, backgroundColor: theme.bg },
    modalHeader: {
      backgroundColor: '#1A3FA0',
      padding: 16,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    modalTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '800', flex: 1, marginRight: 12 },
    quoteCard: {
      backgroundColor: theme.surface,
      borderRadius: 12,
      padding: 14,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    sellerName: { fontSize: 14.5, fontWeight: '800', color: theme.text },
    quotePrice: { fontSize: 14, fontWeight: '900', color: '#059669', marginTop: 6 },
    actionBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
    actionBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12.5 },
  });
}
