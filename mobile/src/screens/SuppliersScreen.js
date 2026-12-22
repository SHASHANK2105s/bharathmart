import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';

export default function SuppliersScreen({ navigation }) {
  const { theme } = useTheme();
  const styles = getStyles(theme);
  const [query, setQuery] = useState('');
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (q = '') => {
    setLoading(true);
    try {
      const res = await api.listSuppliers(q ? { q } : {});
      setSuppliers(Array.isArray(res) ? res : res?.sellers || []);
    } catch {
      setSuppliers([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <View style={styles.container}>
      <View style={styles.searchWrap}>
        <TextInput
          style={styles.input}
          placeholder="Search verified manufacturers, cities, GST..."
          placeholderTextColor={theme.textMuted}
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => load(query)}
          returnKeyType="search"
        />
        <TouchableOpacity style={styles.btn} onPress={() => load(query)}>
          <Text style={styles.btnText}>Find</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={suppliers}
        keyExtractor={(s) => s.id}
        contentContainerStyle={{ padding: 14, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load(query)} tintColor={theme.blue} />}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.card}
            onPress={() => navigation.navigate('SellerStorefront', { sellerId: item.id })}
            activeOpacity={0.9}
          >
            <View style={styles.topRow}>
              <Text style={styles.name} numberOfLines={1}>{item.companyName}</Text>
              {item.verificationStatus === 'VERIFIED' && (
                <Text style={styles.badge}>✓ Verified</Text>
              )}
            </View>
            <Text style={styles.meta}>
              {[item.city, item.state].filter(Boolean).join(', ') || 'All India'} • {item.accountType || 'B2B'}
            </Text>
            <Text style={styles.sub}>
              Rating: {item.rating ? `${Number(item.rating).toFixed(1)} ★` : 'New'} {item.gstNo ? `• GSTIN ${item.gstNo}` : ''}
            </Text>
          </TouchableOpacity>
        )}
        ListEmptyComponent={!loading && <Text style={styles.empty}>No suppliers matched this filter.</Text>}
      />
    </View>
  );
}

const getStyles = (theme) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    searchWrap: { flexDirection: 'row', padding: 12, gap: 8, backgroundColor: theme.surface, borderBottomWidth: 1, borderBottomColor: theme.border },
    input: { flex: 1, backgroundColor: theme.surface2, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, color: theme.text, borderWidth: 1, borderColor: theme.border, fontSize: 13 },
    btn: { backgroundColor: '#F97316', borderRadius: 10, paddingHorizontal: 16, justifyContent: 'center' },
    btnText: { color: '#fff', fontWeight: '800', fontSize: 12 },
    card: { backgroundColor: theme.surface, borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: theme.border },
    topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    name: { color: theme.text, fontWeight: '800', fontSize: 15, flex: 1 },
    badge: { backgroundColor: '#DBEAFE', color: '#1D4ED8', fontSize: 10.5, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
    meta: { color: theme.textMuted, fontSize: 12, marginTop: 4 },
    sub: { color: '#059669', fontSize: 11.5, fontWeight: '700', marginTop: 4 },
    empty: { color: theme.textMuted, textAlign: 'center', marginTop: 48 },
  });
