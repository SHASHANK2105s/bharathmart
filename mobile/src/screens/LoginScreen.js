import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { useAuth } from '../context/AuthContext';

export default function LoginScreen() {
  const { requestOtp, verifyOtp } = useAuth();
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleRequestOtp() {
    if (!phone) return Alert.alert('Enter your mobile number');
    setBusy(true);
    try {
      await requestOtp(phone);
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
      await verifyOtp(phone, otp);
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.brand}>Bharath<Text style={{ color: '#E63946' }}>Mart</Text></Text>
      <Text style={styles.tagline}>India Manufactures. BharathMart Connects.</Text>

      <TextInput
        style={styles.input}
        placeholder="Mobile number"
        keyboardType="phone-pad"
        value={phone}
        onChangeText={setPhone}
        editable={!otpSent}
      />

      {otpSent && (
        <TextInput
          style={styles.input}
          placeholder="Enter OTP"
          keyboardType="number-pad"
          value={otp}
          onChangeText={setOtp}
        />
      )}

      <TouchableOpacity
        style={styles.button}
        onPress={otpSent ? handleVerify : handleRequestOtp}
        disabled={busy}
      >
        <Text style={styles.buttonText}>{busy ? 'Please wait...' : otpSent ? 'Verify & Continue' : 'Send OTP'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#F7F8FA' },
  brand: { fontSize: 32, fontWeight: '800', color: '#1A3FA0', textAlign: 'center', marginBottom: 4 },
  tagline: { textAlign: 'center', color: '#1F2430', marginBottom: 32 },
  input: {
    backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 12,
    borderWidth: 1, borderColor: '#E1E4EA',
  },
  button: { backgroundColor: '#E63946', borderRadius: 12, padding: 16, alignItems: 'center', marginTop: 8 },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
