import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  Image,
  StyleSheet,
  RefreshControl,
  ScrollView,
  Dimensions,
  useWindowDimensions,
  Alert,
  Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { api } from '../api/client';
import { resolveMediaUrl } from '../utils/productImage';
import { getRecentlyViewed } from '../lib/compareAndRecents';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useCart } from '../context/CartContext';
import { useGstMode, computeGstBreakdown } from '../context/BusinessGstContext';
import {
  TECHNOPAC_COMPANY,
  PACKAGING_SUBSTRATES,
  MACHINERY_CATEGORIES,
  TECHNOPAC_PRODUCTS,
} from '../data/technopacData';
import {
  BharathMartLogoMobile,
  SearchIcon,
  CameraIcon,
  MicIcon,
  BellIcon,
  PinIcon,
  StarIcon,
  DealsIcon,
  ShieldIcon,
  PrimeCrownIcon,
  TruckIcon,
  RfqIcon,
  YouIcon,
  ChatIcon,
  CartIcon,
} from '../components/AppIcons';

const CATEGORIES = [
  { id: 'all', name: 'All Products', icon: '⚡' },
  { id: 'packing-machines', name: 'VFFS & Packing', icon: '📦' },
  { id: 'filling-machines', name: 'Auger & Fillers', icon: '🧪' },
  { id: 'processing-machines', name: 'Ribbon Blenders', icon: '⚙️' },
  { id: 'secondary-packaging-machines', name: 'Case Packers', icon: '🤖' },
  { id: 'bagging-mc', name: '10-50kg Bagging', icon: '🌾' },
  { id: 'conveyors', name: 'Z-Elevators', icon: '🔄' },
  { id: 'inspection-qc', name: 'Checkweighers', icon: '🛡️' },
  { id: 'turnkey', name: 'Turnkey Plants', icon: '🏭' },
  { id: 'machinery', name: 'General Machines', icon: '⚙️' },
  { id: 'electronics', name: 'Electronics & IT', icon: '💻' },
  { id: 'raw', name: 'Raw Materials', icon: '🧱' },
];

const HERO_BANNERS = [
  {
    id: 'b1',
    title: 'BharathMart in Motion',
    subtitle: 'Continuous-Motion VFFS, Multihead Weighers & High-Speed Packaging Lines',
    tag: '25+ YEARS HERITAGE',
    bg: '#020617',
    accent: '#10B981',
  },
  {
    id: 'b2',
    title: '50,000 Sq. Ft. Coimbatore Works',
    subtitle: 'In-House CNC Laser Cutting, Sanitary SS316 Works & 100% FAT Verification',
    tag: 'ISO 9001:2015 & CE',
    bg: '#0B1528',
    accent: '#06B6D4',
  },
  {
    id: 'b3',
    title: 'Turnkey Automation Plants',
    subtitle: 'Spices, Food Processing, Pharma Liquid Filling & Secondary Case Packing',
    tag: '1,500+ LINES GLOBAL',
    bg: '#042F2E',
    accent: '#34D399',
  },
];

export default function HomeScreen({ navigation, route }) {
  const { user, token, switchRole } = useAuth();
  const { theme } = useTheme();
  const { items: cartItems = [], addToCart } = useCart();
  const { businessMode, toggleBusinessMode } = useGstMode();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const styles = getStyles(theme, width, insets);
  const cartCount = cartItems.reduce((sum, i) => sum + (i.qty || 1), 0);

  const [query, setQuery] = useState('');
  const [selectedCat, setSelectedCat] = useState('all');
  const [products, setProducts] = useState([]);
  const [deals, setDeals] = useState([]);
  const [loading, setLoading] = useState(false);
  const [activeBannerIdx, setActiveBannerIdx] = useState(0);
  const [recentItems, setRecentItems] = useState([]);
  const [deliveryLabel, setDeliveryLabel] = useState(user?.preferredCity || 'All India');

  useEffect(() => {
    getRecentlyViewed().then(setRecentItems);
  }, []);

  useEffect(() => {
    if (user?.preferredCity) {
      setDeliveryLabel(user.preferredCity);
    }
    if (!token) return;
    api.getAddresses(token)
      .then((list) => {
        const arr = Array.isArray(list) ? list : [];
        const def = arr.find((a) => a.isDefault) || arr[0];
        if (def?.city || def?.pincode) {
          setDeliveryLabel(`${def.city || user?.preferredCity || 'India'}${def.pincode ? ` ${def.pincode}` : ''}`);
        }
      })
      .catch(() => {});
  }, [token, user?.preferredCity]);

  // Quick RFQ state for IndiaMART box
  const [rfqProduct, setRfqProduct] = useState('');
  const [rfqQty, setRfqQty] = useState('');
  const [rfqSubmitting, setRfqSubmitting] = useState(false);

  const loadData = useCallback(async (q, cat) => {
    setLoading(true);
    try {
      const params = {};
      if (q) params.q = q;
      if (cat && cat !== 'all') params.category = cat;
      const [prods, dealList] = await Promise.all([
        api.searchProducts(params).catch(() => []),
        api.getDeals().catch(() => []),
      ]);
      let prodsList = prods || [];
      if (prodsList.length === 0 && !(q && q.trim())) {
        // Offline / unseeded preview fallback when browsing without a search query
        const filtered = cat && cat !== 'all'
          ? TECHNOPAC_PRODUCTS.filter((tp) => tp.categorySlug === cat)
          : TECHNOPAC_PRODUCTS;
        prodsList = filtered.map((tp) => ({
          id: tp.id,
          name: tp.name,
          priceMin: 480000,
          priceMax: 1250000,
          moq: 1,
          images: [],
          specs: { speed: tp.speed, capacity: tp.capacity, model: tp.model },
          category: { name: tp.categoryName, slug: tp.categorySlug },
          seller: {
            companyName: 'Technopac Automation Coimbatore',
            city: 'Coimbatore',
            rating: 4.9,
            membershipTier: 'PLATINUM',
            trustBadgeTier: 'TRUSTSEAL',
            verificationStatus: 'VERIFIED',
          },
        }));
      }
      setProducts(prodsList);
      setDeals((dealList || []).slice(0, 6));
    } catch (err) {
      console.warn('HomeScreen load error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData(query, selectedCat);
  }, [loadData, selectedCat]);

  useEffect(() => {
    const incomingCat = route?.params?.category;
    if (!incomingCat) return;
    const norm = String(incomingCat).trim().toLowerCase();
    const matched = CATEGORIES.find(
      (c) => c.id.toLowerCase() === norm || c.name.toLowerCase() === norm
    );
    if (matched) {
      setSelectedCat(matched.id);
    } else {
      setSelectedCat('all');
      setQuery(String(incomingCat));
      loadData(String(incomingCat), 'all');
    }
  }, [route?.params?.category, loadData]);

  async function handleQuickRfq() {
    if (!rfqProduct.trim()) {
      Alert.alert('RFQ Requirement', 'Please enter what product or machinery you are looking for.');
      return;
    }
    navigation.navigate('PostRfq', {
      initialProductName: rfqProduct.trim(),
      initialQuantity: rfqQty.trim() || '50',
    });
    setRfqProduct('');
    setRfqQty('');
  }

  async function handleVoiceSearch() {
    if (query.trim()) {
      try {
        const res = await api.post('/api/edge/ai/parse-vernacular', { text: query });
        const norm = res?.data?.normalizedQuery;
        if (norm) {
          setQuery(norm);
          loadData(norm, selectedCat);
          return;
        }
      } catch {
        // fallback to normal search
      }
      loadData(query, selectedCat);
      return;
    }
    Alert.alert(
      'Vernacular Voice & Smart Search',
      'Type or dictate in English, Hindi, Hinglish, Tamil, Telugu, or Bengali (e.g., "500 kg masala packing machine chahiye").'
    );
  }

  async function handleCameraSearch() {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm?.granted) {
        Alert.alert('Permission Needed', 'Allow photo library access to match industrial spares & machinery via Visual Lens.');
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.7 });
      if (picked.canceled || !picked.assets?.[0]) return;
      setLoading(true);
      const asset = picked.assets[0];
      const res = await api.visualSearchUpload({ uri: asset.uri, name: asset.fileName || 'lens.jpg', mimeType: asset.mimeType || 'image/jpeg' });
      const matched = res?.products || res?.items || [];
      if (matched.length > 0) {
        setProducts(matched);
        Alert.alert('Visual Lens Match', `Found ${matched.length} visually matching listing(s).`);
      } else {
        Alert.alert('Visual Lens', 'No exact visual match yet — try keyword or HSN search.');
      }
    } catch (err) {
      Alert.alert('Visual Lens', err.message || 'Could not analyze image.');
    } finally {
      setLoading(false);
    }
  }

  const renderHeader = () => (
    <View style={styles.headerContent}>
      {/* Location / Pincode Delivery Strip */}
      <TouchableOpacity
        style={styles.locationBar}
        onPress={() => navigation.navigate('Profile')}
        activeOpacity={0.88}
      >
        <PinIcon size={14} color="#FF9900" />
        <Text style={styles.locationText} numberOfLines={1}>
          Deliver to {user?.name?.split(' ')[0] || 'Guest'} - {deliveryLabel}
        </Text>
        <View style={styles.primePill}>
          <PrimeCrownIcon size={11} color="#FF9900" />
          <Text style={styles.primePillText}>PRIME 1-DAY</Text>
        </View>
      </TouchableOpacity>

      {/* Technopac Engineering Hotline Bar */}
      <View style={styles.technopacBar}>
        <View style={{ flex: 1 }}>
          <Text style={styles.technopacBarTitle}>🏭 TECHNOPAC AUTOMATION</Text>
          <Text style={styles.technopacBarSub}>Coimbatore Global Hub • 25+ Years</Text>
        </View>
        <TouchableOpacity
          style={styles.serviceDeskBtn}
          onPress={() => navigation.navigate('BookService')}
        >
          <Text style={styles.serviceDeskBtnText}>🔧 Service Desk</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.hotlineDialBtn}
          onPress={() => Linking.openURL(`tel:${TECHNOPAC_COMPANY.hotlineRaw}`).catch(() => {})}
        >
          <Text style={styles.hotlineDialText}>📞 Call {TECHNOPAC_COMPANY.hotline}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.hotlineWaBtn}
          onPress={() => {
            const txt = encodeURIComponent('Hello Technopac Coimbatore, I have an industrial packaging machinery inquiry.');
            Linking.openURL(`https://wa.me/91${TECHNOPAC_COMPANY.hotlineRaw}?text=${txt}`).catch(() => {});
          }}
        >
          <Text style={styles.hotlineWaText}>💬 WhatsApp</Text>
        </TouchableOpacity>
      </View>

      {/* Hero Promotional Carousel */}
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        style={styles.bannerScroll}
        onMomentumScrollEnd={(e) => {
          const offset = e.nativeEvent.contentOffset.x;
          setActiveBannerIdx(Math.round(offset / (width - 24)));
        }}
      >
        {HERO_BANNERS.map((banner) => (
          <View key={banner.id} style={[styles.bannerCard, { backgroundColor: banner.bg }]}>
            <View style={styles.bannerBadge}>
              <Text style={styles.bannerBadgeText}>{banner.tag}</Text>
            </View>
            <Text style={styles.bannerTitle}>{banner.title}</Text>
            <Text style={styles.bannerSubtitle}>{banner.subtitle}</Text>
            <TouchableOpacity
              style={[styles.bannerCta, { borderColor: banner.accent }]}
              onPress={() => (banner.id === 'b1' ? navigation.navigate('PostRfq') : navigation.navigate('Deals'))}
            >
              <Text style={[styles.bannerCtaText, { color: banner.accent }]}>
                {banner.id === 'b1' ? 'Post Requirement ➔' : 'Explore Offers ➔'}
              </Text>
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>

      {/* Banner Indicators */}
      <View style={styles.bannerDots}>
        {HERO_BANNERS.map((_, i) => (
          <View
            key={i}
            style={[
              styles.dot,
              { backgroundColor: i === activeBannerIdx ? theme.blue : theme.border },
              i === activeBannerIdx && { width: 18 },
            ]}
          />
        ))}
      </View>

      {/* Category Pills Strip */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll}>
        {CATEGORIES.map((cat) => {
          const isSelected = selectedCat === cat.id;
          return (
            <TouchableOpacity
              key={cat.id}
              style={[
                styles.catPill,
                isSelected && { backgroundColor: theme.blue, borderColor: theme.blue },
              ]}
              onPress={() => setSelectedCat(cat.id)}
            >
              <Text style={styles.catIcon}>{cat.icon}</Text>
              <Text
                style={[
                  styles.catText,
                  isSelected && { color: '#FFFFFF', fontWeight: '800' },
                ]}
              >
                {cat.name}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Packaging Substrates Quick Selector */}
      <View style={styles.substrateContainer}>
        <View style={styles.substrateHeader}>
          <Text style={styles.substrateTitle}>PACKAGING SUBSTRATES & FORMATS</Text>
          <TouchableOpacity onPress={() => navigation.navigate('TurnkeyLine')}>
            <Text style={styles.turnkeyLink}>⚙️ Turnkey Plants ➔</Text>
          </TouchableOpacity>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.substrateScroll}>
          {PACKAGING_SUBSTRATES.map((sub) => (
            <TouchableOpacity
              key={sub.id}
              style={styles.substrateCard}
              onPress={() => navigation.navigate('ProductDetail', { productId: sub.target })}
            >
              <Text style={styles.substrateIcon}>{sub.icon}</Text>
              <Text style={styles.substrateLabel}>{sub.label}</Text>
              <Text style={styles.substrateDesc} numberOfLines={1}>{sub.desc}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Turnkey Automated Plant Configurator Spotlight Card */}
      <TouchableOpacity
        style={styles.turnkeySpotlight}
        onPress={() => navigation.navigate('TurnkeyLine')}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.turnkeySpotlightBadge}>TURNKEY AUTOMATION ESTIMATOR</Text>
          <Text style={styles.turnkeySpotlightTitle}>Design Your Complete Packaging Line</Text>
          <Text style={styles.turnkeySpotlightDesc}>
            Intake → Ribbon Blender → Z-Elevator → VFFS Packer → Checkweigher → Case Packer
          </Text>
        </View>
        <View style={styles.turnkeySpotlightBtn}>
          <Text style={styles.turnkeySpotlightBtnText}>Configure ➔</Text>
        </View>
      </TouchableOpacity>

      {/* Packaging Automation ROI & Payback Calculator Card */}
      <TouchableOpacity
        style={styles.roiSpotlight}
        onPress={() => navigation.navigate('RoiCalculator')}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.roiSpotlightBadge}>CAPEX DECISION TOOLS</Text>
          <Text style={styles.roiSpotlightTitle}>📊 Automation ROI & Payback Calculator</Text>
          <Text style={styles.roiSpotlightDesc}>
            Simulate monthly labor savings, giveaway reduction & 5-year ROI for VFFS & Bottling
          </Text>
        </View>
        <View style={styles.roiSpotlightBtn}>
          <Text style={styles.roiSpotlightBtnText}>Calculate ➔</Text>
        </View>
      </TouchableOpacity>

      {/* Quick Access Strip: Subscribe & Save + Careers */}
      <View style={{ flexDirection: 'row', gap: 10, marginHorizontal: 12, marginBottom: 12 }}>
        <TouchableOpacity
          style={{
            flex: 1,
            backgroundColor: theme.card,
            padding: 12,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: theme.border,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
          }}
          onPress={() => navigation.navigate('Subscriptions')}
        >
          <Text style={{ fontSize: 20 }}>🔁</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 12, fontWeight: '800', color: theme.text }}>Subscribe & Save</Text>
            <Text style={{ fontSize: 10.5, color: theme.textMuted }}>Auto-reorder & stock alerts</Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={{
            flex: 1,
            backgroundColor: theme.card,
            padding: 12,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: theme.border,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
          }}
          onPress={() => navigation.navigate('Careers')}
        >
          <Text style={{ fontSize: 20 }}>🏭</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 12, fontWeight: '800', color: theme.text }}>Factory Careers</Text>
            <Text style={{ fontSize: 10.5, color: theme.textMuted }}>We are hiring in Coimbatore</Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* Role-Specific Quick Action Card: Merchant Hub for Sellers vs RFQ for Buyers */}
      {user?.role === 'SELLER' ? (
        <View style={[styles.rfqCard, { borderColor: '#1A3FA0', borderWidth: 1.5, backgroundColor: theme.mode === 'dark' ? '#141E33' : '#F0F4FF' }]}>
          <View style={styles.rfqHeader}>
            <View style={styles.rfqTitleRow}>
              <Text style={[styles.rfqTag, { color: '#1A3FA0', fontWeight: '900' }]}>🏢 SELLER MERCHANT HUB</Text>
              <Text style={styles.rfqHeading}>Grow Your Wholesale & Retail Sales</Text>
              <Text style={styles.rfqSub}>Upload products, respond to buyer RFQ leads, and fulfill pending orders.</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <TouchableOpacity
              style={[styles.rfqButton, { backgroundColor: '#10B981', flex: 1, paddingVertical: 12 }]}
              onPress={() => navigation.navigate('SellerHub')}
            >
              <Text style={styles.rfqButtonText}>📦 Manage Store & Catalog ➔</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.rfqButton, { backgroundColor: '#1A3FA0', flex: 1, paddingVertical: 12 }]}
              onPress={() => navigation.navigate('SellerBulkUpload')}
            >
              <Text style={styles.rfqButtonText}>⚡ Bulk CSV Upload</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <View style={styles.rfqCard}>
          <View style={styles.rfqHeader}>
            <View style={styles.rfqTitleRow}>
              <Text style={styles.rfqTag}>⚡ B2B BUY REQUIREMENT</Text>
              <Text style={styles.rfqHeading}>Looking for Products or Machinery?</Text>
              <Text style={styles.rfqSub}>Get free quotations from 15+ verified suppliers</Text>
            </View>
          </View>
          <TextInput
            style={styles.rfqInput}
            placeholder="Enter product name (e.g. VFFS Packaging Machine)..."
            placeholderTextColor={theme.textMuted}
            value={rfqProduct}
            onChangeText={setRfqProduct}
          />
          <View style={styles.rfqBottomRow}>
            <TextInput
              style={[styles.rfqInput, { flex: 1, marginBottom: 0, marginRight: 8 }]}
              placeholder="Quantity (e.g. 100 pcs)"
              placeholderTextColor={theme.textMuted}
              value={rfqQty}
              onChangeText={setRfqQty}
              keyboardType="numeric"
            />
            <TouchableOpacity
              style={styles.rfqButton}
              onPress={handleQuickRfq}
              disabled={rfqSubmitting}
            >
              <Text style={styles.rfqButtonText}>Get Best Quotes ➔</Text>
            </TouchableOpacity>
          </View>
          {user && (
            <TouchableOpacity
              style={{ marginTop: 12, alignItems: 'center' }}
              onPress={async () => {
                try {
                  await switchRole('SELLER');
                } catch {
                  navigation.navigate('SellerHub');
                }
              }}
            >
              <Text style={{ fontSize: 12, color: '#10B981', fontWeight: 'bold' }}>
                📦 Want to Sell Products? Switch to Seller Hub ➔
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Amazon-Style Lightning Deals Strip */}
      {deals.length > 0 && (
        <View style={styles.dealsSection}>
          <View style={styles.sectionHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={styles.sectionTitle}>⚡ Lightning Deals</Text>
              <View style={styles.timerPill}>
                <Text style={styles.timerText}>Active Offers</Text>
              </View>
            </View>
            <TouchableOpacity onPress={() => navigation.navigate('Deals')}>
              <Text style={styles.seeAllLink}>See all</Text>
            </TouchableOpacity>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.dealsScroll}>
            {deals.map((item) => {
              const offerPct = item.offerPercent || item.discountPercent;
              const dealImg = resolveMediaUrl(item.images?.[0]);
              return (
              <TouchableOpacity
                key={item.id}
                style={styles.dealCard}
                onPress={() => navigation.navigate('ProductDetail', { productId: item.id })}
              >
                {dealImg ? (
                  <Image source={{ uri: dealImg }} style={styles.dealImage} />
                ) : (
                  <View style={[styles.dealImage, { backgroundColor: theme.surface2 }]} />
                )}
                {offerPct ? (
                  <View style={styles.dealBadge}>
                    <Text style={styles.dealBadgeText}>{offerPct}% OFF</Text>
                  </View>
                ) : (
                  <View style={styles.dealBadge}>
                    <Text style={styles.dealBadgeText}>SPECIAL OFFER</Text>
                  </View>
                )}
                <Text style={styles.dealTitle} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.dealPrice}>
                  ₹{(item.priceFixed || item.priceMin || 0).toLocaleString('en-IN')}
                </Text>
                <Text style={styles.claimedText}>
                  {item.stock != null ? `${item.stock} in stock` : `MOQ ${item.moq || 1}`}
                </Text>
              </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* Recently Viewed (Amazon Keep Shopping Rail) */}
      {recentItems.length > 0 && (
        <View style={{ marginBottom: 14 }}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Recently Viewed</Text>
            <TouchableOpacity onPress={() => navigation.navigate('Compare')}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.blue }}>Compare Queue ›</Text>
            </TouchableOpacity>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {recentItems.map((rp) => {
              const rpImg = resolveMediaUrl(rp.images?.[0]);
              return (
              <TouchableOpacity
                key={rp.id}
                onPress={() => navigation.navigate('ProductDetail', { productId: rp.id })}
                style={{ width: 128, marginRight: 10, backgroundColor: theme.surface, borderRadius: 10, padding: 8, borderWidth: 1, borderColor: theme.border }}
              >
                {rpImg ? (
                  <Image source={{ uri: rpImg }} style={{ width: '100%', height: 68, borderRadius: 6 }} resizeMode="cover" />
                ) : (
                  <View style={{ width: '100%', height: 68, borderRadius: 6, backgroundColor: theme.surface2 }} />
                )}
                <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: '700', color: theme.text, marginTop: 4 }}>{rp.name}</Text>
                <Text style={{ fontSize: 11, fontWeight: '800', color: theme.blue }}>₹{Number(rp.priceFixed ?? rp.priceMin ?? 0).toLocaleString('en-IN')}</Text>
              </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* Main Catalog Header */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>
          {selectedCat === 'all' ? '🏭 Top Verified Sourcing Catalog' : `${selectedCat.toUpperCase()} Catalog`}
        </Text>
        <Text style={styles.itemCountText}>{products.length} products</Text>
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      {/* Mobile-Native Deep Navy Header Bar with Safe Area Notch Support */}
      <View style={styles.topBar}>
        <View style={styles.topRow}>
          <BharathMartLogoMobile size={19} color="#FFFFFF" />
          <View style={styles.topActions}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Toggle Business GST Mode"
              style={[
                styles.gstChip,
                businessMode && { backgroundColor: 'rgba(16,185,129,0.22)', borderColor: '#34D399' },
              ]}
              onPress={toggleBusinessMode}
            >
              <Text style={[styles.gstChipText, businessMode && { color: '#6EE7B7' }]}>
                {businessMode ? 'GST ITC ON' : 'GST Mode'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityLabel="Account"
              style={styles.iconBtn}
              onPress={() => navigation.navigate('Profile')}
            >
              <YouIcon size={18} color="#FFFFFF" />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityLabel="Messages"
              style={styles.iconBtn}
              onPress={() => navigation.navigate('Chats')}
            >
              <ChatIcon size={18} color="#FFFFFF" />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityLabel="Cart"
              style={styles.iconBtn}
              onPress={() => navigation.navigate('Cart')}
            >
              <CartIcon size={18} color="#FFFFFF" count={cartCount} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Universal Marketplace Search Bar */}
        <View style={styles.searchBar}>
          <SearchIcon size={16} color="#64748B" />
          <TextInput
            style={styles.searchInput}
            placeholder="Search products, machinery, services, HSN..."
            placeholderTextColor="#94A3B8"
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => loadData(query, selectedCat)}
            returnKeyType="search"
          />
          <TouchableOpacity onPress={handleCameraSearch} style={styles.searchToolBtn} accessibilityLabel="Visual Search">
            <CameraIcon size={16} color="#1D4ED8" />
          </TouchableOpacity>
          <TouchableOpacity onPress={handleVoiceSearch} style={styles.searchToolBtn} accessibilityLabel="Voice Search">
            <MicIcon size={16} color="#64748B" />
          </TouchableOpacity>
        </View>

        {/* Mobile Channel Shortcuts Strip */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.channelStrip}>
          <TouchableOpacity style={styles.channelChip} onPress={() => navigation.navigate('Suppliers')}>
            <Text style={styles.channelChipText}>Verified Suppliers</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.channelChip} onPress={() => navigation.navigate('ServiceMarketplace')}>
            <Text style={styles.channelChipText}>Commercial Services</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.channelChip} onPress={() => navigation.navigate('EdgeHub')}>
            <Text style={styles.channelChipText}>Auctions & BOM</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.channelChip} onPress={() => navigation.navigate('Wishlist')}>
            <Text style={styles.channelChipText}>Wishlist</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.channelChip} onPress={() => navigation.navigate('Compare')}>
            <Text style={styles.channelChipText}>Compare</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.channelChip} onPress={() => navigation.navigate('Deals')}>
            <Text style={styles.channelChipText}>Deals</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.channelChip} onPress={() => navigation.navigate('Menu')}>
            <Text style={styles.channelChipText}>All Departments</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {/* Main Content Product Feed */}
      <FlatList
        data={products}
        keyExtractor={(item) => item.id}
        numColumns={2}
        ListHeaderComponent={renderHeader}
        contentContainerStyle={{ paddingBottom: 24 }}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => loadData(query, selectedCat)}
            tintColor={theme.blue}
          />
        }
        renderItem={({ item }) => {
          const cardImg = resolveMediaUrl(item.images?.[0]);
          return (
          <TouchableOpacity
            style={styles.productCard}
            onPress={() => navigation.navigate('ProductDetail', { productId: item.id })}
            activeOpacity={0.88}
          >
            {/* Product Thumbnail */}
            <View style={styles.imageWrap}>
              {cardImg ? (
                <Image source={{ uri: cardImg }} style={styles.productImage} resizeMode="cover" />
              ) : (
                <View style={[styles.productImage, { backgroundColor: theme.surface2 }]} />
              )}
              {item.isDeal && (
                <View style={styles.cardDealTag}>
                  <Text style={styles.cardDealTagText}>DEAL</Text>
                </View>
              )}
            </View>

            {/* Product Info */}
            <View style={styles.productDetails}>
              {/* Trust Badge */}
              <View style={styles.badgeRow}>
                <Text style={styles.trustBadgeText}>🛡️ Verified Supplier</Text>
              </View>

              <Text style={styles.productTitle} numberOfLines={2}>
                {item.name}
              </Text>

              {/* Star Rating / Seller Trust (only show actual data) */}
              {Number(item.rating || item.seller?.rating || 0) > 0 ? (
                <View style={styles.ratingRow}>
                  <StarIcon size={11} color="#F59E0B" />
                  <Text style={styles.ratingText}>
                    {Number(item.rating || item.seller?.rating).toFixed(1)}
                    {item.reviewCount ? ` (${item.reviewCount})` : ''}
                  </Text>
                </View>
              ) : (
                <View style={styles.ratingRow}>
                  <Text style={styles.ratingText}>
                    {item.seller?.verificationStatus === 'VERIFIED' ? 'Verified Seller' : 'Catalog Item'}
                  </Text>
                </View>
              )}

              {/* Price & MOQ */}
              {(() => {
                const gross = Number(item.priceFixed || item.priceMin || 0);
                const gst = computeGstBreakdown(gross, item.gstRatePercent);
                return (
                  <View>
                    <View style={styles.priceRow}>
                      <Text style={styles.productPrice}>
                        ₹{(businessMode && item.priceFixed != null ? gst.exclGst : gross).toLocaleString('en-IN')}
                      </Text>
                      {!businessMode && item.priceMax && item.priceMax > item.priceMin && (
                        <Text style={styles.priceMaxText}>- ₹{item.priceMax.toLocaleString('en-IN')}</Text>
                      )}
                    </View>
                    {businessMode && gross > 0 && (
                      <Text style={{ fontSize: 10, fontWeight: '700', color: '#059669', marginTop: 1 }}>
                        Excl. GST • Save ₹{gst.gstAmount.toLocaleString('en-IN')} ITC
                      </Text>
                    )}
                  </View>
                );
              })()}

              <Text style={styles.moqText}>MOQ: {item.moq || 1} units</Text>

              {/* Action Buttons */}
              <View style={styles.cardActionRow}>
                <TouchableOpacity
                  style={styles.quoteBtn}
                  onPress={() =>
                    navigation.navigate('ProductDetail', { productId: item.id })
                  }
                >
                  <Text style={styles.quoteBtnText}>Get Best Price</Text>
                </TouchableOpacity>
              </View>
            </View>
          </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          !loading && (
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyIcon}>📦</Text>
              <Text style={styles.emptyText}>No products found matching your search.</Text>
              <TouchableOpacity style={styles.emptyResetBtn} onPress={() => { setQuery(''); setSelectedCat('all'); }}>
                <Text style={styles.emptyResetBtnText}>Reset Filters</Text>
              </TouchableOpacity>
            </View>
          )
        }
      />
    </View>
  );
}

function getStyles(theme, width = Dimensions.get('window').width, insets = { top: 0, bottom: 0 }) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    topBar: {
      backgroundColor: theme.headerBg || '#0F172A',
      paddingTop: Math.max((insets?.top || 0) + 8, 16),
      paddingBottom: 10,
      paddingHorizontal: 12,
    },
    topRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    topActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    gstChip: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.22)',
      backgroundColor: 'rgba(255,255,255,0.08)',
    },
    gstChipText: {
      color: '#E2E8F0',
      fontSize: 10,
      fontWeight: '800',
    },
    iconBtn: {
      padding: 7,
      backgroundColor: 'rgba(255,255,255,0.12)',
      borderRadius: 18,
    },
    channelStrip: {
      marginTop: 8,
      flexDirection: 'row',
    },
    channelChip: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
      backgroundColor: 'rgba(255,255,255,0.1)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.15)',
      marginRight: 8,
    },
    channelChipText: {
      color: '#F1F5F9',
      fontSize: 11,
      fontWeight: '700',
    },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: '#FFFFFF',
      borderRadius: 10,
      paddingHorizontal: 10,
      height: 42,
    },
    searchInput: {
      flex: 1,
      fontSize: 13,
      color: '#111827',
      marginLeft: 6,
      paddingVertical: 0,
    },
    searchToolBtn: {
      padding: 6,
      marginLeft: 4,
    },
    headerContent: {
      paddingHorizontal: 12,
      paddingTop: 8,
    },
    locationBar: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.surface2,
      paddingVertical: 7,
      paddingHorizontal: 10,
      borderRadius: 8,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    locationText: {
      fontSize: 12,
      fontWeight: '600',
      color: theme.text,
      marginLeft: 6,
      flex: 1,
    },
    primePill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: '#1A3FA0',
      paddingVertical: 2,
      paddingHorizontal: 6,
      borderRadius: 4,
      gap: 3,
    },
    primePillText: {
      fontSize: 9,
      fontWeight: '900',
      color: '#FF9900',
      letterSpacing: 0.5,
    },
    bannerScroll: {
      marginBottom: 6,
    },
    bannerCard: {
      width: width - 24,
      borderRadius: 14,
      padding: 16,
      marginRight: 10,
      justifyContent: 'space-between',
    },
    bannerBadge: {
      alignSelf: 'flex-start',
      backgroundColor: 'rgba(255,255,255,0.2)',
      paddingVertical: 3,
      paddingHorizontal: 8,
      borderRadius: 4,
      marginBottom: 8,
    },
    bannerBadgeText: {
      color: '#FFFFFF',
      fontSize: 10,
      fontWeight: '900',
      letterSpacing: 0.6,
    },
    bannerTitle: {
      color: '#FFFFFF',
      fontSize: 18,
      fontWeight: '900',
      lineHeight: 22,
      marginBottom: 4,
    },
    bannerSubtitle: {
      color: '#CBD5E1',
      fontSize: 12,
      lineHeight: 16,
      marginBottom: 12,
    },
    bannerCta: {
      alignSelf: 'flex-start',
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderRadius: 6,
      backgroundColor: 'rgba(255,255,255,0.1)',
      borderWidth: 1,
    },
    bannerCtaText: {
      fontSize: 12,
      fontWeight: '800',
    },
    bannerDots: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: 14,
      gap: 6,
    },
    dot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    catScroll: {
      marginBottom: 14,
    },
    catPill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.surface,
      paddingVertical: 8,
      paddingHorizontal: 14,
      borderRadius: 20,
      marginRight: 8,
      borderWidth: 1,
      borderColor: theme.border,
    },
    catIcon: {
      fontSize: 14,
      marginRight: 6,
    },
    catText: {
      fontSize: 12,
      fontWeight: '600',
      color: theme.text,
    },
    rfqCard: {
      backgroundColor: theme.mode === 'dark' ? '#131D33' : '#EFF6FF',
      borderRadius: 14,
      padding: 14,
      marginBottom: 16,
      borderWidth: 1.5,
      borderColor: theme.blue,
    },
    rfqHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    rfqTitleRow: {
      flex: 1,
    },
    rfqTag: {
      color: '#FF9900',
      fontSize: 10,
      fontWeight: '900',
      letterSpacing: 0.5,
      marginBottom: 2,
    },
    rfqHeading: {
      fontSize: 15,
      fontWeight: '800',
      color: theme.text,
    },
    rfqSub: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 2,
    },
    rfqInput: {
      backgroundColor: theme.surface,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
      fontSize: 12,
      borderWidth: 1,
      borderColor: theme.border,
      color: theme.text,
      marginBottom: 8,
    },
    rfqBottomRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    rfqButton: {
      backgroundColor: '#E63946',
      borderRadius: 8,
      paddingVertical: 10,
      paddingHorizontal: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rfqButtonText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '800',
    },
    dealsSection: {
      marginBottom: 16,
    },
    sectionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    sectionTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: theme.text,
    },
    timerPill: {
      backgroundColor: '#EF4444',
      paddingVertical: 2,
      paddingHorizontal: 6,
      borderRadius: 4,
      marginLeft: 8,
    },
    timerText: {
      color: '#FFFFFF',
      fontSize: 10,
      fontWeight: '900',
    },
    seeAllLink: {
      color: theme.blue,
      fontSize: 12,
      fontWeight: '700',
    },
    itemCountText: {
      fontSize: 12,
      color: theme.textMuted,
    },
    dealsScroll: {
      marginBottom: 6,
    },
    dealCard: {
      width: 140,
      backgroundColor: theme.card,
      borderRadius: 12,
      padding: 10,
      marginRight: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    dealImage: {
      width: '100%',
      height: 90,
      borderRadius: 8,
      marginBottom: 8,
    },
    dealBadge: {
      alignSelf: 'flex-start',
      backgroundColor: '#E63946',
      paddingVertical: 2,
      paddingHorizontal: 5,
      borderRadius: 3,
      marginBottom: 4,
    },
    dealBadgeText: {
      color: '#FFFFFF',
      fontSize: 9,
      fontWeight: '900',
    },
    dealTitle: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.text,
      marginBottom: 4,
    },
    dealPrice: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.blue,
      marginBottom: 6,
    },
    claimedBarBg: {
      height: 4,
      backgroundColor: theme.surface2,
      borderRadius: 2,
      overflow: 'hidden',
      marginBottom: 3,
    },
    claimedBarFill: {
      height: 4,
      backgroundColor: '#E63946',
      borderRadius: 2,
    },
    claimedText: {
      fontSize: 9,
      color: theme.textMuted,
      fontWeight: '600',
    },
    productCard: {
      flex: 1,
      margin: 6,
      backgroundColor: theme.card,
      borderRadius: 12,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.border,
      elevation: 2,
    },
    imageWrap: {
      position: 'relative',
      width: '100%',
      height: 120,
    },
    productImage: {
      width: '100%',
      height: '100%',
    },
    cardDealTag: {
      position: 'absolute',
      top: 6,
      left: 6,
      backgroundColor: '#E63946',
      paddingVertical: 2,
      paddingHorizontal: 5,
      borderRadius: 3,
    },
    cardDealTagText: {
      color: '#FFFFFF',
      fontSize: 9,
      fontWeight: '900',
    },
    productDetails: {
      padding: 10,
    },
    badgeRow: {
      marginBottom: 4,
    },
    trustBadgeText: {
      fontSize: 9.5,
      fontWeight: '700',
      color: '#059669',
    },
    productTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.text,
      marginBottom: 4,
      height: 36,
    },
    ratingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 4,
      gap: 3,
    },
    ratingText: {
      fontSize: 10,
      color: theme.textMuted,
      fontWeight: '600',
    },
    priceRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      marginBottom: 2,
    },
    productPrice: {
      fontSize: 14,
      fontWeight: '800',
      color: theme.blue,
    },
    priceMaxText: {
      fontSize: 11,
      color: theme.textMuted,
      marginLeft: 4,
      fontWeight: '600',
    },
    moqText: {
      fontSize: 10.5,
      color: theme.textMuted,
      marginBottom: 8,
    },
    cardActionRow: {
      marginTop: 2,
    },
    quoteBtn: {
      backgroundColor: theme.surface2,
      paddingVertical: 6,
      borderRadius: 6,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    quoteBtnText: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.blue,
    },
    emptyWrap: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 50,
      paddingHorizontal: 20,
    },
    emptyIcon: {
      fontSize: 40,
      marginBottom: 10,
    },
    emptyText: {
      fontSize: 14,
      color: theme.textMuted,
      textAlign: 'center',
      marginBottom: 16,
    },
    emptyResetBtn: {
      backgroundColor: theme.blue,
      paddingVertical: 8,
      paddingHorizontal: 18,
      borderRadius: 8,
    },
    emptyResetBtnText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '700',
    },
    technopacBar: {
      backgroundColor: theme.mode === 'dark' ? '#0F1A2E' : '#F0FDF4',
      marginHorizontal: 12,
      marginTop: 8,
      padding: 10,
      borderRadius: 10,
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: '#059669',
      gap: 6,
    },
    technopacBarTitle: {
      fontSize: 11,
      fontWeight: '900',
      color: '#059669',
      letterSpacing: 0.5,
    },
    technopacBarSub: {
      fontSize: 9.5,
      color: theme.textMuted,
      marginTop: 1,
    },
    serviceDeskBtn: {
      backgroundColor: '#0284C7',
      paddingVertical: 5,
      paddingHorizontal: 8,
      borderRadius: 6,
    },
    serviceDeskBtnText: {
      color: '#FFFFFF',
      fontSize: 10,
      fontWeight: '800',
    },
    hotlineDialBtn: {
      backgroundColor: '#059669',
      paddingVertical: 5,
      paddingHorizontal: 8,
      borderRadius: 6,
    },
    hotlineDialText: {
      color: '#FFFFFF',
      fontSize: 10,
      fontWeight: '800',
    },
    hotlineWaBtn: {
      backgroundColor: '#25D366',
      paddingVertical: 5,
      paddingHorizontal: 8,
      borderRadius: 6,
    },
    hotlineWaText: {
      color: '#FFFFFF',
      fontSize: 10,
      fontWeight: '800',
    },
    substrateContainer: {
      marginHorizontal: 12,
      marginTop: 14,
      marginBottom: 6,
    },
    substrateHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
    },
    substrateTitle: {
      fontSize: 11,
      fontWeight: '800',
      color: theme.mode === 'dark' ? '#94A3B8' : '#475569',
      letterSpacing: 0.5,
    },
    turnkeyLink: {
      fontSize: 11,
      fontWeight: '800',
      color: '#059669',
    },
    substrateScroll: {
      paddingBottom: 4,
    },
    substrateCard: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      padding: 10,
      marginRight: 8,
      width: 140,
    },
    substrateIcon: {
      fontSize: 20,
      marginBottom: 4,
    },
    substrateLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.text,
      marginBottom: 2,
    },
    substrateDesc: {
      fontSize: 9.5,
      color: theme.textMuted,
    },
    turnkeySpotlight: {
      backgroundColor: theme.mode === 'dark' ? '#064E3B' : '#ECFDF5',
      marginHorizontal: 12,
      marginTop: 10,
      marginBottom: 6,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: '#059669',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    turnkeySpotlightBadge: {
      fontSize: 9,
      fontWeight: '900',
      color: '#059669',
      letterSpacing: 0.5,
      marginBottom: 2,
    },
    turnkeySpotlightTitle: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.mode === 'dark' ? '#FFFFFF' : '#064E3B',
    },
    turnkeySpotlightDesc: {
      fontSize: 10,
      color: theme.mode === 'dark' ? '#A7F3D0' : '#047857',
      marginTop: 2,
    },
    turnkeySpotlightBtn: {
      backgroundColor: '#059669',
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 8,
    },
    turnkeySpotlightBtnText: {
      color: '#FFFFFF',
      fontSize: 11,
      fontWeight: '800',
    },
    roiSpotlight: {
      backgroundColor: theme.mode === 'dark' ? '#1E1B4B' : '#EEF2FF',
      marginHorizontal: 12,
      marginTop: 6,
      marginBottom: 10,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: '#6366F1',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    roiSpotlightBadge: {
      fontSize: 9,
      fontWeight: '900',
      color: '#6366F1',
      letterSpacing: 0.5,
      marginBottom: 2,
    },
    roiSpotlightTitle: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.mode === 'dark' ? '#FFFFFF' : '#312E81',
    },
    roiSpotlightDesc: {
      fontSize: 10,
      color: theme.mode === 'dark' ? '#C7D2FE' : '#4338CA',
      marginTop: 2,
    },
    roiSpotlightBtn: {
      backgroundColor: '#4F46E5',
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 8,
    },
    roiSpotlightBtnText: {
      color: '#FFFFFF',
      fontSize: 11,
      fontWeight: '800',
    },
  });
}
