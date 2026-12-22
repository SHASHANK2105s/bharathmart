import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useGstMode, computeGstBreakdown } from '../context/BusinessGstContext';
import { getCompareIds, removeCompareId } from '../lib/compareAndRecents';
import { resolveMediaUrl } from '../utils/productImage';

export default function CompareScreen({ navigation }) {
  const { theme } = useTheme();
  const { businessMode } = useGstMode();
  const styles = getStyles(theme);
  const [items, setItems] = useState([]);

  useEffect(() => {
    getCompareIds().then(setItems);
  }, []);

  async function handleRemove(id) {
    setItems(await removeCompareId(id));
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 14, paddingBottom: 32 }}>
      <Text style={styles.heading}>Side-by-Side Comparison ({items.length}/4)</Text>
      {items.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>No products queued for comparison yet. Open any product and tap "Compare".</Text>
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {items.map((item) => {
            const gross = Number(item.priceFixed ?? item.priceMin ?? 0);
            const gst = computeGstBreakdown(gross, item.gstRatePercent);
            const imgUri = resolveMediaUrl(item.image);
            return (
              <View key={item.id} style={styles.colCard}>
                {imgUri ? (
                  <Image source={{ uri: imgUri }} style={styles.img} resizeMode="cover" />
                ) : (
                  <View style={[styles.img, { backgroundColor: theme.surface2 }]} />
                )}
                <TouchableOpacity onPress={() => navigation.navigate('ProductDetail', { productId: item.id })}>
                  <Text style={styles.title} numberOfLines={2}>{item.name}</Text>
                </TouchableOpacity>
                <Text style={styles.price}>
                  ₹{(businessMode && item.priceFixed != null ? gst.exclGst : gross).toLocaleString('en-IN')}
                </Text>
                <View style={styles.row}><Text style={styles.k}>Seller:</Text><Text style={styles.v} numberOfLines={1}>{item.companyName}</Text></View>
                <View style={styles.row}><Text style={styles.k}>MOQ:</Text><Text style={styles.v}>{item.moq} units</Text></View>
                <View style={styles.row}><Text style={styles.k}>GST ITC:</Text><Text style={styles.v}>₹{gst.gstAmount.toLocaleString('en-IN')} ({gst.gstRate}%)</Text></View>
                <View style={styles.row}><Text style={styles.k}>Rating:</Text><Text style={styles.v}>{item.rating ? `${Number(item.rating).toFixed(1)} ★` : 'New'}</Text></View>
                <TouchableOpacity style={styles.remBtn} onPress={() => handleRemove(item.id)}>
                  <Text style={styles.remText}>Remove</Text>
                </TouchableOpacity>
              </View>
            );
          })}
        </ScrollView>
      )}
    </ScrollView>
  );
}

const getStyles = (theme) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    heading: { color: theme.text, fontSize: 16, fontWeight: '800', marginBottom: 12 },
    emptyCard: { backgroundColor: theme.surface, padding: 24, borderRadius: 12, borderWidth: 1, borderColor: theme.border },
    emptyText: { color: theme.textMuted, fontSize: 13, textAlign: 'center' },
    colCard: { width: 205, backgroundColor: theme.surface, borderRadius: 14, padding: 12, marginRight: 12, borderWidth: 1, borderColor: theme.border },
    img: { width: '100%', height: 115, borderRadius: 10, marginBottom: 8 },
    title: { color: theme.text, fontWeight: '800', fontSize: 13, minHeight: 36 },
    price: { color: '#F97316', fontWeight: '900', fontSize: 16, marginVertical: 6 },
    row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, borderTopWidth: 1, borderTopColor: theme.border },
    k: { color: theme.textMuted, fontSize: 11, fontWeight: '700' },
    v: { color: theme.text, fontSize: 11, fontWeight: '600', maxWidth: 110 },
    remBtn: { marginTop: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: theme.border, alignItems: 'center' },
    remText: { color: theme.textMuted, fontSize: 11, fontWeight: '700' },
  });
