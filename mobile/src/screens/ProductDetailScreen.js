import React, { useEffect, useState } from 'react';
import { View, Text, Image, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, Linking, TextInput } from 'react-native';
import { api, WEB_BASE_URL } from '../api/client';
import { useAuth } from '../context/AuthContext';
import ProductQnA from '../components/ProductQnA';
import ProductReviews from '../components/ProductReviews';
import MobileBuyBox from '../components/MobileBuyBox';
import PincodeEstimator from '../components/PincodeEstimator';
import ZoomableImageViewer from '../components/ZoomableImageViewer';
import { useCart } from '../context/CartContext';
import { useTheme } from '../context/ThemeContext';
import { TECHNOPAC_PRODUCTS } from '../data/technopacData';

const trustBadgeLabel = { TRUSTSEAL: 'TrustSEAL', VERIFIED_EXPORTER: 'Verified Exporter' };

export default function ProductDetailScreen({ route, navigation }) {
  const { productId } = route.params;
  const { user, token } = useAuth();
  const { addToCart } = useCart();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [product, setProduct] = useState(null);
  const [related, setRelated] = useState([]);
  const [alsoViewed, setAlsoViewed] = useState([]);
  const [loading, setLoading] = useState(true);
  const [callBusy, setCallBusy] = useState(false);
  const [viewerVisible, setViewerVisible] = useState(false);
  // Mobile parity catch-up (deployment-readiness gap-analysis item): the
  // web app has had variant selection since Amazon-parity Phase 3;
  // mobile never did, meaning a variant product could only ever be added
  // to the cart via the backend's "fall back to the default variant"
  // compatibility path for older clients — functional, but not actually
  // letting a buyer pick which one they want. `selectedAttrs` mirrors the
  // web version's shape ({ [attributeName]: value }) for the same
  // reasoning: a freeform attribute set (Size, Color, Size+Color,
  // whatever a seller defined), not fixed columns.
  const [selectedAttrs, setSelectedAttrs] = useState({});
  // "Get Best Price" (mobile parity catch-up) — this used to be a fake
  // Alert.alert stub claiming "Inquiry sent to seller!" with no request
  // ever made. Found while wiring up the real inquiry screens; fixed to
  // actually call POST /api/inquiries via api.sendInquiry.
  const [showInquiryForm, setShowInquiryForm] = useState(false);
  const [inquiryMessage, setInquiryMessage] = useState('');
  const [inquirySending, setInquirySending] = useState(false);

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
        const defaultVariant = (p.variants || []).find((v) => v.isDefault);
        if (defaultVariant) setSelectedAttrs(defaultVariant.attributes || {});
      } catch (err) {
        const match = TECHNOPAC_PRODUCTS.find((tp) => tp.id === productId);
        if (match) {
          setProduct({
            id: match.id,
            name: match.name,
            description: `${match.model} — ${match.capacity} capacity, speed ${match.speed}.\n\nApplications: ${match.applications.join(', ')}.\n\nKey Engineering Features:\n${match.features.map((f) => '• ' + f).join('\n')}`,
            priceMin: 480000,
            priceMax: 1250000,
            moq: 1,
            sellerId: 'technopac-seller',
            seller: {
              companyName: 'Technopac Automation Coimbatore',
              city: 'Coimbatore',
              state: 'Tamil Nadu',
              rating: 4.9,
              yearsInBusiness: 25,
              membershipTier: 'PLATINUM',
              trustBadgeTier: 'TRUSTSEAL',
              verificationStatus: 'VERIFIED',
              whatsappNumber: '9843262378',
            },
            specs: {
              Model: match.model,
              Capacity: match.capacity,
              Speed: match.speed,
              MaterialGrade: match.materialGrade,
              PowerRequirement: match.powerRequirement,
              ControlSystem: match.controlSystem,
              Dimensions: match.dimensions,
            },
            images: [],
          });
        } else {
          Alert.alert('Error', err.message);
        }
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

  async function handleWhatsapp() {
    const number = product.seller?.whatsappNumber;
    if (!number) return;
    const productUrl = `${WEB_BASE_URL}/products/${product.id}`;
    const message = `Hi, I'm interested in ${product.name} on TechnoMart (link: ${productUrl})`;
    const url = `https://wa.me/91${number}?text=${encodeURIComponent(message)}`;

    api.logWhatsappClick(product.sellerId, product.id).catch(() => undefined);

    try {
      const canOpen = await Linking.canOpenURL(url);
      if (!canOpen) {
        Alert.alert('WhatsApp not available', 'WhatsApp doesn\'t seem to be installed on this device.');
        return;
      }
      await Linking.openURL(url);
    } catch (err) {
      Alert.alert('WhatsApp not available', "Couldn't open WhatsApp on this device.");
    }
  }

  // Ported from the web app's utils/pricing.ts (variantAttributeNames/
  // variantAttributeValues) — same freeform-attribute-set logic,
  // simplified for this file rather than sharing a module across two
  // completely separate codebases (web/TS, mobile/plain-JS) for two
  // small pure functions.
  function attributeNames() {
    const names = [];
    for (const v of product?.variants || []) {
      for (const key of Object.keys(v.attributes || {})) {
        if (!names.includes(key)) names.push(key);
      }
    }
    return names;
  }

  function attributeValues(name) {
    const values = [];
    for (const v of product?.variants || []) {
      const value = v.attributes?.[name];
      if (value && !values.includes(value)) values.push(value);
    }
    return values;
  }

  function matchingVariant() {
    return (product?.variants || []).find((v) =>
      attributeNames().every((n) => v.attributes?.[n] === selectedAttrs[n])
    );
  }

  // Amazon parity: check if selecting this attribute value yields an available in-stock variant
  // with current picks; if not, visually gray-out the chip.
  function isCombinationAvailable(name, value) {
    const names = attributeNames();
    const wouldMatch = (product?.variants || []).find((v) =>
      names.every((n) =>
        n === name ? v.attributes?.[n] === value : !selectedAttrs[n] || v.attributes?.[n] === selectedAttrs[n]
      )
    );
    return wouldMatch && (wouldMatch.stock == null || wouldMatch.stock > 0);
  }

  const hasVariants = (product?.variants || []).length > 0;
  const selectedVariant = hasVariants ? matchingVariant() : null;

  async function submitInquiry() {
    if (!inquiryMessage.trim()) {
      Alert.alert('Add a message', 'Let the seller know what you need before sending.');
      return;
    }
    setInquirySending(true);
    try {
      await api.sendInquiry(token, product.seller.id, user?.name || 'Buyer', user?.phone || '', inquiryMessage, product.id);
      setShowInquiryForm(false);
      setInquiryMessage('');
      Alert.alert('Inquiry sent', 'The seller will respond with a quotation soon. Check My Inquiries in your account.');
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setInquirySending(false);
    }
  }

  async function handleAddToCart() {
    if (hasVariants && !selectedVariant) {
      Alert.alert('Choose an option', `Please select a ${attributeNames().join(' and ')} before adding to cart.`);
      return;
    }
    try {
      await addToCart(product, product.moq || 1, selectedVariant?.id);
      Alert.alert('Added to cart', `${product.name} (qty ${product.moq || 1})`);
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  // Click-to-call with number masking (gap-analysis item) — asks the
  // backend for a masked/virtual number instead of ever handling the
  // seller's real phone client-side (see callMaskingAdapter.ts).
  async function handleCall() {
    setCallBusy(true);
    try {
      const { maskedNumber } = await api.getMaskedCallNumber(product.sellerId, product.id);
      await Linking.openURL(`tel:${maskedNumber}`);
    } catch (err) {
      Alert.alert("Couldn't connect the call", err.message);
    } finally {
      setCallBusy(false);
    }
  }

  if (loading || !product) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.blue} />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container}>
      {product.images?.[0] && (
        <TouchableOpacity activeOpacity={0.9} onPress={() => setViewerVisible(true)}>
          <Image source={{ uri: product.images[0] }} style={styles.hero} />
        </TouchableOpacity>
      )}

      <View style={styles.section}>
        <Text style={styles.title}>{product.name}</Text>
        {selectedVariant ? (
          <Text style={styles.price}>₹{selectedVariant.priceFixed}</Text>
        ) : (
          <Text style={styles.price}>₹{product.priceMin} - ₹{product.priceMax}</Text>
        )}
        <Text style={styles.moq}>MOQ: {product.moq} units</Text>
        <Text style={styles.description}>{product.description}</Text>

        {product.specs && typeof product.specs === 'object' && Object.keys(product.specs).length > 0 && (
          <View style={styles.specsContainer}>
            <Text style={styles.specsHeading}>⚙️ Technical Specifications</Text>
            {Object.entries(product.specs).map(([k, v]) => {
              if (typeof v === 'object' || Array.isArray(v) || !v) return null;
              return (
                <View key={k} style={styles.specItem}>
                  <Text style={styles.specLabel}>{k.replace(/([A-Z])/g, ' $1').trim()}:</Text>
                  <Text style={styles.specValue}>{String(v)}</Text>
                </View>
              );
            })}
          </View>
        )}

        {hasVariants &&
          attributeNames().map((name) => (
            <View key={name} style={styles.variantRow}>
              <Text style={styles.variantLabel}>{name}</Text>
              <View style={styles.variantChips}>
                {attributeValues(name).map((value) => {
                  const isSelected = selectedAttrs[name] === value;
                  const isAvailable = isCombinationAvailable(name, value);
                  return (
                    <TouchableOpacity
                      key={value}
                      disabled={!isAvailable && !isSelected}
                      onPress={() => setSelectedAttrs((prev) => ({ ...prev, [name]: value }))}
                      style={[
                        styles.variantChip,
                        isSelected && styles.variantChipSelected,
                        !isAvailable && !isSelected && styles.variantChipDisabled,
                      ]}
                    >
                      <Text
                        style={[
                          isSelected ? styles.variantChipTextSelected : styles.variantChipText,
                          !isAvailable && !isSelected && styles.variantChipTextDisabled,
                        ]}
                      >
                        {value} {!isAvailable && !isSelected ? '(Out of stock)' : ''}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ))}
        {hasVariants && selectedVariant && selectedVariant.stock <= 0 && (
          <Text style={styles.outOfStock}>Out of stock for this combination</Text>
        )}

        {product.seller && (
          <View style={styles.sellerCard}>
            <Text style={styles.sellerName}>{product.seller.companyName}</Text>
            <Text style={styles.sellerBadge}>
              {product.seller.membershipTier === 'FREE' ? 'Standard Seller' : `${product.seller.membershipTier.toUpperCase()} Verified Seller`}
            </Text>
            {(product.seller.verificationStatus === 'VERIFIED' || product.seller.trustBadgeTier !== 'NONE') && (
              <View style={styles.trustBadgeRow}>
                {product.seller.verificationStatus === 'VERIFIED' && (
                  <Text style={styles.trustBadge}>✓ Verified</Text>
                )}
                {product.seller.trustBadgeTier !== 'NONE' && (
                  <Text style={styles.trustBadgeGold}>★ {trustBadgeLabel[product.seller.trustBadgeTier]}</Text>
                )}
              </View>
            )}
          </View>
        )}

        <View style={styles.actionRow}>
          <TouchableOpacity style={styles.ctaPrimary} onPress={() => setShowInquiryForm(true)}>
            <Text style={styles.ctaPrimaryText}>Get Best Price</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.ctaSecondary} onPress={handleChat}>
            <Text style={styles.ctaSecondaryText}>Chat with Seller</Text>
          </TouchableOpacity>
        </View>

        {showInquiryForm && (
          <View style={styles.inquiryForm}>
            <TextInput
              style={styles.inquiryInput}
              placeholder="What quantity and specs do you need?"
              placeholderTextColor={theme.textMuted}
              value={inquiryMessage}
              onChangeText={setInquiryMessage}
              multiline
            />
            <View style={styles.actionRow}>
              <TouchableOpacity style={styles.ctaPrimary} onPress={submitInquiry} disabled={inquirySending}>
                <Text style={styles.ctaPrimaryText}>{inquirySending ? 'Sending…' : 'Send Inquiry'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.ctaSecondary} onPress={() => setShowInquiryForm(false)}>
                <Text style={styles.ctaSecondaryText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        <TouchableOpacity style={styles.ctaCall} onPress={handleCall} disabled={callBusy}>
          <Text style={styles.ctaCallText}>{callBusy ? 'Connecting…' : 'Call Seller'}</Text>
        </TouchableOpacity>

        {product.seller?.whatsappNumber && (
          <TouchableOpacity style={styles.ctaWhatsapp} onPress={handleWhatsapp}>
            <Text style={styles.ctaWhatsappText}>Chat on WhatsApp</Text>
          </TouchableOpacity>
        )}

        {/* Pincode Serviceability & Courier Estimator */}
        <PincodeEstimator />

        {/* Dynamic Amazon-Style Buy Box & Multi-Seller Catalog */}
        <MobileBuyBox product={product} />

        {user?.role === 'BUYER' && (
          <TouchableOpacity
            style={[styles.addToCart, hasVariants && selectedVariant?.stock <= 0 && { opacity: 0.5 }]}
            onPress={handleAddToCart}
            disabled={hasVariants && !!selectedVariant && selectedVariant.stock <= 0}
          >
            <Text style={styles.addToCartText}>Add to Cart (Buy Now)</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={{ paddingHorizontal: 16 }}>
        <ProductReviews productId={product.id} sellerId={product.sellerId} />
        <ProductQnA productId={product.id} />
      </View>

      <RecommendationRow title="Related Products" items={related} navigation={navigation} styles={styles} />
      <RecommendationRow title="Recommended For You" items={alsoViewed} navigation={navigation} styles={styles} />

      <ZoomableImageViewer
        visible={viewerVisible}
        images={product.images || []}
        onClose={() => setViewerVisible(false)}
        productName={product.name}
      />
    </ScrollView>
  );
}

function RecommendationRow({ title, items, navigation, styles }) {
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

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.bg },
    hero: { width: '100%', height: 220 },
    section: { padding: 16, backgroundColor: theme.surface },
    title: { fontSize: 20, fontWeight: '800', color: theme.text, marginBottom: 6 },
    price: { fontSize: 18, fontWeight: '700', color: theme.blue },
    moq: { color: theme.textMuted, marginBottom: 10 },
    description: { color: theme.text, marginBottom: 14, lineHeight: 20 },
    specsContainer: {
      backgroundColor: theme.mode === 'dark' ? '#0F1A2E' : '#F1F5F9',
      padding: 12,
      borderRadius: 10,
      marginBottom: 14,
      borderLeftWidth: 3,
      borderLeftColor: '#059669',
      borderWidth: 1,
      borderColor: theme.border,
    },
    specsHeading: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.mode === 'dark' ? '#34D399' : '#059669',
      marginBottom: 8,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    specItem: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 4,
      borderBottomWidth: 1,
      borderBottomColor: theme.mode === 'dark' ? '#1E293B' : '#E2E8F0',
    },
    specLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.textMuted,
      flex: 1,
    },
    specValue: {
      fontSize: 11,
      fontWeight: '600',
      color: theme.text,
      flex: 1.5,
      textAlign: 'right',
    },
    sellerCard: { backgroundColor: theme.surface2, padding: 12, borderRadius: 12, marginBottom: 14 },
    sellerName: { fontWeight: '700', color: theme.text },
    sellerBadge: { color: theme.purple, fontWeight: '600', marginTop: 2 },
    trustBadgeRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
    trustBadge: { color: theme.blue, fontWeight: '700', fontSize: 12, backgroundColor: theme.mode === 'dark' ? '#1A3FA033' : '#1A3FA015', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
    trustBadgeGold: { color: '#F4A100', fontWeight: '700', fontSize: 12, backgroundColor: theme.mode === 'dark' ? '#F4A10033' : '#F4A10015', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
    actionRow: { flexDirection: 'row', gap: 10 },
    ctaPrimary: { flex: 1, backgroundColor: theme.red, borderRadius: 12, padding: 14, alignItems: 'center' },
    ctaPrimaryText: { color: '#fff', fontWeight: '700' },
    ctaSecondary: { flex: 1, borderColor: theme.purple, borderWidth: 1.5, borderRadius: 12, padding: 14, alignItems: 'center' },
    ctaSecondaryText: { color: theme.purple, fontWeight: '700' },
    ctaCall: { marginTop: 10, borderColor: theme.blue, borderWidth: 1.5, borderRadius: 12, padding: 14, alignItems: 'center' },
    ctaCallText: { color: theme.blue, fontWeight: '700' },
    ctaWhatsapp: { marginTop: 10, borderColor: '#25D366', borderWidth: 1.5, borderRadius: 12, padding: 14, alignItems: 'center' },
    ctaWhatsappText: { color: '#25D366', fontWeight: '700' },
    addToCart: { marginTop: 10, backgroundColor: theme.blue, borderRadius: 12, padding: 14, alignItems: 'center' },
    addToCartText: { color: '#fff', fontWeight: '700' },
    variantRow: { marginTop: 10 },
    variantLabel: { fontWeight: '700', color: theme.text, marginBottom: 6 },
    variantChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    variantChip: {
      paddingVertical: 6,
      paddingHorizontal: 14,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface2 || theme.card,
    },
    variantChipSelected: { backgroundColor: theme.blue, borderColor: theme.blue },
    variantChipDisabled: {
      opacity: 0.45,
      backgroundColor: theme.surface2 || '#f3f4f6',
      borderColor: theme.border,
      borderStyle: 'dashed',
    },
    variantChipText: { color: theme.text, fontSize: 13 },
    variantChipTextSelected: { color: '#fff', fontSize: 13, fontWeight: '700' },
    variantChipTextDisabled: { color: theme.textMuted || '#9ca3af', textDecorationLine: 'line-through' },
    outOfStock: { color: theme.red, fontWeight: '600', marginTop: 8 },
    inquiryForm: { marginTop: 10 },
    inquiryInput: {
      backgroundColor: theme.surface2 || theme.card,
      borderRadius: 10,
      padding: 12,
      color: theme.text,
      marginBottom: 8,
      minHeight: 70,
      textAlignVertical: 'top',
      borderWidth: 1,
      borderColor: theme.border,
    },
    recSection: { padding: 16 },
    recTitle: { fontWeight: '800', fontSize: 16, marginBottom: 10, color: theme.text },
    recCard: { width: 130, marginRight: 12, backgroundColor: theme.card, borderRadius: 12, padding: 8 },
    recImage: { width: '100%', height: 80, borderRadius: 8, marginBottom: 6 },
    recCardTitle: { fontSize: 12, fontWeight: '600', color: theme.text },
    recCardPrice: { fontSize: 12, color: theme.blue, fontWeight: '700', marginTop: 2 },
  });
}
