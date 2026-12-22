import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import {
  RfqIcon,
  ShieldIcon,
  CheckCircleIcon,
} from '../components/AppIcons';

const UNITS = ['Pieces', 'Sets', 'Kg', 'Tons', 'Meters', 'Litres', 'Boxes'];
const URGENCIES = [
  { label: 'Immediate (1-3 days)', days: 3 },
  { label: 'Within 15 days', days: 15 },
  { label: 'Regular / Monthly requirement', days: 30 },
];

export default function PostRfqScreen({ route, navigation }) {
  const params = route.params || {};
  const resolvedProductName = params.initialProductName || params.prefilledTitle || params.initialTitle || '';
  const resolvedQuantity = params.initialQuantity || '';
  const resolvedSpecs = params.prefilledSpecs || params.initialDescription || '';
  const resolvedCategoryHint = params.prefilledCategory || params.initialCategory || '';
  const { token } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [productName, setProductName] = useState(resolvedProductName);
  const [categories, setCategories] = useState([]);
  const [categoriesError, setCategoriesError] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [quantity, setQuantity] = useState(resolvedQuantity);
  const [selectedUnit, setSelectedUnit] = useState('Pieces');
  const [targetPrice, setTargetPrice] = useState('');
  const [urgency, setUrgency] = useState(URGENCIES[1].label);
  const [pincode, setPincode] = useState('400001');
  const [frequency, setFrequency] = useState('ONE_TIME');
  const [specifications, setSpecifications] = useState(resolvedSpecs);
  const [busy, setBusy] = useState(false);
  const [createdRfq, setCreatedRfq] = useState(null);

  function loadCategories() {
    setCategoriesError('');
    api.getCategories()
      .then((res) => {
        const list = Array.isArray(res) ? res : res?.categories || [];
        setCategories(list);
        if (list.length > 0) {
          const hint = String(resolvedCategoryHint || '').trim().toLowerCase();
          const matched = hint
            ? list.find((c) => c.id === resolvedCategoryHint || c.slug?.toLowerCase() === hint || c.name?.toLowerCase().includes(hint))
            : null;
          setSelectedCategoryId((matched || list[0]).id);
        }
      })
      .catch((err) => {
        setCategoriesError(err?.message || 'Unable to load product categories.');
      });
  }

  useEffect(() => {
    loadCategories();
  }, [resolvedCategoryHint]);

  async function handleSubmit() {
    if (!token) {
      Alert.alert('Login Required', 'Please sign in to post a buy requirement.');
      return;
    }
    if (!productName.trim()) {
      Alert.alert('Required', 'Please enter the product or equipment you need.');
      return;
    }
    const qtyNum = Number(quantity);
    if (!qtyNum || qtyNum <= 0) {
      Alert.alert('Required', 'Please enter a valid required quantity.');
      return;
    }

    const urgObj = URGENCIES.find((u) => u.label === urgency) || URGENCIES[1];
    const deliveryDate = new Date(Date.now() + urgObj.days * 86400000).toISOString();

    setBusy(true);
    try {
      const catId = selectedCategoryId || categories[0]?.id;
      if (!catId) {
        Alert.alert('Category Required', 'Please select or wait for product categories to load.');
        setBusy(false);
        return;
      }
      const desc = specifications.trim()
        ? `${productName.trim()} — ${specifications.trim()}`
        : `Industrial B2B requirement for ${qtyNum} ${selectedUnit} of ${productName.trim()} at ${pincode.trim() || 'India'}.`;
      const result = await api.createBuyRequirement(token, {
        categoryId: catId,
        description: desc.length >= 10 ? desc : `${desc} (Standard specs)`,
        quantity: `${qtyNum}`,
        unitOfMeasurement: selectedUnit,
        budget: targetPrice ? `₹${Math.round(Number(targetPrice) * qtyNum)}` : undefined,
        targetPrice: targetPrice ? Number(targetPrice) : undefined,
        deliveryCity: pincode.trim() || 'Mumbai',
        deliveryTimeline: deliveryDate.slice(0, 10),
        isRecurring: frequency === 'RECURRING',
        qualityRequirements: urgency,
        status: 'OPEN',
      });
      setCreatedRfq(result);
    } catch (err) {
      Alert.alert('Submission Error', err.message || 'Could not post RFQ.');
    } finally {
      setBusy(false);
    }
  }

  if (createdRfq) {
    return (
      <View style={styles.centerContainer}>
        <View style={styles.successCard}>
          <CheckCircleIcon size={56} color="#10B981" />
          <Text style={styles.successTitle}>Requirement Posted!</Text>
          <Text style={styles.successDesc}>
            Your RFQ for <Text style={{ fontWeight: '800', color: theme.text }}>{productName}</Text> ({quantity} {selectedUnit}) is live on BharathMart.
          </Text>

          <View style={styles.supplierCallout}>
            <Text style={styles.supplierCalloutTitle}>RFQ Reference & Status:</Text>
            <Text style={styles.supplierCalloutItem}>• RFQ ID: #{String(createdRfq.id || '').slice(-8)}</Text>
            <Text style={styles.supplierCalloutItem}>• Status: {createdRfq.status || 'OPEN'}</Text>
            <Text style={styles.supplierCalloutItem}>• Delivery Destination: {createdRfq.deliveryCity || pincode}</Text>
          </View>

          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => {
              setCreatedRfq(null);
              setProductName('');
              setQuantity('');
              setSpecifications('');
              navigation.navigate('MyRfqs');
            }}
          >
            <Text style={styles.primaryBtnText}>Open My RFQs & Quotes ➔</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() => {
              setCreatedRfq(null);
              navigation.navigate('Main', { screen: 'HomeTab' });
            }}
          >
            <Text style={styles.secondaryBtnText}>Back to Marketplace</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
      {/* Top Value Banner */}
      <View style={styles.headerCard}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
          <RfqIcon size={24} color="#FF9900" focused={true} />
          <Text style={styles.headerTitle}>Post Buy Requirement (RFQ)</Text>
        </View>
        <Text style={styles.headerSubtitle}>
          Receive competitive price quotes, tiered wholesale slabs, and lead time proposals directly from verified manufacturers.
        </Text>
        <View style={styles.guaranteeRow}>
          <ShieldIcon size={14} color="#10B981" />
          <Text style={styles.guaranteeText}>100% Free • Verified Manufacturers • GST Compliant</Text>
        </View>
      </View>

      {/* Form Card */}
      <View style={styles.formCard}>
        <Text style={styles.label}>Product / Equipment Name *</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. Stainless Steel Fasteners, VFFS Machine, Cotton Yarn"
          placeholderTextColor={theme.textMuted}
          value={productName}
          onChangeText={setProductName}
        />

        <View style={styles.row}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={styles.label}>Quantity *</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. 500"
              placeholderTextColor={theme.textMuted}
              value={quantity}
              onChangeText={setQuantity}
              keyboardType="numeric"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Unit</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.unitScroll}>
              {UNITS.map((u) => (
                <TouchableOpacity
                  key={u}
                  style={[styles.unitChip, selectedUnit === u && styles.unitChipSelected]}
                  onPress={() => setSelectedUnit(u)}
                >
                  <Text style={[styles.unitChipText, selectedUnit === u && styles.unitChipTextSelected]}>
                    {u}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>

        <Text style={styles.label}>Estimated Target Price (₹ per unit, optional)</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. 250 (Leave blank for market best offers)"
          placeholderTextColor={theme.textMuted}
          value={targetPrice}
          onChangeText={setTargetPrice}
          keyboardType="numeric"
        />

        {categoriesError ? (
          <View style={{ marginBottom: 10, padding: 10, borderRadius: 8, backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA' }}>
            <Text style={{ fontSize: 12, color: '#991B1B', marginBottom: 6 }}>{categoriesError}</Text>
            <TouchableOpacity onPress={loadCategories}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#1A3FA0' }}>Retry Loading Categories</Text>
            </TouchableOpacity>
          </View>
        ) : categories.length > 0 && (
          <>
            <Text style={styles.label}>Category</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
              {categories.slice(0, 12).map((cat) => (
                <TouchableOpacity
                  key={cat.id}
                  style={[styles.unitChip, selectedCategoryId === cat.id && styles.unitChipSelected]}
                  onPress={() => setSelectedCategoryId(cat.id)}
                >
                  <Text style={[styles.unitChipText, selectedCategoryId === cat.id && styles.unitChipTextSelected]}>
                    {cat.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </>
        )}

        <Text style={styles.label}>Requirement Urgency</Text>
        <View style={styles.urgencyRow}>
          {URGENCIES.map((urg) => (
            <TouchableOpacity
              key={urg.label}
              style={[styles.urgencyBtn, urgency === urg.label && styles.urgencyBtnSelected]}
              onPress={() => setUrgency(urg.label)}
            >
              <Text style={[styles.urgencyBtnText, urgency === urg.label && styles.urgencyBtnTextSelected]}>
                {urg.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Frequency</Text>
        <View style={styles.urgencyRow}>
          {[
            { id: 'ONE_TIME', label: 'One-Time' },
            { id: 'RECURRING', label: 'Recurring / Monthly' },
          ].map((f) => (
            <TouchableOpacity
              key={f.id}
              style={[styles.urgencyBtn, frequency === f.id && styles.urgencyBtnSelected]}
              onPress={() => setFrequency(f.id)}
            >
              <Text style={[styles.urgencyBtnText, frequency === f.id && styles.urgencyBtnTextSelected]}>
                {f.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Delivery Pincode / Destination City</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. 400001 (Mumbai)"
          placeholderTextColor={theme.textMuted}
          value={pincode}
          onChangeText={setPincode}
          keyboardType="numeric"
        />

        <Text style={styles.label}>Technical Specifications & Quality Requirements</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          placeholder="Mention grade, dimensions, tolerances, packaging requirements, custom branding, or inspection certifications needed..."
          placeholderTextColor={theme.textMuted}
          value={specifications}
          onChangeText={setSpecifications}
          multiline
          numberOfLines={4}
        />

        {/* Submit CTA */}
        <TouchableOpacity style={styles.submitBtn} onPress={handleSubmit} disabled={busy}>
          {busy ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.submitBtnText}>⚡ Broadcast RFQ to Verified Sellers</Text>
          )}
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    headerCard: {
      backgroundColor: theme.mode === 'dark' ? '#131D33' : '#EFF6FF',
      borderRadius: 14,
      padding: 16,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: theme.border,
    },
    headerTitle: {
      fontSize: 18,
      fontWeight: '900',
      color: theme.text,
      marginLeft: 8,
    },
    headerSubtitle: {
      fontSize: 12.5,
      color: theme.textMuted,
      lineHeight: 18,
      marginBottom: 10,
    },
    guaranteeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    guaranteeText: {
      fontSize: 11,
      fontWeight: '700',
      color: '#059669',
    },
    formCard: {
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 16,
      borderWidth: 1,
      borderColor: theme.border,
    },
    label: {
      fontSize: 12.5,
      fontWeight: '700',
      color: theme.text,
      marginBottom: 6,
      marginTop: 10,
    },
    input: {
      backgroundColor: theme.surface2,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 13,
      color: theme.text,
      borderWidth: 1,
      borderColor: theme.border,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
    },
    unitScroll: {
      flexDirection: 'row',
      marginTop: 2,
    },
    unitChip: {
      paddingVertical: 8,
      paddingHorizontal: 10,
      borderRadius: 8,
      backgroundColor: theme.surface2,
      borderWidth: 1,
      borderColor: theme.border,
      marginRight: 6,
    },
    unitChipSelected: {
      backgroundColor: theme.blue,
      borderColor: theme.blue,
    },
    unitChipText: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.text,
    },
    unitChipTextSelected: {
      color: '#FFFFFF',
    },
    urgencyRow: {
      gap: 6,
    },
    urgencyBtn: {
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 8,
      backgroundColor: theme.surface2,
      borderWidth: 1,
      borderColor: theme.border,
    },
    urgencyBtnSelected: {
      backgroundColor: theme.blue,
      borderColor: theme.blue,
    },
    urgencyBtnText: {
      fontSize: 11.5,
      fontWeight: '600',
      color: theme.text,
    },
    urgencyBtnTextSelected: {
      color: '#FFFFFF',
      fontWeight: '700',
    },
    textArea: {
      height: 90,
      textAlignVertical: 'top',
    },
    submitBtn: {
      backgroundColor: '#E63946',
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: 'center',
      marginTop: 20,
    },
    submitBtnText: {
      color: '#FFFFFF',
      fontSize: 14,
      fontWeight: '800',
    },
    centerContainer: {
      flex: 1,
      backgroundColor: theme.bg,
      justifyContent: 'center',
      padding: 20,
    },
    successCard: {
      backgroundColor: theme.card,
      borderRadius: 16,
      padding: 24,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    successTitle: {
      fontSize: 20,
      fontWeight: '900',
      color: theme.text,
      marginTop: 14,
      marginBottom: 6,
    },
    successDesc: {
      fontSize: 13,
      color: theme.textMuted,
      textAlign: 'center',
      lineHeight: 18,
      marginBottom: 16,
    },
    supplierCallout: {
      width: '100%',
      backgroundColor: theme.surface2,
      borderRadius: 10,
      padding: 12,
      marginBottom: 20,
    },
    supplierCalloutTitle: {
      fontSize: 12,
      fontWeight: '800',
      color: '#FF9900',
      marginBottom: 6,
    },
    supplierCalloutItem: {
      fontSize: 11.5,
      color: theme.text,
      lineHeight: 18,
    },
    primaryBtn: {
      backgroundColor: theme.blue,
      borderRadius: 10,
      paddingVertical: 12,
      paddingHorizontal: 20,
      width: '100%',
      alignItems: 'center',
      marginBottom: 10,
    },
    primaryBtnText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '800',
    },
    secondaryBtn: {
      paddingVertical: 8,
    },
    secondaryBtnText: {
      color: theme.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
  });
}

