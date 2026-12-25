import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Image,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';
import { tMobile, getMobileLocale, setMobileLocale } from '../utils/i18n';
import {
  BuildingIcon,
  OrdersIcon,
  RfqIcon,
  PrimeCrownIcon,
  AwardIcon,
  ShieldIcon,
  ChevronRightIcon,
  LogoutIcon,
} from '../components/AppIcons';

export default function AccountScreen({ navigation }) {
  const { user, token, logout, switchRole } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const styles = getStyles(theme);

  const [loyaltyPoints, setLoyaltyPoints] = useState(0);
  const [isPrime, setIsPrime] = useState(false);
  const [switchingRole, setSwitchingRole] = useState(false);
  const [locale, setLocale] = useState(getMobileLocale());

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

  const initials = (user?.name || 'User')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
      {/* Quick Language Toggle + Accessibility */}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Toggle language between English and Hindi"
        style={[styles.card, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, padding: 12 }]}
        onPress={() => {
          const next = locale === 'en' ? 'hi' : 'en';
          setMobileLocale(next);
          setLocale(next);
        }}
      >
        <Text style={{ fontWeight: '700', color: theme.text }}>Language / भाषा</Text>
        <Text style={{ color: theme.blue, fontWeight: '700' }}>{locale === 'en' ? 'English (IN) → हिन्दी' : 'हिन्दी → English'}</Text>
      </TouchableOpacity>

      {/* Top Profile Card */}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Open profile settings"
        style={styles.profileCard}
        onPress={() => navigation.navigate('Profile')}
        activeOpacity={0.88}
      >
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initials}</Text>
        </View>
        <View style={styles.profileInfo}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={styles.name}>{user?.name || 'BharathMart Member'}</Text>
            {isPrime && (
              <View style={styles.primePill}>
                <PrimeCrownIcon size={11} color="#FF9900" />
                <Text style={styles.primePillText}>PRIME</Text>
              </View>
            )}
          </View>
          <Text style={styles.email}>{user?.email}</Text>
          <View style={styles.roleTag}>
            <Text style={styles.roleTagText}>
              {user?.role === 'SELLER' ? `🏢 ${tMobile('verifiedSeller')}` : `🛍️ ${tMobile('buyerAccount')}`}
            </Text>
          </View>
        </View>
        <ChevronRightIcon size={18} color={theme.textMuted} />
      </TouchableOpacity>

      {/* 1-Tap Buyer <-> Seller Role Switcher */}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Switch between buyer and seller mode"
        style={styles.switchRoleCard}
        onPress={handleToggleRole}
        disabled={switchingRole}
        activeOpacity={0.88}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
          <Text style={{ fontSize: 18 }}>{user?.role === 'SELLER' ? '🛍️' : '💼'}</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.switchRoleTitle}>
              {user?.role === 'SELLER' ? tMobile('switchToBuyer') : tMobile('switchToSeller')}
            </Text>
            <Text style={styles.switchRoleSub}>
              {user?.role === 'SELLER'
                ? 'Shop products, negotiate RFQs & track retail orders'
                : 'Manage catalog, respond to buyer leads & Buy Box offers'}
            </Text>
          </View>
        </View>
        {switchingRole ? (
          <ActivityIndicator size="small" color="#1A3FA0" />
        ) : (
          <Text style={styles.switchRoleAction}>Switch ➔</Text>
        )}
      </TouchableOpacity>

      {/* 4 Quick Action Buttons (Amazon-Style "You" Hub) */}
      <View style={styles.quickGrid}>
        <TouchableOpacity
          style={styles.quickTile}
          onPress={() => navigation.navigate('Orders')}
        >
          <Text style={styles.quickEmoji}>📦</Text>
          <Text style={styles.quickLabel}>Your Orders</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.quickTile}
          onPress={() => navigation.navigate('BuyerAssistant')}
        >
          <Text style={styles.quickEmoji}>🔁</Text>
          <Text style={styles.quickLabel}>Buy Again</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.quickTile}
          onPress={() => navigation.navigate('MyRfqs')}
        >
          <Text style={styles.quickEmoji}>📋</Text>
          <Text style={styles.quickLabel}>Your RFQs</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.quickTile}
          onPress={() => navigation.navigate('Disputes')}
        >
          <Text style={styles.quickEmoji}>🛡️</Text>
          <Text style={styles.quickLabel}>Disputes</Text>
        </TouchableOpacity>
      </View>

      {/* Prime Card */}
      <TouchableOpacity
        style={styles.primeCard}
        onPress={() => navigation.navigate('PrimeMembership')}
        activeOpacity={0.88}
      >
        <View style={styles.primeCardLeft}>
          <PrimeCrownIcon size={24} color="#FF9900" />
          <View style={{ marginLeft: 10 }}>
            <Text style={styles.primeCardTitle}>BharathMart Prime</Text>
            <Text style={styles.primeCardSub}>
              {isPrime ? 'Active • Enjoying Free 1-Day Delivery' : 'Join Prime for Free 1-Day Delivery & Wholesale Deals'}
            </Text>
          </View>
        </View>
        <ChevronRightIcon size={18} color="#FF9900" />
      </TouchableOpacity>

      {/* Loyalty Points Card */}
      <TouchableOpacity
        style={styles.loyaltyCard}
        onPress={() => navigation.navigate('LoyaltyRewards')}
        activeOpacity={0.88}
      >
        <View style={styles.loyaltyLeft}>
          <AwardIcon size={24} color="#FF9900" />
          <View style={{ marginLeft: 10 }}>
            <Text style={styles.loyaltyTitle}>Reward Points & Referrals</Text>
            <Text style={styles.loyaltySub}>
              {loyaltyPoints} Points Available (₹{loyaltyPoints} off) • Refer &amp; Earn 100 pts
            </Text>
          </View>
        </View>
        <ChevronRightIcon size={18} color={theme.blue} />
      </TouchableOpacity>

      {/* Subscribe & Save & Stock Alerts */}
      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('Subscriptions')}
      >
        <Text style={styles.rowIcon}>🔁</Text>
        <Text style={styles.rowLabel}>Subscribe & Save & Back-in-Stock Alerts</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('Wishlist')}
      >
        <Text style={styles.rowIcon}>❤️</Text>
        <Text style={styles.rowLabel}>Saved Wishlist & Shortlist</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('Compare')}
      >
        <Text style={styles.rowIcon}>⇄</Text>
        <Text style={styles.rowLabel}>Compare Products Side-by-Side</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      {/* Sourcing & B2B Management Section */}
      <Text style={styles.sectionHeader}>B2B Wholesale & Sourcing</Text>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('Suppliers')}
      >
        <Text style={styles.rowIcon}>🏭</Text>
        <Text style={styles.rowLabel}>Verified Suppliers & Manufacturers Directory</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('EdgeHub')}
      >
        <Text style={styles.rowIcon}>⚡</Text>
        <Text style={styles.rowLabel}>Auctions, BOM Import & B2B Trade Credit</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('PostRfq')}
      >
        <Text style={styles.rowIcon}>⚡</Text>
        <Text style={styles.rowLabel}>Post Buy Requirement (RFQ)</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('Inquiries')}
      >
        <Text style={styles.rowIcon}>💬</Text>
        <Text style={styles.rowLabel}>Quotation Negotiations & Inquiries</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('BuyerBusinessProfile')}
      >
        <Text style={styles.rowIcon}>🏢</Text>
        <Text style={styles.rowLabel}>Business Profile & GSTIN KYC</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('MyRfqs')}
      >
        <Text style={styles.rowIcon}>📑</Text>
        <Text style={styles.rowLabel}>My RFQs & Quotation Matrix</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('TurnkeyLine')}
      >
        <Text style={styles.rowIcon}>🏭</Text>
        <Text style={styles.rowLabel}>Turnkey Plants & Automation Estimator</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('BuyerAssistant')}
      >
        <Text style={styles.rowIcon}>🤖</Text>
        <Text style={styles.rowLabel}>Smart Buyer Assistant &amp; Reorder</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      {['ADMIN', 'SUPER_ADMIN', 'FINANCE_ADMIN', 'FINANCE_OFFICER', 'DEVOPS_ENGINEER', 'SECURITY_OFFICER', 'COMPLIANCE_OFFICER', 'SUPPORT_AGENT', 'CATALOGUE_MANAGER', 'LOGISTICS_MANAGER', 'WAREHOUSE_MANAGER', 'PROCUREMENT_MANAGER', 'INTEGRATION_MANAGER', 'CUSTOMER_SUCCESS_MANAGER', 'MARKETING_MANAGER'].includes(user?.role || '') && (
        <TouchableOpacity
          style={styles.row}
          onPress={() => navigation.navigate('AdminOps')}
        >
          <Text style={styles.rowIcon}>🛡️</Text>
          <Text style={styles.rowLabel}>Admin Command Center &amp; Approvals</Text>
          <ChevronRightIcon size={16} color={theme.textMuted} />
        </TouchableOpacity>
      )}

      {user?.role === 'SELLER' && (
        <>
          <TouchableOpacity
            style={styles.row}
            onPress={() => navigation.navigate('SellerTasks')}
          >
            <Text style={styles.rowIcon}>✅</Text>
            <Text style={styles.rowLabel}>Today&apos;s Seller Business Task Center</Text>
            <ChevronRightIcon size={16} color={theme.textMuted} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.sellerBannerCard}
            onPress={() => navigation.navigate('SellerHub')}
            activeOpacity={0.88}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
              <View style={styles.sellerIconBox}>
                <BuildingIcon size={22} color="#FFFFFF" />
              </View>
              <View style={{ marginLeft: 12, flex: 1 }}>
                <Text style={styles.sellerBannerTitle}>Seller Merchant Hub</Text>
                <Text style={styles.sellerBannerSub}>
                  Manage RFQs & leads, fulfill orders, and adjust Buy Box pricing
                </Text>
              </View>
            </View>
            <ChevronRightIcon size={18} color="#1A3FA0" />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.row}
            onPress={() => navigation.navigate('SellerOperations')}
          >
            <Text style={styles.rowIcon}>🚀</Text>
            <Text style={styles.rowLabel}>Seller V2: CRM, Listing IQ, Margin & Ads</Text>
            <ChevronRightIcon size={16} color={theme.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.row}
            onPress={() => navigation.navigate('SellerBulkUpload')}
          >
            <Text style={styles.rowIcon}>🏭</Text>
            <Text style={styles.rowLabel}>Seller Hub: CSV Bulk Catalog Upload</Text>
            <ChevronRightIcon size={16} color={theme.textMuted} />
          </TouchableOpacity>
        </>
      )}

      {/* Account, Trust & Security */}
      <Text style={styles.sectionHeader}>Settings, Trust & Legal</Text>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('NotificationsInbox')}
      >
        <Text style={styles.rowIcon}>🔔</Text>
        <Text style={styles.rowLabel}>Notifications Inbox & Alerts</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('ReturnsWarranty')}
      >
        <Text style={styles.rowIcon}>↩️</Text>
        <Text style={styles.rowLabel}>Returns, RMA & Warranty Claims</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('EnterpriseProcurement')}
      >
        <Text style={styles.rowIcon}>🏢</Text>
        <Text style={styles.rowLabel}>B2B Enterprise Procurement & POs</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      {['TECHNICIAN', 'ENGINEER', 'AGENT', 'SELLER'].includes(user?.role || '') && (
        <TouchableOpacity
          style={styles.row}
          onPress={() => navigation.navigate('TechnicianWorkOrder')}
        >
          <Text style={styles.rowIcon}>🧰</Text>
          <Text style={styles.rowLabel}>Field Technician Work Order Console</Text>
          <ChevronRightIcon size={16} color={theme.textMuted} />
        </TouchableOpacity>
      )}

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('ServiceMarketplace')}
      >
        <Text style={styles.rowIcon}>🛠️</Text>
        <Text style={styles.rowLabel}>Commercial Services & Installation Marketplace</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('ServiceBookings')}
      >
        <Text style={styles.rowIcon}>📋</Text>
        <Text style={styles.rowLabel}>Service Bookings &amp; Technician Work Orders</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('BookService')}
      >
        <Text style={styles.rowIcon}>🔧</Text>
        <Text style={styles.rowLabel}>Book Service & Machinery AMC Desk</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('Careers')}
      >
        <Text style={styles.rowIcon}>💼</Text>
        <Text style={styles.rowLabel}>Manufacturing Careers & Job Openings</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('Support')}
      >
        <Text style={styles.rowIcon}>🛟</Text>
        <Text style={styles.rowLabel}>Customer Support Helpdesk</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('Privacy')}
      >
        <Text style={styles.rowIcon}>🔒</Text>
        <Text style={styles.rowLabel}>Privacy, DPDP Act & Data Export</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.row}
        onPress={() => navigation.navigate('LegalSafety')}
      >
        <Text style={styles.rowIcon}>📜</Text>
        <Text style={styles.rowLabel}>Terms of Service & Consumer Safety</Text>
        <ChevronRightIcon size={16} color={theme.textMuted} />
      </TouchableOpacity>

      <TouchableOpacity style={styles.row} onPress={toggleTheme}>
        <Text style={styles.rowIcon}>{theme.mode === 'dark' ? '☀️' : '🌙'}</Text>
        <Text style={styles.rowLabel}>
          {theme.mode === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity style={[styles.row, styles.logoutRow]} onPress={logout}>
        <LogoutIcon size={18} color="#EF4444" />
        <Text style={[styles.rowLabel, { color: '#EF4444', fontWeight: '800', marginLeft: 8 }]}>
          Log out of BharathMart
        </Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    profileCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.card,
      borderRadius: 16,
      padding: 16,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: theme.border,
    },
    avatar: {
      width: 50,
      height: 50,
      borderRadius: 25,
      backgroundColor: theme.blue,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 14,
    },
    avatarText: {
      color: '#FFFFFF',
      fontSize: 18,
      fontWeight: '900',
    },
    profileInfo: {
      flex: 1,
    },
    name: {
      fontSize: 16,
      fontWeight: '900',
      color: theme.text,
    },
    primePill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: '#1A3FA0',
      paddingVertical: 2,
      paddingHorizontal: 6,
      borderRadius: 4,
      gap: 3,
    },
    primePillText: {
      fontSize: 8.5,
      fontWeight: '900',
      color: '#FF9900',
    },
    email: {
      fontSize: 12,
      color: theme.textMuted,
      marginTop: 2,
    },
    roleTag: {
      alignSelf: 'flex-start',
      backgroundColor: theme.surface2,
      borderRadius: 4,
      paddingVertical: 2,
      paddingHorizontal: 6,
      marginTop: 6,
    },
    roleTagText: {
      fontSize: 10,
      fontWeight: '700',
      color: theme.text,
    },
    switchRoleCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: theme.surface2,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      padding: 12,
      marginBottom: 16,
    },
    switchRoleTitle: {
      fontSize: 12.5,
      fontWeight: '800',
      color: theme.text,
    },
    switchRoleSub: {
      fontSize: 10.5,
      color: theme.textMuted,
      marginTop: 2,
    },
    switchRoleAction: {
      fontSize: 11.5,
      fontWeight: '800',
      color: theme.blue,
    },
    quickGrid: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 16,
      gap: 8,
    },
    quickTile: {
      flex: 1,
      backgroundColor: theme.card,
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    quickEmoji: {
      fontSize: 20,
      marginBottom: 4,
    },
    quickLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.text,
    },
    primeCard: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: theme.mode === 'dark' ? '#1F170B' : '#FFFBEB',
      borderRadius: 14,
      padding: 14,
      marginBottom: 10,
      borderWidth: 1.5,
      borderColor: '#FF9900',
    },
    primeCardLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      flex: 1,
    },
    primeCardTitle: {
      fontSize: 13.5,
      fontWeight: '800',
      color: theme.text,
    },
    primeCardSub: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 2,
    },
    loyaltyCard: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: theme.mode === 'dark' ? '#111E33' : '#EFF6FF',
      borderRadius: 14,
      padding: 14,
      marginBottom: 18,
      borderWidth: 1.5,
      borderColor: theme.blue,
    },
    loyaltyLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      flex: 1,
    },
    loyaltyTitle: {
      fontSize: 13.5,
      fontWeight: '800',
      color: theme.text,
    },
    loyaltySub: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 2,
    },
    sellerBannerCard: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: theme.mode === 'dark' ? '#141E33' : '#F0F4FF',
      borderRadius: 14,
      padding: 14,
      marginBottom: 12,
      borderWidth: 1.5,
      borderColor: '#1A3FA0',
    },
    sellerIconBox: {
      width: 40,
      height: 40,
      borderRadius: 10,
      backgroundColor: '#1A3FA0',
      alignItems: 'center',
      justifyContent: 'center',
    },
    sellerBannerTitle: {
      fontSize: 14,
      fontWeight: '800',
      color: theme.text,
    },
    sellerBannerSub: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 2,
    },
    sectionHeader: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginBottom: 8,
      marginTop: 4,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.card,
      borderRadius: 12,
      padding: 14,
      marginBottom: 8,
      borderWidth: 1,
      borderColor: theme.border,
    },
    rowIcon: {
      fontSize: 18,
      marginRight: 12,
    },
    rowLabel: {
      flex: 1,
      color: theme.text,
      fontSize: 13,
      fontWeight: '600',
    },
    logoutRow: {
      justifyContent: 'center',
      marginTop: 12,
      marginBottom: 30,
      borderColor: '#FCA5A5',
    },
  });
}
