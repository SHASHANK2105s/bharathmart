import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useCart } from '../context/CartContext';
import { api } from '../api/client';

export default function BuyerAssistantScreen({ navigation }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const { addToCart } = useCart();
  const [hub, setHub] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getBuyerAssistantHub(token)
      .then((res) => setHub(res))
      .catch((e) => Alert.alert('Assistant Notice', e?.message || 'Failed to load assistant'))
      .finally(() => setLoading(false));
  }, [token]);

  const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    card: { backgroundColor: theme.surface, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: theme.border },
    heading: { fontSize: 16, fontWeight: '800', color: theme.text, marginBottom: 8 },
    title: { fontSize: 14, fontWeight: '700', color: theme.text },
    sub: { fontSize: 12, color: theme.textMuted, marginTop: 4 },
    btn: { marginTop: 10, backgroundColor: '#1A3FA0', paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
    btnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  });

  if (loading || !hub) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
      <Text style={styles.heading}>Reorder from Past Purchases</Text>
      {(hub.reorderAssistant || []).map((item) => (
        <View key={item.productId} style={styles.card}>
          <Text style={styles.title}>{item.name}</Text>
          <Text style={styles.sub}>
            {item.sellerName} · Ordered {item.timesOrdered}x ·{' '}
            {item.livePrice != null ? `₹${item.livePrice.toLocaleString('en-IN')}` : 'Request Quote'}
          </Text>
          {item.purchasableNow && (
            <TouchableOpacity
              style={styles.btn}
              onPress={async () => {
                try {
                  const fullProd = await api.getProduct(item.productId);
                  await addToCart(fullProd, item.lastQuantity || 1);
                  Alert.alert('Added to Cart', `${item.name} added for quick reorder.`);
                } catch (e) {
                  Alert.alert('Reorder Unavailable', e?.message || 'Could not load verified product.');
                }
              }}
            >
              <Text style={styles.btnText}>Quick Reorder ({item.lastQuantity || 1})</Text>
            </TouchableOpacity>
          )}
        </View>
      ))}

      <Text style={styles.heading}>Active Deliveries ({hub.activeDeliveries?.length || 0})</Text>
      {(hub.activeDeliveries || []).map((ord) => (
        <TouchableOpacity key={ord.id} style={styles.card} onPress={() => navigation.navigate('OrderDetail', { order: ord })}>
          <Text style={styles.title}>Order #{ord.id.slice(-8)} · {ord.status}</Text>
          <Text style={styles.sub}>₹{Number(ord.totalAmount).toLocaleString('en-IN')} · {ord.trackingNumber || 'Awaiting AWB'}</Text>
        </TouchableOpacity>
      ))}

      <Text style={styles.heading}>Refund &amp; Return Tracker ({hub.refundTracking?.length || 0})</Text>
      {(hub.refundTracking || []).map((rf) => (
        <View key={rf.id} style={styles.card}>
          <Text style={styles.title}>{rf.itemName} · {rf.status}</Text>
          <Text style={styles.sub}>Order #{rf.orderId.slice(-8)} · {rf.amount ? `₹${rf.amount}` : 'Pending calculation'}</Text>
        </View>
      ))}
    </ScrollView>
  );
}
