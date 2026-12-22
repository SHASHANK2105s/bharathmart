import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Image,
  StyleSheet,
  RefreshControl,
  Alert,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useCart } from '../context/CartContext';
import { useGstMode, computeGstBreakdown } from '../context/BusinessGstContext';
import { api } from '../api/client';
import { resolveMediaUrl } from '../utils/productImage';

export default function WishlistScreen({ navigation }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const { addToCart } = useCart();
  const { businessMode } = useGstMode();
  const styles = getStyles(theme);

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await api.getWishlist(token);
      setItems(Array.isArray(res) ? res : res?.items || []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleRemove(productId) {
    try {
      await api.removeWishlist(token, productId);
      setItems((prev) => prev.filter((it) => (it.product?.id || it.productId) !== productId));
    } catch (err) {
      Alert.alert('Error', err.message || 'Could not remove item');
    }
  }

  async function handleMoveCart(product) {
    try {
      await addToCart(product, product.moq || 1);
      Alert.alert('Added to Cart', product.name);
    } catch (err) {
      Alert.alert('Cart Error', err.message);
    }
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={items}
        keyExtractor={(it) => it.id || it.productId}
        contentContainerStyle={{ padding: 14, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={theme.blue} />}
        renderItem={({ item }) => {
          const p = item.product || item;
          const gross = Number(p.priceFixed ?? p.priceMin ?? 0);
          const gst = computeGstBreakdown(gross, p.gstRatePercent);
          const thumbUrl = resolveMediaUrl(p.images?.[0]);
          return (
            <TouchableOpacity
              style={styles.card}
              onPress={() => navigation.navigate('ProductDetail', { productId: p.id })}
              activeOpacity={0.9}
            >
              <View style={styles.row}>
                {thumbUrl ? (
                  <Image source={{ uri: thumbUrl }} style={styles.thumb} resizeMode="cover" />
                ) : (
                  <View style={[styles.thumb, { backgroundColor: theme.surface2 }]} />
                )}
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={styles.title} numberOfLines={2}>{p.name}</Text>
                  <Text style={styles.price}>
                    ₹{(businessMode && p.priceFixed != null ? gst.exclGst : gross).toLocaleString('en-IN')}
                  </Text>
                  {businessMode && gross > 0 && (
                    <Text style={styles.gstTag}>Save ₹{gst.gstAmount.toLocaleString('en-IN')} GST ITC</Text>
                  )}
                  <View style={styles.actions}>
                    {p.priceFixed != null && (
                      <TouchableOpacity style={styles.addBtn} onPress={() => handleMoveCart(p)}>
                        <Text style={styles.addBtnText}>Add to Cart</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity style={styles.remBtn} onPress={() => handleRemove(p.id)}>
                      <Text style={styles.remBtnText}>Remove</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          !loading && (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>Your Wishlist is empty</Text>
              <Text style={styles.emptySub}>Tap the heart icon on any product to save it here.</Text>
            </View>
          )
        }
      />
    </View>
  );
}

const getStyles = (theme) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    card: { backgroundColor: theme.surface, borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: theme.border },
    row: { flexDirection: 'row', alignItems: 'center' },
    thumb: { width: 76, height: 76, borderRadius: 10 },
    title: { color: theme.text, fontSize: 14, fontWeight: '700' },
    price: { color: theme.blue, fontSize: 15, fontWeight: '900', marginTop: 4 },
    gstTag: { color: '#059669', fontSize: 10.5, fontWeight: '700', marginTop: 2 },
    actions: { flexDirection: 'row', gap: 8, marginTop: 8 },
    addBtn: { backgroundColor: '#F97316', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
    addBtnText: { color: '#fff', fontWeight: '800', fontSize: 11.5 },
    remBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: theme.border },
    remBtnText: { color: theme.textMuted, fontWeight: '700', fontSize: 11.5 },
    empty: { alignItems: 'center', marginTop: 64 },
    emptyTitle: { color: theme.text, fontSize: 16, fontWeight: '800' },
    emptySub: { color: theme.textMuted, fontSize: 12, marginTop: 4 },
  });
