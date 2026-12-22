import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';
import {
  OrdersIcon,
  HeartIcon,
  ChatIcon,
  PrimeCrownIcon,
  PinIcon,
  LogoutIcon,
  ShieldIcon,
  AwardIcon,
  BuildingIcon,
  ChevronRightIcon,
} from '../components/AppIcons';

export default function ProfileScreen({ navigation }) {
  const { user, token, logout, switchRole } = useAuth();
  const { items } = useCart();
  const { mode, theme, toggleTheme } = useTheme();
  const styles = getStyles(theme);

  const [loyaltyPoints, setLoyaltyPoints] = useState(0);
  const [isPrime, setIsPrime] = useState(false);
  const [switchingRole, setSwitchingRole] = useState(false);

  useEffect(() => {
    if (token) {
      api.getLoyaltyAccount(token)
        .then((res) => {
          const pts = res?.balance ?? res?.points;
          if (pts != null) setLoyaltyPoints(pts);
        })
        .catch(() => {});

      api.getPrimeMembership(token)
        .then((res) => {
          if (res?.tier === 'PRIME' || res?.active) setIsPrime(true);
        })
        .catch(() => {});
    }
  }, [token]);

  async function handleToggleRole() {
    setSwitchingRole(true);
    try {
      const targetRole = user?.role === 'SELLER' ? 'BUYER' : 'SELLER';
      await switchRole(targetRole);
      Alert.alert(
        'Mode Switched',
        targetRole === 'SELLER'
          ? 'Switched to Seller Hub mode! Your merchant tools are now active.'
          : 'Switched to Buyer mode!'
      );
    } catch (err) {
      Alert.alert('Role Switch Failed', err.message || 'Could not switch mode');
    } finally {
      setSwitchingRole(false);
    }
  }

  function handleLogout() {
    Alert.alert('Sign Out', 'Are you sure you want to sign out from BharathMart?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign Out', style: 'destructive', onPress: logout },
    ]);
  }

  const displayName = user?.name || (user?.email ? user.email.split('@')[0] : 'Shopper');
  const avatarLetter = (displayName || 'S').charAt(0).toUpperCase();

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.contentContainer}>
      {/* Top Amazon-style Greeting Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarText}>{avatarLetter}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.greetingName} numberOfLines={1}>
                Hello, {displayName}
              </Text>
              {isPrime && (
                <View style={styles.primePill}>
                  <PrimeCrownIcon size={10} color="#FF9900" />
                  <Text style={styles.primePillText}>PRIME</Text>
                </View>
              )}
            </View>
            <Text style={styles.greetingSub} numberOfLines={1}>
              {user?.email || 'Logged in to BharathMart'}
            </Text>
          </View>
        </View>

        <TouchableOpacity style={styles.logoutPill} onPress={handleLogout}>
          <LogoutIcon size={13} color="#DC2626" />
          <Text style={styles.logoutText}>Sign Out</Text>
        </TouchableOpacity>
      </View>

      {/* 1-Tap Buyer <-> Seller Role Switcher */}
      <TouchableOpacity
        style={styles.switchRoleCard}
        onPress={handleToggleRole}
        disabled={switchingRole}
        activeOpacity={0.88}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
          <Text style={{ fontSize: 18 }}>{user?.role === 'SELLER' ? '🛍️' : '💼'}</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.switchRoleTitle}>
              {user?.role === 'SELLER' ? 'Switch to Buyer Mode' : 'Want to Sell? Switch to Seller Hub'}
            </Text>
            <Text style={styles.switchRoleSub}>
              {user?.role === 'SELLER'
                ? 'Shop products, negotiate RFQs & track retail orders'
                : 'Manage catalog, respond to buyer leads & Buy Box offers'}
            </Text>
          </View>
        </View>
        {switchingRole ? (
          <ActivityIndicator size="small" color={theme.blue} />
        ) : (
          <Text style={styles.switchRoleAction}>Switch ➔</Text>
        )}
      </TouchableOpacity>

      {/* 4 Amazon-style Core Action Buttons */}
      <View style={styles.actionGrid}>
        <TouchableOpacity
          style={styles.actionCard}
          onPress={() => navigation.navigate('Orders')}
          activeOpacity={0.85}
        >
          <View style={[styles.actionIconWrap, { backgroundColor: mode === 'dark' ? '#1E293B' : '#EEF2FF' }]}>
            <OrdersIcon size={22} color={theme.blue} />
          </View>
          <Text style={styles.actionTitle}>Your Orders</Text>
          <Text style={styles.actionSubtitle}>Track & Buy Again</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionCard}
          onPress={() => navigation.navigate('Cart')}
          activeOpacity={0.85}
        >
          <View style={[styles.actionIconWrap, { backgroundColor: mode === 'dark' ? '#3B1822' : '#FEE2E2' }]}>
            <HeartIcon size={22} color="#EF4444" filled />
          </View>
          <Text style={styles.actionTitle}>Cart & Saved</Text>
          <Text style={styles.actionSubtitle}>{items.length} items in cart</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionCard}
          onPress={() => navigation.navigate('Inquiries')}
          activeOpacity={0.85}
        >
          <View style={[styles.actionIconWrap, { backgroundColor: mode === 'dark' ? '#13322B' : '#CCFBF1' }]}>
            <ChatIcon size={22} color="#0D9488" />
          </View>
          <Text style={styles.actionTitle}>Inquiries & Quotes</Text>
          <Text style={styles.actionSubtitle}>Wholesale Negotiations</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionCard}
          onPress={() => navigation.navigate('PrimeMembership')}
          activeOpacity={0.85}
        >
          <View style={[styles.actionIconWrap, { backgroundColor: mode === 'dark' ? '#3A2E12' : '#FEF3C7' }]}>
            <PrimeCrownIcon size={22} color="#D97706" />
          </View>
          <Text style={styles.actionTitle}>Prime & Trust</Text>
          <Text style={styles.actionSubtitle}>
            {isPrime ? 'Active • 1-Day Delivery' : 'Wholesale Benefits'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Loyalty & Rewards Strip */}
      <TouchableOpacity
        style={styles.loyaltyCard}
        onPress={() => navigation.navigate('LoyaltyRewards')}
        activeOpacity={0.88}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
          <AwardIcon size={22} color="#FF9900" />
          <View style={{ flex: 1 }}>
            <Text style={styles.loyaltyTitle}>Reward Points & Referrals</Text>
            <Text style={styles.loyaltySub}>
              {loyaltyPoints} Points Available (₹{loyaltyPoints} off) • Refer &amp; Earn 100 pts
            </Text>
          </View>
        </View>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      {/* Seller Portal Shortcut if Seller */}
      {user?.role === 'SELLER' && (
        <View style={styles.sellerSection}>
          <View style={styles.sellerHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <BuildingIcon size={16} color="#3B82F6" />
              <Text style={styles.sellerTitle}>Seller Operations Hub</Text>
            </View>
            <Text style={styles.sellerRoleBadge}>Verified Supplier</Text>
          </View>
          <TouchableOpacity
            style={styles.sellerButton}
            onPress={() => navigation.navigate('SellerHub')}
            activeOpacity={0.88}
          >
            <Text style={styles.sellerButtonText}>Launch Seller Merchant Hub ›</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Specialized Sourcing & Industrial Services */}
      <View style={styles.menuSection}>
        <Text style={styles.sectionHeading}>Industrial Services & Subscriptions</Text>

        <TouchableOpacity style={styles.menuItem} onPress={() => navigation.navigate('Subscriptions')}>
          <View style={styles.menuItemLeft}>
            <Text style={styles.menuEmoji}>🔁</Text>
            <Text style={styles.menuItemText}>Subscribe & Save & Stock Alerts</Text>
          </View>
          <Text style={styles.menuItemArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.menuItem} onPress={() => navigation.navigate('TurnkeyLine')}>
          <View style={styles.menuItemLeft}>
            <Text style={styles.menuEmoji}>🏭</Text>
            <Text style={styles.menuItemText}>Turnkey Plants & Automation Estimator</Text>
          </View>
          <Text style={styles.menuItemArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.menuItem} onPress={() => navigation.navigate('BookService')}>
          <View style={styles.menuItemLeft}>
            <Text style={styles.menuEmoji}>🔧</Text>
            <Text style={styles.menuItemText}>Book Service & AMC Support Desk</Text>
          </View>
          <Text style={styles.menuItemArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.menuItem} onPress={() => navigation.navigate('Careers')}>
          <View style={styles.menuItemLeft}>
            <Text style={styles.menuEmoji}>💼</Text>
            <Text style={styles.menuItemText}>Manufacturing Careers & Job Openings</Text>
          </View>
          <Text style={styles.menuItemArrow}>›</Text>
        </TouchableOpacity>
      </View>

      {/* Account Preferences, Support & Legal */}
      <View style={styles.menuSection}>
        <Text style={styles.sectionHeading}>Preferences & Support</Text>

        <TouchableOpacity style={styles.menuItem} onPress={toggleTheme}>
          <View style={styles.menuItemLeft}>
            <Text style={styles.menuEmoji}>{mode === 'dark' ? '☀️' : '🌙'}</Text>
            <Text style={styles.menuItemText}>
              Display Mode: {mode === 'dark' ? 'Dark Theme' : 'Light Theme'}
            </Text>
          </View>
          <Text style={[styles.menuItemArrow, { color: theme.blue }]}>Toggle</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.menuItem} onPress={() => navigation.navigate('Support')}>
          <View style={styles.menuItemLeft}>
            <ChatIcon size={18} color={theme.textMuted} />
            <Text style={styles.menuItemText}>Customer Support Helpdesk</Text>
          </View>
          <Text style={styles.menuItemArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.menuItem} onPress={() => navigation.navigate('Disputes')}>
          <View style={styles.menuItemLeft}>
            <ShieldIcon size={18} color={theme.textMuted} />
            <Text style={styles.menuItemText}>Disputes & Buyer Protection</Text>
          </View>
          <Text style={styles.menuItemArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.menuItem} onPress={() => navigation.navigate('LegalSafety')}>
          <View style={styles.menuItemLeft}>
            <PinIcon size={18} color={theme.textMuted} />
            <Text style={styles.menuItemText}>Legal, Privacy & DPDP Compliance</Text>
          </View>
          <Text style={styles.menuItemArrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.menuItem} onPress={() => navigation.navigate('Account')}>
          <View style={styles.menuItemLeft}>
            <Text style={styles.menuEmoji}>⚙️</Text>
            <Text style={styles.menuItemText}>Full Account Dashboard</Text>
          </View>
          <Text style={styles.menuItemArrow}>›</Text>
        </TouchableOpacity>
      </View>

      {/* Footer Branding */}
      <View style={styles.footerNote}>
        <Text style={styles.footerBrand}>BharathMart | TECHNOPAC</Text>
        <Text style={styles.footerTagline}>Thinking Beyond Boundaries</Text>
        <Text style={styles.footerVersion}>Version 1.0.0 (Production Verified)</Text>
      </View>
    </ScrollView>
  );
}

function getStyles(theme) {
  const isDark = theme.mode === 'dark';
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.bg,
    },
    contentContainer: {
      paddingBottom: 32,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingVertical: 18,
      backgroundColor: theme.surface,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      flex: 1,
      marginRight: 10,
    },
    avatarCircle: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: theme.blue,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: {
      color: '#FFFFFF',
      fontSize: 18,
      fontWeight: '800',
    },
    greetingSub: {
      fontSize: 11,
      color: theme.textMuted,
      fontWeight: '500',
      marginTop: 2,
    },
    greetingName: {
      fontSize: 16,
      fontWeight: '800',
      color: theme.text,
    },
    primePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: isDark ? '#3A2E12' : '#FEF3C7',
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
    },
    primePillText: {
      fontSize: 9,
      fontWeight: '800',
      color: '#D97706',
    },
    logoutPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: isDark ? '#3B1822' : '#FEE2E2',
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 20,
    },
    logoutText: {
      fontSize: 11,
      color: '#DC2626',
      fontWeight: '700',
    },
    switchRoleCard: {
      marginHorizontal: 12,
      marginTop: 12,
      backgroundColor: theme.surface,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    switchRoleTitle: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.text,
    },
    switchRoleSub: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 2,
    },
    switchRoleAction: {
      fontSize: 12,
      fontWeight: '800',
      color: theme.blue,
    },
    actionGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      padding: 12,
      gap: 10,
    },
    actionCard: {
      width: '48%',
      backgroundColor: theme.surface,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: theme.border,
    },
    actionIconWrap: {
      width: 40,
      height: 40,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 8,
    },
    actionTitle: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 2,
    },
    actionSubtitle: {
      fontSize: 11,
      color: theme.textMuted,
    },
    loyaltyCard: {
      marginHorizontal: 12,
      marginBottom: 12,
      backgroundColor: theme.surface,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: theme.border,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    loyaltyTitle: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.text,
    },
    loyaltySub: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 2,
    },
    sellerSection: {
      marginHorizontal: 12,
      marginBottom: 12,
      backgroundColor: isDark ? '#14233C' : '#EFF6FF',
      borderRadius: 14,
      padding: 14,
      borderColor: isDark ? '#1E3A8A' : '#BFDBFE',
      borderWidth: 1,
    },
    sellerHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    sellerTitle: {
      fontSize: 13,
      fontWeight: '800',
      color: isDark ? '#93C5FD' : '#1E3A8A',
    },
    sellerRoleBadge: {
      fontSize: 10,
      fontWeight: '700',
      color: '#2563EB',
      backgroundColor: isDark ? '#1E3A8A' : '#DBEAFE',
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
    },
    sellerButton: {
      backgroundColor: theme.blue,
      borderRadius: 10,
      paddingVertical: 10,
      alignItems: 'center',
    },
    sellerButtonText: {
      color: '#FFFFFF',
      fontWeight: '700',
      fontSize: 12,
    },
    menuSection: {
      backgroundColor: theme.surface,
      marginHorizontal: 12,
      marginBottom: 12,
      borderRadius: 14,
      paddingVertical: 6,
      borderWidth: 1,
      borderColor: theme.border,
    },
    sectionHeading: {
      fontSize: 11,
      fontWeight: '800',
      color: theme.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      paddingHorizontal: 14,
      paddingTop: 10,
      paddingBottom: 6,
    },
    menuItem: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 14,
      paddingVertical: 13,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    menuItemLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flex: 1,
    },
    menuEmoji: {
      fontSize: 16,
    },
    menuItemText: {
      fontSize: 13,
      fontWeight: '600',
      color: theme.text,
      flex: 1,
    },
    menuItemArrow: {
      fontSize: 16,
      color: theme.textMuted,
      fontWeight: '600',
    },
    footerNote: {
      alignItems: 'center',
      paddingVertical: 20,
    },
    footerBrand: {
      fontSize: 12,
      fontWeight: '800',
      color: theme.blue,
    },
    footerTagline: {
      fontSize: 10,
      fontWeight: '600',
      color: theme.textMuted,
      marginTop: 2,
    },
    footerVersion: {
      fontSize: 10,
      color: theme.textMuted,
      marginTop: 2,
    },
  });
}
