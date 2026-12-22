import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { api } from '../api/client';
import { resolveMediaUrl } from '../utils/productImage';
import { useAuth } from '../context/AuthContext';
import { GSTBadge, BharathAssureBadge } from './TrustBadges';

export default function MobileInquiryModal({
  visible,
  onClose,
  productId,
  productName = 'Industrial Machine',
  productImage,
  productPrice,
  sellerId,
  sellerName = 'Verified Supplier',
  sellerLocation = 'Bengaluru, Karnataka',
  isGstVerified = true,
  isTrustSeal = true,
}) {
  const { user, token } = useAuth();
  const [mobile, setMobile] = useState('');
  const [name, setName] = useState(user?.name || '');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState('phone'); // 'phone' | 'otp' | 'success'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [countdown, setCountdown] = useState(30);
  const [devHint, setDevHint] = useState('');

  // Countdown timer for resending OTP
  useEffect(() => {
    let timer;
    if (step === 'otp' && countdown > 0) {
      timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [step, countdown]);

  // Reset state when modal opens
  useEffect(() => {
    if (visible) {
      setStep('phone');
      setError('');
      setOtp('');
      if (user?.phone) {
        setMobile(user.phone.replace(/^\+91/, ''));
      }
    }
  }, [visible, user]);

  const displayPrice =
    typeof productPrice === 'number'
      ? `₹ ${productPrice.toLocaleString('en-IN')}`
      : productPrice || '₹ Best Price';

  async function handleSendOtp() {
    setError('');
    const cleanNumber = mobile.replace(/[^0-9]/g, '');
    if (cleanNumber.length !== 10) {
      setError('Please enter a valid 10-digit Indian mobile number');
      return;
    }

    setLoading(true);
    try {
      const res = await api.requestOtp(cleanNumber);

      if (res?.devCode) {
        setDevHint(`(Dev OTP: ${res.devCode})`);
      } else {
        setDevHint('');
      }

      setStep('otp');
      setCountdown(30);
    } catch (err) {
      setError(err?.message || 'Could not send OTP verification code. Please check your number.');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyAndConnect() {
    setError('');
    const cleanOtp = otp.trim().replace(/\D/g, '').slice(0, 6);
    if (cleanOtp.length !== 6) {
      setError('Please enter the 6-digit verification code');
      return;
    }

    setLoading(true);
    try {
      const cleanNumber = mobile.replace(/[^0-9]/g, '');

      // 1. Verify OTP & ensure session token exists
      let activeToken = token;
      const verifiedRes = await api.rawRequest
        ? null
        : null;
      const authData = await fetch(`${require('../api/client').API_BASE_URL}/api/auth/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: cleanNumber,
          code: cleanOtp,
          name: name || `Buyer (${cleanNumber.slice(-4)})`,
          role: 'BUYER',
          agreedToTerms: true,
        }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || 'OTP verification failed');
        return d;
      });
      activeToken = authData?.token || activeToken;

      // 2. Submit verified inquiry using positional signature
      await api.sendInquiry(
        activeToken,
        sellerId,
        name || `Buyer (${cleanNumber.slice(-4)})`,
        `+91${cleanNumber}`,
        `Instant call request for ${productName}`,
        productId
      );

      // 3. Track instant call click via masked-call analytics endpoint
      if (sellerId) {
        api.getMaskedCallNumber(sellerId, productId).catch(() => {});
      }

      setStep('success');
    } catch (err) {
      setError(err?.message || 'Verification or inquiry submission failed. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}
      >
        <View style={styles.sheetContainer}>
          {/* Close Handle / Button */}
          <View style={styles.sheetHeader}>
            <View style={styles.dragBar} />
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.scrollContent} bounces={false}>
            {/* Top Product & Seller Mini-Card */}
            <View style={styles.previewCard}>
              {resolveMediaUrl(productImage) ? (
                <Image source={{ uri: resolveMediaUrl(productImage) }} style={styles.previewImage} />
              ) : (
                <View style={[styles.previewImage, styles.previewPlaceholder]}>
                  <Text style={styles.previewPlaceholderText}>📦</Text>
                </View>
              )}
              <View style={styles.previewDetails}>
                <Text style={styles.previewTitle} numberOfLines={1}>
                  {productName}
                </Text>
                <Text style={styles.previewPrice}>{displayPrice}</Text>
                <View style={styles.previewBadges}>
                  {isGstVerified && <GSTBadge size="xs" />}
                  {isTrustSeal && <BharathAssureBadge size="xs" />}
                  <Text style={styles.previewSeller} numberOfLines={1}>
                    {sellerName}
                  </Text>
                </View>
              </View>
            </View>

            {/* STEP 1: Phone Entry */}
            {step === 'phone' && (
              <View style={styles.body}>
                <Text style={styles.title}>Login to get instant call from seller</Text>

                <View style={styles.inputContainer}>
                  <View style={styles.countryCode}>
                    <Text style={styles.countryCodeText}>+91</Text>
                  </View>
                  <TextInput
                    style={styles.phoneInput}
                    placeholder="Enter your Mobile"
                    placeholderTextColor="#9CA3AF"
                    keyboardType="phone-pad"
                    maxLength={10}
                    value={mobile}
                    onChangeText={(val) => setMobile(val.replace(/[^0-9]/g, ''))}
                    autoFocus
                  />
                </View>

                {error ? <Text style={styles.errorText}>{error}</Text> : null}

                <TouchableOpacity
                  style={[
                    styles.primaryButton,
                    (loading || mobile.length < 10) && styles.disabledButton,
                  ]}
                  disabled={loading || mobile.length < 10}
                  onPress={handleSendOtp}
                >
                  {loading ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Text style={styles.primaryButtonText}>Get OTP  ➔</Text>
                  )}
                </TouchableOpacity>

                <Text style={styles.subText}>Almost done! Just verify your mobile</Text>
              </View>
            )}

            {/* STEP 2: OTP Verification */}
            {step === 'otp' && (
              <View style={styles.body}>
                <View style={styles.lockIconContainer}>
                  <Text style={styles.lockIcon}>🔒</Text>
                </View>
                <Text style={styles.title}>Verify Mobile Number</Text>
                <Text style={styles.otpSubtitle}>
                  Enter the code sent to <Text style={styles.boldText}>+91 {mobile}</Text>
                </Text>
                {devHint ? <Text style={styles.devHintText}>{devHint}</Text> : null}

                <TextInput
                  style={styles.otpInput}
                  placeholder="• • • • • •"
                  placeholderTextColor="#D1D5DB"
                  keyboardType="number-pad"
                  maxLength={6}
                  value={otp}
                  onChangeText={(val) => setOtp(val.replace(/[^0-9]/g, ''))}
                  autoFocus
                />

                {error ? <Text style={styles.errorText}>{error}</Text> : null}

                <TouchableOpacity
                  style={[
                    styles.primaryButton,
                    (loading || otp.replace(/\D/g, '').length < 6) && styles.disabledButton,
                  ]}
                  disabled={loading || otp.replace(/\D/g, '').length < 6}
                  onPress={handleVerifyAndConnect}
                >
                  {loading ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Text style={styles.primaryButtonText}>Verify & Connect Call  ➔</Text>
                  )}
                </TouchableOpacity>

                <View style={styles.resendContainer}>
                  {countdown > 0 ? (
                    <Text style={styles.resendTimer}>
                      Resend OTP in <Text style={styles.resendSeconds}>{countdown}s</Text>
                    </Text>
                  ) : (
                    <TouchableOpacity onPress={handleSendOtp}>
                      <Text style={styles.resendBtnText}>Resend OTP</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}

            {/* STEP 3: Success Confirmation */}
            {step === 'success' && (
              <View style={styles.body}>
                <View style={styles.successIconContainer}>
                  <Text style={styles.successIcon}>📞</Text>
                </View>
                <Text style={styles.title}>Instant Call Initiated!</Text>
                <Text style={styles.successSubtitle}>
                  We have notified <Text style={styles.boldText}>{sellerName}</Text>. You will receive an instant call on{' '}
                  <Text style={styles.boldText}>+91 {mobile}</Text> shortly.
                </Text>

                <View style={styles.fraudPill}>
                  <Text style={styles.fraudPillIcon}>🛡️</Text>
                  <Text style={styles.fraudPillText}>
                    Zero-fraud protection: Your phone number is masked and protected with BharathMart Verified Supplier Escrow.
                  </Text>
                </View>

                <TouchableOpacity style={styles.doneButton} onPress={onClose}>
                  <Text style={styles.doneButtonText}>Done</Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    maxHeight: '90%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 20,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 6,
  },
  dragBar: {
    width: 40,
    height: 4,
    backgroundColor: '#E5E7EB',
    borderRadius: 2,
    alignSelf: 'center',
    marginLeft: 'auto',
    marginRight: 'auto',
  },
  closeBtn: {
    padding: 6,
  },
  closeBtnText: {
    fontSize: 18,
    color: '#9CA3AF',
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 32,
  },
  previewCard: {
    flexDirection: 'row',
    backgroundColor: '#F9FAFB',
    borderRadius: 14,
    padding: 10,
    borderColor: '#E5E7EB',
    borderWidth: 1,
    marginBottom: 16,
    alignItems: 'center',
  },
  previewImage: {
    width: 60,
    height: 60,
    borderRadius: 8,
    backgroundColor: '#fff',
    resizeMode: 'contain',
  },
  previewPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6',
  },
  previewPlaceholderText: {
    fontSize: 24,
  },
  previewDetails: {
    flex: 1,
    marginLeft: 12,
  },
  previewTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
  },
  previewPrice: {
    fontSize: 15,
    fontWeight: '800',
    color: '#111827',
    marginTop: 2,
  },
  previewBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    flexWrap: 'wrap',
  },
  previewSeller: {
    fontSize: 11,
    color: '#6B7280',
    flex: 1,
  },
  body: {
    alignItems: 'center',
    paddingTop: 4,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: '#111827',
    textAlign: 'center',
    marginBottom: 16,
    lineHeight: 24,
  },
  inputContainer: {
    flexDirection: 'row',
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#D1D5DB',
    overflow: 'hidden',
    width: '100%',
    height: 52,
    marginBottom: 12,
  },
  countryCode: {
    backgroundColor: '#F3F4F6',
    borderRightWidth: 1.5,
    borderRightColor: '#D1D5DB',
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  countryCodeText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#374151',
  },
  phoneInput: {
    flex: 1,
    paddingHorizontal: 14,
    fontSize: 16,
    color: '#111827',
    fontWeight: '600',
    backgroundColor: '#fff',
  },
  errorText: {
    color: '#DC2626',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 10,
    textAlign: 'center',
  },
  primaryButton: {
    backgroundColor: '#007065',
    borderRadius: 10,
    width: '100%',
    height: 50,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 4,
  },
  disabledButton: {
    backgroundColor: '#9CA3AF',
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
  },
  subText: {
    fontStyle: 'italic',
    fontSize: 12,
    color: '#9CA3AF',
    marginTop: 12,
    textAlign: 'center',
  },
  lockIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#F0FDFA',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  lockIcon: {
    fontSize: 22,
  },
  otpSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    marginBottom: 16,
  },
  boldText: {
    fontWeight: '800',
    color: '#111827',
  },
  devHintText: {
    fontSize: 12,
    color: '#007065',
    fontWeight: '700',
    marginBottom: 10,
  },
  otpInput: {
    width: 180,
    height: 50,
    borderWidth: 1.5,
    borderColor: '#D1D5DB',
    borderRadius: 10,
    textAlign: 'center',
    letterSpacing: 10,
    fontSize: 22,
    fontWeight: '800',
    color: '#111827',
    marginBottom: 16,
    backgroundColor: '#fff',
  },
  resendContainer: {
    marginTop: 14,
  },
  resendTimer: {
    fontSize: 12,
    color: '#6B7280',
  },
  resendSeconds: {
    color: '#007065',
    fontWeight: '700',
  },
  resendBtnText: {
    color: '#007065',
    fontSize: 13,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  successIconContainer: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#D1FAE5',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  successIcon: {
    fontSize: 28,
  },
  successSubtitle: {
    fontSize: 13,
    color: '#4B5563',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 16,
  },
  fraudPill: {
    backgroundColor: '#F0FDFA',
    borderColor: '#99F6E4',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 20,
    width: '100%',
  },
  fraudPillIcon: {
    fontSize: 18,
  },
  fraudPillText: {
    fontSize: 11,
    color: '#115E59',
    flex: 1,
    lineHeight: 16,
    fontWeight: '500',
  },
  doneButton: {
    backgroundColor: '#111827',
    borderRadius: 10,
    width: '100%',
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  doneButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
});


