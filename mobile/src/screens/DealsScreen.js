import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Image,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { api } from '../api/client';
import { useTheme } from '../context/ThemeContext';
import { useCart } from '../context/CartContext';
import { DealsIcon, StarIcon, TruckIcon } from '../components/AppIcons';

export default function DealsScreen({ navigation }) {
  const { theme } = useTheme();
  const { addToCart } = useCart();
  const styles = getStyles(theme);

  const [deals, setDeals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  async function loadDeals() {
    try {
      const data = await api.getDeals();
      setDeals(data || []);
    } catch {
      // Fallback
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadDeals();
  }, []);

  if (loading) {
    return (
      <View style={[styles.container, styles.center]}>
        <ActivityIndicator size="large" color={theme.blue} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Deals Header Banner */}
      <View style={styles.dealsBanner}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <DealsIcon size={24} color="#FF9900" />
          <Text style={styles.bannerTitle}>Amazon-Style Lightning Deals</Text>
        </View>
        <Text style={styles.bannerSub}>
          Limited-time wholesale and retail price cuts from verified suppliers.
        </Text>
        <View style={styles.timerBadge}>
          <Text style={styles.timerText}>⏳ Refreshes Daily at 12:00 AM IST</Text>
        </View>
      </View>

      <FlatList
        data={deals}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 12 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadDeals();
            }}
          />
        }
        renderItem={({ item, index }) => {
          const discountPct = 25 + ((index * 7) % 25);
          const claimedPct = 60 + ((index * 9) % 35);
          const dealPrice = item.priceFixed || item.priceMin || 999;
          const origPrice = Math.round(dealPrice * (1 + discountPct / 100));

          return (
            <TouchableOpacity
              style={styles.dealCard}
              onPress={() => navigation.navigate('ProductDetail', { productId: item.id })}
              activeOpacity={0.88}
            >
              <View style={styles.imageWrap}>
                {item.images?.[0] ? (
                  <Image source={{ uri: item.images[0] }} style={styles.image} resizeMode="cover" />
                ) : (
                  <View style={[styles.image, { backgroundColor: theme.surface2 }]} />
                )}
                <View style={styles.discountPill}>
                  <Text style={styles.discountText}>{discountPct}% OFF</Text>
                </View>
              </View>

              <View style={styles.details}>
                <Text style={styles.dealTag}>LIGHTNING DEAL</Text>
                <Text style={styles.name} numberOfLines={2}>
                  {item.name}
                </Text>

                <View style={styles.priceRow}>
                  <Text style={styles.dealPrice}>₹{dealPrice.toLocaleString('en-IN')}</Text>
                  <Text style={styles.origPrice}>₹{origPrice.toLocaleString('en-IN')}</Text>
                </View>

                {/* Claimed progress bar */}
                <View style={styles.claimedBarBg}>
                  <View style={[styles.claimedBarFill, { width: `${claimedPct}%` }]} />
                </View>
                <Text style={styles.claimedText}>{claimedPct}% claimed</Text>

                <View style={styles.shippingBadge}>
                  <TruckIcon size={12} color="#059669" />
                  <Text style={styles.shippingText}>FREE Prime 1-Day Delivery</Text>
                </View>

                <TouchableOpacity
                  style={styles.addToCartBtn}
                  onPress={() => {
                    addToCart(item, 1);
                    navigation.navigate('Cart');
                  }}
                >
                  <Text style={styles.addToCartBtnText}>Add Deal to Cart</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          <View style={styles.center}>
            <Text style={styles.emptyText}>No active lightning deals right now. Check back soon!</Text>
          </View>
        }
      />
    </View>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
    dealsBanner: {
      backgroundColor: theme.mode === 'dark' ? '#1F132B' : '#FFF7ED',
      padding: 16,
      borderBottomWidth: 1,
      borderColor: theme.border,
    },
    bannerTitle: {
      fontSize: 17,
      fontWeight: '900',
      color: theme.text,
      marginLeft: 8,
    },
    bannerSub: {
      fontSize: 12,
      color: theme.textMuted,
      marginTop: 4,
    },
    timerBadge: {
      alignSelf: 'flex-start',
      backgroundColor: '#E63946',
      paddingVertical: 3,
      paddingHorizontal: 8,
      borderRadius: 4,
      marginTop: 8,
    },
    timerText: {
      color: '#FFFFFF',
      fontSize: 10,
      fontWeight: '900',
    },
    dealCard: {
      flexDirection: 'row',
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 12,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    imageWrap: {
      position: 'relative',
      width: 110,
      height: 120,
    },
    image: {
      width: '100%',
      height: '100%',
      borderRadius: 10,
    },
    discountPill: {
      position: 'absolute',
      top: 6,
      left: 6,
      backgroundColor: '#E63946',
      paddingVertical: 2,
      paddingHorizontal: 6,
      borderRadius: 4,
    },
    discountText: {
      color: '#FFFFFF',
      fontSize: 10,
      fontWeight: '900',
    },
    details: {
      flex: 1,
      marginLeft: 12,
      justifyContent: 'space-between',
    },
    dealTag: {
      fontSize: 9.5,
      fontWeight: '900',
      color: '#FF9900',
      letterSpacing: 0.5,
    },
    name: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.text,
      marginTop: 2,
    },
    priceRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 6,
      marginTop: 4,
    },
    dealPrice: {
      fontSize: 16,
      fontWeight: '900',
      color: theme.blue,
    },
    origPrice: {
      fontSize: 12,
      color: theme.textMuted,
      textDecorationLine: 'line-through',
    },
    claimedBarBg: {
      height: 4,
      backgroundColor: theme.surface2,
      borderRadius: 2,
      overflow: 'hidden',
      marginTop: 6,
    },
    claimedBarFill: {
      height: 4,
      backgroundColor: '#E63946',
      borderRadius: 2,
    },
    claimedText: {
      fontSize: 9.5,
      color: theme.textMuted,
      marginTop: 2,
    },
    shippingBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginTop: 4,
    },
    shippingText: {
      fontSize: 10,
      fontWeight: '700',
      color: '#059669',
    },
    addToCartBtn: {
      backgroundColor: theme.blue,
      borderRadius: 8,
      paddingVertical: 7,
      alignItems: 'center',
      marginTop: 8,
    },
    addToCartBtnText: {
      color: '#FFFFFF',
      fontSize: 11.5,
      fontWeight: '800',
    },
    emptyText: {
      color: theme.textMuted,
      fontSize: 13,
      textAlign: 'center',
    },
  });
}

