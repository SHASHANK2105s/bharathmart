import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, TextInput, FlatList, TouchableOpacity, Image, StyleSheet, RefreshControl } from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function HomeScreen({ navigation }) {
  const { user, logout } = useAuth();
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (q) => {
    setLoading(true);
    try {
      const results = await api.searchProducts(q ? { q } : {});
      setProducts(results);
    } catch (err) {
      console.warn(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.brand}>Bharath<Text style={{ color: '#E63946' }}>Mart</Text></Text>
        <View style={styles.headerActions}>
          {user?.role === 'SELLER' && (
            <TouchableOpacity onPress={() => navigation.navigate('SellerBulkUpload')}>
              <Text style={styles.link}>Bulk Upload</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={() => navigation.navigate('Chats')}>
            <Text style={styles.link}>Chats</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.navigate('Cart')}>
            <Text style={styles.link}>Cart</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={logout}>
            <Text style={[styles.link, { color: '#E63946' }]}>Logout</Text>
          </TouchableOpacity>
        </View>
      </View>

      <TextInput
        style={styles.search}
        placeholder="Search products, categories..."
        value={query}
        onChangeText={setQuery}
        onSubmitEditing={() => load(query)}
        returnKeyType="search"
      />

      <FlatList
        data={products}
        keyExtractor={(item) => item.id}
        numColumns={2}
        contentContainerStyle={{ padding: 8 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load(query)} />}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.card}
            onPress={() => navigation.navigate('ProductDetail', { productId: item.id })}
          >
            {item.images?.[0] ? (
              <Image source={{ uri: item.images[0] }} style={styles.cardImage} />
            ) : (
              <View style={[styles.cardImage, { backgroundColor: '#E1E4EA' }]} />
            )}
            <Text style={styles.cardTitle} numberOfLines={2}>{item.name}</Text>
            <Text style={styles.cardPrice}>₹{item.priceMin} - ₹{item.priceMax}</Text>
            <Text style={styles.cardMoq}>MOQ: {item.moq}</Text>
          </TouchableOpacity>
        )}
        ListEmptyComponent={!loading && <Text style={styles.empty}>No products found.</Text>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F7F8FA' },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    padding: 16, backgroundColor: '#fff', borderBottomWidth: 1, borderColor: '#E1E4EA',
  },
  brand: { fontSize: 20, fontWeight: '800', color: '#1A3FA0' },
  headerActions: { flexDirection: 'row', gap: 14 },
  link: { color: '#1A3FA0', fontWeight: '600', marginLeft: 14 },
  search: {
    margin: 12, backgroundColor: '#fff', borderRadius: 12, padding: 12,
    borderWidth: 1, borderColor: '#E1E4EA',
  },
  card: {
    flex: 1, margin: 6, backgroundColor: '#fff', borderRadius: 14, padding: 10,
    shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 6, elevation: 2,
  },
  cardImage: { width: '100%', height: 100, borderRadius: 10, marginBottom: 8 },
  cardTitle: { fontWeight: '700', color: '#1F2430', marginBottom: 4 },
  cardPrice: { color: '#1A3FA0', fontWeight: '700' },
  cardMoq: { color: '#6B7280', fontSize: 12 },
  empty: { textAlign: 'center', marginTop: 40, color: '#6B7280' },
});
