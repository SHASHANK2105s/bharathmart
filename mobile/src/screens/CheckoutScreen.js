import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { useCart } from '../context/CartContext';

// NOTE: This calls the mock payment adapter on the backend (see order.routes.ts),
// so checkout completes instantly with no real charge. Once the backend is
// switched to Razorpay/Stripe, replace the direct checkout() call below with:
//   1. api call to /api/orders/checkout to get a payment order
//   2. open the Razorpay/Stripe React Native SDK checkout sheet with that order
//   3. on success, confirm the payment with your gateway's verification step
export default function CheckoutScreen({ navigation }) {
  const { items, checkout } = useCart();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const total = items.reduce((sum, item) => sum + item.qty * (item.Product?.priceMin || 0), 0);

  async function handlePay() {
    setBusy(true);
    try {
      await checkout();
      setDone(true);
    } catch (err) {
      Alert.alert('Checkout failed', err.message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <View style={styles.center}>
        <Text style={styles.successTitle}>Order Placed!</Text>
        <Text style={styles.successSub}>The seller has been notified and will ship your order.</Text>
        <TouchableOpacity style={styles.homeButton} onPress={() => navigation.popToTop()}>
          <Text style={styles.homeButtonText}>Back to Home</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>Order Summary</Text>
      {items.map((item) => (
        <View key={item.id} style={styles.line}>
          <Text style={styles.lineName}>{item.Product?.name} x {item.qty}</Text>
          <Text style={styles.lineAmount}>₹{(item.qty * (item.Product?.priceMin || 0)).toLocaleString('en-IN')}</Text>
        </View>
      ))}
      <View style={styles.divider} />
      <View style={styles.line}>
        <Text style={styles.totalLabel}>Total</Text>
        <Text style={styles.totalAmount}>₹{total.toLocaleString('en-IN')}</Text>
      </View>

      <TouchableOpacity style={styles.payButton} onPress={handlePay} disabled={busy}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.payButtonText}>Pay & Place Order</Text>}
      </TouchableOpacity>
      <Text style={styles.note}>Payments are currently in test mode — no real charge will occur.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff', padding: 20 },
  heading: { fontSize: 18, fontWeight: '800', marginBottom: 16, color: '#1F2430' },
  line: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
  lineName: { color: '#1F2430' },
  lineAmount: { color: '#1F2430', fontWeight: '600' },
  divider: { height: 1, backgroundColor: '#E1E4EA', marginVertical: 12 },
  totalLabel: { fontWeight: '800', fontSize: 16 },
  totalAmount: { fontWeight: '800', fontSize: 16, color: '#1A3FA0' },
  payButton: { backgroundColor: '#E63946', borderRadius: 12, padding: 16, alignItems: 'center', marginTop: 24 },
  payButtonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  note: { textAlign: 'center', color: '#6B7280', fontSize: 12, marginTop: 12 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  successTitle: { fontSize: 22, fontWeight: '800', color: '#1A3FA0', marginBottom: 8 },
  successSub: { color: '#6B7280', textAlign: 'center', marginBottom: 24 },
  homeButton: { backgroundColor: '#1A3FA0', borderRadius: 12, padding: 14, paddingHorizontal: 24 },
  homeButtonText: { color: '#fff', fontWeight: '700' },
});
