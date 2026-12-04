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
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';
import { CheckCircleIcon, ShieldIcon, BuildingIcon } from '../components/AppIcons';

const ENTITY_TYPES = [
  { id: 'PROPRIETORSHIP', label: 'Proprietorship' },
  { id: 'PARTNERSHIP', label: 'Partnership' },
  { id: 'LLP', label: 'LLP' },
  { id: 'PVT_LTD', label: 'Pvt Ltd' },
  { id: 'PUBLIC_LTD', label: 'Public Ltd' },
];

export default function BuyerBusinessProfileScreen() {
  const { token } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [verifyingGst, setVerifyingGst] = useState(false);

  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState('PROPRIETORSHIP');
  const [gstNo, setGstNo] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState('');
  const [registeredAddress, setRegisteredAddress] = useState('');
  const [preferredPaymentTerms, setPreferredPaymentTerms] = useState('Net 30 / UPI / Escrow');
  const [gstStatus, setGstStatus] = useState('NOT_SUBMITTED');
  const [gstSource, setGstSource] = useState('SELF_DECLARED');
  const [gstLegalName, setGstLegalName] = useState('');
  const [history, setHistory] = useState({ totalOrders: 0, totalSpend: 0, totalRfqs: 0, acceptedQuotations: 0 });

  async function loadProfile() {
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const data = await api.getBuyerProfile(token);
      if (data?.profile) {
        const p = data.profile;
        setBusinessName(p.businessName || '');
        setBusinessType(p.businessType || 'PROPRIETORSHIP');
        setGstNo(p.gstNo || '');
        setCity(p.city || '');
        setStateName(p.state || '');
        setPincode(p.pincode || '');
        setRegisteredAddress(p.registeredAddress || '');
        setPreferredPaymentTerms(p.procurementPreferences?.preferredPaymentTerms || 'Net 30 / UPI / Escrow');
        setGstStatus(p.gstVerificationStatus || 'NOT_SUBMITTED');
        setGstSource(p.gstVerificationSource || 'SELF_DECLARED');
        setGstLegalName(p.gstLegalName || '');
      }
      if (data?.purchasingHistory) {
        setHistory(data.purchasingHistory);
      }
    } catch (err) {
      Alert.alert('Load Failed', err.message || 'Could not load business profile');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadProfile();
  }, [token]);

  async function handleSave() {
    if (!businessName.trim() || businessName.trim().length < 2) {
      Alert.alert('Required', 'Please enter your registered business name.');
      return;
    }
    setSaving(true);
    try {
      const updated = await api.updateBuyerProfile(token, {
        businessName: businessName.trim(),
        businessType,
        gstNo: gstNo.trim().toUpperCase() || undefined,
        registeredAddress: registeredAddress.trim() || undefined,
        city: city.trim() || undefined,
        state: stateName.trim() || undefined,
        pincode: pincode.trim() || undefined,
        procurementPreferences: {
          preferredPaymentTerms: preferredPaymentTerms.trim() || undefined,
        },
      });
      setGstStatus(updated.gstVerificationStatus || gstStatus);
      setGstSource(updated.gstVerificationSource || gstSource);
      Alert.alert('Saved', 'Your B2B buyer profile has been updated.');
    } catch (err) {
      Alert.alert('Save Error', err.message || 'Failed to save business profile');
    } finally {
      setSaving(false);
    }
  }

  async function handleVerifyGst() {
    const clean = gstNo.trim().toUpperCase();
    if (!clean) {
      Alert.alert('Enter GSTIN', 'Enter your 15-character GSTIN first.');
      return;
    }
    setVerifyingGst(true);
    try {
      const res = await api.verifyBuyerGst(token, clean);
      setGstStatus(res.verification?.status || res.profile?.gstVerificationStatus || 'PENDING_REVIEW');
      setGstSource(res.verification?.source || res.profile?.gstVerificationSource || 'SELF_DECLARED');
      setGstLegalName(res.verification?.legalName || res.profile?.gstLegalName || '');
      Alert.alert(
        res.verification?.verified ? 'GSTIN Verified' : 'GSTIN Submitted',
        res.verification?.verified
          ? `Verified legal name: ${res.verification.legalName || clean}`
          : res.verification?.note || 'GSTIN recorded for verification.'
      );
    } catch (err) {
      Alert.alert('Verification Error', err.message || 'Invalid GSTIN');
    } finally {
      setVerifyingGst(false);
    }
  }

  if (loading) {
    return (
      <View style={[styles.container, styles.center]}>
        <ActivityIndicator size="large" color={theme.blue} />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16, paddingBottom: 36 }}>
      <View style={styles.heroCard}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <BuildingIcon size={24} color="#1A3FA0" />
          <Text style={styles.heroTitle}>B2B Buyer Business Profile</Text>
        </View>
        <Text style={styles.heroSub}>
          Add GSTIN and procurement preferences to unlock B2B tax invoices and faster supplier quotes.
        </Text>
        <View style={styles.statusPill}>
          {gstStatus === 'VERIFIED' ? <CheckCircleIcon size={14} color="#059669" /> : <ShieldIcon size={14} color="#D97706" />}
          <Text style={styles.statusText}>
            GST Status: {gstStatus} ({gstSource === 'PROVIDER_API' ? 'Registry Verified' : 'Self-Declared'})
            {gstLegalName ? ` · ${gstLegalName}` : ''}
          </Text>
        </View>
      </View>

      {/* Purchasing Stats */}
      <View style={styles.statsRow}>
        <View style={styles.statTile}>
          <Text style={styles.statVal}>{history.totalOrders}</Text>
          <Text style={styles.statLbl}>Orders</Text>
        </View>
        <View style={styles.statTile}>
          <Text style={styles.statVal}>₹{Math.round(history.totalSpend || 0).toLocaleString('en-IN')}</Text>
          <Text style={styles.statLbl}>Spend</Text>
        </View>
        <View style={styles.statTile}>
          <Text style={styles.statVal}>{history.totalRfqs}</Text>
          <Text style={styles.statLbl}>RFQs</Text>
        </View>
        <View style={styles.statTile}>
          <Text style={styles.statVal}>{history.acceptedQuotations}</Text>
          <Text style={styles.statLbl}>Won Quotes</Text>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Legal Business Name *</Text>
        <TextInput
          style={styles.input}
          value={businessName}
          onChangeText={setBusinessName}
          placeholder="e.g. Apex Precision Industries Pvt Ltd"
          placeholderTextColor={theme.textMuted}
        />

        <Text style={styles.label}>Entity Type</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
          {ENTITY_TYPES.map((t) => (
            <TouchableOpacity
              key={t.id}
              style={[styles.chip, businessType === t.id && styles.chipActive]}
              onPress={() => setBusinessType(t.id)}
            >
              <Text style={[styles.chipText, businessType === t.id && styles.chipTextActive]}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <Text style={styles.label}>GSTIN (15-character)</Text>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <TextInput
            style={[styles.input, { flex: 1, marginBottom: 0 }]}
            value={gstNo}
            onChangeText={setGstNo}
            autoCapitalize="characters"
            maxLength={15}
            placeholder="27AAAAA0000A1Z5"
            placeholderTextColor={theme.textMuted}
          />
          <TouchableOpacity style={styles.verifyBtn} onPress={handleVerifyGst} disabled={verifyingGst}>
            <Text style={styles.verifyBtnText}>{verifyingGst ? '...' : 'Verify'}</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.label}>Registered Business Address</Text>
        <TextInput
          style={styles.input}
          value={registeredAddress}
          onChangeText={setRegisteredAddress}
          placeholder="Plot No, Industrial Estate, MIDC"
          placeholderTextColor={theme.textMuted}
        />

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>City</Text>
            <TextInput style={styles.input} value={city} onChangeText={setCity} placeholder="Mumbai" placeholderTextColor={theme.textMuted} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>State</Text>
            <TextInput style={styles.input} value={stateName} onChangeText={setStateName} placeholder="Maharashtra" placeholderTextColor={theme.textMuted} />
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>PIN Code</Text>
            <TextInput
              style={styles.input}
              value={pincode}
              onChangeText={setPincode}
              keyboardType="numeric"
              maxLength={6}
              placeholder="400001"
              placeholderTextColor={theme.textMuted}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Payment Terms Pref</Text>
            <TextInput
              style={styles.input}
              value={preferredPaymentTerms}
              onChangeText={setPreferredPaymentTerms}
              placeholder="Net 30 / Escrow"
              placeholderTextColor={theme.textMuted}
            />
          </View>
        </View>

        <TouchableOpacity style={styles.saveBtn} onPress={handleSave} disabled={saving}>
          {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveBtnText}>Save Business Profile</Text>}
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    center: { justifyContent: 'center', alignItems: 'center' },
    heroCard: {
      backgroundColor: theme.surface,
      borderRadius: 12,
      padding: 14,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    heroTitle: { fontSize: 17, fontWeight: '800', color: theme.text },
    heroSub: { fontSize: 12.5, color: theme.textMuted, marginTop: 6, lineHeight: 18 },
    statusPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 10,
      backgroundColor: theme.surface2,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
    },
    statusText: { fontSize: 11.5, fontWeight: '700', color: theme.text, flex: 1 },
    statsRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
    statTile: {
      flex: 1,
      backgroundColor: theme.surface,
      borderRadius: 10,
      padding: 10,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    statVal: { fontSize: 14, fontWeight: '900', color: theme.text },
    statLbl: { fontSize: 11, color: theme.textMuted, marginTop: 2 },
    card: {
      backgroundColor: theme.surface,
      borderRadius: 12,
      padding: 14,
      borderWidth: 1,
      borderColor: theme.border,
    },
    label: { fontSize: 12.5, fontWeight: '700', color: theme.text, marginTop: 10, marginBottom: 5 },
    input: {
      backgroundColor: theme.surface2,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 9,
      color: theme.text,
      fontSize: 13.5,
      marginBottom: 4,
    },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface2,
      marginRight: 8,
    },
    chipActive: { backgroundColor: '#1A3FA0', borderColor: '#1A3FA0' },
    chipText: { fontSize: 12, fontWeight: '700', color: theme.textMuted },
    chipTextActive: { color: '#FFFFFF' },
    verifyBtn: {
      backgroundColor: '#059669',
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 8,
    },
    verifyBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
    saveBtn: {
      backgroundColor: '#1A3FA0',
      borderRadius: 10,
      paddingVertical: 13,
      alignItems: 'center',
      marginTop: 16,
    },
    saveBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14.5 },
  });
}
