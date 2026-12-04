import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Image,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';
import { ChevronRightIcon } from '../components/AppIcons';

export default function SubscriptionsScreen({ navigation }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [subscriptions, setSubscriptions] = useState([]);
  const [stockAlerts, setStockAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState(null);

  useEffect(() => {
    loadData();
  }, [token]);

  async function loadData() {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [subsRes, alertsRes] = await Promise.all([
        api.getSubscriptions(token).catch(() => []),
        api.getStockAlerts(token).catch(() => []),
      ]);
      setSubscriptions(subsRes || []);
      setStockAlerts(alertsRes || []);
    } catch {
      // best-effort
    } finally {
      setLoading(false);
    }
  }

  async function handleToggleStatus(sub) {
    const isPaused = sub.status === 'PAUSED';
    setActionId(sub.id);
    try {
      if (isPaused) {
        await api.resumeSubscription(token, sub.id);
      } else {
        await api.pauseSubscription(token, sub.id);
      }
      Alert.alert('Subscription Updated', isPaused ? 'Subscription resumed!' : 'Subscription paused.');
      loadData();
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setActionId(null);
    }
  }

  async function handleCancelSubscription(id) {
    Alert.alert(
      'Cancel Auto-Reorder',
      'Are you sure you want to cancel this Subscribe & Save recurring order?',
      [
        { text: 'Keep Active', style: 'cancel' },
        {
          text: 'Cancel Order',
          style: 'destructive',
          onPress: async () => {
            setActionId(id);
            try {
              await api.cancelSubscription(token, id);
              loadData();
            } catch (err) {
              Alert.alert('Error', err.message);
            } finally {
              setActionId(null);
            }
          },
        },
      ]
    );
  }

  async function handleRemoveStockAlert(productId) {
    try {
      await api.deleteStockAlert(token, productId);
      setStockAlerts((prev) => prev.filter((a) => a.productId !== productId));
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#1A3FA0" />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
      {/* Subscribe & Save Header */}
      <View style={styles.banner}>
        <Text style={styles.bannerTitle}>🔁 Subscribe & Save (5% Off)</Text>
        <Text style={styles.bannerSub}>
          Automatic recurring replenishment for packaging consumables, machine lubricants, and factory supplies.
        </Text>
      </View>

      <Text style={styles.sectionHeader}>Active Subscriptions ({subscriptions.length})</Text>

      {subscriptions.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={{ fontSize: 32, marginBottom: 8 }}>📦</Text>
          <Text style={styles.emptyTitle}>No Active Recurring Subscriptions</Text>
          <Text style={styles.emptySub}>
            Opt in to Subscribe & Save on any consumable product to get automatic periodic delivery and an instant 5% discount.
          </Text>
        </View>
      ) : (
        subscriptions.map((sub) => (
          <View key={sub.id} style={styles.card}>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={styles.imgBox}>
                <Text style={{ fontSize: 24 }}>⚙️</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.prodName}>{sub.product?.name || 'Consumable Supply'}</Text>
                <Text style={styles.metaText}>
                  Qty: {sub.quantity} • {sub.frequency === 'WEEKLY' ? 'Weekly Delivery' : 'Monthly Delivery'}
                </Text>
                <Text style={styles.dateText}>
                  Next Reorder: {new Date(sub.nextOrderAt).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })}
                </Text>

                <View style={styles.statusBadge(sub.status)}>
                  <Text style={styles.statusBadgeText(sub.status)}>{sub.status}</Text>
                </View>
              </View>
            </View>

            <View style={styles.actionRow}>
              <TouchableOpacity
                style={styles.actionBtn}
                disabled={actionId === sub.id || sub.status === 'CANCELLED'}
                onPress={() => handleToggleStatus(sub)}
              >
                <Text style={styles.actionBtnText}>
                  {sub.status === 'PAUSED' ? '▶ Resume' : '⏸ Pause'}
                </Text>
              </TouchableOpacity>

              {sub.status !== 'CANCELLED' && (
                <TouchableOpacity
                  style={[styles.actionBtn, styles.cancelBtn]}
                  disabled={actionId === sub.id}
                  onPress={() => handleCancelSubscription(sub.id)}
                >
                  <Text style={[styles.actionBtnText, { color: '#EF4444' }]}>Cancel</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        ))
      )}

      {/* Stock Alerts Section */}
      <Text style={[styles.sectionHeader, { marginTop: 24 }]}>
        🔔 Back in Stock Alerts ({stockAlerts.length})
      </Text>

      {stockAlerts.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={{ fontSize: 28, marginBottom: 6 }}>✅</Text>
          <Text style={styles.emptyTitle}>No Pending Stock Alerts</Text>
          <Text style={styles.emptySub}>
            When an industrial machine or spare part is out of stock, tap "Notify When Back in Stock" to receive immediate push and in-app alerts.
          </Text>
        </View>
      ) : (
        stockAlerts.map((alert) => (
          <View key={alert.id} style={styles.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.prodName}>{alert.product?.name || 'Watched Equipment'}</Text>
                <Text style={styles.metaText}>
                  {alert.notifiedAt ? '✅ Alert sent! Restocked.' : '⏳ Watching inventory...'}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.removeAlertBtn}
                onPress={() => handleRemoveStockAlert(alert.productId)}
              >
                <Text style={styles.removeAlertText}>Remove</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    banner: {
      backgroundColor: '#1E293B',
      borderRadius: 14,
      padding: 16,
      marginBottom: 16,
    },
    bannerTitle: { color: '#F8FAFC', fontSize: 16, fontWeight: '900', marginBottom: 4 },
    bannerSub: { color: '#94A3B8', fontSize: 11, lineHeight: 16 },
    sectionHeader: { fontSize: 14, fontWeight: '800', color: theme.text, marginBottom: 10 },
    card: {
      backgroundColor: theme.card,
      borderRadius: 12,
      padding: 14,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    imgBox: {
      width: 50,
      height: 50,
      borderRadius: 10,
      backgroundColor: theme.mode === 'dark' ? '#0F172A' : '#F1F5F9',
      justifyContent: 'center',
      alignItems: 'center',
    },
    prodName: { fontSize: 13, fontWeight: '800', color: theme.text, marginBottom: 2 },
    metaText: { fontSize: 11, color: theme.textMuted },
    dateText: { fontSize: 11, fontWeight: '700', color: '#10B981', marginTop: 2 },
    statusBadge: (status) => ({
      alignSelf: 'flex-start',
      backgroundColor: status === 'ACTIVE' ? '#DCFCE7' : status === 'PAUSED' ? '#FEF3C7' : '#FEE2E2',
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
      marginTop: 4,
    }),
    statusBadgeText: (status) => ({
      color: status === 'ACTIVE' ? '#15803D' : status === 'PAUSED' ? '#B45309' : '#B91C1C',
      fontSize: 9,
      fontWeight: '800',
    }),
    actionRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 10,
      marginTop: 12,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    actionBtn: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 6,
      backgroundColor: theme.mode === 'dark' ? '#334155' : '#E2E8F0',
    },
    cancelBtn: { backgroundColor: '#FEE2E2' },
    actionBtnText: { fontSize: 11, fontWeight: '700', color: theme.text },
    emptyCard: {
      backgroundColor: theme.card,
      borderRadius: 12,
      padding: 20,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: 10,
    },
    emptyTitle: { fontSize: 13, fontWeight: '800', color: theme.text, marginBottom: 4 },
    emptySub: { fontSize: 11, color: theme.textMuted, textAlign: 'center', lineHeight: 16 },
    removeAlertBtn: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: theme.border,
    },
    removeAlertText: { fontSize: 11, color: theme.textMuted },
  });
}
