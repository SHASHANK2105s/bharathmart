import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Image,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Linking,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';
import { resolveMediaUrl } from '../utils/productImage';

export default function SellerStorefrontScreen({ route, navigation }) {
  const { sellerId } = route?.params || {};
  const { token, user } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [seller, setSeller] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!sellerId) {
      setLoading(false);
      return;
    }
    api
      .getSupplierStorefront(sellerId)
      .then((res) => setSeller(res?.seller || res))
      .catch(() => setSeller(null))
      .finally(() => setLoading(false));
  }, [sellerId]);

  async function handleStartChat() {
    if (!token) {
      navigation.navigate('Login');
      return;
    }
    try {
      const conv = await api.startConversation(token, seller.id, seller.products?.[0]?.id);
      navigation.navigate('Chat', { conversationId: conv.id, title: seller.companyName });
    } catch (err) {
      Alert.alert('Chat Error', err.message || 'Could not open chat');
    }
  }

  async function handleCall() {
    try {
      const { maskedNumber } = await api.getMaskedCallNumber(seller.id);
      await Linking.openURL(`tel:${maskedNumber}`);
    } catch {
      Alert.alert('Unavailable', 'Masked call line unavailable right now.');
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.blue} />
      </View>
    );
  }

  if (!seller) {
    return (
      <View style={styles.center}>
        <Text style={{ color: theme.textMuted }}>Supplier storefront unavailable.</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 14, paddingBottom: 36 }}>
      <View style={styles.heroCard}>
        <Text style={styles.company}>{seller.companyName}</Text>
        <Text style={styles.loc}>
          {[seller.city, seller.state].filter(Boolean).join(', ') || 'India'} • {seller.accountType || 'B2B'}
        </Text>
        <View style={styles.badges}>
          {seller.verificationStatus === 'VERIFIED' && <Text style={styles.badge}>✓ Verified Storefront</Text>}
          {seller.gstNo && <Text style={styles.badge}>GSTIN Verified</Text>}
          {seller.trustBadgeTier && seller.trustBadgeTier !== 'NONE' && (
            <Text style={styles.badgeGold}>★ {seller.trustBadgeTier}</Text>
          )}
        </View>
        <View style={styles.ctaRow}>
          <TouchableOpacity style={styles.primaryBtn} onPress={handleStartChat}>
            <Text style={styles.btnText}>Message Supplier</Text>
          </TouchableOpacity>
          {user && (
            <TouchableOpacity style={styles.secondaryBtn} onPress={handleCall}>
              <Text style={styles.secBtnText}>Call Safely</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <Text style={styles.secTitle}>Store Catalog ({seller.products?.length || 0})</Text>
      {(seller.products || []).map((p) => {
        const imgUri = resolveMediaUrl(p.images?.[0]);
        return (
        <TouchableOpacity
          key={p.id}
          style={styles.prodCard}
          onPress={() => navigation.push('ProductDetail', { productId: p.id })}
        >
          {imgUri ? (
            <Image source={{ uri: imgUri }} style={styles.prodImg} resizeMode="cover" />
          ) : (
            <View style={[styles.prodImg, { backgroundColor: theme.surface2 }]} />
          )}
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={styles.prodName} numberOfLines={2}>{p.name}</Text>
            <Text style={styles.prodPrice}>
              ₹{Number(p.priceFixed ?? p.priceMin ?? 0).toLocaleString('en-IN')}
            </Text>
            <Text style={styles.prodMoq}>MOQ: {p.moq || 1} units</Text>
          </View>
        </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const getStyles = (theme) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.bg },
    heroCard: { backgroundColor: '#0F172A', borderRadius: 16, padding: 16, marginBottom: 16 },
    company: { color: '#fff', fontSize: 19, fontWeight: '900' },
    loc: { color: '#CBD5E1', fontSize: 12, marginTop: 4 },
    badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
    badge: { backgroundColor: 'rgba(59,130,246,0.22)', color: '#93C5FD', fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
    badgeGold: { backgroundColor: 'rgba(245,158,11,0.22)', color: '#FCD34D', fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
    ctaRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
    primaryBtn: { flex: 1, backgroundColor: '#F97316', paddingVertical: 11, borderRadius: 10, alignItems: 'center' },
    btnText: { color: '#fff', fontWeight: '800', fontSize: 13 },
    secondaryBtn: { flex: 1, backgroundColor: 'rgba(255,255,255,0.1)', paddingVertical: 11, borderRadius: 10, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
    secBtnText: { color: '#fff', fontWeight: '800', fontSize: 13 },
    secTitle: { color: theme.text, fontSize: 15, fontWeight: '800', marginBottom: 10 },
    prodCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.surface, borderRadius: 12, padding: 10, marginBottom: 8, borderWidth: 1, borderColor: theme.border },
    prodImg: { width: 64, height: 64, borderRadius: 8 },
    prodName: { color: theme.text, fontWeight: '700', fontSize: 13.5 },
    prodPrice: { color: theme.blue, fontWeight: '900', fontSize: 14, marginTop: 3 },
    prodMoq: { color: theme.textMuted, fontSize: 11, marginTop: 2 },
  });
