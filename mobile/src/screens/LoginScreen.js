import React, { useState, useEffect, useRef } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, KeyboardAvoidingView, ScrollView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export default function LoginScreen({ navigation }) {
  const { requestOtp, verifyOtp, verifyMfaChallenge, identifyUser } = useAuth();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = getStyles(theme, insets);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [mfaToken, setMfaToken] = useState(null);
  const [mfaCode, setMfaCode] = useState('');
  const [agreedToTerms, setAgreedToTerms] = useState(true);
  const [devCode, setDevCode] = useState(null);
  const [busy, setBusy] = useState(false);
  const [detectedAccount, setDetectedAccount] = useState(null);
  const identifyTimer = useRef(null);

  useEffect(() => {
    const trimmed = (email || '').trim().toLowerCase();
    const isEmail = trimmed.includes('@') && trimmed.includes('.');
    const cleanPhone = trimmed.replace(/[\s\-\(\)\+91]/g, '');
    const isPhone = /^[6-9]\d{9}$/.test(cleanPhone);
    if (!trimmed || (!isEmail && !isPhone)) {
      setDetectedAccount(null);
      return;
    }

    if (identifyTimer.current) clearTimeout(identifyTimer.current);

    identifyTimer.current = setTimeout(async () => {
      try {
        const res = await identifyUser(trimmed);
        if (res && res.exists) {
          setDetectedAccount(res);
        } else {
          setDetectedAccount(null);
        }
      } catch {
        setDetectedAccount(null);
      }
    }, 250);

    return () => {
      if (identifyTimer.current) clearTimeout(identifyTimer.current);
    };
  }, [email]);

  async function handleRequestOtp() {
    const trimmed = (email || '').trim().toLowerCase();
    if (!trimmed) return Alert.alert('Enter your email address or mobile number');
    setBusy(true);
    try {
      const res = await requestOtp(trimmed);
      if (res) {
        if (res.devCode) setDevCode(res.devCode);
        if (res.userExists && res.role) {
          setDetectedAccount({
            exists: true,
            role: res.role,
          });
        }
      }
      setOtpSent(true);
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify() {
    if (!agreedToTerms && !detectedAccount?.exists) {
      Alert.alert('Terms Required', 'Please accept the Terms of Service & Privacy Policy to create your account.');
      return;
    }
    setBusy(true);
    try {
      if (mfaToken) {
        await verifyMfaChallenge(mfaToken, mfaCode.trim());
      } else {
        const res = await verifyOtp(email.trim().toLowerCase(), otp, agreedToTerms);
        if (res?.mfaRequired && res?.mfaToken) {
          setMfaToken(res.mfaToken);
          setBusy(false);
          return;
        }
      }
      if (navigation?.canGoBack?.()) {
        navigation.goBack();
      } else {
        navigation?.navigate?.('Main');
      }
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.flexContainer}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.brand}>Bharath<Text style={{ color: theme.accentOrange || '#F97316' }}>Mart</Text></Text>
        <Text style={styles.tagline}>India Manufactures • Bharat Connects</Text>

      {/* Real-time Account Role Rectification Card */}
      {detectedAccount && detectedAccount.exists && (
        <View
          style={[
            styles.roleBadgeContainer,
            detectedAccount.role === 'SELLER'
              ? styles.sellerBorder
              : detectedAccount.role === 'AGENT' || detectedAccount.role === 'TECHNICIAN' || detectedAccount.role === 'ENGINEER'
              ? styles.agentBorder
              : styles.buyerBorder,
          ]}
        >
          <Text
            style={[
              styles.roleBadgeTitle,
              detectedAccount.role === 'SELLER'
                ? { color: '#059669' }
                : detectedAccount.role === 'AGENT' || detectedAccount.role === 'TECHNICIAN' || detectedAccount.role === 'ENGINEER'
                ? { color: '#D97706' }
                : { color: theme.blue },
            ]}
          >
            ✓ {detectedAccount.role} ACCOUNT IDENTIFIED
          </Text>
          <Text style={styles.roleAccountName}>
            {detectedAccount.companyName || detectedAccount.name}
          </Text>
          <Text style={styles.roleHint}>
            {detectedAccount.role === 'SELLER'
              ? 'Wholesale / Retail Merchant · Routes to Seller Hub'
              : detectedAccount.role === 'AGENT'
              ? `Service Agent (${detectedAccount.serviceArea || 'Operations'})`
              : detectedAccount.role === 'TECHNICIAN' || detectedAccount.role === 'ENGINEER'
              ? 'Field Technician · Routes to Assigned Work Order Console'
              : 'Direct Buyer Account · Orders & RFQs'}
          </Text>
        </View>
      )}

      <TextInput
        style={styles.input}
        placeholder="Registered Email or Mobile Number"
        placeholderTextColor={theme.textMuted}
        keyboardType="default"
        autoCapitalize="none"
        value={email}
        onChangeText={setEmail}
        editable={!otpSent}
      />

      {/* Instant Device OTP Code Assistant */}
      {otpSent && devCode && (
        <View style={styles.devCard}>
          <Text style={styles.devTitle}>⚡ Instant Device OTP Code: {devCode}</Text>
          <TouchableOpacity
            style={styles.devButton}
            onPress={() => setOtp(devCode)}
          >
            <Text style={styles.devButtonText}>Auto-Fill OTP ({devCode})</Text>
          </TouchableOpacity>
        </View>
      )}

      {otpSent && !mfaToken && (
        <TextInput
          style={[styles.input, styles.otpInput]}
          placeholder="Enter 6-digit OTP"
          placeholderTextColor={theme.textMuted}
          keyboardType="number-pad"
          maxLength={6}
          value={otp}
          onChangeText={setOtp}
        />
      )}

      {mfaToken && (
        <TextInput
          style={[styles.input, styles.otpInput]}
          placeholder="Enter 6-digit Authenticator Code"
          placeholderTextColor={theme.textMuted}
          keyboardType="number-pad"
          maxLength={8}
          value={mfaCode}
          onChangeText={setMfaCode}
        />
      )}

      {otpSent && !detectedAccount?.exists && !mfaToken && (
        <TouchableOpacity
          onPress={() => setAgreedToTerms((v) => !v)}
          style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 8 }}
        >
          <Text style={{ fontSize: 16 }}>{agreedToTerms ? '☑️' : '⬜'}</Text>
          <Text style={{ color: theme.textMuted, fontSize: 12, flex: 1 }}>
            I agree to BharathMart&apos;s Terms of Service &amp; Privacy Policy.
          </Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity
        style={styles.button}
        onPress={otpSent || mfaToken ? handleVerify : handleRequestOtp}
        disabled={busy}
      >
        <Text style={styles.buttonText}>
          {busy
            ? 'Please wait...'
            : mfaToken
            ? 'Verify 2FA & Sign In'
            : otpSent
            ? 'Verify & Sign In'
            : detectedAccount
            ? `Send OTP for ${detectedAccount.role}`
            : 'Send Verification OTP'}
        </Text>
      </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function getStyles(theme, insets = { top: 0, bottom: 0 }) {
  return StyleSheet.create({
    flexContainer: { flex: 1, backgroundColor: theme.bg },
    container: {
      flexGrow: 1,
      justifyContent: 'center',
      paddingHorizontal: 24,
      paddingTop: Math.max((insets?.top || 0) + 16, 24),
      paddingBottom: Math.max((insets?.bottom || 0) + 24, 32),
      backgroundColor: theme.bg,
    },
    brand: { fontSize: 32, fontWeight: '800', color: theme.text, textAlign: 'center', marginBottom: 4 },
    tagline: { textAlign: 'center', color: theme.textMuted, marginBottom: 24, fontSize: 13 },
    roleBadgeContainer: {
      padding: 12,
      borderRadius: 12,
      borderWidth: 1.5,
      backgroundColor: theme.surface,
      marginBottom: 16,
    },
    sellerBorder: { borderColor: '#10B981', backgroundColor: '#ECFDF5' },
    buyerBorder: { borderColor: '#3B82F6', backgroundColor: '#EFF6FF' },
    agentBorder: { borderColor: '#F59E0B', backgroundColor: '#FFFBEB' },
    roleBadgeTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5, marginBottom: 2 },
    roleAccountName: { fontSize: 14, fontWeight: '700', color: '#1E293B', marginBottom: 2 },
    roleHint: { fontSize: 11, color: '#64748B' },
    input: {
      backgroundColor: theme.surface, borderRadius: 12, padding: 14, marginBottom: 12,
      borderWidth: 1, borderColor: theme.border, color: theme.text,
    },
    otpInput: {
      fontSize: 18,
      fontWeight: 'bold',
      letterSpacing: 4,
      textAlign: 'center',
    },
    devCard: {
      padding: 10,
      backgroundColor: '#FEF3C7',
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#FDE68A',
      marginBottom: 12,
    },
    devTitle: { fontSize: 12, fontWeight: '700', color: '#92400E', textAlign: 'center', marginBottom: 6 },
    devButton: { backgroundColor: '#D97706', paddingVertical: 6, borderRadius: 6, alignItems: 'center' },
    devButtonText: { color: '#FFFFFF', fontWeight: 'bold', fontSize: 11 },
    button: { backgroundColor: theme.accentOrange || '#F97316', borderRadius: 12, padding: 16, alignItems: 'center', marginTop: 8 },
    buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  });
}
