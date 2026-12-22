import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, TextInput } from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { ShieldIcon, TruckIcon } from './AppIcons';

export default function MobileBuyBox({ product, onWinnerLoaded }) {
  const { user, token } = useAuth();
  const { addToCart } = useCart();

  const [buyBox, setBuyBox] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showOtherOffers, setShowOtherOffers] = useState(false);
  const [showOfferForm, setShowOfferForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Seller offer form
  const [offerPrice, setOfferPrice] = useState('');
  const [offerStock, setOfferStock] = useState('10');
  const [offerSpeed, setOfferSpeed] = useState('STANDARD');

  useEffect(() => {
    loadBuyBox();
  }, [product.id]);

  async function loadBuyBox() {
    try {
      const data = await api.getBuyBox(product.id);
      setBuyBox(data);
      onWinnerLoaded?.(data?.winner || null);
    } catch {
      onWinnerLoaded?.(null);
      // Graceful fallback if endpoint unreachable or no offers
    } finally {
      setLoading(false);
    }
  }

  async function handleBuyFromCandidate(cand) {
    try {
      const offerData = cand.isListingCreator
        ? null
        : {
            id: cand.id,
            price: cand.price,
            sellerId: cand.sellerId,
            sellerName: cand.sellerName,
            stock: cand.stock,
            deliverySpeed: cand.deliverySpeed,
            shippingFee: cand.shippingFee,
          };
      await addToCart(product, 1, undefined, offerData?.id);
      Alert.alert(
        'Added to Cart',
        `${product.name} (from ${cand.sellerName} at ₹${cand.price.toLocaleString('en-IN')})`
      );
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  async function handleSubmitOffer() {
    const priceNum = Number(offerPrice);
    if (!priceNum || priceNum <= 0) {
      Alert.alert('Invalid Price', 'Please enter a valid selling price.');
      return;
    }
    setSubmitting(true);
    try {
      await api.listOffer(token, product.id, {
        price: priceNum,
        stock: Number(offerStock) || 1,
        deliverySpeed: offerSpeed,
      });
      Alert.alert('Offer Published', 'Your competitive offer is live on BharathMart multi-seller catalog!');
      setShowOfferForm(false);
      setOfferPrice('');
      loadBuyBox();
    } catch (err) {
      Alert.alert('Failed to publish offer', err.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="small" color="#059669" />
        <Text style={styles.loadingText}>Evaluating lowest verified seller offers…</Text>
      </View>
    );
  }

  if (!buyBox || !buyBox.winner) return null;

  const winner = buyBox.winner;
  const isSeller = user?.role === 'SELLER';

  return (
    <View style={styles.wrapper}>
      {/* ================= Buy Box Winner Banner Card ================= */}
      <View style={styles.card}>
        <View style={styles.badgeRow}>
          <View style={styles.bestOfferPill}>
            <Text style={styles.bestOfferPillText}>🏆  BUY BOX BEST OFFER</Text>
          </View>
          {buyBox.totalSellers > 1 && (
            <Text style={styles.sellerCountText}>{buyBox.totalSellers} Verified Sellers Competing</Text>
          )}
        </View>

        <View style={styles.priceRow}>
          <Text style={styles.winnerPrice}>₹{winner.price.toLocaleString('en-IN')}</Text>
          {winner.shippingFee > 0 ? (
            <Text style={styles.shippingFeeText}>+ ₹{winner.shippingFee} delivery</Text>
          ) : (
            <View style={styles.freeDeliveryBadge}>
              <Text style={styles.freeDeliveryText}>FREE Delivery</Text>
            </View>
          )}
        </View>

        {winner.savingsVsHighest > 0 && (
          <Text style={styles.savingsText}>
            Save ₹{winner.savingsVsHighest.toLocaleString('en-IN')} vs highest competitor offer
          </Text>
        )}

        <View style={styles.sellerRow}>
          <Text style={styles.sellerLabel}>Sold by:</Text>
          <Text style={styles.sellerName}>{winner.sellerName}</Text>
          {winner.trustBadgeTier !== 'NONE' && (
            <View style={styles.trustBadge}>
              <Text style={styles.trustBadgeText}>🛡️ {winner.trustBadgeTier}</Text>
            </View>
          )}
        </View>

        <View style={styles.deliveryRow}>
          <TruckIcon size={14} color="#059669" />
          <Text style={styles.deliveryText}>
            Fulfillment: <Text style={{ fontWeight: '700' }}>{winner.deliverySpeed}</Text> delivery
          </Text>
        </View>

        {/* Big Amazon Green / Gold Buy Button */}
        <TouchableOpacity
          style={styles.buyWinnerBtn}
          onPress={() => handleBuyFromCandidate(winner)}
        >
          <Text style={styles.buyWinnerBtnText}>
            Buy from Best Seller (₹{winner.price.toLocaleString('en-IN')})
          </Text>
        </TouchableOpacity>

        {/* Toggle Competitors */}
        {buyBox.otherOffers && buyBox.otherOffers.length > 0 && (
          <TouchableOpacity
            style={styles.otherOffersToggle}
            onPress={() => setShowOtherOffers(!showOtherOffers)}
          >
            <Text style={styles.otherOffersToggleText}>
              {showOtherOffers
                ? '▲ Hide Other Sellers'
                : `▼ Other sellers from ₹${buyBox.lowestPrice.toLocaleString('en-IN')} (${buyBox.otherOffers.length})`}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* ================= Other Competing Sellers List ================= */}
      {showOtherOffers && buyBox.otherOffers && buyBox.otherOffers.length > 0 && (
        <View style={styles.competitorsCard}>
          <Text style={styles.competitorsTitle}>COMPARE ALL VERIFIED OFFERS</Text>
          {buyBox.otherOffers.map((off) => (
            <View key={off.id} style={styles.competitorRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.competitorPrice}>
                  ₹{off.price.toLocaleString('en-IN')}{' '}
                  <Text style={styles.priceDiff}>(+₹{off.priceDifference})</Text>
                </Text>
                <Text style={styles.competitorSeller}>
                  {off.sellerName} · ★ {off.sellerRating || 4.2} · {off.deliverySpeed}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.compAddBtn}
                onPress={() => handleBuyFromCandidate(off)}
              >
                <Text style={styles.compAddBtnText}>Add</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      {/* ================= "Have one to sell?" (Sellers) ================= */}
      {isSeller && (
        <View style={styles.sellYoursCard}>
          <View style={styles.sellYoursHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sellYoursTitle}>🏷️ Have this product in stock?</Text>
              <Text style={styles.sellYoursSubtitle}>
                Sell yours on BharathMart without creating a duplicate listing.
              </Text>
            </View>
            <TouchableOpacity
              style={styles.sellYoursBtn}
              onPress={() => setShowOfferForm(!showOfferForm)}
            >
              <Text style={styles.sellYoursBtnText}>{showOfferForm ? 'Close' : 'List Offer'}</Text>
            </TouchableOpacity>
          </View>

          {showOfferForm && (
            <View style={styles.offerForm}>
              <Text style={styles.formLabel}>Your Selling Price (₹)</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. 1399"
                keyboardType="numeric"
                value={offerPrice}
                onChangeText={setOfferPrice}
              />

              <Text style={styles.formLabel}>Available Stock Count</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. 20"
                keyboardType="numeric"
                value={offerStock}
                onChangeText={setOfferStock}
              />

              <TouchableOpacity
                style={styles.submitOfferBtn}
                onPress={handleSubmitOffer}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.submitOfferBtnText}>Publish Offer to Buy Box</Text>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginVertical: 10,
  },
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    backgroundColor: '#ECFDF5',
    borderRadius: 10,
  },
  loadingText: {
    fontSize: 12,
    color: '#065F46',
    fontWeight: '600',
  },
  card: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderColor: '#10B981',
    borderRadius: 14,
    padding: 14,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    flexWrap: 'wrap',
    gap: 6,
  },
  bestOfferPill: {
    backgroundColor: '#059669',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  bestOfferPillText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  sellerCountText: {
    fontSize: 11,
    color: '#4B5563',
    fontWeight: '600',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  winnerPrice: {
    fontSize: 24,
    fontWeight: '900',
    color: '#047857',
  },
  shippingFeeText: {
    fontSize: 12,
    color: '#4B5563',
  },
  freeDeliveryBadge: {
    backgroundColor: '#D1FAE5',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  freeDeliveryText: {
    color: '#047857',
    fontSize: 11,
    fontWeight: '700',
  },
  savingsText: {
    fontSize: 11,
    color: '#047857',
    fontWeight: '700',
    marginTop: 2,
  },
  sellerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    flexWrap: 'wrap',
  },
  sellerLabel: {
    fontSize: 12,
    color: '#6B7280',
  },
  sellerName: {
    fontSize: 13,
    fontWeight: '800',
    color: '#111827',
  },
  trustBadge: {
    backgroundColor: '#E0E7FF',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  trustBadgeText: {
    fontSize: 10,
    color: '#3730A3',
    fontWeight: '700',
  },
  deliveryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  deliveryText: {
    fontSize: 11,
    color: '#374151',
  },
  buyWinnerBtn: {
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 12,
    elevation: 2,
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
  },
  buyWinnerBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '800',
  },
  otherOffersToggle: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#A7F3D0',
    alignItems: 'center',
  },
  otherOffersToggleText: {
    color: '#065F46',
    fontSize: 12,
    fontWeight: '700',
  },
  competitorsCard: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    padding: 12,
    marginTop: 8,
  },
  competitorsTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#6B7280',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  competitorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  competitorPrice: {
    fontSize: 14,
    fontWeight: '800',
    color: '#111827',
  },
  priceDiff: {
    fontSize: 11,
    color: '#9CA3AF',
    fontWeight: '400',
  },
  competitorSeller: {
    fontSize: 11,
    color: '#4B5563',
    marginTop: 2,
  },
  compAddBtn: {
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  compAddBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#111827',
  },
  sellYoursCard: {
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    borderRadius: 12,
    padding: 12,
    marginTop: 8,
  },
  sellYoursHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sellYoursTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1E1B4B',
  },
  sellYoursSubtitle: {
    fontSize: 11,
    color: '#4338CA',
    marginTop: 2,
  },
  sellYoursBtn: {
    backgroundColor: '#4F46E5',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  sellYoursBtnText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
  },
  offerForm: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#C7D2FE',
  },
  formLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#312E81',
    marginBottom: 4,
    marginTop: 6,
  },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 13,
    color: '#111827',
  },
  submitOfferBtn: {
    backgroundColor: '#4338CA',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 10,
  },
  submitOfferBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
  },
});


