import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import {
  PrimeCrownIcon,
  CheckCircleIcon,
  TruckIcon,
  ShieldIcon,
  DealsIcon,
} from '../components/AppIcons';

const PLANS = [
  { id: 'ANNUAL', name: 'Annual Sourcing Prime', price: '₹999 / year', savings: 'Save 58%', popular: true },
  { id: 'MONTHLY', name: 'Monthly Flex Prime', price: '₹199 / month', savings: null, popular: false },
];

export default function PrimeMembershipScreen({ navigation }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [membership, setMembership] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedPlan, setSelectedPlan] = useState('ANNUAL');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const data = await api.getPrimeMembership(token).catch(() => null);
        setMembership(data);
      } catch {
        // Fallback
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  async function handleSubscribe() {
    setBusy(true);
    try {
      await api.upgradePrime(token, 'PRIME');
      Alert.alert(
        'Prime Activated!',
        'Welcome to BharathMart Prime! Enjoy Unlimited Free 1-Day Delivery and wholesale pricing discounts on every order.',
        [{ text: 'Great!', onPress: () => navigation.goBack() }]
      );
    } catch (err) {
      if (String(err?.message || '').toLowerCase().includes('verified payment')) {
        try {
          const checkout = await api.createPrimeCheckout(token);
          Alert.alert(
            'Complete Payment on Web Checkout',
            `Prime membership order (${checkout?.payment?.orderId || 'initiated'}) requires ₹${checkout?.amountRupees || 999} payment via Razorpay checkout in the web portal.`
          );
          return;
        } catch (e2) {
          Alert.alert('Checkout Required', e2.message || err.message);
          return;
        }
      }
      Alert.alert('Activation Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <View style={[styles.container, styles.center]}>
        <ActivityIndicator size="large" color="#FF9900" />
      </View>
    );
  }

  const isPrimeActive = membership?.tier === 'PRIME' || membership?.active;

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
      {/* Prime Header Card */}
      <View style={styles.heroCard}>
        <View style={styles.crownRow}>
          <PrimeCrownIcon size={36} color="#FF9900" />
          <Text style={styles.heroTitle}>
            Bharath<Text style={{ color: '#FF9900' }}>Prime</Text>
          </Text>
        </View>
        <Text style={styles.heroSubtitle}>
          The ultimate sourcing & shopping membership for businesses and consumers across India.
        </Text>

        {isPrimeActive ? (
          <View style={styles.activeBadge}>
            <CheckCircleIcon size={16} color="#10B981" />
            <Text style={styles.activeBadgeText}>ACTIVE PRIME MEMBER</Text>
          </View>
        ) : (
          <View style={styles.trialBadge}>
            <Text style={styles.trialBadgeText}>EXCLUSIVE MEMBER PERKS</Text>
          </View>
        )}
      </View>

      {/* Perks List */}
      <View style={styles.perksCard}>
        <Text style={styles.perksTitle}>Prime Member Privileges</Text>

        <View style={styles.perkRow}>
          <TruckIcon size={22} color="#1A3FA0" />
          <View style={styles.perkTextWrap}>
            <Text style={styles.perkName}>Free Unlimited 1-Day & 2-Day Delivery</Text>
            <Text style={styles.perkDesc}>No minimum order value on thousands of Prime-eligible items.</Text>
          </View>
        </View>

        <View style={styles.perkRow}>
          <DealsIcon size={22} color="#E63946" />
          <View style={styles.perkTextWrap}>
            <Text style={styles.perkName}>30-Minute Early Access to Lightning Deals</Text>
            <Text style={styles.perkDesc}>Lock in flash sale discounts before non-members.</Text>
          </View>
        </View>

        <View style={styles.perkRow}>
          <ShieldIcon size={22} color="#059669" />
          <View style={styles.perkTextWrap}>
            <Text style={styles.perkName}>Priority Escrow & Dispute Resolution</Text>
            <Text style={styles.perkDesc}>Dedicated SLA handling with fast refund guarantee.</Text>
          </View>
        </View>

        <View style={styles.perkRow}>
          <Text style={{ fontSize: 20 }}>💰</Text>
          <View style={styles.perkTextWrap}>
            <Text style={styles.perkName}>2X Loyalty Cash Points on Every Purchase</Text>
            <Text style={styles.perkDesc}>Earn ₹2 cashback for every ₹100 spent on all orders.</Text>
          </View>
        </View>
      </View>

      {/* Plan Selector */}
      {!isPrimeActive && (
        <View style={styles.plansWrap}>
          <Text style={styles.planHeading}>Select Membership Plan</Text>
          {PLANS.map((plan) => {
            const isSelected = selectedPlan === plan.id;
            return (
              <TouchableOpacity
                key={plan.id}
                style={[styles.planCard, isSelected && styles.planCardSelected]}
                onPress={() => setSelectedPlan(plan.id)}
              >
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.planName}>{plan.name}</Text>
                    {plan.popular && (
                      <View style={styles.popularTag}>
                        <Text style={styles.popularTagText}>BEST VALUE</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.planPrice}>{plan.price}</Text>
                </View>
                {plan.savings && (
                  <View style={styles.savingsPill}>
                    <Text style={styles.savingsText}>{plan.savings}</Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}

          <TouchableOpacity
            style={styles.subscribeBtn}
            onPress={handleSubscribe}
            disabled={busy}
          >
            {busy ? (
              <ActivityIndicator color="#111827" />
            ) : (
              <Text style={styles.subscribeBtnText}>⚡ Join Prime & Start Saving</Text>
            )}
          </TouchableOpacity>
        </View>
      )}
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    center: { justifyContent: 'center', alignItems: 'center' },
    heroCard: {
      backgroundColor: '#0F2B70',
      borderRadius: 16,
      padding: 20,
      marginBottom: 16,
      alignItems: 'center',
    },
    crownRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginBottom: 8,
    },
    heroTitle: {
      fontSize: 26,
      fontWeight: '900',
      color: '#FFFFFF',
    },
    heroSubtitle: {
      fontSize: 13,
      color: '#CBD5E1',
      textAlign: 'center',
      lineHeight: 18,
      marginBottom: 14,
    },
    activeBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: 'rgba(16, 185, 129, 0.2)',
      paddingVertical: 4,
      paddingHorizontal: 12,
      borderRadius: 20,
      gap: 6,
    },
    activeBadgeText: {
      color: '#10B981',
      fontSize: 11,
      fontWeight: '900',
    },
    trialBadge: {
      backgroundColor: '#FF9900',
      paddingVertical: 4,
      paddingHorizontal: 12,
      borderRadius: 20,
    },
    trialBadgeText: {
      color: '#111827',
      fontSize: 10,
      fontWeight: '900',
      letterSpacing: 0.5,
    },
    perksCard: {
      backgroundColor: theme.card,
      borderRadius: 16,
      padding: 18,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: theme.border,
    },
    perksTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 16,
    },
    perkRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      marginBottom: 14,
    },
    perkTextWrap: {
      flex: 1,
      marginLeft: 12,
    },
    perkName: {
      fontSize: 13.5,
      fontWeight: '700',
      color: theme.text,
      marginBottom: 2,
    },
    perkDesc: {
      fontSize: 11.5,
      color: theme.textMuted,
      lineHeight: 16,
    },
    plansWrap: {
      marginBottom: 30,
    },
    planHeading: {
      fontSize: 15,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 10,
    },
    planCard: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: theme.card,
      borderRadius: 12,
      padding: 16,
      marginBottom: 10,
      borderWidth: 1.5,
      borderColor: theme.border,
    },
    planCardSelected: {
      borderColor: '#FF9900',
      backgroundColor: theme.mode === 'dark' ? '#261F13' : '#FFFBEB',
    },
    planName: {
      fontSize: 14,
      fontWeight: '800',
      color: theme.text,
    },
    popularTag: {
      backgroundColor: '#10B981',
      paddingVertical: 2,
      paddingHorizontal: 6,
      borderRadius: 4,
    },
    popularTagText: {
      color: '#FFFFFF',
      fontSize: 9,
      fontWeight: '900',
    },
    planPrice: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.blue,
      marginTop: 4,
    },
    savingsPill: {
      backgroundColor: '#E63946',
      paddingVertical: 4,
      paddingHorizontal: 8,
      borderRadius: 6,
    },
    savingsText: {
      color: '#FFFFFF',
      fontSize: 10,
      fontWeight: '900',
    },
    subscribeBtn: {
      backgroundColor: '#FF9900',
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: 'center',
      marginTop: 8,
    },
    subscribeBtnText: {
      color: '#111827',
      fontSize: 14,
      fontWeight: '900',
    },
  });
}

