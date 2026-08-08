import React, { useEffect, useState } from 'react';
import { View, Text, Image, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

export default function ProductDetailScreen({ route, navigation }) {
  const { productId } = route.params;
  const { user, token } = useAuth();
  const { addToCart } = useCart();

  const [product, setProduct] = useState(null);
  const [related, setRelated] = useState([]);
  const [alsoViewed, setAlsoViewed] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [p, rel, viewed] = await Promise.all([
          api.getProduct(productId),
          api.relatedProducts(productId),
          token ? api.forMeRecommendations(token) : Promise.resolve([]),
        ]);
        setProduct(p);
        setRelated(rel);
        setAlsoViewed(viewed);
      } catch (err) {
        Alert.alert('Error', err.message);
      } finally {
        setLoading(false);
      }
    })();
  }, [productId]);

  async function handleChat() {
    try {
      const convo = await api.startConversation(token, product.sellerId, product.id);
      navigation.navigate('Chat', { conversationId: convo.id, title: product.seller?.companyName || 'Seller' });
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  async function handleAddToCart() {
    try {
      await addToCart(product, product.moq || 1);
      Alert.alert('Added to cart', `${product.name} (qty ${product.moq || 1})`);
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  if (loading || !product) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#1A3FA0" />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container}>
      {product.images?.[0] && <Image source={{ uri: product.images[0] }} style={styles.hero} />}

      <View style={styles.section}>
        <Text style={styles.title}>{product.name}</Text>
        <Text style={styles.price}>₹{product.priceMin} - ₹{product.priceMax}</Text>
        <Text style={styles.moq}>MOQ: {product.moq} units</Text>
        <Text style={styles.description}>{product.description}</Text>

        {product.seller && (
          <View style={styles.sellerCard}>
            <Text style={styles.sellerName}>{product.seller.companyName}</Text>
            <Text style={styles.sellerBadge}>
              {product.seller.membershipTier === 'FREE' ? 'Standard Seller' : `${product.seller.membershipTier.toUpperCase()} Verified Seller`}
            </Text>
          </View>
        )}

        <View style={styles.actionRow}>
          <TouchableOpacity style={styles.ctaPrimary} onPress={() => Alert.alert('Get Best Price', 'Inquiry sent to seller!')}>
            <Text style={styles.ctaPrimaryText}>Get Best Price</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.ctaSecondary} onPress={handleChat}>
            <Text style={styles.ctaSecondaryText}>Chat with Seller</Text>
          </TouchableOpacity>
        </View>

        {user?.role === 'BUYER' && (
          <TouchableOpacity style={styles.addToCart} onPress={handleAddToCart}>
            <Text style={styles.addToCartText}>Add to Cart (Buy Now)</Text>
          </TouchableOpacity>
        )}
      </View>

      <RecommendationRow title="Related Products" items={related} navigation={navigation} />
      <RecommendationRow title="Recommended For You" items={alsoViewed} navigation={navigation} />
    </ScrollView>
  );
}

function RecommendationRow({ title, items, navigation }) {
  if (!items || items.length === 0) return null;
  return (
    <View style={styles.recSection}>
      <Text style={styles.recTitle}>{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {items.map((item) => (
          <TouchableOpacity
            key={item.id}
            style={styles.recCard}
            onPress={() => navigation.push('ProductDetail', { productId: item.id })}
          >
            {item.images?.[0] && <Image source={{ uri: item.images[0] }} style={styles.recImage} />}
            <Text numberOfLines={2} style={styles.recCardTitle}>{item.name}</Text>
            <Text style={styles.recCardPrice}>₹{item.priceMin}+</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F7F8FA' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  hero: { width: '100%', height: 220 },
  section: { padding: 16, backgroundColor: '#fff' },
  title: { fontSize: 20, fontWeight: '800', color: '#1F2430', marginBottom: 6 },
  price: { fontSize: 18, fontWeight: '700', color: '#1A3FA0' },
  moq: { color: '#6B7280', marginBottom: 10 },
  description: { color: '#1F2430', marginBottom: 14, lineHeight: 20 },
  sellerCard: { backgroundColor: '#F7F8FA', padding: 12, borderRadius: 12, marginBottom: 14 },
  sellerName: { fontWeight: '700', color: '#1F2430' },
  sellerBadge: { color: '#6C3EC9', fontWeight: '600', marginTop: 2 },
  actionRow: { flexDirection: 'row', gap: 10 },
  ctaPrimary: { flex: 1, backgroundColor: '#E63946', borderRadius: 12, padding: 14, alignItems: 'center' },
  ctaPrimaryText: { color: '#fff', fontWeight: '700' },
  ctaSecondary: { flex: 1, borderColor: '#6C3EC9', borderWidth: 1.5, borderRadius: 12, padding: 14, alignItems: 'center' },
  ctaSecondaryText: { color: '#6C3EC9', fontWeight: '700' },
  addToCart: { marginTop: 10, backgroundColor: '#1A3FA0', borderRadius: 12, padding: 14, alignItems: 'center' },
  addToCartText: { color: '#fff', fontWeight: '700' },
  recSection: { padding: 16 },
  recTitle: { fontWeight: '800', fontSize: 16, marginBottom: 10, color: '#1F2430' },
  recCard: { width: 130, marginRight: 12, backgroundColor: '#fff', borderRadius: 12, padding: 8 },
  recImage: { width: '100%', height: 80, borderRadius: 8, marginBottom: 6 },
  recCardTitle: { fontSize: 12, fontWeight: '600', color: '#1F2430' },
  recCardPrice: { fontSize: 12, color: '#1A3FA0', fontWeight: '700', marginTop: 2 },
});
