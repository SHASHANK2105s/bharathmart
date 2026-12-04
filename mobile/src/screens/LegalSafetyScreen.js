import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Alert,
  Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WEB_BASE_URL } from '../api/client';

export default function LegalSafetyScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState('TERMS'); // 'TERMS' | 'PRIVACY' | 'SAFETY' | 'GRIEVANCE'

  function handleRequestAccountDeletion() {
    Alert.alert(
      'Request Account Deletion',
      'Are you sure you want to request deletion of your TechnoMart account and all associated personal data? This action cannot be undone.\n\nOur compliance team will verify and delete your data within 7 business days as per Indian Data Protection and Play Store policies.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send Deletion Request',
          style: 'destructive',
          onPress: () => {
            Linking.openURL('mailto:privacy@technomart.in?subject=Account%20Deletion%20Request&body=Please%20delete%20my%20TechnoMart%20account%20and%20all%20associated%20personal%20data.').catch(
              () => {
                Alert.alert('Request Noted', 'Please email privacy@technomart.in from your registered email to finalize deletion.');
              }
            );
          },
        },
      ]
    );
  }

  return (
    <View style={styles.container}>
      {/* Tab Navigation */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'TERMS' && styles.tabBtnActive]}
          onPress={() => setActiveTab('TERMS')}
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
          activeOpacity={0.7}
        >
          <Text style={[styles.tabText, activeTab === 'TERMS' && styles.tabTextActive]}>Terms</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'PRIVACY' && styles.tabBtnActive]}
          onPress={() => setActiveTab('PRIVACY')}
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
          activeOpacity={0.7}
        >
          <Text style={[styles.tabText, activeTab === 'PRIVACY' && styles.tabTextActive]}>Privacy</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'SAFETY' && styles.tabBtnActive]}
          onPress={() => setActiveTab('SAFETY')}
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
          activeOpacity={0.7}
        >
          <Text style={[styles.tabText, activeTab === 'SAFETY' && styles.tabTextActive]}>Data Safety</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'GRIEVANCE' && styles.tabBtnActive]}
          onPress={() => setActiveTab('GRIEVANCE')}
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
          activeOpacity={0.7}
        >
          <Text style={[styles.tabText, activeTab === 'GRIEVANCE' && styles.tabTextActive]}>Grievance</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: Math.max(insets.bottom + 24, 40) }}>
        {activeTab === 'TERMS' && (
          <View style={styles.section}>
            <Text style={styles.title}>TechnoMart Terms of Service</Text>
            <Text style={styles.meta}>Effective Date: October 2026 · Governed by the Laws of India</Text>

            <Text style={styles.heading}>1. Acceptance of Terms</Text>
            <Text style={styles.paragraph}>
              By downloading, installing, accessing, or using the TechnoMart mobile application and services, you agree to be bound by these Terms of Service. If you do not agree to these terms, please do not use our services.
            </Text>

            <Text style={styles.heading}>2. Marketplace Platform & Role</Text>
            <Text style={styles.paragraph}>
              TechnoMart operates an intermediary technology platform connecting Indian manufacturers, wholesale suppliers, B2B buyers, and retail consumers. TechnoMart acts as an intermediary under Section 79 of the Information Technology Act, 2000.
            </Text>

            <Text style={styles.heading}>3. B2B Sourcing, RFQs & Quotations</Text>
            <Text style={styles.paragraph}>
              Buyers may post Buy Requirements (RFQs) and negotiate wholesale quotations directly with sellers. Prices quoted in negotiations are binding upon acceptance. All B2B commercial agreements, Minimum Order Quantities (MOQs), and delivery commitments must comply with applicable GST rules.
            </Text>

            <Text style={styles.heading}>4. Payments & Invoicing</Text>
            <Text style={styles.paragraph}>
              Payments may be made via Cashfree Payments (UPI, Cards, Net Banking) or Cash on Delivery (where applicable). Every completed order includes a standardized GST tax invoice issued by the seller.
            </Text>

            <Text style={styles.heading}>5. Returns & Dispute Resolution</Text>
            <Text style={styles.paragraph}>
              Buyers can raise return requests and formal dispute cases within the return window. TechnoMart provides structured dispute adjudication with evidence verification.
            </Text>

            <TouchableOpacity
              style={styles.webLinkBtn}
              onPress={() => Linking.openURL(`${WEB_BASE_URL}/terms`)}
            >
              <Text style={styles.webLinkText}>View Full Terms on Web Store ↗</Text>
            </TouchableOpacity>
          </View>
        )}

        {activeTab === 'PRIVACY' && (
          <View style={styles.section}>
            <Text style={styles.title}>TechnoMart Privacy Policy</Text>
            <Text style={styles.meta}>Compliance with Indian Digital Personal Data Protection (DPDP) Act</Text>

            <Text style={styles.heading}>1. Information We Collect</Text>
            <Text style={styles.paragraph}>
              • Account Data: Name, email address, phone number (used for authentication & order updates).{'\n'}
              • Delivery Details: Shipping addresses, pincode, state, and city.{'\n'}
              • Device Identifiers: Push notification tokens (for order status, quotation alerts, and chat messages).{'\n'}
              • Business Info: Optional GSTIN for B2B input tax credit invoices.
            </Text>

            <Text style={styles.heading}>2. How We Use Your Information</Text>
            <Text style={styles.paragraph}>
              We use your information solely to facilitate marketplace orders, dispatch shipments, notify you of quotation updates, and provide personalized product recommendations. We do NOT sell your personal data to third parties.
            </Text>

            <Text style={styles.heading}>3. Data Security & Storage</Text>
            <Text style={styles.paragraph}>
              All communications are encrypted using TLS 1.3 / HTTPS. Session tokens are securely stored on your device using encrypted storage. Authentication tokens expire automatically and use signed JWT refresh rotation.
            </Text>

            <TouchableOpacity
              style={styles.webLinkBtn}
              onPress={() => Linking.openURL(`${WEB_BASE_URL}/privacy`)}
            >
              <Text style={styles.webLinkText}>View Full Privacy Policy on Web ↗</Text>
            </TouchableOpacity>
          </View>
        )}

        {activeTab === 'SAFETY' && (
          <View style={styles.section}>
            <Text style={styles.title}>Mobile App Safety & Data Protection</Text>
            <Text style={styles.meta}>Google Play Store Safety & Permissions Transparency</Text>

            <Text style={styles.heading}>1. Permissions Transparency</Text>
            <View style={styles.permCard}>
              <Text style={styles.permTitle}>🔔 Notifications (POST_NOTIFICATIONS)</Text>
              <Text style={styles.permDesc}>Used exclusively to send real-time order tracking, quotation counter-offers, and chat messages.</Text>
            </View>

            <View style={styles.permCard}>
              <Text style={styles.permTitle}>📷 Photos & Media (READ_MEDIA_IMAGES)</Text>
              <Text style={styles.permDesc}>Requested only when you choose to attach photo/video reviews or send product inquiry documents in chat.</Text>
            </View>

            <View style={styles.permCard}>
              <Text style={styles.permTitle}>🔒 Safe Virtual Number Calling</Text>
              <Text style={styles.permDesc}>When you tap "Call Seller", your real phone number is masked via TechnoMart's secure virtual call API to prevent unwanted marketing calls.</Text>
            </View>

            <Text style={styles.heading}>2. Account & Data Deletion</Text>
            <Text style={styles.paragraph}>
              In accordance with Google Play Store User Data policies, any user can request immediate deletion of their account, order history, and personal data.
            </Text>

            <TouchableOpacity
              style={styles.deleteAccountBtn}
              onPress={handleRequestAccountDeletion}
            >
              <Text style={styles.deleteAccountBtnText}>Request Account & Data Deletion</Text>
            </TouchableOpacity>
          </View>
        )}

        {activeTab === 'GRIEVANCE' && (
          <View style={styles.section}>
            <Text style={styles.title}>Grievance Redressal & Support</Text>
            <Text style={styles.meta}>Consumer Protection (E-Commerce) Rules, 2020 Compliance</Text>

            <View style={styles.officerCard}>
              <Text style={styles.officerTitle}>Grievance Officer</Text>
              <Text style={styles.officerDetail}>Name: Compliance & Grievance Department</Text>
              <Text style={styles.officerDetail}>Entity: TechnoMart Internet Technologies Pvt. Ltd.</Text>
              <Text style={styles.officerDetail}>Email: grievance@technomart.in</Text>
              <Text style={styles.officerDetail}>Support Line: support@technomart.in</Text>
              <Text style={styles.officerDetail}>Location: Bengaluru, Karnataka, India</Text>
              <Text style={styles.officerSub}>Acknowledgement within 48 hours; resolution within 30 days.</Text>
            </View>

            <TouchableOpacity
              style={styles.contactBtn}
              onPress={() => Linking.openURL('mailto:support@technomart.in?subject=Customer%20Support%20Inquiry')}
            >
              <Text style={styles.contactBtnText}>Contact Support Email</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.contactBtn, { backgroundColor: '#25D366', marginTop: 10 }]}
              onPress={() => Linking.openURL('https://wa.me/919999999999?text=Hello%20TechnoMart%20Support')}
            >
              <Text style={styles.contactBtnText}>Chat on WhatsApp Support</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F7F8FA' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    paddingHorizontal: 8,
    paddingTop: 8,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabBtnActive: {
    borderBottomColor: '#1A3FA0',
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6B7280',
  },
  tabTextActive: {
    color: '#1A3FA0',
    fontWeight: '700',
  },
  content: { flex: 1, padding: 16 },
  section: { backgroundColor: '#fff', borderRadius: 16, padding: 18, borderWidth: 1, borderColor: '#E5E7EB' },
  title: { fontSize: 20, fontWeight: '800', color: '#1F2430', marginBottom: 4 },
  meta: { fontSize: 11, color: '#6B7280', marginBottom: 16 },
  heading: { fontSize: 15, fontWeight: '700', color: '#1A3FA0', marginTop: 14, marginBottom: 6 },
  paragraph: { fontSize: 13, lineHeight: 20, color: '#374151', marginBottom: 8 },
  webLinkBtn: {
    marginTop: 18,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    alignItems: 'center',
  },
  webLinkText: { fontSize: 13, fontWeight: '600', color: '#1A3FA0' },
  permCard: {
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  permTitle: { fontSize: 13, fontWeight: '700', color: '#111827', marginBottom: 4 },
  permDesc: { fontSize: 12, color: '#4B5563', lineHeight: 18 },
  deleteAccountBtn: {
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 16,
  },
  deleteAccountBtnText: { color: '#DC2626', fontWeight: '700', fontSize: 13 },
  officerCard: {
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  officerTitle: { fontSize: 15, fontWeight: '800', color: '#0369A1', marginBottom: 8 },
  officerDetail: { fontSize: 13, color: '#0C4A6E', marginBottom: 4 },
  officerSub: { fontSize: 11, color: '#0284C7', marginTop: 8, fontStyle: 'italic' },
  contactBtn: {
    backgroundColor: '#1A3FA0',
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  contactBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
});

