import React, { useEffect, useState } from 'react';
import { View, Text, Image, ScrollView, FlatList, useWindowDimensions, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, Linking, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, WEB_BASE_URL } from '../api/client';
import { resolveMediaUrl } from '../utils/productImage';
import { useAuth } from '../context/AuthContext';
import ProductQnA from '../components/ProductQnA';
import ProductReviews from '../components/ProductReviews';
import MobileBuyBox from '../components/MobileBuyBox';
import PincodeEstimator from '../components/PincodeEstimator';
import ZoomableImageViewer from '../components/ZoomableImageViewer';
import { useCart } from '../context/CartContext';
import { useTheme } from '../context/ThemeContext';
import { useGstMode, computeGstBreakdown } from '../context/BusinessGstContext';
import { recordRecentlyViewed, toggleCompareProduct } from '../lib/compareAndRecents';
import { TECHNOPAC_PRODUCTS } from '../data/technopacData';
import { getCompareIds } from '../lib/compareAndRecents';

const trustBadgeLabel = { TRUSTSEAL: 'BharathAssure', VERIFIED_EXPORTER: 'Global Exporter' };

export default function ProductDetailScreen({ route, navigation }) {
  const { productId } = route?.params || {};
  const { user, token } = useAuth();
  const { addToCart } = useCart();
  const { theme } = useTheme();
  const { businessMode, toggleBusinessMode } = useGstMode();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const styles = getStyles(theme, width, insets);

  const [product, setProduct] = useState(null);
  const [related, setRelated] = useState([]);
  const [alsoViewed, setAlsoViewed] = useState([]);
  const [loading, setLoading] = useState(true);
  const [callBusy, setCallBusy] = useState(false);
  const [viewerVisible, setViewerVisible] = useState(false);
  const [activeSlide, setActiveSlide] = useState(0);
  const [wishlisted, setWishlisted] = useState(false);
  const [compared, setCompared] = useState(false);
  const [buyBoxWinner, setBuyBoxWinner] = useState(null);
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
    let active = true;
    setLoading(true);
    setProduct(null);
    setBuyBoxWinner(null);
    (async () => {
      try {
        const [p, rel, viewed, wishRes, cmpList] = await Promise.all([
          api.getProduct(productId),
          api.relatedProducts(productId).catch(() => []),
          token ? api.forMeRecommendations(token).catch(() => []) : Promise.resolve([]),
          token ? api.getWishlist(token).catch(() => []) : Promise.resolve([]),
          getCompareIds().catch(() => []),
        ]);
        if (!active) return;
        setProduct(p);
        recordRecentlyViewed(p);
        setRelated(rel);
        setAlsoViewed(viewed);
        const wishRows = Array.isArray(wishRes) ? wishRes : wishRes?.items || [];
        setWishlisted(wishRows.some((w) => (w.product?.id || w.productId) === productId));
        setCompared((cmpList || []).some((c) => c.id === productId));
        const defaultVariant = (p.variants || []).find((v) => v.isDefault);
        setSelectedAttrs(defaultVariant?.attributes || {});
      } catch (err) {
        if (active) Alert.alert('Product Unavailable', err?.message || 'Could not load product details from server.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [productId, token]);

  async function handleChat() {
    if (!token) {
      navigation.navigate('Login');
      return;
    }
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
    const message = `Hi, I'm interested in ${product.name} on BharathMart (link: ${productUrl})`;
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
    if (!user?.phone) {
      Alert.alert('Mobile Number Required', 'Please add your 10-digit mobile number in Profile before sending an inquiry.');
      return;
    }
    setInquirySending(true);
    try {
      await api.sendInquiry(token, product.seller.id, user?.name || 'Buyer', user.phone, inquiryMessage, product.id);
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
      const winnerOfferId = buyBoxWinner && !buyBoxWinner.isListingCreator ? buyBoxWinner.id : undefined;
      await addToCart(product, product.moq || 1, selectedVariant?.id, winnerOfferId);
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

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.blue} />
      </View>
    );
  }

  if (!product) {
    return (
      <View style={[styles.center, { padding: 24 }]}>
        <Text style={{ fontSize: 17, fontWeight: '700', color: theme.text, marginBottom: 6 }}>
          Product unavailable
        </Text>
        <Text style={{ fontSize: 13, color: theme.textMuted, textAlign: 'center', marginBottom: 16 }}>
          We couldn't load this catalog item right now.
        </Text>
        <TouchableOpacity
          style={{ backgroundColor: theme.blue, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 }}
          onPress={() => navigation.goBack()}
        >
          <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const images = (Array.isArray(product.images) ? product.images : [])
    .map((u) => resolveMediaUrl(u))
    .filter(Boolean);
  const effectiveWinnerPrice =
    buyBoxWinner && typeof buyBoxWinner.price === 'number' ? buyBoxWinner.price : null;
  const grossUnit = Number(selectedVariant?.priceFixed ?? effectiveWinnerPrice ?? product.priceFixed ?? product.priceMin ?? 0);
  const gstInfo = computeGstBreakdown(grossUnit, product.gstRatePercent);

  return (
    <View style={styles.container}>
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 92 + (insets?.bottom || 0) }}>
      {images.length > 0 && (
        <View style={{ position: 'relative' }}>
          <FlatList
            data={images}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            keyExtractor={(u, idx) => `${u}-${idx}`}
            onMomentumScrollEnd={(e) => {
              const idx = Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width));
              setActiveSlide(idx);
            }}
            renderItem={({ item: imgUrl }) => (
              <TouchableOpacity activeOpacity={0.92} onPress={() => setViewerVisible(true)} style={{ width }}>
                <Image source={{ uri: imgUrl }} style={styles.hero} resizeMode="cover" />
              </TouchableOpacity>
            )}
          />
          {images.length > 1 && (
            <View style={styles.slideCounter}>
              <Text style={styles.slideCounterText}>{activeSlide + 1} / {images.length}</Text>
            </View>
          )}
        </View>
      )}

      <View style={styles.section}>
        <Text style={styles.title}>{product.name}</Text>
        {selectedVariant ? (
          <Text style={styles.price}>₹{Number(selectedVariant.priceFixed || 0).toLocaleString('en-IN')}</Text>
        ) : product.priceFixed != null ? (
          <Text style={styles.price}>₹{Number(product.priceFixed).toLocaleString('en-IN')}</Text>
        ) : (
          <Text style={styles.price}>
            ₹{Number(product.priceMin || 0).toLocaleString('en-IN')}
            {product.priceMax ? ` - ₹${Number(product.priceMax).toLocaleString('en-IN')}` : ''}
          </Text>
        )}
        <TouchableOpacity onPress={toggleBusinessMode} style={styles.businessGstPill}>
          <Text style={styles.businessGstText}>
            {businessMode ? 'GST ITC ON: ' : 'Business Price: '}
            ₹{gstInfo.exclGst.toLocaleString('en-IN')} Excl. {gstInfo.gstRate}% GST (Save ₹{gstInfo.gstAmount.toLocaleString('en-IN')} ITC)
          </Text>
        </TouchableOpacity>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, marginBottom: 6 }}>
          <TouchableOpacity
            style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface2 }}
            onPress={async () => {
              if (!token) return navigation.navigate('Login');
              try {
                if (wishlisted) {
                  await api.removeWishlist(token, product.id);
                  setWishlisted(false);
                } else {
                  await api.addWishlist(token, product.id);
                  setWishlisted(true);
                }
              } catch (err) {
                Alert.alert('Wishlist', err.message || 'Sign in as Buyer to save items.');
              }
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: wishlisted ? '#DC2626' : theme.text }}>
              {wishlisted ? '♥ Saved in Wishlist' : '♡ Save to Wishlist'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: compared ? theme.blue : theme.border, backgroundColor: compared ? '#EFF6FF' : theme.surface2 }}
            onPress={async () => {
              const res = await toggleCompareProduct(product);
              setCompared(res.added);
              if (res.added) Alert.alert('Compare Queue', `${product.name} added (${res.items.length}/4).`);
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: compared ? theme.blue : theme.text }}>
              {compared ? '✓ Added to Compare' : '⇄ Compare'}
            </Text>
          </TouchableOpacity>
        </View>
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
          <TouchableOpacity
            style={styles.sellerCard}
            onPress={() => navigation.navigate('SellerStorefront', { sellerId: product.sellerId })}
            activeOpacity={0.88}
          >
            <Text style={styles.sellerName}>{product.seller.companyName} ›</Text>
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
          </TouchableOpacity>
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
        <MobileBuyBox product={product} onWinnerLoaded={setBuyBoxWinner} />

        {user?.role === 'BUYER' && (
          <>
            <TouchableOpacity
              style={[styles.addToCart, hasVariants && selectedVariant?.stock <= 0 && { opacity: 0.5 }]}
              onPress={handleAddToCart}
              disabled={hasVariants && !!selectedVariant && selectedVariant.stock <= 0}
            >
              <Text style={styles.addToCartText}>Add to Cart (Buy Now)</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{
                marginTop: 8,
                paddingVertical: 10,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: '#1A3FA0',
                alignItems: 'center',
                backgroundColor: '#EFF6FF',
              }}
              onPress={async () => {
                try {
                  await api.createPriceDropAlert(token, product.id, null);
                  Alert.alert('Price-Drop Alert Active', 'We will notify you in your inbox when the price drops.');
                } catch (err) {
                  Alert.alert('Alert Error', err?.message || 'Sign in to enable price-drop alerts.');
                }
              }}
            >
              <Text style={{ color: '#1A3FA0', fontWeight: '700', fontSize: 13 }}>🔔 Set Price-Drop Alert</Text>
            </TouchableOpacity>
          </>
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
        images={images}
        onClose={() => setViewerVisible(false)}
        productName={product.name}
      />
    </ScrollView>

    {/* Sticky Mobile Bottom Conversion Bar */}
    <View style={[styles.stickyDock, { paddingBottom: Math.max(insets?.bottom || 0, 12) }]}>
      <TouchableOpacity style={styles.dockSecondaryBtn} onPress={() => setShowInquiryForm(true)}>
        <Text style={styles.dockSecondaryText}>Request Quote</Text>
      </TouchableOpacity>
      {product.priceFixed != null && user?.role !== 'SELLER' ? (
        <TouchableOpacity
          style={[styles.dockPrimaryBtn, hasVariants && !!selectedVariant && selectedVariant.stock <= 0 && { opacity: 0.5 }]}
          onPress={handleAddToCart}
          disabled={hasVariants && !!selectedVariant && selectedVariant.stock <= 0}
        >
          <Text style={styles.dockPrimaryText}>
            Add to Cart • ₹{(businessMode ? gstInfo.exclGst : grossUnit).toLocaleString('en-IN')}
          </Text>
        </TouchableOpacity>
      ) : (
        <TouchableOpacity style={styles.dockPrimaryBtn} onPress={handleChat}>
          <Text style={styles.dockPrimaryText}>Chat with Supplier</Text>
        </TouchableOpacity>
      )}
    </View>
    </View>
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
            {(() => {
              const recImg = resolveMediaUrl(item.images?.[0]);
              return recImg ? <Image source={{ uri: recImg }} style={styles.recImage} /> : null;
            })()}
            <Text numberOfLines={2} style={styles.recCardTitle}>{item.name}</Text>
            <Text style={styles.recCardPrice}>₹{item.priceMin}+</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

function getStyles(theme, width = 390, insets = { top: 0, bottom: 0 }) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.bg },
    hero: { width, height: 260 },
    slideCounter: {
      position: 'absolute',
      right: 12,
      bottom: 12,
      backgroundColor: 'rgba(15,23,42,0.78)',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
    },
    slideCounterText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
    businessGstPill: {
      marginTop: 6,
      marginBottom: 4,
      backgroundColor: theme.mode === 'dark' ? '#064E3B' : '#ECFDF5',
      borderWidth: 1,
      borderColor: '#10B981',
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    businessGstText: { fontSize: 12, fontWeight: '700', color: theme.mode === 'dark' ? '#6EE7B7' : '#047857' },
    stickyDock: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      flexDirection: 'row',
      gap: 10,
      paddingHorizontal: 14,
      paddingTop: 10,
      backgroundColor: theme.surface,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    dockSecondaryBtn: {
      flex: 1,
      borderWidth: 1.5,
      borderColor: theme.blue,
      borderRadius: 12,
      paddingVertical: 13,
      alignItems: 'center',
      backgroundColor: theme.surface,
    },
    dockSecondaryText: { color: theme.blue, fontWeight: '800', fontSize: 13 },
    dockPrimaryBtn: {
      flex: 1.3,
      backgroundColor: theme.accentOrange || '#F97316',
      borderRadius: 12,
      paddingVertical: 13,
      alignItems: 'center',
    },
    dockPrimaryText: { color: '#FFFFFF', fontWeight: '900', fontSize: 13 },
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
