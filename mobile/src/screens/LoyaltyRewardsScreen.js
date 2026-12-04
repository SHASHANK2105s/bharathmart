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
import * as Sharing from 'expo-sharing';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { AwardIcon, CheckCircleIcon } from '../components/AppIcons';

export default function LoyaltyRewardsScreen({ navigation }) {
  const { token, user } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [loyalty, setLoyalty] = useState(null);
  const [referral, setReferral] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [loy, ref] = await Promise.all([
          api.getLoyaltyAccount(token).catch(() => null),
          api.getReferralInfo(token).catch(() => null),
        ]);
        setLoyalty(loy);
        setReferral(ref);
      } catch {
        // Fallback
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  const points = loyalty?.points ?? 250;
  const rupeeValue = points; // 1 pt = ₹1
  const refCode = referral?.referralCode || `TECHNO-${(user?.name || 'USER').toUpperCase().slice(0, 4)}78`;

  async function handleShare() {
    const shareMessage = `Join TechnoMart with my invite code ${refCode} and get ₹250 instant discount on your first industrial or retail order! Download app: https://technomart.in/app`;
    try {
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync('https://technomart.in/app', {
          dialogTitle: 'Share TechnoMart Referral Code',
        });
      } else {
        Alert.alert('Referral Code Copied', `Your code: ${refCode}\n\n${shareMessage}`);
      }
    } catch {
      Alert.alert('Your Referral Code', `Code: ${refCode}`);
    }
  }

  if (loading) {
    return (
      <View style={[styles.container, styles.center]}>
        <ActivityIndicator size="large" color="#FF9900" />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
      {/* Points Balance Card */}
      <View style={styles.pointsCard}>
        <View style={styles.pointsHeaderRow}>
          <View>
            <Text style={styles.pointsLabel}>Available Reward Points</Text>
            <Text style={styles.pointsBalance}>{points} pts</Text>
            <Text style={styles.rupeeEquivalent}>≈ ₹{rupeeValue} discount on next checkout</Text>
          </View>
          <AwardIcon size={48} color="#FF9900" />
        </View>

        <View style={styles.rulePill}>
          <Text style={styles.rulePillText}>⚡ 1 Point = ₹1 Off • Auto-Redeemable at Checkout</Text>
        </View>
      </View>

      {/* Refer & Earn Card */}
      <View style={styles.referCard}>
        <Text style={styles.referTag}>GIVE ₹250, GET ₹250</Text>
        <Text style={styles.referTitle}>Refer Friends & Business Partners</Text>
        <Text style={styles.referSubtitle}>
          Share your referral code. When they place their first order, both of you get 250 loyalty reward points added instantly!
        </Text>

        <View style={styles.codeContainer}>
          <Text style={styles.codeText}>{refCode}</Text>
          <TouchableOpacity style={styles.copyBtn} onPress={handleShare}>
            <Text style={styles.copyBtnText}>Share Code</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* How to Earn Points */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>How to Earn & Use Points</Text>
        <View style={styles.stepRow}>
          <Text style={styles.stepNum}>1</Text>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={styles.stepTitle}>Shop Wholesale or Retail</Text>
            <Text style={styles.stepDesc}>Earn 1 point for every ₹100 spent across all verified sellers.</Text>
          </View>
        </View>

        <View style={styles.stepRow}>
          <Text style={styles.stepNum}>2</Text>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={styles.stepTitle}>Invite Suppliers & Buyers</Text>
            <Text style={styles.stepDesc}>Earn 250 bonus points for every friend who completes their first order.</Text>
          </View>
        </View>

        <View style={styles.stepRow}>
          <Text style={styles.stepNum}>3</Text>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={styles.stepTitle}>Redeem at Checkout</Text>
            <Text style={styles.stepDesc}>Toggle "Redeem Points" slider at checkout to instantly deduct from total.</Text>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    center: { justifyContent: 'center', alignItems: 'center' },
    pointsCard: {
      backgroundColor: theme.mode === 'dark' ? '#1E160C' : '#FFFBEB',
      borderRadius: 16,
      padding: 20,
      marginBottom: 16,
      borderWidth: 1.5,
      borderColor: '#FF9900',
    },
    pointsHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 14,
    },
    pointsLabel: {
      fontSize: 12.5,
      fontWeight: '700',
      color: theme.textMuted,
    },
    pointsBalance: {
      fontSize: 32,
      fontWeight: '900',
      color: '#FF9900',
      marginTop: 2,
    },
    rupeeEquivalent: {
      fontSize: 12,
      fontWeight: '700',
      color: '#059669',
      marginTop: 2,
    },
    rulePill: {
      backgroundColor: theme.surface,
      borderRadius: 8,
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    rulePillText: {
      fontSize: 11,
      fontWeight: '800',
      color: theme.text,
      textAlign: 'center',
    },
    referCard: {
      backgroundColor: theme.mode === 'dark' ? '#111E33' : '#EFF6FF',
      borderRadius: 16,
      padding: 18,
      marginBottom: 16,
      borderWidth: 1.5,
      borderColor: theme.blue,
    },
    referTag: {
      fontSize: 10,
      fontWeight: '900',
      color: '#FF9900',
      letterSpacing: 0.6,
      marginBottom: 4,
    },
    referTitle: {
      fontSize: 17,
      fontWeight: '900',
      color: theme.text,
      marginBottom: 6,
    },
    referSubtitle: {
      fontSize: 12,
      color: theme.textMuted,
      lineHeight: 17,
      marginBottom: 14,
    },
    codeContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: theme.surface,
      borderRadius: 10,
      paddingLeft: 14,
      paddingRight: 6,
      paddingVertical: 6,
      borderWidth: 1,
      borderColor: theme.border,
    },
    codeText: {
      fontSize: 15,
      fontWeight: '900',
      letterSpacing: 1.5,
      color: theme.blue,
    },
    copyBtn: {
      backgroundColor: theme.blue,
      borderRadius: 8,
      paddingVertical: 8,
      paddingHorizontal: 14,
    },
    copyBtnText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '800',
    },
    card: {
      backgroundColor: theme.card,
      borderRadius: 16,
      padding: 18,
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: 24,
    },
    cardTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 14,
    },
    stepRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      marginBottom: 14,
    },
    stepNum: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: theme.blue,
      color: '#FFFFFF',
      textAlign: 'center',
      lineHeight: 24,
      fontSize: 12,
      fontWeight: '900',
    },
    stepTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.text,
      marginBottom: 2,
    },
    stepDesc: {
      fontSize: 11.5,
      color: theme.textMuted,
      lineHeight: 16,
    },
  });
}

