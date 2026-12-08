import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert } from 'react-native';
import { useAuth } from '../context/AuthContext';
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

  return (
    <ScrollView style={styles.container}>
      {/* Top Banner */}
      <View style={styles.topBanner}>
        <Text style={styles.bannerTitle}>Explore All Departments</Text>
        <Text style={styles.bannerSubtitle}>Direct Factory Wholesale & Manufacturer Sourcing</Text>
      </View>

      {/* Categories Grid */}
      <View style={styles.grid}>
        {CATEGORIES.map((cat) => (
          <TouchableOpacity
            key={cat.id}
            style={styles.card}
            onPress={() => {
              navigation.navigate('Home');
            }}
          >
            <Text style={styles.cardIcon}>{cat.icon}</Text>
            <Text style={styles.cardTitle} numberOfLines={1}>{cat.title}</Text>
            <Text style={styles.cardCount}>{cat.count}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Featured Services */}
      <View style={styles.section}>
        <Text style={styles.sectionHeader}>Programs & Features</Text>

        <TouchableOpacity
          style={styles.featureItem}
          onPress={() => Alert.alert('Daily Deals', 'Browsing verified supplier wholesale discounts.')}
        >
          <View style={styles.featureIconWrap}>
            <DealsIcon size={20} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.featureTitle}>Wholesale Deals & Clearance</Text>
            <Text style={styles.featureSubtitle}>Up to 50% discount on factory overstock</Text>
          </View>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.featureItem}
          onPress={() => Alert.alert('Verified Supplier Directory', 'Only RBI-verified & GST-validated Indian manufacturers.')}
        >
          <View style={[styles.featureIconWrap, { backgroundColor: '#ECFDF5' }]}>
            <ShieldIcon size={20} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.featureTitle}>TrustSEAL & GST Directory</Text>
            <Text style={styles.featureSubtitle}>100% verified manufacturers with audit reports</Text>
          </View>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>

        {user?.role === 'SELLER' && (
          <TouchableOpacity
            style={styles.featureItem}
            onPress={() => navigation.navigate('SellerBulkUpload')}
          >
            <View style={[styles.featureIconWrap, { backgroundColor: '#EFF6FF' }]}>
              <OrdersIcon size={20} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.featureTitle}>Seller Bulk Product Upload</Text>
              <Text style={styles.featureSubtitle}>Add thousands of SKUs via Excel/CSV</Text>
            </View>
            <Text style={styles.arrow}>›</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Customer Service & Settings */}
      <View style={styles.section}>
        <Text style={styles.sectionHeader}>Help & Settings</Text>
        <TouchableOpacity style={styles.simpleRow} onPress={() => navigation.navigate('Chats')}>
          <Text style={styles.simpleRowText}>Customer Service & Inquiries</Text>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.simpleRow} onPress={() => Alert.alert('Language', 'BharathMart is currently set to English (IN).')}>
          <Text style={styles.simpleRowText}>Language: English (IN)</Text>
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

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F7F8FA' },
  topBanner: {
    backgroundColor: '#1A3FA0',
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
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  cardIcon: {
    fontSize: 28,
    marginBottom: 6,
  },
  cardTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#111827',
    textAlign: 'center',
  },
  cardCount: {
    fontSize: 10,
    color: '#6B7280',
    marginTop: 2,
  },
  section: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 10,
    marginTop: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingVertical: 6,
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: '#9CA3AF',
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
    borderTopColor: '#F3F4F6',
    gap: 12,
  },
  featureIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
  },
  featureSubtitle: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1,
  },
  simpleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  simpleRowText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1F2937',
  },
  arrow: {
    fontSize: 18,
    color: '#9CA3AF',
    fontWeight: '600',
  },
});

