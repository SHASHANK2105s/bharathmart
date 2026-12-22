import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { api } from '../api/client';

export default function PincodeEstimator({ defaultPincode = '' }) {
  const [pincode, setPincode] = useState(defaultPincode);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [showCouriers, setShowCouriers] = useState(false);

  async function handleCheck() {
    const cleanPin = pincode.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      setError('Please enter a valid 6-digit Indian PIN code.');
      setResult(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await api.checkShippingServiceability(cleanPin);
      setResult(data);
    } catch (err) {
      setError(err.message || 'Could not verify delivery. Please try again.');
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.headerIcon}>📍</Text>
        <Text style={styles.headerTitle}>Delivery & Courier Serviceability</Text>
      </View>

      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          keyboardType="numeric"
          maxLength={6}
          placeholder="Enter 6-digit Pincode"
          placeholderTextColor="#94a3b8"
          value={pincode}
          onChangeText={(val) => {
            setPincode(val.replace(/\D/g, ''));
            if (error) setError(null);
          }}
        />
        <TouchableOpacity
          style={[styles.checkBtn, (loading || pincode.length < 6) && styles.checkBtnDisabled]}
          disabled={loading || pincode.length < 6}
          onPress={handleCheck}
        >
          {loading ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Text style={styles.checkBtnText}>Check</Text>
          )}
        </TouchableOpacity>
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>⚠️ {error}</Text>
        </View>
      ) : null}

      {result && result.serviceable ? (
        <View style={styles.resultBox}>
          <View style={styles.statusRow}>
            <Text style={styles.successIcon}>✓</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.successTitle}>Available for Delivery to {pincode}</Text>
              <Text style={styles.estimateSub}>
                Estimated Arrival: <Text style={styles.estimateHighlight}>{result.estimatedDays}</Text>
              </Text>
              {result.sameDay && (
                <View style={styles.sameDayBadge}>
                  <Text style={styles.sameDayText}>⚡ Same-Day Delivery: Arrives Today (2–4 hrs)</Text>
                </View>
              )}
            </View>
            {result.availableCouriers.some((c) => c.cod === 1) && (
              <View style={styles.codBadge}>
                <Text style={styles.codText}>COD Available</Text>
              </View>
            )}
          </View>

          {result.availableCouriers && result.availableCouriers.length > 0 && (
            <View style={styles.couriersContainer}>
              <TouchableOpacity
                onPress={() => setShowCouriers(!showCouriers)}
                style={styles.toggleCouriersBtn}
              >
                <Text style={styles.toggleCouriersText}>
                  🚚 {result.availableCouriers.length} Express Partners ({result.availableCouriers.slice(0, 3).map((c) => c.courierName).join(', ')}) {showCouriers ? '▲' : '▼'}
                </Text>
              </TouchableOpacity>

              {showCouriers && (
                <View style={styles.courierList}>
                  {result.availableCouriers.map((c, i) => (
                    <View key={i} style={styles.courierItem}>
                      <Text style={styles.courierName}>📦 {c.courierName}</Text>
                      <Text style={styles.courierDetail}>
                        ~{c.estimatedDeliveryDays} days · ₹{c.rate}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}

          <View style={styles.trustFooter}>
            <Text style={styles.trustItem}>🛡️ Verified Courier Shipping</Text>
            <Text style={styles.trustItem}>•</Text>
            <Text style={styles.trustItem}>Transit Protection Included</Text>
          </View>
        </View>
      ) : null}

      {result && !result.serviceable ? (
        <View style={styles.unserviceableBox}>
          <Text style={styles.unserviceableText}>
            ❌ Delivery is currently unavailable for PIN code {pincode}.
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#f0f9ff',
    borderWidth: 1,
    borderColor: '#bae6fd',
    borderRadius: 16,
    padding: 14,
    marginVertical: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  headerIcon: {
    fontSize: 14,
    marginRight: 6,
  },
  headerTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0369a1',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    flex: 1,
    height: 42,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
    color: '#1e293b',
  },
  checkBtn: {
    height: 42,
    paddingHorizontal: 18,
    backgroundColor: '#0284c7',
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkBtnDisabled: {
    opacity: 0.5,
  },
  checkBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  errorBox: {
    marginTop: 8,
  },
  errorText: {
    color: '#dc2626',
    fontSize: 12,
  },
  resultBox: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#e0f2fe',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  successIcon: {
    fontSize: 16,
    color: '#059669',
    fontWeight: 'bold',
    marginRight: 8,
    marginTop: 2,
  },
  successTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#065f46',
  },
  estimateSub: {
    fontSize: 12,
    color: '#475569',
    marginTop: 2,
  },
  estimateHighlight: {
    color: '#0f172a',
    fontWeight: '600',
  },
  sameDayBadge: {
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#f59e0b',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 6,
    alignSelf: 'flex-start',
  },
  sameDayText: {
    color: '#b45309',
    fontSize: 11,
    fontWeight: '700',
  },
  codBadge: {
    backgroundColor: '#d1fae5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  codText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#065f46',
  },
  couriersContainer: {
    marginTop: 8,
  },
  toggleCouriersBtn: {
    paddingVertical: 4,
  },
  toggleCouriersText: {
    fontSize: 11,
    color: '#0369a1',
    fontWeight: '600',
  },
  courierList: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    padding: 8,
    marginTop: 6,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  courierItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  courierName: {
    fontSize: 12,
    color: '#334155',
    fontWeight: '500',
  },
  courierDetail: {
    fontSize: 11,
    color: '#64748b',
  },
  trustFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    paddingTop: 6,
  },
  trustItem: {
    fontSize: 10,
    color: '#64748b',
  },
  unserviceableBox: {
    marginTop: 10,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 8,
    padding: 8,
  },
  unserviceableText: {
    color: '#b91c1c',
    fontSize: 12,
  },
});

