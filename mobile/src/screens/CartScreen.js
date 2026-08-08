import React, { useEffect } from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet, Image } from 'react-native';
import { useCart } from '../context/CartContext';

export default function CartScreen({ navigation }) {
  const { items, refresh, updateQty, removeItem } = useCart();

  useEffect(() => {
    refresh();
  }, [refresh]);

  const total = items.reduce((sum, item) => sum + item.qty * (item.Product?.priceMin || 0), 0);

  return (
    <View style={styles.container}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 12 }}
        renderItem={({ item }) => (
          <View style={styles.row}>
            {item.Product?.images?.[0] && <Image source={{ uri: item.Product.images[0] }} style={styles.image} />}
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{item.Product?.name}</Text>
              <Text style={styles.price}>₹{item.Product?.priceMin} x {item.qty}</Text>
              <View style={styles.qtyRow}>
                <TouchableOpacity onPress={() => updateQty(item.id, Math.max(1, item.qty - 1))} style={styles.qtyButton}>
                  <Text style={styles.qtyButtonText}>-</Text>
                </TouchableOpacity>
                <Text style={styles.qtyValue}>{item.qty}</Text>
                <TouchableOpacity onPress={() => updateQty(item.id, item.qty + 1)} style={styles.qtyButton}>
                  <Text style={styles.qtyButtonText}>+</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => removeItem(item.id)}>
                  <Text style={styles.remove}>Remove</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
        ListEmptyComponent={<Text style={styles.empty}>Your cart is empty.</Text>}
      />

      {items.length > 0 && (
        <View style={styles.footer}>
          <Text style={styles.total}>Total: ₹{total.toLocaleString('en-IN')}</Text>
          <TouchableOpacity style={styles.checkoutButton} onPress={() => navigation.navigate('Checkout')}>
            <Text style={styles.checkoutText}>Proceed to Checkout</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F7F8FA' },
  row: { flexDirection: 'row', backgroundColor: '#fff', borderRadius: 12, padding: 12, marginBottom: 10 },
  image: { width: 64, height: 64, borderRadius: 8, marginRight: 12 },
  name: { fontWeight: '700', color: '#1F2430' },
  price: { color: '#1A3FA0', marginTop: 2 },
  qtyRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 10 },
  qtyButton: { backgroundColor: '#F7F8FA', width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  qtyButtonText: { fontWeight: '700', color: '#1A3FA0' },
  qtyValue: { fontWeight: '600' },
  remove: { color: '#E63946', marginLeft: 'auto', fontWeight: '600' },
  empty: { textAlign: 'center', marginTop: 40, color: '#6B7280' },
  footer: { padding: 16, backgroundColor: '#fff', borderTopWidth: 1, borderColor: '#E1E4EA' },
  total: { fontWeight: '800', fontSize: 16, marginBottom: 10, color: '#1F2430' },
  checkoutButton: { backgroundColor: '#E63946', borderRadius: 12, padding: 14, alignItems: 'center' },
  checkoutText: { color: '#fff', fontWeight: '700' },
});
