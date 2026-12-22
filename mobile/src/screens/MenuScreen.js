import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getMobileLocale, setMobileLocale } from '../utils/i18n';
import { DealsIcon, ShieldIcon, OrdersIcon, LogoutIcon } from '../components/AppIcons';

const CATEGORIES = [
  { id: '1', title: 'Industrial Machinery', icon: '⚙️', count: '12,400+ Products' },
  { id: '2', title: 'Electrical & Power', icon: '⚡', count: '8,200+ Products' },
  { id: '3', title: 'Textiles & Apparel', icon: '🧵', count: '15,100+ Products' },
  { id: '4', title: 'Chemicals & Dyes', icon: '🧪', count: '6,800+ Products' },
  { id: '5', title: 'Packaging & Print', icon: '📦', count: '9,500+ Products' },
  { id: '6', title: 'Building & Hardware', icon: '🏗️', count: '11,200+ Products' },
  { id: '7', title: 'Auto Spares & Tools', icon: '🚗', count: '7,400+ Products' },
  { id: '8', title: 'Medical & Pharma', icon: '💊', count: '5,300+ Products' },
];

export default function MenuScreen({ navigation }) {
  const { user, logout } = useAuth();
  const { theme } = useTheme();
  const [locale, setLocaleState] = useState(getMobileLocale());
  const styles = getStyles(theme);

  function toggleLocale() {
    const next = locale === 'en' ? 'hi' : 'en';
    setMobileLocale(next);
    setLocaleState(next);
    Alert.alert('Language Updated', next === 'hi' ? 'BharathMart language set to हिन्दी (HI).' : 'BharathMart language set to English (IN).');
  }

  return (
    <ScrollView style={styles.container}>
      {/* Top Banner */}
      <View style={styles.topBanner}>
        <Text style={styles.bannerTitle}>Explore All Departments</Text>
        <Text style={styles.bannerSubtitle}>Products, Bulk Sourcing & Commercial Services</Text>
      </View>

      {/* Categories Grid */}
      <View style={styles.grid}>
        {CATEGORIES.map((cat) => (
          <TouchableOpacity
            key={cat.id}
            style={styles.card}
            onPress={() => navigation.navigate('Main', { screen: 'HomeTab', params: { category: cat.title } })}
          >
            <Text style={styles.cardIcon}>{cat.icon}</Text>
            <Text style={styles.cardTitle} numberOfLines={1}>{cat.title}</Text>
            <Text style={styles.cardCount}>{cat.count}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Featured Marketplace Engines */}
      <View style={styles.section}>
        <Text style={styles.sectionHeader}>Marketplace Channels & Programs</Text>

        <TouchableOpacity
          style={styles.featureItem}
          onPress={() => navigation.navigate('Deals')}
        >
          <View style={styles.featureIconWrap}>
            <DealsIcon size={20} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.featureTitle}>Lightning Deals & Wholesale Clearance</Text>
            <Text style={styles.featureSubtitle}>Verified active discounts & B2B offers</Text>
          </View>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.featureItem}
          onPress={() => navigation.navigate('ServiceMarketplace')}
        >
          <View style={[styles.featureIconWrap, { backgroundColor: theme.mode === 'dark' ? '#064E3B' : '#ECFDF5' }]}>
            <ShieldIcon size={20} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.featureTitle}>Commercial Services & Installation</Text>
            <Text style={styles.featureSubtitle}>Book technicians, AMCs & inspections</Text>
          </View>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.featureItem}
          onPress={() => navigation.navigate('PostRfq')}
        >
          <View style={[styles.featureIconWrap, { backgroundColor: theme.mode === 'dark' ? '#1E3A8A' : '#EFF6FF' }]}>
            <OrdersIcon size={20} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.featureTitle}>Post Buy Requirement (RFQ)</Text>
            <Text style={styles.featureSubtitle}>Collect quotes from verified manufacturers</Text>
          </View>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.featureItem}
          onPress={() => navigation.navigate('EdgeHub')}
        >
          <View style={[styles.featureIconWrap, { backgroundColor: theme.mode === 'dark' ? '#7C2D12' : '#FFF7ED' }]}>
            <DealsIcon size={20} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.featureTitle}>Auctions, 1-Click BOM & Net Credit</Text>
            <Text style={styles.featureSubtitle}>Live L1 reverse bidding, CSV BOM & WhatsApp Bot</Text>
          </View>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.featureItem}
          onPress={() => navigation.navigate('Suppliers')}
        >
          <View style={[styles.featureIconWrap, { backgroundColor: theme.mode === 'dark' ? '#1E3A8A' : '#EFF6FF' }]}>
            <ShieldIcon size={20} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.featureTitle}>Verified Suppliers Directory</Text>
            <Text style={styles.featureSubtitle}>Browse GSTIN & BharathAssure manufacturers</Text>
          </View>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.featureItem}
          onPress={() => navigation.navigate('Wishlist')}
        >
          <View style={[styles.featureIconWrap, { backgroundColor: theme.mode === 'dark' ? '#831843' : '#FDF2F8' }]}>
            <DealsIcon size={20} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.featureTitle}>Wishlist & Compare List</Text>
            <Text style={styles.featureSubtitle}>Saved industrial spares & spec comparisons</Text>
          </View>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>

        {user?.role === 'SELLER' && (
          <TouchableOpacity
            style={styles.featureItem}
            onPress={() => navigation.navigate('SellerBulkUpload')}
          >
            <View style={[styles.featureIconWrap, { backgroundColor: theme.mode === 'dark' ? '#1E3A8A' : '#EFF6FF' }]}>
              <OrdersIcon size={20} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.featureTitle}>Seller Bulk Product Upload</Text>
              <Text style={styles.featureSubtitle}>Add multiple SKUs via CSV / inventory</Text>
            </View>
            <Text style={styles.arrow}>›</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Customer Service & Settings */}
      <View style={styles.section}>
        <Text style={styles.sectionHeader}>Help & Settings</Text>
        <TouchableOpacity style={styles.simpleRow} onPress={() => navigation.navigate('Support')}>
          <Text style={styles.simpleRowText}>Customer Service & Support</Text>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.simpleRow} onPress={toggleLocale}>
          <Text style={styles.simpleRowText}>
            Language: {locale === 'hi' ? 'हिन्दी (HI)' : 'English (IN)'}
          </Text>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.simpleRow} onPress={logout}>
          <Text style={[styles.simpleRowText, { color: '#E63946' }]}>Sign Out</Text>
          <LogoutIcon size={14} />
        </TouchableOpacity>
      </View>

      <View style={{ height: 40 }} />
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    topBanner: {
      backgroundColor: theme.blue,
      padding: 16,
      paddingTop: 12,
    },
    bannerTitle: {
      color: '#FFFFFF',
      fontSize: 18,
      fontWeight: '800',
    },
    bannerSubtitle: {
      color: '#BFDBFE',
      fontSize: 12,
      marginTop: 2,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      padding: 10,
      gap: 8,
    },
    card: {
      width: '48.5%',
      backgroundColor: theme.card,
      borderRadius: 12,
      padding: 14,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
    },
    cardIcon: {
      fontSize: 28,
      marginBottom: 6,
    },
    cardTitle: {
      fontSize: 12,
      fontWeight: '800',
      color: theme.text,
      textAlign: 'center',
    },
    cardCount: {
      fontSize: 10,
      color: theme.textMuted,
      marginTop: 2,
    },
    section: {
      backgroundColor: theme.card,
      marginHorizontal: 10,
      marginTop: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      paddingVertical: 6,
    },
    sectionHeader: {
      fontSize: 11,
      fontWeight: '800',
      color: theme.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      paddingHorizontal: 14,
      paddingTop: 10,
      paddingBottom: 6,
    },
    featureItem: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      gap: 12,
    },
    featureIconWrap: {
      width: 38,
      height: 38,
      borderRadius: 10,
      backgroundColor: theme.mode === 'dark' ? '#3B1821' : '#FEE2E2',
      alignItems: 'center',
      justifyContent: 'center',
    },
    featureTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.text,
    },
    featureSubtitle: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 1,
    },
    simpleRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 14,
      paddingVertical: 13,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    simpleRowText: {
      fontSize: 13,
      fontWeight: '600',
      color: theme.text,
    },
    arrow: {
      fontSize: 18,
      color: theme.textMuted,
      fontWeight: '600',
    },
  });
}

