import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
  Linking,
  AppState,
} from 'react-native';
import * as Sharing from 'expo-sharing';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api, API_BASE_URL } from '../api/client';
import {
  TruckIcon,
  ShieldIcon,
  CheckCircleIcon,
  AwardIcon,
  PrimeCrownIcon,
  PinIcon,
} from '../components/AppIcons';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

const MOBILE_UPI_APPS = [
  { id: 'gpay', name: 'Google Pay', short: 'GPay', badge: 'G', color: '#1A73E8' },
  { id: 'phonepe', name: 'PhonePe', short: 'PhonePe', badge: 'Pe', color: '#5F259F' },
  { id: 'paytm', name: 'Paytm', short: 'Paytm', badge: 'Py', color: '#00BAF2' },
  { id: 'bhim', name: 'BHIM UPI', short: 'BHIM', badge: 'BH', color: '#00695C' },
  { id: 'amazonpay', name: 'Amazon Pay', short: 'Amazon', badge: 'a', color: '#FF9900' },
  { id: 'cred', name: 'CRED Pay', short: 'CRED', badge: 'CR', color: '#111827' },
  { id: 'whatsapp', name: 'WhatsApp', short: 'WhatsApp', badge: 'WA', color: '#25D366' },
  { id: 'other', name: 'Other UPI', short: 'All UPI', badge: 'UPI', color: '#059669' },
];

const MOBILE_UPI_HANDLES = ['@okicici', '@okaxis', '@oksbi', '@ybl', '@paytm', '@upi'];

const DEFAULT_DELIVERY_SPEEDS = [
  { id: 'STANDARD', name: 'Standard Delivery', time: '2-3 Business Days', cost: 0, prime: true },
  { id: 'EXPRESS', name: 'Express 1-Day Delivery', time: 'Tomorrow by 2 PM', cost: 99, prime: true },
  { id: 'SAME_DAY', name: 'Priority Same-Day Dispatch', time: 'Today by 9 PM', cost: 199, prime: false },
];

export default function CheckoutScreen({ navigation }) {
  const { items, checkout, refresh } = useCart();
  const { token, user } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [deliverySpeeds, setDeliverySpeeds] = useState(DEFAULT_DELIVERY_SPEEDS);
  const [deliverySpeed, setDeliverySpeed] = useState('STANDARD');
  const [pendingOnlineCheckoutUrl, setPendingOnlineCheckoutUrl] = useState(null);
  const [redeemPoints, setRedeemPoints] = useState(false);
  const [availablePoints, setAvailablePoints] = useState(0);
  const [buyerGstin, setBuyerGstin] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('UPI_DIRECT');
  const [upiMode, setUpiMode] = useState('app'); // 'app' | 'vpa' | 'saved'
  const [selectedUpiApp, setSelectedUpiApp] = useState('gpay');
  const [upiVpaInput, setUpiVpaInput] = useState('');
  const [vpaVerified, setVpaVerified] = useState(false);
  const [vpaVerifiedInfo, setVpaVerifiedInfo] = useState('');
  const [verifyingVpa, setVerifyingVpa] = useState(false);
  const [saveUpiChecked, setSaveUpiChecked] = useState(false);
  const [savedUpiMethods, setSavedUpiMethods] = useState([]);
  const [pendingUpiPayment, setPendingUpiPayment] = useState(null);
  const [upiUtr, setUpiUtr] = useState('');
  const [postUtr, setPostUtr] = useState('');
  const [submittingPostUtr, setSubmittingPostUtr] = useState(false);
  const [postUtrSuccess, setPostUtrSuccess] = useState(false);
  const [paymentConfig, setPaymentConfig] = useState(null);
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponDetails, setCouponDetails] = useState(null);

  // Shipping address form
  const [selectedAddressId, setSelectedAddressId] = useState(null);
  const [addressDirty, setAddressDirty] = useState(false);
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [pincode, setPincode] = useState('');
  const [phone, setPhone] = useState(user?.phone || '');

  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [placedOrderId, setPlacedOrderId] = useState(null);
  const [placedOrder, setPlacedOrder] = useState(null);
  const [invoiceBusy, setInvoiceBusy] = useState(false);
  const [creditLines, setCreditLines] = useState([]);
  const [selectedCreditLineId, setSelectedCreditLineId] = useState(null);

  useEffect(() => {
    if (token) {
      api.getLoyaltyAccount(token)
        .then((res) => {
          const pts = res?.balance ?? res?.points;
          if (pts != null) setAvailablePoints(pts);
        })
        .catch(() => {});
      api.getSavedPaymentMethods(token)
        .then((res) => {
          const list = Array.isArray(res) ? res.filter((m) => m.methodType === 'upi' && m.upiVpa) : [];
          setSavedUpiMethods(list);
          if (list.length > 0) {
            const def = list.find((m) => m.isDefault) || list[0];
            setUpiMode('saved');
            setUpiVpaInput(def.upiVpa);
            setVpaVerified(true);
            setVpaVerifiedInfo(def.cardNetwork || 'Saved UPI');
          }
        })
        .catch(() => {});
      api.getAddresses(token)
        .then((res) => {
          const list = Array.isArray(res) ? res : [];
          if (list.length > 0) {
            const def = list.find((a) => a.isDefault) || list[0];
            setSelectedAddressId(def.id);
            setAddressLine(def.line1 || '');
            setCity(def.city || '');
            setState(def.state || '');
            setPincode(def.pincode || '');
            setPhone(def.phone || user?.phone || '');
          }
        })
        .catch(() => {});
      api.getMyCreditLines(token)
        .then((res) => {
          const active = (res?.creditLines || []).filter((c) => c.status === 'ACTIVE');
          setCreditLines(active);
        })
        .catch(() => {});
    }
    api.getPaymentConfig().then(setPaymentConfig).catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!token || !selectedAddressId) return;
    api.getDeliveryOptions(token, selectedAddressId)
      .then((res) => {
        const opts = Array.isArray(res?.options) ? res.options : [];
        if (opts.length === 0) return;
        setDeliverySpeeds(
          opts.map((o) => ({
            id: o.speed || 'STANDARD',
            name: o.label || o.speed || 'Standard Delivery',
            time: o.etaDate
              ? `ETA ${new Date(o.etaDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
              : 'Estimated 2-3 days',
            cost: Number(o.charge ?? 0),
            prime: Number(o.charge ?? 0) === 0,
          }))
        );
      })
      .catch(() => {});
  }, [token, selectedAddressId]);

  // Auto-check UPI & Online Razorpay payment status when returning to app
  useEffect(() => {
    if ((!pendingUpiPayment && !pendingOnlineCheckoutUrl) || !placedOrderId || !token || done) return;

    let active = true;
    const checkStatus = async () => {
      try {
        if (pendingUpiPayment) {
          const res = await api.getUpiOrderStatus(token, placedOrderId);
          if (active && res?.verified) {
            if (res.upiUtr) setUpiUtr(res.upiUtr);
            setPendingUpiPayment(null);
            await api.clearCart(token).catch(() => {});
            await refresh().catch(() => {});
            setDone(true);
          }
          return;
        }
        const st = await api.getOrderPaymentStatus(token, placedOrderId);
        if (active && st?.paymentStatus === 'PAID') {
          setPendingOnlineCheckoutUrl(null);
          await api.clearCart(token).catch(() => {});
          await refresh().catch(() => {});
          setDone(true);
        }
      } catch {
        // non-fatal
      }
    };

    const pollId = setInterval(checkStatus, 3000);
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') checkStatus();
    });

    return () => {
      active = false;
      clearInterval(pollId);
      sub?.remove?.();
    };
  }, [pendingUpiPayment, pendingOnlineCheckoutUrl, placedOrderId, token, done, refresh]);

  const itemPrice = (item) =>
    item.offer?.price != null
      ? item.offer.price
      : (item.Product?.priceFixed ?? item.Product?.priceMin ?? 0);

  const subtotal = items.reduce((sum, item) => sum + item.qty * itemPrice(item), 0);
  const speedObj = deliverySpeeds.find((d) => d.id === deliverySpeed) || deliverySpeeds[0];
  const shippingCharge = speedObj.cost;
  const pointsDiscount = redeemPoints ? Math.min(availablePoints, subtotal) : 0;
  const couponDiscount = (() => {
    if (!appliedCoupon || !couponDetails) return 0;
    if (couponDetails.discountType === 'PERCENT') {
      const raw = Math.round((subtotal * Number(couponDetails.discountValue || 0)) / 100);
      const cap = couponDetails.maxDiscountAmount != null ? Number(couponDetails.maxDiscountAmount) : null;
      return Math.min(subtotal, cap != null && cap > 0 ? Math.min(raw, cap) : raw);
    }
    return Math.min(subtotal, Number(couponDetails.discountValue || 0));
  })();
  const totalAmount = Math.max(0, subtotal + shippingCharge - pointsDiscount - couponDiscount);

  const upiVpa = paymentConfig?.upi?.vpa || 'bharathmart@upi';
  const merchantName = paymentConfig?.upi?.name || 'BharathMart Marketplace';
  const upiUrl = `upi://pay?pa=${encodeURIComponent(upiVpa)}&pn=${encodeURIComponent(merchantName)}&am=${totalAmount}&cu=INR&tn=${encodeURIComponent('BharathMart Order')}`;

  async function handleOpenUpi(customUri) {
    const targetUri = customUri || upiUrl;
    try {
      const supported = await Linking.canOpenURL(targetUri);
      if (supported) {
        await Linking.openURL(targetUri);
      } else if (customUri && customUri !== upiUrl) {
        await Linking.openURL(upiUrl);
      } else {
        await Linking.openURL(targetUri);
      }
    } catch {
      if (customUri && customUri !== upiUrl) {
        try {
          await Linking.openURL(upiUrl);
          return;
        } catch {
          // fall through to alert
        }
      }
      Alert.alert(
        'UPI Payment',
        `Could not open UPI app directly. Please open Google Pay, PhonePe, Paytm, or BHIM and send payment to:\n\nUPI ID: ${upiVpa}\nAmount: ₹${totalAmount.toLocaleString('en-IN')}`
      );
    }
  }

  async function handleVerifyVpa() {
    const trimmed = upiVpaInput.trim().toLowerCase();
    if (!trimmed) {
      Alert.alert('Enter UPI ID', 'Please enter a UPI ID such as name@okicici or 9876543210@ybl.');
      return;
    }
    setVerifyingVpa(true);
    try {
      const res = await api.verifyUpiVpa(token, trimmed);
      setUpiVpaInput(res.vpa || trimmed);
      setVpaVerified(true);
      setVpaVerifiedInfo(
        `${res.customerName ? `${res.customerName} · ` : ''}${res.appName || 'Verified UPI'}${res.bankName ? ` (${res.bankName})` : ''}`
      );
    } catch (err) {
      setVpaVerified(false);
      setVpaVerifiedInfo('');
      Alert.alert('Invalid UPI ID', err.message || 'Could not verify this UPI ID.');
    } finally {
      setVerifyingVpa(false);
    }
  }

  function applyHandleChip(handle) {
    const current = upiVpaInput.trim();
    const prefix = current.includes('@') ? current.split('@')[0] : current;
    setUpiVpaInput(`${prefix || 'yourname'}${handle}`);
    setVpaVerified(false);
    setVpaVerifiedInfo('');
  }

  async function handleApplyCoupon() {
    const code = couponCode.trim().toUpperCase();
    if (!code) return;
    try {
      const res = await api.validateCoupon(code, token);
      if (res.minOrderAmount && subtotal < res.minOrderAmount) {
        Alert.alert('Minimum Order Not Met', `This coupon requires a minimum order of ₹${res.minOrderAmount}.`);
        return;
      }
      setAppliedCoupon(res.code || code);
      setCouponDetails(res);
      Alert.alert('Coupon Applied!', `Coupon ${res.code || code} applied successfully.`);
    } catch (err) {
      Alert.alert('Invalid Coupon', err.message || 'Coupon code not found or expired.');
    }
  }

  async function handlePay() {
    const gstin = buyerGstin.trim().toUpperCase();
    if (gstin && !GSTIN_REGEX.test(gstin)) {
      Alert.alert('Invalid GSTIN', 'Enter a valid 15-character GSTIN, or leave it blank.');
      return;
    }

    let resolvedVpa = upiVpaInput.trim().toLowerCase();
    if (paymentMethod === 'UPI_DIRECT' && (upiMode === 'vpa' || upiMode === 'saved') && !vpaVerified) {
      if (!resolvedVpa) {
        Alert.alert('Enter UPI ID', 'Please enter your UPI ID (e.g. name@okicici) before paying.');
        return;
      }
      try {
        const res = await api.verifyUpiVpa(token, resolvedVpa);
        resolvedVpa = res.vpa || resolvedVpa;
        setUpiVpaInput(resolvedVpa);
        setVpaVerified(true);
        setVpaVerifiedInfo(
          `${res.customerName ? `${res.customerName} · ` : ''}${res.appName || 'Verified UPI'}${res.bankName ? ` (${res.bankName})` : ''}`
        );
      } catch (err) {
        Alert.alert('Invalid UPI ID', err.message || 'Could not verify this UPI ID.');
        return;
      }
    }

    const upiFlow = upiMode === 'vpa' || upiMode === 'saved' ? 'collect' : 'intent';

    setBusy(true);
    try {
      let addressId = selectedAddressId;
      if (!addressId || addressDirty) {
        if (!addressLine.trim() || !city.trim() || !pincode.trim()) {
          Alert.alert('Delivery Address Required', 'Please enter a full delivery address, city, and pincode.');
          setBusy(false);
          return;
        }
        try {
          const createdAddr = await api.createAddress(token, {
            label: 'Mobile Checkout',
            line1: addressLine.trim(),
            city: city.trim(),
            state: state.trim() || 'Maharashtra',
            pincode: pincode.trim(),
            phone: phone.trim() || '9876543210',
            isDefault: true,
          });
          if (createdAddr?.id) {
            addressId = createdAddr.id;
            setSelectedAddressId(createdAddr.id);
            setAddressDirty(false);
          }
        } catch (addrErr) {
          if (!addressId) {
            Alert.alert('Address Error', addrErr?.message || 'Could not save delivery address.');
            setBusy(false);
            return;
          }
        }
      }

      if (!addressId) {
        Alert.alert('Delivery Address Required', 'Please save a valid delivery address before placing your order.');
        setBusy(false);
        return;
      }

      const order = await checkout({
        addressId,
        buyerGstin: gstin || undefined,
        deliverySpeed,
        redeemPoints: redeemPoints ? pointsDiscount : undefined,
        couponCode: appliedCoupon || undefined,
        paymentMethod: paymentMethod === 'CREDIT_LINE' ? 'ONLINE' : paymentMethod,
        ...(paymentMethod === 'CREDIT_LINE' && selectedCreditLineId ? { creditLineId: selectedCreditLineId } : {}),
        ...(paymentMethod === 'UPI_DIRECT'
          ? {
              upiApp: upiMode === 'vpa' ? 'vpa' : selectedUpiApp,
              upiVpa: upiMode === 'vpa' || upiMode === 'saved' ? resolvedVpa : undefined,
              upiFlow,
              saveUpi: upiMode === 'vpa' ? saveUpiChecked : false,
              upiUtr: upiUtr.trim() || undefined,
            }
          : {}),
      });

      setPlacedOrderId(order?.id ?? 'ord_' + Date.now());
      setPlacedOrder(order);

      if (order?._payment?.requiresAction && order._payment.provider === 'upi_direct') {
        setPendingUpiPayment(order._payment);
        if (order._payment.upiFlow === 'intent' && order._payment.intentUri) {
          handleOpenUpi(order._payment.intentUri);
        }
        return;
      }

      if (order?._payment?.requiresAction || order?._payment?.provider === 'razorpay') {
        try {
          const session = await api.createMobileRazorpaySession(token, order.id);
          if (session?.paid) {
            await api.clearCart(token).catch(() => {});
            await refresh().catch(() => {});
            setDone(true);
            return;
          }
          const fullUrl = `${API_BASE_URL}${session.checkoutPath}`;
          setPendingOnlineCheckoutUrl(fullUrl);
          Linking.openURL(fullUrl).catch(() => {});
        } catch (bridgeErr) {
          Alert.alert(
            'Online Payment Required',
            bridgeErr?.message || `Order #${String(order?.id || '').slice(-8)} created. Complete payment in Orders.`
          );
          navigation.navigate('Orders');
        }
        return;
      }

      setDone(true);
    } catch (err) {
      Alert.alert('Checkout failed', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadInvoice() {
    if (!placedOrderId) return;
    setInvoiceBusy(true);
    try {
      const fileUri = await api.downloadInvoice(token, placedOrderId);
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'application/pdf',
          dialogTitle: 'GST Invoice',
        });
      } else {
        Alert.alert('Invoice downloaded', `Saved to: ${fileUri}`);
      }
    } catch (err) {
      Alert.alert("Couldn't get invoice", err.message);
    } finally {
      setInvoiceBusy(false);
    }
  }

  if (pendingUpiPayment && !done) {
    const activeAppMeta = MOBILE_UPI_APPS.find((a) => a.id === pendingUpiPayment.upiApp) || MOBILE_UPI_APPS[MOBILE_UPI_APPS.length - 1];
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.centerContainer}>
        <View style={styles.successCard}>
          <View style={[styles.upiBadgeCircle, { backgroundColor: activeAppMeta.color }]}>
            <Text style={styles.upiBadgeCircleText}>{activeAppMeta.badge}</Text>
          </View>
          <Text style={styles.successTitle}>Complete UPI Payment</Text>
          <Text style={styles.successOrderId}>
            Amount: ₹{Number(pendingUpiPayment.amount || totalAmount).toLocaleString('en-IN')} · Ref {pendingUpiPayment.upiTxRef}
          </Text>
          <Text style={styles.successSub}>
            {pendingUpiPayment.upiFlow === 'collect' && pendingUpiPayment.upiVpa
              ? `Payment request sent to ${pendingUpiPayment.upiVpa}. Open ${activeAppMeta.name} and approve with your UPI PIN.`
              : `Approve the payment in ${activeAppMeta.name} (or any UPI app), then enter your 12-digit UTR below.`}
          </Text>

          <TouchableOpacity
            style={[styles.upiLaunchBtn, { width: '100%' }]}
            onPress={() => handleOpenUpi(pendingUpiPayment.intentUri || pendingUpiPayment.upiUri)}
          >
            <Text style={styles.upiLaunchBtnText}>
              📱 Open {activeAppMeta.name} to Pay ₹{Number(pendingUpiPayment.amount || totalAmount).toLocaleString('en-IN')}
            </Text>
          </TouchableOpacity>

          <View style={{ width: '100%', marginTop: 10 }}>
            <Text style={styles.upiSuccessPrompt}>Enter 12-digit UPI Ref / UTR after paying:</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              <TextInput
                style={[styles.input, { flex: 1, paddingVertical: 8 }]}
                placeholder="12-digit UPI UTR"
                placeholderTextColor={theme.textMuted}
                value={postUtr}
                onChangeText={setPostUtr}
                maxLength={35}
              />
              <TouchableOpacity
                style={styles.submitUtrBtn}
                disabled={submittingPostUtr || postUtr.trim().length < 6}
                onPress={async () => {
                  setSubmittingPostUtr(true);
                  try {
                    await api.submitUpiUtr(token, placedOrderId, postUtr.trim());
                    setUpiUtr(postUtr.trim());
                    setPendingUpiPayment(null);
                    setDone(true);
                  } catch (err) {
                    Alert.alert('Submit UTR', err.message || 'Could not verify UTR');
                  } finally {
                    setSubmittingPostUtr(false);
                  }
                }}
              >
                <Text style={styles.submitUtrBtnText}>{submittingPostUtr ? '…' : 'Confirm'}</Text>
              </TouchableOpacity>
            </View>
          </View>

          {pendingUpiPayment.canSimulateDemo && (
            <TouchableOpacity
              style={styles.demoSimulateBtn}
              onPress={async () => {
                try {
                  const res = await api.confirmUpiDemo(token, placedOrderId);
                  if (res?.upiUtr) setUpiUtr(res.upiUtr);
                  setPendingUpiPayment(null);
                  setDone(true);
                } catch (err) {
                  Alert.alert('Demo Approval', err.message || 'Could not simulate UPI approval');
                }
              }}
            >
              <Text style={styles.demoSimulateBtnText}>✨ Dev Mode: Simulate Instant UPI Approval</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.homeBtn}
            onPress={() => {
              setPendingUpiPayment(null);
              setDone(true);
            }}
          >
            <Text style={styles.homeBtnText}>Skip & submit UTR later from Orders</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  if (pendingOnlineCheckoutUrl && !done) {
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.centerContainer}>
        <View style={styles.successCard}>
          <ShieldIcon size={54} color="#1A3FA0" />
          <Text style={styles.successTitle}>Complete Online Payment</Text>
          <Text style={styles.successOrderId}>
            Order #{placedOrderId?.slice(-8)} · ₹{Number(totalAmount || 0).toLocaleString('en-IN')}
          </Text>
          <Text style={styles.successSub}>
            Razorpay secure checkout has been launched. Complete card/netbanking/UPI payment in your browser, then return here.
          </Text>
          <TouchableOpacity
            style={[styles.upiLaunchBtn, { width: '100%' }]}
            onPress={() => Linking.openURL(pendingOnlineCheckoutUrl).catch(() => {})}
          >
            <Text style={styles.upiLaunchBtnText}>💳 Re-open Razorpay Checkout</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.submitUtrBtn, { width: '100%', marginTop: 10, paddingVertical: 12 }]}
            onPress={async () => {
              try {
                const st = await api.getOrderPaymentStatus(token, placedOrderId);
                if (st?.paymentStatus === 'PAID') {
                  setPendingOnlineCheckoutUrl(null);
                  await api.clearCart(token).catch(() => {});
                  await refresh().catch(() => {});
                  setDone(true);
                } else {
                  Alert.alert('Payment Pending', 'Payment not confirmed yet. Complete checkout or tap Orders to check later.');
                }
              } catch (err) {
                Alert.alert('Status Check', err?.message || 'Unable to verify payment status yet.');
              }
            }}
          >
            <Text style={styles.submitUtrBtnText}>Refresh Payment Confirmation</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.homeBtn}
            onPress={() => {
              setPendingOnlineCheckoutUrl(null);
              navigation.navigate('Orders');
            }}
          >
            <Text style={styles.homeBtnText}>View in My Orders</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  if (done) {
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.centerContainer}>
        <View style={styles.successCard}>
          <CheckCircleIcon size={64} color="#10B981" />
          <Text style={styles.successTitle}>Order Placed Successfully!</Text>
          <Text style={styles.successOrderId}>Order #{placedOrderId?.slice(-8)}</Text>
          <Text style={styles.successSub}>
            Your order has been routed to verified suppliers with guaranteed delivery by{' '}
            <Text style={{ fontWeight: '800', color: theme.text }}>
              {deliverySpeed === 'SAME_DAY' ? 'Today, 9 PM' : 'Tomorrow, 2 PM'}
            </Text>.
          </Text>

          {paymentMethod === 'UPI_DIRECT' && (
            <View style={styles.upiSuccessBox}>
              <Text style={styles.upiSuccessHeader}>⚡ Direct Free UPI Payment</Text>
              {upiUtr ? (
                <Text style={styles.upiSuccessSub}>
                  Submitted UPI Reference (UTR): <Text style={{ fontWeight: '800', color: '#1A3FA0' }}>{upiUtr}</Text>. The supplier will verify your payment and dispatch immediately.
                </Text>
              ) : postUtrSuccess ? (
                <Text style={[styles.upiSuccessSub, { color: '#059669', fontWeight: '800' }]}>
                  ✓ UPI UTR {postUtr} submitted successfully!
                </Text>
              ) : (
                <View style={{ marginTop: 6, width: '100%' }}>
                  <Text style={styles.upiSuccessPrompt}>
                    Paid on Google Pay, PhonePe, or Paytm? Enter your 12-digit UPI UTR to link your payment:
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                    <TextInput
                      style={[styles.input, { flex: 1, paddingVertical: 6 }]}
                      placeholder="Enter 12-digit UPI UTR"
                      placeholderTextColor={theme.textMuted}
                      value={postUtr}
                      onChangeText={setPostUtr}
                      maxLength={30}
                    />
                    <TouchableOpacity
                      style={styles.submitUtrBtn}
                      disabled={submittingPostUtr || !postUtr.trim()}
                      onPress={async () => {
                        if (!postUtr.trim() || !placedOrderId) return;
                        setSubmittingPostUtr(true);
                        try {
                          await api.submitUpiUtr(token, placedOrderId, postUtr.trim());
                          setPostUtrSuccess(true);
                        } catch (err) {
                          Alert.alert('Submit UTR', err.message || 'Could not save UTR');
                        } finally {
                          setSubmittingPostUtr(false);
                        }
                      }}
                    >
                      <Text style={styles.submitUtrBtnText}>
                        {submittingPostUtr ? '…' : 'Submit UTR'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          )}

          <View style={styles.successButtonsRow}>
            <TouchableOpacity
              style={styles.viewOrderBtn}
              onPress={() => {
                if (placedOrder) {
                  navigation.replace('OrderDetail', { order: placedOrder });
                } else {
                  navigation.replace('Orders');
                }
              }}
            >
              <Text style={styles.viewOrderBtnText}>📦 View Live Tracking</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.invoiceBtn}
              onPress={handleDownloadInvoice}
              disabled={invoiceBusy}
            >
              <Text style={styles.invoiceBtnText}>
                {invoiceBusy ? 'Preparing PDF…' : '📄 GST Tax Invoice'}
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.homeBtn}
            onPress={() => navigation.popToTop()}
          >
            <Text style={styles.homeBtnText}>Back to Home</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
      {/* 1. Delivery Address Card */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <PinIcon size={16} color="#1A3FA0" />
            <Text style={styles.cardHeading}>1. Delivery Address</Text>
          </View>
        </View>

        <TextInput
          style={styles.input}
          placeholder="Address line (building, street, area)"
          placeholderTextColor={theme.textMuted}
          value={addressLine}
          onChangeText={(v) => { setAddressLine(v); setAddressDirty(true); }}
        />
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="City"
            placeholderTextColor={theme.textMuted}
            value={city}
            onChangeText={(v) => { setCity(v); setAddressDirty(true); }}
          />
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="State"
            placeholderTextColor={theme.textMuted}
            value={state}
            onChangeText={(v) => { setState(v); setAddressDirty(true); }}
          />
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="Pincode"
            placeholderTextColor={theme.textMuted}
            value={pincode}
            onChangeText={(v) => { setPincode(v); setAddressDirty(true); }}
            keyboardType="numeric"
          />
        </View>
        <TextInput
          style={[styles.input, { marginTop: 8 }]}
          placeholder="Mobile phone for delivery updates"
          placeholderTextColor={theme.textMuted}
          value={phone}
          onChangeText={(v) => { setPhone(v); setAddressDirty(true); }}
          keyboardType="phone-pad"
        />
      </View>

      {/* 2. Delivery Speed Options */}
      <View style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 }}>
          <TruckIcon size={16} color="#1A3FA0" />
          <Text style={styles.cardHeading}>2. Delivery Speed Options</Text>
        </View>

        {deliverySpeeds.map((speed) => {
          const isSelected = deliverySpeed === speed.id;
          return (
            <TouchableOpacity
              key={speed.id}
              style={[styles.speedOption, isSelected && styles.speedOptionSelected]}
              onPress={() => setDeliverySpeed(speed.id)}
            >
              <View style={[styles.radioCircle, isSelected && styles.radioCircleSelected]}>
                {isSelected && <View style={styles.radioInner} />}
              </View>
              <View style={{ flex: 1, marginLeft: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={styles.speedName}>{speed.name}</Text>
                  {speed.prime && (
                    <View style={styles.primeSmallPill}>
                      <Text style={styles.primeSmallText}>PRIME FREE</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.speedTime}>{speed.time}</Text>
              </View>
              <Text style={[styles.speedPrice, speed.cost === 0 && { color: '#059669' }]}>
                {speed.cost === 0 ? 'FREE' : `+ ₹${speed.cost}`}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* 3. Loyalty Points & Coupons */}
      <View style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 }}>
          <AwardIcon size={16} color="#FF9900" />
          <Text style={styles.cardHeading}>3. Discounts & Loyalty Rewards</Text>
        </View>

        {/* Loyalty Points Slider */}
        <TouchableOpacity
          style={[styles.pointsRedeemBox, redeemPoints && styles.pointsRedeemBoxActive]}
          onPress={() => setRedeemPoints(!redeemPoints)}
        >
          <View style={[styles.checkbox, redeemPoints && styles.checkboxActive]}>
            {redeemPoints && <Text style={{ color: '#fff', fontSize: 11, fontWeight: '900' }}>✓</Text>}
          </View>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={styles.pointsRedeemTitle}>
              Use {availablePoints} Reward Points for ₹{availablePoints} discount
            </Text>
            <Text style={styles.pointsRedeemSub}>Earned from past orders & referrals</Text>
          </View>
        </TouchableOpacity>

        {/* Coupon Code Input */}
        <View style={{ flexDirection: 'row', marginTop: 12, gap: 8 }}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="Enter promo / coupon code..."
            placeholderTextColor={theme.textMuted}
            value={couponCode}
            onChangeText={setCouponCode}
            autoCapitalize="characters"
          />
          <TouchableOpacity style={styles.applyCouponBtn} onPress={handleApplyCoupon}>
            <Text style={styles.applyCouponBtnText}>Apply</Text>
          </TouchableOpacity>
        </View>
        {appliedCoupon && (
          <Text style={styles.appliedSuccess}>✓ Coupon {appliedCoupon} applied (-₹{couponDiscount})</Text>
        )}
      </View>

      {/* 4. GSTIN for Business Invoicing */}
      <View style={styles.card}>
        <Text style={styles.cardHeading}>4. GSTIN (Optional Business Invoice)</Text>
        <Text style={styles.gstinSub}>
          Enter your 15-character GSTIN to receive a tax invoice for Input Tax Credit (ITC).
        </Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. 27AABCS1429B1Z"
          placeholderTextColor={theme.textMuted}
          value={buyerGstin}
          onChangeText={setBuyerGstin}
          autoCapitalize="characters"
          maxLength={15}
        />
      </View>

      {/* 5. Payment Method */}
      <View style={styles.card}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <Text style={styles.cardHeading}>5. Payment Method</Text>
          <View style={styles.secureBadge}>
            <ShieldIcon size={12} color="#059669" />
            <Text style={styles.secureBadgeText}>100% Free & Secure</Text>
          </View>
        </View>

        {creditLines.length > 0 && (
          <TouchableOpacity
            style={[styles.paymentMethod, paymentMethod === 'CREDIT_LINE' && styles.paymentMethodSelectedUpi]}
            onPress={() => {
              setPaymentMethod('CREDIT_LINE');
              if (!selectedCreditLineId) setSelectedCreditLineId(creditLines[0].id);
            }}
          >
            <View style={[styles.radioCircle, paymentMethod === 'CREDIT_LINE' && styles.radioCircleSelectedUpi]}>
              {paymentMethod === 'CREDIT_LINE' && <View style={[styles.radioInner, { backgroundColor: '#059669' }]} />}
            </View>
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text style={styles.paymentName}>🏦 B2B Net-{creditLines[0].netDays} Trade Credit</Text>
              <Text style={styles.paymentSub}>
                {creditLines[0].buyerCompany} • Available ₹{Math.round(creditLines[0].availableLimitInr || 0).toLocaleString('en-IN')}
              </Text>
            </View>
          </TouchableOpacity>
        )}

        {/* Option 1: All UPI Apps (Amazon-style 0% Fee) */}
        <TouchableOpacity
          style={[styles.paymentMethod, paymentMethod === 'UPI_DIRECT' && styles.paymentMethodSelectedUpi]}
          onPress={() => setPaymentMethod('UPI_DIRECT')}
        >
          <View style={[styles.radioCircle, paymentMethod === 'UPI_DIRECT' && styles.radioCircleSelectedUpi]}>
            {paymentMethod === 'UPI_DIRECT' && <View style={[styles.radioInner, { backgroundColor: '#059669' }]} />}
          </View>
          <View style={{ marginLeft: 10, flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.paymentName}>⚡ UPI (All UPI Apps)</Text>
              <View style={styles.zeroFeePill}>
                <Text style={styles.zeroFeePillText}>0% FEE · INSTANT</Text>
              </View>
            </View>
            <Text style={styles.paymentSub}>Google Pay, PhonePe, Paytm, BHIM, Amazon Pay, CRED & UPI ID</Text>
          </View>
        </TouchableOpacity>

        {paymentMethod === 'UPI_DIRECT' && (
          <View style={styles.upiActionBox}>
            {/* Saved UPI IDs */}
            {savedUpiMethods.length > 0 && (
              <View style={{ marginBottom: 10 }}>
                <Text style={styles.upiSubHeading}>Saved UPI IDs (1-Tap)</Text>
                {savedUpiMethods.map((m) => {
                  const isSavedSelected = upiMode === 'saved' && upiVpaInput === m.upiVpa;
                  return (
                    <TouchableOpacity
                      key={m.id}
                      style={[styles.savedUpiRow, isSavedSelected && styles.savedUpiRowActive]}
                      onPress={() => {
                        setUpiMode('saved');
                        setUpiVpaInput(m.upiVpa);
                        setVpaVerified(true);
                        setVpaVerifiedInfo(m.cardNetwork || 'Saved UPI');
                      }}
                    >
                      <Text style={styles.savedUpiText}>{m.upiVpa}</Text>
                      <Text style={styles.savedUpiMeta}>{m.cardNetwork || 'UPI'}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* All UPI Apps Picker */}
            <Text style={styles.upiSubHeading}>Pay with any UPI App</Text>
            <View style={styles.upiAppGrid}>
              {MOBILE_UPI_APPS.map((app) => {
                const selected = upiMode === 'app' && selectedUpiApp === app.id;
                return (
                  <TouchableOpacity
                    key={app.id}
                    style={[styles.upiAppTile, selected && styles.upiAppTileSelected]}
                    onPress={() => {
                      setUpiMode('app');
                      setSelectedUpiApp(app.id);
                    }}
                  >
                    <View style={[styles.upiAppBadge, { backgroundColor: app.color }]}>
                      <Text style={styles.upiAppBadgeText}>{app.badge}</Text>
                    </View>
                    <Text style={styles.upiAppName} numberOfLines={1}>{app.short}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Enter UPI ID / VPA Collect */}
            <TouchableOpacity
              style={[styles.vpaToggleHeader, upiMode === 'vpa' && styles.vpaToggleHeaderActive]}
              onPress={() => setUpiMode('vpa')}
            >
              <Text style={styles.vpaToggleTitle}>+ Other UPI IDs / Enter UPI ID</Text>
            </TouchableOpacity>

            {upiMode === 'vpa' && (
              <View style={{ marginTop: 8 }}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    style={[styles.input, { flex: 1, paddingVertical: 8 }]}
                    placeholder="e.g. name@okicici or 9876543210@ybl"
                    placeholderTextColor={theme.textMuted}
                    value={upiVpaInput}
                    onChangeText={(txt) => {
                      setUpiVpaInput(txt);
                      setVpaVerified(false);
                      setVpaVerifiedInfo('');
                    }}
                    autoCapitalize="none"
                  />
                  <TouchableOpacity
                    style={styles.verifyVpaBtn}
                    onPress={handleVerifyVpa}
                    disabled={verifyingVpa}
                  >
                    <Text style={styles.verifyVpaBtnText}>{verifyingVpa ? '…' : 'Verify'}</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.handleChipRow}>
                  {MOBILE_UPI_HANDLES.map((h) => (
                    <TouchableOpacity key={h} style={styles.handleChip} onPress={() => applyHandleChip(h)}>
                      <Text style={styles.handleChipText}>{h}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {vpaVerified && (
                  <Text style={styles.vpaVerifiedText}>✓ Verified: {vpaVerifiedInfo}</Text>
                )}

                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 8 }}
                  onPress={() => setSaveUpiChecked(!saveUpiChecked)}
                >
                  <View style={[styles.checkbox, saveUpiChecked && styles.checkboxActive]}>
                    {saveUpiChecked && <Text style={{ color: '#fff', fontSize: 11, fontWeight: '900' }}>✓</Text>}
                  </View>
                  <Text style={styles.upiVpaLabel}>Save this UPI ID for faster checkout</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.upiVpaRow}>
              <Text style={styles.upiVpaLabel}>Merchant VPA:</Text>
              <Text style={styles.upiVpaValue}>{upiVpa}</Text>
            </View>
            <Text style={styles.upiGuaranteeText}>
              🛡️ 100% Free · Direct settlement across all NPCI UPI apps
            </Text>
          </View>
        )}

        {/* Option 2: Razorpay Gateway */}
        <TouchableOpacity
          style={[styles.paymentMethod, paymentMethod === 'ONLINE' && styles.paymentMethodSelected, { marginTop: 8 }]}
          onPress={() => setPaymentMethod('ONLINE')}
        >
          <View style={[styles.radioCircle, paymentMethod === 'ONLINE' && styles.radioCircleSelected]}>
            {paymentMethod === 'ONLINE' && <View style={styles.radioInner} />}
          </View>
          <View style={{ marginLeft: 10, flex: 1 }}>
            <Text style={styles.paymentName}>Cards & NetBanking (Razorpay)</Text>
            <Text style={styles.paymentSub}>Credit / Debit cards, NetBanking & Wallets</Text>
          </View>
        </TouchableOpacity>

        {/* Option 3: Cash on Delivery */}
        <TouchableOpacity
          style={[styles.paymentMethod, paymentMethod === 'COD' && styles.paymentMethodSelected, { marginTop: 8 }]}
          onPress={() => setPaymentMethod('COD')}
        >
          <View style={[styles.radioCircle, paymentMethod === 'COD' && styles.radioCircleSelected]}>
            {paymentMethod === 'COD' && <View style={styles.radioInner} />}
          </View>
          <View style={{ marginLeft: 10, flex: 1 }}>
            <Text style={styles.paymentName}>Cash on Delivery (COD)</Text>
            <Text style={styles.paymentSub}>Pay cash to courier when order arrives</Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* 6. Order Price Summary */}
      <View style={styles.card}>
        <Text style={styles.cardHeading}>Order Summary</Text>

        {items.map((it) => (
          <View key={`${it.id}:${it.variantId ?? ''}:${it.offerId ?? ''}`} style={styles.itemLine}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemLineName}>{it.Product?.name} × {it.qty}</Text>
              {it.offer && (
                <Text style={styles.offerLineTag}>Sold by {it.offer.seller?.companyName || 'Verified Seller'}</Text>
              )}
            </View>
            <Text style={styles.itemLineAmount}>₹{(it.qty * itemPrice(it)).toLocaleString('en-IN')}</Text>
          </View>
        ))}

        <View style={styles.divider} />
        <View style={styles.summaryLine}>
          <Text style={styles.summaryLabel}>Items Subtotal:</Text>
          <Text style={styles.summaryVal}>₹{subtotal.toLocaleString('en-IN')}</Text>
        </View>
        <View style={styles.summaryLine}>
          <Text style={styles.summaryLabel}>Delivery Charge ({deliverySpeed}):</Text>
          <Text style={[styles.summaryVal, shippingCharge === 0 && { color: '#059669' }]}>
            {shippingCharge === 0 ? 'FREE' : `+ ₹${shippingCharge}`}
          </Text>
        </View>
        {redeemPoints && (
          <View style={styles.summaryLine}>
            <Text style={styles.summaryLabel}>Reward Points Discount:</Text>
            <Text style={[styles.summaryVal, { color: '#059669' }]}>- ₹{pointsDiscount}</Text>
          </View>
        )}
        {appliedCoupon && (
          <View style={styles.summaryLine}>
            <Text style={styles.summaryLabel}>Coupon Discount ({appliedCoupon}):</Text>
            <Text style={[styles.summaryVal, { color: '#059669' }]}>- ₹{couponDiscount}</Text>
          </View>
        )}
        <View style={styles.summaryLine}>
          <Text style={styles.summaryLabel}>GST (18% included):</Text>
          <Text style={styles.summaryVal}>Included</Text>
        </View>
        <View style={[styles.summaryLine, { marginTop: 8 }]}>
          <Text style={styles.orderTotalLabel}>Order Total:</Text>
          <Text style={styles.orderTotalAmount}>₹{totalAmount.toLocaleString('en-IN')}</Text>
        </View>

        {/* Place Order CTA */}
        <TouchableOpacity
          style={styles.placeOrderBtn}
          onPress={handlePay}
          disabled={busy}
        >
          {busy ? (
            <ActivityIndicator color="#111827" />
          ) : (
            <Text style={styles.placeOrderBtnText}>
              Place Your Order (₹{totalAmount.toLocaleString('en-IN')})
            </Text>
          )}
        </TouchableOpacity>

        <View style={styles.securityNote}>
          <ShieldIcon size={14} color="#059669" />
          <Text style={styles.securityNoteText}>
            Safe and Secure 256-bit Encrypted Checkout • DPDP Compliant
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    card: {
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 16,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    cardHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    cardHeading: {
      fontSize: 15,
      fontWeight: '800',
      color: theme.text,
    },
    input: {
      backgroundColor: theme.surface2,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 9,
      fontSize: 13,
      color: theme.text,
      borderWidth: 1,
      borderColor: theme.border,
    },
    speedOption: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.surface2,
      borderRadius: 10,
      padding: 12,
      marginBottom: 8,
      borderWidth: 1.5,
      borderColor: theme.border,
    },
    speedOptionSelected: {
      borderColor: theme.blue,
      backgroundColor: theme.mode === 'dark' ? '#141E36' : '#EFF6FF',
    },
    radioCircle: {
      width: 18,
      height: 18,
      borderRadius: 9,
      borderWidth: 2,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioCircleSelected: {
      borderColor: theme.blue,
    },
    radioInner: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.blue,
    },
    speedName: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.text,
    },
    primeSmallPill: {
      backgroundColor: '#1A3FA0',
      paddingVertical: 1,
      paddingHorizontal: 5,
      borderRadius: 3,
    },
    primeSmallText: {
      fontSize: 8.5,
      fontWeight: '900',
      color: '#FF9900',
    },
    speedTime: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 2,
    },
    speedPrice: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.text,
    },
    pointsRedeemBox: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.surface2,
      borderRadius: 10,
      padding: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    pointsRedeemBoxActive: {
      borderColor: '#FF9900',
      backgroundColor: theme.mode === 'dark' ? '#261F13' : '#FFFBEB',
    },
    checkbox: {
      width: 20,
      height: 20,
      borderRadius: 4,
      borderWidth: 2,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxActive: {
      backgroundColor: '#FF9900',
      borderColor: '#FF9900',
    },
    pointsRedeemTitle: {
      fontSize: 12.5,
      fontWeight: '700',
      color: theme.text,
    },
    pointsRedeemSub: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 1,
    },
    applyCouponBtn: {
      backgroundColor: theme.blue,
      borderRadius: 8,
      paddingVertical: 9,
      paddingHorizontal: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    applyCouponBtnText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '800',
    },
    appliedSuccess: {
      color: '#059669',
      fontSize: 11.5,
      fontWeight: '700',
      marginTop: 6,
    },
    gstinSub: {
      fontSize: 11.5,
      color: theme.textMuted,
      lineHeight: 16,
      marginBottom: 8,
      marginTop: 2,
    },
    paymentMethod: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.surface2,
      borderRadius: 10,
      padding: 12,
      borderWidth: 1.5,
      borderColor: theme.border,
    },
    paymentMethodSelected: {
      borderColor: theme.blue,
      backgroundColor: theme.mode === 'dark' ? '#141E36' : '#EFF6FF',
    },
    paymentMethodSelectedUpi: {
      borderColor: '#059669',
      backgroundColor: theme.mode === 'dark' ? '#06281E' : '#ECFDF5',
    },
    radioCircleSelectedUpi: {
      borderColor: '#059669',
    },
    secureBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.mode === 'dark' ? '#06281E' : '#ECFDF5',
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: '#A7F3D0',
    },
    secureBadgeText: {
      fontSize: 10,
      fontWeight: '700',
      color: '#059669',
    },
    zeroFeePill: {
      backgroundColor: '#059669',
      paddingHorizontal: 6,
      paddingVertical: 1.5,
      borderRadius: 4,
    },
    zeroFeePillText: {
      color: '#FFFFFF',
      fontSize: 8.5,
      fontWeight: '900',
    },
    upiActionBox: {
      marginTop: 8,
      padding: 12,
      backgroundColor: theme.mode === 'dark' ? '#06281E' : '#F0FDF4',
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#86EFAC',
    },
    upiLaunchBtn: {
      backgroundColor: '#059669',
      borderRadius: 8,
      paddingVertical: 11,
      alignItems: 'center',
      marginBottom: 8,
    },
    upiLaunchBtnText: {
      color: '#FFFFFF',
      fontSize: 12.5,
      fontWeight: '800',
    },
    upiVpaRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 4,
    },
    upiVpaLabel: {
      fontSize: 11.5,
      color: theme.textMuted,
    },
    upiVpaValue: {
      fontSize: 12,
      fontWeight: '800',
      color: theme.text,
      fontFamily: 'monospace',
    },
    utrInputLabel: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 6,
    },
    upiGuaranteeText: {
      fontSize: 10.5,
      color: '#059669',
      fontWeight: '700',
      marginTop: 6,
      textAlign: 'center',
    },
    upiSuccessBox: {
      backgroundColor: theme.mode === 'dark' ? '#06281E' : '#ECFDF5',
      borderRadius: 12,
      padding: 14,
      borderWidth: 1,
      borderColor: '#86EFAC',
      width: '100%',
      marginBottom: 16,
    },
    upiSuccessHeader: {
      fontSize: 13,
      fontWeight: '800',
      color: '#059669',
      marginBottom: 4,
    },
    upiSuccessSub: {
      fontSize: 11.5,
      color: theme.text,
      lineHeight: 16,
    },
    upiSuccessPrompt: {
      fontSize: 11.5,
      color: theme.textMuted,
      lineHeight: 16,
    },
    submitUtrBtn: {
      backgroundColor: '#059669',
      borderRadius: 8,
      paddingHorizontal: 14,
      justifyContent: 'center',
      alignItems: 'center',
    },
    submitUtrBtnText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '800',
    },
    paymentName: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.text,
    },
    paymentSub: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 2,
    },
    itemLine: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 6,
    },
    itemLineName: {
      fontSize: 12.5,
      fontWeight: '600',
      color: theme.text,
    },
    offerLineTag: {
      fontSize: 10,
      color: theme.blue,
      fontWeight: '600',
      marginTop: 2,
    },
    itemLineAmount: {
      fontSize: 12.5,
      fontWeight: '700',
      color: theme.text,
    },
    divider: {
      height: 1,
      backgroundColor: theme.border,
      marginVertical: 10,
    },
    summaryLine: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginVertical: 3,
    },
    summaryLabel: {
      fontSize: 12.5,
      color: theme.textMuted,
    },
    summaryVal: {
      fontSize: 12.5,
      fontWeight: '600',
      color: theme.text,
    },
    orderTotalLabel: {
      fontSize: 15,
      fontWeight: '800',
      color: theme.text,
    },
    orderTotalAmount: {
      fontSize: 18,
      fontWeight: '900',
      color: theme.blue,
    },
    placeOrderBtn: {
      backgroundColor: '#FF9900',
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: 'center',
      marginTop: 14,
    },
    placeOrderBtnText: {
      color: '#111827',
      fontSize: 14,
      fontWeight: '900',
    },
    securityNote: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 10,
      gap: 6,
    },
    securityNoteText: {
      fontSize: 10.5,
      color: theme.textMuted,
      fontWeight: '600',
    },
    centerContainer: {
      flex: 1,
      justifyContent: 'center',
      padding: 16,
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
      marginBottom: 4,
    },
    successOrderId: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.blue,
      marginBottom: 10,
    },
    successSub: {
      fontSize: 12.5,
      color: theme.textMuted,
      textAlign: 'center',
      lineHeight: 18,
      marginBottom: 20,
    },
    successButtonsRow: {
      width: '100%',
      gap: 10,
      marginBottom: 12,
    },
    viewOrderBtn: {
      backgroundColor: theme.blue,
      borderRadius: 10,
      paddingVertical: 13,
      alignItems: 'center',
    },
    viewOrderBtnText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '800',
    },
    invoiceBtn: {
      backgroundColor: theme.surface2,
      borderRadius: 10,
      paddingVertical: 12,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    invoiceBtnText: {
      color: theme.text,
      fontSize: 12.5,
      fontWeight: '700',
    },
    homeBtn: {
      paddingVertical: 8,
    },
    homeBtnText: {
      color: theme.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    upiSubHeading: {
      fontSize: 11.5,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 6,
    },
    upiAppGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginBottom: 10,
    },
    upiAppTile: {
      width: '23%',
      backgroundColor: theme.card,
      borderRadius: 8,
      paddingVertical: 8,
      paddingHorizontal: 4,
      alignItems: 'center',
      borderWidth: 1.5,
      borderColor: theme.border,
    },
    upiAppTileSelected: {
      borderColor: '#059669',
      backgroundColor: theme.mode === 'dark' ? '#064E3B' : '#DCFCE7',
    },
    upiAppBadge: {
      width: 28,
      height: 28,
      borderRadius: 7,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 4,
    },
    upiAppBadgeText: {
      color: '#FFFFFF',
      fontSize: 10,
      fontWeight: '900',
    },
    upiAppName: {
      fontSize: 10,
      fontWeight: '700',
      color: theme.text,
    },
    savedUpiRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: theme.card,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderWidth: 1.5,
      borderColor: theme.border,
      marginBottom: 6,
    },
    savedUpiRowActive: {
      borderColor: '#059669',
    },
    savedUpiText: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.text,
      fontFamily: 'monospace',
    },
    savedUpiMeta: {
      fontSize: 10,
      color: '#059669',
      fontWeight: '700',
    },
    vpaToggleHeader: {
      paddingVertical: 8,
      paddingHorizontal: 10,
      borderRadius: 8,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
    },
    vpaToggleHeaderActive: {
      borderColor: '#059669',
    },
    vpaToggleTitle: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.text,
    },
    verifyVpaBtn: {
      backgroundColor: '#FF9900',
      borderRadius: 8,
      paddingHorizontal: 14,
      justifyContent: 'center',
      alignItems: 'center',
    },
    verifyVpaBtnText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '800',
    },
    handleChipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginTop: 8,
    },
    handleChip: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    handleChipText: {
      fontSize: 10.5,
      fontFamily: 'monospace',
      color: theme.textMuted,
    },
    vpaVerifiedText: {
      fontSize: 11.5,
      fontWeight: '700',
      color: '#059669',
      marginTop: 6,
    },
    upiBadgeCircle: {
      width: 52,
      height: 52,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    upiBadgeCircleText: {
      color: '#FFFFFF',
      fontSize: 18,
      fontWeight: '900',
    },
    demoSimulateBtn: {
      marginTop: 12,
      width: '100%',
      paddingVertical: 11,
      borderRadius: 8,
      backgroundColor: '#FEF3C7',
      borderWidth: 1,
      borderColor: '#F59E0B',
      alignItems: 'center',
    },
    demoSimulateBtnText: {
      fontSize: 12,
      fontWeight: '800',
      color: '#92400E',
    },
  });
}
