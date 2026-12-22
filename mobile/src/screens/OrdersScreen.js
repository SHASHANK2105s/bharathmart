import React, { useCallback, useEffect, useState, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  Alert,
  TextInput,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import * as Sharing from 'expo-sharing';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const FILTER_TABS = [
  { key: 'ALL', label: 'All Orders' },
  { key: 'ACTIVE', label: 'In Progress / FAT' },
  { key: 'DELIVERED', label: 'Commissioned' },
  { key: 'CANCELLED', label: 'Cancelled' },
];

const STAGES = [
  { key: 'PLACED', label: 'Placed' },
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'SHIPPED', label: 'Dispatched' },
  { key: 'OUT_FOR_DELIVERY', label: 'Out for Delivery' },
  { key: 'DELIVERED', label: 'Delivered' },
];

export default function OrdersScreen({ navigation }) {
  const { user, token } = useAuth();
  const isSeller = user?.role === 'SELLER';
  const { theme } = useTheme();
  const isFocused = useIsFocused();
  const styles = getStyles(theme);

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [invoiceBusyId, setInvoiceBusyId] = useState(null);
  const [activeTab, setActiveTab] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const load = useCallback(async () => {
    try {
      const data = isSeller ? await api.getSellerOrders(token) : await api.myOrders(token);
      setOrders(Array.isArray(data) ? data : []);
    } catch (err) {
      console.warn('OrdersScreen load error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, isSeller]);

  useEffect(() => {
    if (isFocused) {
      load();
    }
  }, [isFocused, load]);

  async function downloadInvoice(orderId) {
    setInvoiceBusyId(orderId);
    try {
      const fileUri = await api.downloadInvoice(token, orderId);
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(fileUri, { mimeType: 'application/pdf', dialogTitle: 'GST Tax Invoice' });
      } else {
        Alert.alert('Invoice Saved', `Saved to: ${fileUri}`);
      }
    } catch (err) {
      Alert.alert("Couldn't get invoice", err.message || 'Invoice download failed');
    } finally {
      setInvoiceBusyId(null);
    }
  }

  // Filtered orders based on Tab and Search query
  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      // Tab filter
      if (activeTab === 'ACTIVE') {
        if (o.status === 'DELIVERED' || o.status === 'CANCELLED') return false;
      } else if (activeTab === 'DELIVERED') {
        if (o.status !== 'DELIVERED') return false;
      } else if (activeTab === 'CANCELLED') {
        if (o.status !== 'CANCELLED') return false;
      }

      // Search filter
      if (searchQuery.trim().length > 0) {
        const q = searchQuery.toLowerCase().trim();
        const matchesId = o.id.toLowerCase().includes(q);
        const matchesSupplier = (o.seller?.companyName || '').toLowerCase().includes(q);
        const matchesItems = (o.items || []).some((it) => (it.product?.name || '').toLowerCase().includes(q));
        return matchesId || matchesSupplier || matchesItems;
      }

      return true;
    });
  }, [orders, activeTab, searchQuery]);

  function getStageIndex(status) {
    if (status === 'DELIVERED') return 4;
    if (status === 'OUT_FOR_DELIVERY') return 3;
    if (status === 'SHIPPED') return 2;
    if (status === 'CONFIRMED' || status === 'PROCESSING') return 1;
    return 0; // PLACED or default
  }

  if (loading) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={{ color: theme.textMuted, fontSize: 14 }}>Loading orders & industrial projects…</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Search Header */}
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search by Order ID, machinery, or supplier…"
          placeholderTextColor={theme.textMuted}
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')} style={styles.clearBtn}>
            <Text style={{ color: theme.textMuted, fontWeight: '700' }}>✕</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Filter Tabs */}
      <View style={styles.tabsRow}>
        {FILTER_TABS.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              onPress={() => setActiveTab(tab.key)}
              style={[styles.tabChip, isActive && styles.tabChipActive]}
              activeOpacity={0.8}
            >
              <Text style={[styles.tabChipText, isActive && styles.tabChipTextActive]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Orders List */}
      <FlatList
        contentContainerStyle={{ padding: 12, paddingBottom: 32 }}
        data={filteredOrders}
        keyExtractor={(o) => o.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
            colors={['#10B981', '#1A3FA0']}
          />
        }
        renderItem={({ item }) => {
          const currentStage = getStageIndex(item.status);
          const isDelivered = item.status === 'DELIVERED';
          const isCancelled = item.status === 'CANCELLED';

          return (
            <View style={styles.card}>
              {/* Card Header */}
              <TouchableOpacity
                onPress={() => navigation.navigate('OrderDetail', { order: item })}
                activeOpacity={0.85}
              >
                <View style={styles.headerRow}>
                  <View>
                    <Text style={styles.orderId}>Project / Order #{item.id.slice(-8).toUpperCase()}</Text>
                    <Text style={styles.dateText}>
                      Placed on {new Date(item.createdAt || Date.now()).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </Text>
                  </View>

                  <View style={[styles.statusBadge, {
                    backgroundColor: isDelivered ? '#DEF7EC' : isCancelled ? '#FEE2E2' : '#EDE9FE'
                  }]}>
                    <Text style={[styles.statusText, {
                      color: isDelivered ? '#03543F' : isCancelled ? '#991B1B' : '#5B21B6'
                    }]}>
                      {item.status}
                    </Text>
                  </View>
                </View>

                {/* Seller / Supplier */}
                <Text style={styles.sellerName}>
                  {isSeller
                    ? `Client: ${item.buyer?.name || 'Industrial Client'} (${item.buyer?.email || ''})`
                    : `Verified Plant: ${item.seller?.companyName || 'Technopac Automation Works (Coimbatore)'}`}
                </Text>

                {/* Items */}
                <View style={styles.itemsList}>
                  {(item.items || []).map((it) => (
                    <View key={it.id} style={styles.itemRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.itemName} numberOfLines={2}>
                          {it.product?.name || 'Turnkey Packaging Machinery Equipment'}
                        </Text>
                        {it.variantLabel ? (
                          <Text style={styles.variantBadge}>⚙️ {it.variantLabel}</Text>
                        ) : null}
                      </View>
                      <Text style={styles.itemQty}>× {it.quantity}</Text>
                    </View>
                  ))}
                </View>

                {/* Industrial Milestone Stepper (if not cancelled) */}
                {!isCancelled && (
                  <View style={styles.stepperContainer}>
                    <View style={styles.stepperTrack}>
                      {STAGES.map((st, idx) => {
                        const isDone = idx <= currentStage;
                        return (
                          <View key={st.key} style={styles.stepPoint}>
                            <View style={[styles.stepDot, isDone && styles.stepDotActive]}>
                              <Text style={{ fontSize: 9, color: isDone ? '#fff' : theme.textMuted }}>
                                {isDone ? '✓' : idx + 1}
                              </Text>
                            </View>
                            <Text style={[styles.stepLabel, isDone && styles.stepLabelActive]}>
                              {st.label}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                )}
              </TouchableOpacity>

              {/* Price & Actions Row */}
              <View style={styles.footerRow}>
                <View>
                  <Text style={styles.totalLabel}>Total Contract Value</Text>
                  <Text style={styles.totalAmount}>₹{Number(item.totalAmount).toLocaleString('en-IN')}</Text>
                </View>

                <View style={styles.actionBtnsGroup}>
                  <TouchableOpacity
                    style={styles.invoiceBtn}
                    onPress={() => downloadInvoice(item.id)}
                    disabled={invoiceBusyId === item.id}
                  >
                    <Text style={styles.invoiceBtnText}>
                      {invoiceBusyId === item.id ? 'Preparing…' : '📄 GST Invoice'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.detailBtn}
                    onPress={() => navigation.navigate('OrderDetail', { order: item })}
                  >
                    <Text style={styles.detailBtnText}>View Details ➔</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Role-Aware Operational Shortcuts */}
              <View style={styles.shortcutsRow}>
                {isSeller ? (
                  <>
                    <TouchableOpacity
                      style={styles.serviceShortcut}
                      onPress={() => navigation.navigate('SellerOperations')}
                    >
                      <Text style={styles.serviceShortcutText}>📦 Manage &amp; Fulfill Order</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => navigation.navigate('OrderDetail', { order: item })}
                    >
                      <Text style={styles.disputeText}>Track / Update Status</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <>
                    {isDelivered ? (
                      <TouchableOpacity
                        style={styles.serviceShortcut}
                        onPress={() => navigation.navigate('BookService', { orderId: item.id })}
                      >
                        <Text style={styles.serviceShortcutText}>🔧 Request Installation / Engineer</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={styles.serviceShortcut}
                        onPress={() => navigation.navigate('TurnkeyLine')}
                      >
                        <Text style={styles.serviceShortcutText}>📹 Schedule Inspection / Service</Text>
                      </TouchableOpacity>
                    )}

                    <TouchableOpacity
                      onPress={() => navigation.navigate('DisputeDetail', { orderId: item.id })}
                    >
                      <Text style={styles.disputeText}>Report Concern</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={{ fontSize: 40, marginBottom: 12 }}>🏭</Text>
            <Text style={styles.emptyTitle}>
              {isSeller ? 'No incoming store orders found' : 'No machinery orders found'}
            </Text>
            <Text style={styles.emptySub}>
              {searchQuery
                ? 'Try matching a different order number, equipment model, or company keyword.'
                : 'Explore our industrial machinery catalog and turnkey packaging automation plants.'}
            </Text>
            {!isSeller && (
              <TouchableOpacity
                style={styles.exploreBtn}
                onPress={() => navigation.navigate('TurnkeyLine')}
              >
                <Text style={styles.exploreBtnText}>Configure Turnkey Packaging Line ➔</Text>
              </TouchableOpacity>
            )}
          </View>
        }
      />
    </View>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.bg,
    },
    searchContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.surface,
      marginHorizontal: 12,
      marginTop: 10,
      marginBottom: 6,
      borderRadius: 10,
      paddingHorizontal: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    searchInput: {
      flex: 1,
      height: 42,
      color: theme.text,
      fontSize: 13,
    },
    clearBtn: {
      padding: 6,
    },
    tabsRow: {
      flexDirection: 'row',
      paddingHorizontal: 12,
      paddingVertical: 6,
      gap: 6,
    },
    tabChip: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 20,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    tabChipActive: {
      backgroundColor: '#10B981',
      borderColor: '#10B981',
    },
    tabChipText: {
      fontSize: 12,
      color: theme.textMuted,
      fontWeight: '600',
    },
    tabChipTextActive: {
      color: '#ffffff',
      fontWeight: '700',
    },
    card: {
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 14,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: theme.border,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.08,
      shadowRadius: 4,
      elevation: 2,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
    },
    orderId: {
      fontWeight: '800',
      color: theme.text,
      fontSize: 14,
    },
    dateText: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 2,
    },
    statusBadge: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
    },
    statusText: {
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 0.3,
    },
    sellerName: {
      color: '#10B981',
      fontWeight: '600',
      fontSize: 12,
      marginTop: 6,
      marginBottom: 8,
    },
    itemsList: {
      backgroundColor: theme.surface,
      borderRadius: 8,
      padding: 10,
      gap: 6,
      marginVertical: 4,
    },
    itemRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    itemName: {
      color: theme.text,
      fontSize: 13,
      fontWeight: '600',
    },
    variantBadge: {
      color: theme.textMuted,
      fontSize: 11,
      marginTop: 2,
    },
    itemQty: {
      color: theme.textMuted,
      fontSize: 12,
      fontWeight: '700',
      marginLeft: 8,
    },
    stepperContainer: {
      marginTop: 10,
      paddingTop: 8,
      borderTopWidth: 1,
      borderColor: theme.border,
    },
    stepperTrack: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    stepPoint: {
      alignItems: 'center',
      flex: 1,
    },
    stepDot: {
      width: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 4,
    },
    stepDotActive: {
      backgroundColor: '#10B981',
    },
    stepLabel: {
      fontSize: 9,
      color: theme.textMuted,
      textAlign: 'center',
    },
    stepLabelActive: {
      color: theme.text,
      fontWeight: '700',
    },
    footerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: 12,
      paddingTop: 10,
      borderTopWidth: 1,
      borderColor: theme.border,
    },
    totalLabel: {
      fontSize: 10,
      color: theme.textMuted,
      textTransform: 'uppercase',
      fontWeight: '600',
    },
    totalAmount: {
      fontWeight: '800',
      color: '#10B981',
      fontSize: 15,
    },
    actionBtnsGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    invoiceBtn: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    invoiceBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.blue,
    },
    detailBtn: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: '#10B981',
    },
    detailBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: '#ffffff',
    },
    shortcutsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: 8,
      paddingTop: 6,
    },
    serviceShortcut: {
      flex: 1,
    },
    serviceShortcutText: {
      fontSize: 11,
      color: theme.blue,
      fontWeight: '600',
    },
    disputeText: {
      fontSize: 11,
      color: theme.red,
      fontWeight: '600',
      marginLeft: 10,
    },
    emptyContainer: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 48,
      paddingHorizontal: 20,
    },
    emptyTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 6,
    },
    emptySub: {
      fontSize: 13,
      color: theme.textMuted,
      textAlign: 'center',
      lineHeight: 18,
      marginBottom: 16,
    },
    exploreBtn: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      backgroundColor: '#10B981',
      borderRadius: 10,
    },
    exploreBtnText: {
      color: '#ffffff',
      fontWeight: '700',
      fontSize: 13,
    },
  });
}
