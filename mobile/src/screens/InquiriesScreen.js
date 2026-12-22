import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

// Mobile parity catch-up (deployment-readiness gap-analysis item):
// buyer-side B2B inquiry list — mobile had no inquiry/RFQ screens at all
// before this (confirmed by grep in an earlier phase's notes), meaning
// the "Get Best Price" button on ProductDetailScreen.js was a dead-end
// Alert.alert stub and the sample-request API added two phases ago had
// no UI that could ever call it. This screen plus InquiryThreadScreen.js
// close both gaps at once.
export default function InquiriesScreen({ navigation }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);
  const [inquiries, setInquiries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const load = useCallback(async () => {
    if (!token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    setErrorMsg('');
    try {
      const data = await api.myInquiries(token);
      setInquiries(Array.isArray(data) ? data : []);
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to load inquiries.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  if (!token) return <Text style={[styles.empty, { marginTop: 40 }]}>Please sign in to view your B2B inquiries.</Text>;
  if (loading) return <Text style={[styles.empty, { marginTop: 40 }]}>Loading…</Text>;
  if (errorMsg) return <Text style={[styles.empty, { marginTop: 40, color: '#DC2626' }]}>{errorMsg}</Text>;

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={{ padding: 12 }}
      data={inquiries}
      keyExtractor={(i) => i.id}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            load();
          }}
        />
      }
      renderItem={({ item }) => (
        <TouchableOpacity style={styles.card} onPress={() => navigation.navigate('InquiryThread', { inquiryId: item.id })}>
          <View style={styles.row}>
            <Text style={styles.sellerName}>{item.seller?.companyName}</Text>
            <Text style={styles.status}>{item.status}</Text>
          </View>
          {item.product && <Text style={styles.productName}>{item.product.name}</Text>}
          <Text style={styles.message} numberOfLines={2}>
            {item.message}
          </Text>
        </TouchableOpacity>
      )}
      ListEmptyComponent={<Text style={styles.empty}>You haven't sent any inquiries yet.</Text>}
    />
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    card: { backgroundColor: theme.card, borderRadius: 12, padding: 14, marginBottom: 10 },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    sellerName: { fontWeight: '700', color: theme.text },
    status: { color: theme.blue, fontWeight: '600', fontSize: 12 },
    productName: { color: theme.textMuted, fontSize: 13, marginTop: 2 },
    message: { color: theme.text, fontSize: 13, marginTop: 6 },
    empty: { textAlign: 'center', color: theme.textMuted, marginTop: 40 },
  });
}
