import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';

export const PRODUCT_RATING_CRITERIA = [
  { key: 'quality', label: 'Build & Material Quality' },
  { key: 'value', label: 'Value for Money' },
  { key: 'packaging', label: 'Packaging & Protection' },
  { key: 'accuracy', label: 'Spec & Photo Accuracy' },
  { key: 'delivery', label: 'Delivery & Timeliness' },
];

export function hasAllCriteriaRated(values, criteria = PRODUCT_RATING_CRITERIA) {
  return criteria.every((c) => (values?.[c.key] || 0) >= 1 && (values?.[c.key] || 0) <= 5);
}

export function computeCriteriaAverage(values, criteria = PRODUCT_RATING_CRITERIA) {
  const nums = criteria.map((c) => values?.[c.key] || 0).filter((v) => v >= 1 && v <= 5);
  if (nums.length === 0) return 0;
  return Math.round((nums.reduce((s, n) => s + n, 0) / nums.length) * 10) / 10;
}

export default function CriteriaStarRating({
  criteria = PRODUCT_RATING_CRITERIA,
  values = {},
  onChange,
  validationError = null,
  highlightMissing = false,
  title = 'Rate Your Experience',
}) {
  const ratedCount = criteria.filter((c) => (values[c.key] || 0) >= 1).length;
  const avg = computeCriteriaAverage(values, criteria);

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.avgPill}>
          {avg > 0 ? `${avg.toFixed(1)} ★` : 'Select'} ({ratedCount}/{criteria.length})
        </Text>
      </View>

      {validationError ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{validationError}</Text>
        </View>
      ) : null}

      {criteria.map((c) => {
        const selected = values[c.key] || 0;
        const missing = highlightMissing && selected < 1;
        return (
          <View key={c.key} style={[styles.row, missing && styles.rowMissing]}>
            <Text style={styles.rowLabel} numberOfLines={1}>{c.label}</Text>
            <View style={styles.starsWrap}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity
                  key={star}
                  accessibilityRole="button"
                  accessibilityLabel={`Rate ${c.label} ${star} out of 5`}
                  onPress={() => onChange({ ...values, [c.key]: star })}
                  style={styles.starBtn}
                >
                  <Text style={[styles.starGlyph, star <= selected ? styles.starFilled : styles.starEmpty]}>
                    ★
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#FFFFFF',
    marginBottom: 10,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  title: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  avgPill: { fontSize: 11, fontWeight: '700', color: '#B45309', backgroundColor: '#FEF3C7', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  errorBox: { backgroundColor: '#FFF1F2', borderColor: '#FECDD3', borderWidth: 1, borderRadius: 8, padding: 8, marginBottom: 8 },
  errorText: { fontSize: 11, color: '#BE123C', fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 6,
  },
  rowMissing: { backgroundColor: '#FFF1F2', borderColor: '#FDA4AF' },
  rowLabel: { fontSize: 12, fontWeight: '600', color: '#1E293B', flex: 1, marginRight: 8 },
  starsWrap: { flexDirection: 'row', alignItems: 'center' },
  starBtn: { paddingHorizontal: 2 },
  starGlyph: { fontSize: 21 },
  starFilled: { color: '#F59E0B' },
  starEmpty: { color: '#CBD5E1' },
});
