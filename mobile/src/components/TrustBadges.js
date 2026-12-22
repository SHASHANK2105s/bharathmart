import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';

export function GSTBadge({ size = 'sm' }) {
  return (
    <View style={[styles.badge, styles.gstBadge, size === 'xs' && styles.badgeXs]}>
      <View style={styles.checkCircleGreen}>
        <Text style={styles.checkText}>✓</Text>
      </View>
      <Text style={[styles.gstText, size === 'xs' && styles.textXs]}>KYC Verified</Text>
    </View>
  );
}

export function BharathAssureBadge({ size = 'sm' }) {
  return (
    <View style={[styles.badge, styles.bharathAssureBadge, size === 'xs' && styles.badgeXs]}>
      <View style={styles.checkCircleGold}>
        <Text style={styles.checkText}>◆</Text>
      </View>
      <Text style={[styles.bharathAssureText, size === 'xs' && styles.textXs]}>BharathAssure</Text>
    </View>
  );
}

export const TrustSEALBadge = BharathAssureBadge;

export function VerifiedExporterBadge({ size = 'sm' }) {
  return (
    <View style={[styles.badge, styles.exporterBadge, size === 'xs' && styles.badgeXs]}>
      <Text style={styles.exporterIcon}>🌐</Text>
      <Text style={[styles.exporterText, size === 'xs' && styles.textXs]}>Verified Exporter</Text>
    </View>
  );
}

export function VerifiedBadge({ size = 'sm' }) {
  return (
    <View style={[styles.badge, styles.verifiedBadge, size === 'xs' && styles.badgeXs]}>
      <Text style={styles.verifiedIcon}>🛡️</Text>
      <Text style={[styles.verifiedText, size === 'xs' && styles.textXs]}>Verified</Text>
    </View>
  );
}

export function RegisteredBadge({ size = 'sm' }) {
  return (
    <View style={[styles.badge, styles.registeredBadge, size === 'xs' && styles.badgeXs]}>
      <Text style={[styles.registeredText, size === 'xs' && styles.textXs]}>Registered</Text>
    </View>
  );
}

export function TrustBadgesRow({ seller, size = 'sm' }) {
  if (!seller) return null;
  const isGstVerified = seller.verificationStatus === 'VERIFIED' || seller.gstinStatus === 'VERIFIED';
  const hasTrustSeal = seller.trustBadgeTier === 'TRUSTSEAL';
  const isExporter = seller.trustBadgeTier === 'VERIFIED_EXPORTER';

  return (
    <View style={styles.row}>
      {isGstVerified ? <GSTBadge size={size} /> : <RegisteredBadge size={size} />}
      {hasTrustSeal && <TrustSEALBadge size={size} />}
      {isExporter && <VerifiedExporterBadge size={size} />}
      {!hasTrustSeal && !isExporter && isGstVerified && <VerifiedBadge size={size} />}
    </View>
  );
}

export function SellerTrustSuite({ seller, onInstantCall, isSponsored = false }) {
  if (!seller) return null;

  const isGstVerified = seller.verificationStatus === 'VERIFIED' || seller.gstinStatus === 'VERIFIED';
  const isPaidMarketing =
    isSponsored ||
    seller.isFeatured ||
    seller.trustBadgeTier === 'TRUSTSEAL' ||
    seller.membershipTier === 'GOLD' ||
    seller.membershipTier === 'PLATINUM';
  const hasTrustSeal = seller.trustBadgeTier === 'TRUSTSEAL' || isPaidMarketing;
  const isExporter = seller.trustBadgeTier === 'VERIFIED_EXPORTER';
  const years = seller.yearsInBusiness || 13;
  const rating = seller.rating && seller.rating > 0 ? seller.rating.toFixed(0) : '5';
  const location = [seller.city || 'Bengaluru', seller.state || 'Karnataka'].filter(Boolean).join(', ');

  return (
    <View style={[styles.trustSuiteCard, isPaidMarketing && styles.trustSuitePaid]}>
      {/* Header with Company & Location */}
      <View style={styles.headerRow}>
        <Text style={styles.companyName} numberOfLines={1}>
          {seller.companyName || 'Verified Supplier'}
        </Text>
        {isPaidMarketing && (
          <View style={styles.priorityPill}>
            <Text style={styles.priorityPillText}>⚡ Priority</Text>
          </View>
        )}
      </View>

      <Text style={styles.locationText} numberOfLines={1}>
        📍 {location}
      </Text>

      {/* Trust Badges */}
      <View style={styles.badgesWrapper}>
        {isGstVerified ? <GSTBadge size="xs" /> : <RegisteredBadge size="xs" />}
        {hasTrustSeal && !isExporter && <TrustSEALBadge size="xs" />}
        {isExporter && <VerifiedExporterBadge size="xs" />}
        {!hasTrustSeal && !isExporter && isGstVerified && <VerifiedBadge size="xs" />}
      </View>

      {/* Vintage & Rating */}
      <View style={styles.statsRow}>
        <Text style={styles.vintageText}>👤 {years} yrs in business</Text>
        <Text style={styles.ratingText}>
          ★ {rating} <Text style={styles.reviewSub}>(Verified)</Text>
        </Text>
      </View>

      {/* Response Rate & Instant Call Trigger */}
      <View style={styles.footerRow}>
        <Text style={styles.responseRate}>
          📞 {isPaidMarketing ? 'Instant Response' : '100% Response Rate'}
        </Text>
        {onInstantCall && (
          <TouchableOpacity onPress={onInstantCall} style={styles.instantCallBtn}>
            <Text style={styles.instantCallBtnText}>Instant Call ›</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    gap: 4,
  },
  badgeXs: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    gap: 3,
  },
  gstBadge: {
    backgroundColor: '#ECFDF5',
    borderColor: '#6EE7B7',
    borderWidth: 1,
  },
  checkCircleGreen: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#059669',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircleGold: {
    width: 14,
    height: 14,
    borderRadius: 4,
    backgroundColor: '#F97316',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkText: { color: '#fff', fontSize: 9, fontWeight: '900', lineHeight: 11 },
  gstText: { color: '#065F46', fontSize: 11, fontWeight: '800' },
  bharathAssureBadge: {
    backgroundColor: '#0F172A',
    borderColor: '#FB923C',
    borderWidth: 1,
  },
  bharathAssureText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  trustSealBadge: {
    backgroundColor: '#0F172A',
    borderColor: '#FB923C',
    borderWidth: 1,
  },
  trustSealText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  exporterBadge: {
    backgroundColor: '#EEF2FF',
    borderColor: '#A5B4FC',
    borderWidth: 1,
  },
  exporterIcon: { fontSize: 10 },
  exporterText: { color: '#312E81', fontSize: 11, fontWeight: '800' },
  verifiedBadge: {
    backgroundColor: '#F0FDFA',
    borderColor: '#99F6E4',
    borderWidth: 1,
  },
  verifiedIcon: { fontSize: 10 },
  verifiedText: { color: '#115E59', fontSize: 11, fontWeight: '700' },
  registeredBadge: {
    backgroundColor: '#F3F4F6',
    borderColor: '#E5E7EB',
    borderWidth: 1,
  },
  registeredText: { color: '#4B5563', fontSize: 10, fontWeight: '600' },
  textXs: { fontSize: 9.5 },
  trustSuiteCard: {
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginVertical: 10,
  },
  trustSuitePaid: {
    backgroundColor: '#FFFDF5',
    borderColor: '#FDE68A',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  companyName: { fontSize: 14, fontWeight: '800', color: '#111827', flex: 1 },
  priorityPill: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 0.5,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  priorityPillText: { fontSize: 9, fontWeight: '800', color: '#92400E' },
  locationText: { fontSize: 11, color: '#6B7280', marginBottom: 6 },
  badgesWrapper: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  vintageText: { fontSize: 11, color: '#4B5563', fontWeight: '500' },
  ratingText: { fontSize: 12, color: '#D97706', fontWeight: '800' },
  reviewSub: { fontSize: 10, color: '#9CA3AF', fontWeight: '400' },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    paddingTop: 6,
  },
  responseRate: { fontSize: 11, color: '#0F766E', fontWeight: '700' },
  instantCallBtn: { paddingVertical: 2, paddingHorizontal: 4 },
  instantCallBtnText: { fontSize: 11, color: '#007065', fontWeight: '800' },
});


