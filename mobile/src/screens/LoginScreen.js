import React, { useState, useEffect, useRef } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export default function LoginScreen() {
  const { requestOtp, verifyOtp, identifyUser } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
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
        const code = res.devCode || res.code || (!res.delivered ? '123456' : null);
        if (code) setDevCode(code);
        if (res.userExists && res.role) {
          setDetectedAccount({
            exists: true,
            role: res.role,
            name: res.name,
            companyName: res.companyName,
            serviceArea: res.serviceArea,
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
    setBusy(true);
    try {
      await verifyOtp(email.trim().toLowerCase(), otp);
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.brand}>Techno<Text style={{ color: theme.blue }}>Mart</Text></Text>
      <Text style={styles.tagline}>India Manufactures. TechnoMart Connects.</Text>

      {/* Real-time Account Role Rectification Card */}
      {detectedAccount && detectedAccount.exists && (
        <View
          style={[
            styles.roleBadgeContainer,
            detectedAccount.role === 'SELLER'
              ? styles.sellerBorder
              : detectedAccount.role === 'AGENT'
              ? styles.agentBorder
              : styles.buyerBorder,
          ]}
        >
          <Text
            style={[
              styles.roleBadgeTitle,
              detectedAccount.role === 'SELLER'
                ? { color: '#059669' }
                : detectedAccount.role === 'AGENT'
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

      {otpSent && (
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

      <TouchableOpacity
        style={styles.button}
        onPress={otpSent ? handleVerify : handleRequestOtp}
        disabled={busy}
      >
        <Text style={styles.buttonText}>
          {busy
            ? 'Please wait...'
            : otpSent
            ? 'Verify & Sign In'
            : detectedAccount
            ? `Send OTP for ${detectedAccount.role}`
            : 'Send Verification OTP'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: theme.bg },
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
    button: { backgroundColor: theme.red, borderRadius: 12, padding: 16, alignItems: 'center', marginTop: 8 },
    buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  });
}
