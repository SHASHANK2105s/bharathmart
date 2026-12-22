import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, StyleSheet, Alert } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';

export default function ServiceMarketplaceScreen({ navigation }) {
  const { theme } = useTheme();
  const { user, token } = useAuth();
  const [categories, setCategories] = useState([]);
  const [listings, setListings] = useState([]);
  const [q, setQ] = useState('');
  const [selectedCat, setSelectedCat] = useState('');
  const [loading, setLoading] = useState(true);
  const [bookingItem, setBookingItem] = useState(null);
  const [siteStreet, setSiteStreet] = useState('');
  const [siteCity, setSiteCity] = useState('');
  const [siteState, setSiteState] = useState('');
  const [sitePincode, setSitePincode] = useState('');
  const [submittingBook, setSubmittingBook] = useState(false);

  async function loadData(search = q, cat = selectedCat) {
    setLoading(true);
    try {
      const [cData, lData] = await Promise.all([
        api.getServiceCategories().catch(() => []),
        api.getServiceListings({ ...(search ? { q: search } : {}), ...(cat ? { categoryId: cat } : {}) }).catch(() => []),
      ]);
      setCategories(Array.isArray(cData) ? cData : []);
      setListings(Array.isArray(lData) ? lData : []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  function openBookSheet(item) {
    if (!user) {
      navigation.navigate('Login');
      return;
    }
    setBookingItem(item);
  }

  async function confirmBooking() {
    if (!bookingItem) return;
    if (!siteStreet.trim() || !siteCity.trim() || !sitePincode.trim()) {
      Alert.alert('Address Required', 'Enter your street/plant address, city, and pincode before booking.');
      return;
    }
    setSubmittingBook(true);
    try {
      const tomorrow = new Date(Date.now() + 86400000).toISOString();
      const res = await api.createServiceBooking(token, {
        serviceListingId: bookingItem.id,
        bookingType: 'DIRECT',
        preferredDate: tomorrow,
        timeSlot: '10:00 AM - 01:00 PM',
        serviceAddress: {
          street: siteStreet.trim(),
          city: siteCity.trim(),
          state: siteState.trim() || 'India',
          pincode: sitePincode.trim(),
        },
        siteDetails: 'Booked from BharathMart Mobile App',
      });
      setBookingItem(null);
      Alert.alert(
        'Service Booked',
        `Booking ${res?.booking?.bookingNumber || 'confirmed'} created cleanly.`,
        [{ text: 'View Work Orders', onPress: () => navigation.navigate('ServiceBookings') }, { text: 'OK' }]
      );
    } catch (err) {
      Alert.alert('Booking Failed', err?.message || 'Could not complete service booking.');
    } finally {
      setSubmittingBook(false);
    }
  }

  return (
    <ScrollView style={[styles.container, { backgroundColor: theme.bg }]} contentContainerStyle={{ padding: 16 }}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: theme.text }]}>Commercial Services</Text>
          <Text style={{ color: theme.textMuted, fontSize: 12 }}>Installation, Repair, AMC & Verified Engineers</Text>
        </View>
        <TouchableOpacity style={styles.trackBtn} onPress={() => navigation.navigate('ServiceBookings')}>
          <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>My Jobs</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.searchRow}>
        <TextInput
          placeholder="Search service, AMC, installation..."
          placeholderTextColor={theme.textMuted}
          value={q}
          onChangeText={setQ}
          style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.surface }]}
        />
        <TouchableOpacity style={styles.filterBtn} onPress={() => loadData(q, selectedCat)}>
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>Search</Text>
        </TouchableOpacity>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 10 }}>
        <TouchableOpacity
          onPress={() => { setSelectedCat(''); loadData(q, ''); }}
          style={[styles.chip, !selectedCat && styles.chipActive, { borderColor: theme.border }]}
        >
          <Text style={{ color: !selectedCat ? '#fff' : theme.text, fontSize: 12 }}>All ({categories.length})</Text>
        </TouchableOpacity>
        {categories.map((c) => (
          <TouchableOpacity
            key={c.id}
            onPress={() => { setSelectedCat(c.id); loadData(q, c.id); }}
            style={[styles.chip, selectedCat === c.id && styles.chipActive, { borderColor: theme.border }]}
          >
            <Text style={{ color: selectedCat === c.id ? '#fff' : theme.text, fontSize: 12 }}>{c.name}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {loading ? (
        <Text style={{ color: theme.textMuted, marginTop: 20 }}>Loading services...</Text>
      ) : listings.length === 0 ? (
        <Text style={{ color: theme.textMuted, marginTop: 20 }}>No commercial service listings found.</Text>
      ) : (
        listings.map((item) => (
          <View key={item.id} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            {item.isSponsoredDisplay && (
              <Text style={styles.sponsoredPill}>{item.disclosureLabel || 'Sponsored Service'}</Text>
            )}
            <Text style={[styles.cardTitle, { color: theme.text }]}>{item.title}</Text>
            <Text style={{ color: theme.textMuted, fontSize: 12, marginVertical: 4 }} numberOfLines={2}>{item.description}</Text>
            <Text style={{ color: theme.textMuted, fontSize: 11 }}>
              {item.provider?.businessName} · ★ {Number(item.provider?.avgRating || 0).toFixed(1)} · {item.pricingModel}
            </Text>
            <View style={styles.cardFooter}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: '#1A3FA0' }}>
                ₹{Number(item.basePrice || 0).toLocaleString('en-IN')}
              </Text>
              <TouchableOpacity style={styles.bookBtn} onPress={() => openBookSheet(item)}>
                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>Book Service</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))
      )}

      {bookingItem && (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: '#1A3FA0', borderWidth: 1.5, marginTop: 8 }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Confirm Service Site Address</Text>
          <Text style={{ color: theme.textMuted, fontSize: 12, marginBottom: 8 }}>{bookingItem.title}</Text>
          <TextInput
            placeholder="Site / Plant Street Address *"
            placeholderTextColor={theme.textMuted}
            value={siteStreet}
            onChangeText={setSiteStreet}
            style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.bg, marginBottom: 8 }]}
          />
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
            <TextInput
              placeholder="City *"
              placeholderTextColor={theme.textMuted}
              value={siteCity}
              onChangeText={setSiteCity}
              style={[styles.input, { flex: 1, color: theme.text, borderColor: theme.border, backgroundColor: theme.bg }]}
            />
            <TextInput
              placeholder="State"
              placeholderTextColor={theme.textMuted}
              value={siteState}
              onChangeText={setSiteState}
              style={[styles.input, { flex: 1, color: theme.text, borderColor: theme.border, backgroundColor: theme.bg }]}
            />
            <TextInput
              placeholder="Pincode *"
              placeholderTextColor={theme.textMuted}
              value={sitePincode}
              onChangeText={setSitePincode}
              keyboardType="numeric"
              style={[styles.input, { width: 92, color: theme.text, borderColor: theme.border, backgroundColor: theme.bg }]}
            />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
            <TouchableOpacity style={[styles.filterBtn, { backgroundColor: theme.border }]} onPress={() => setBookingItem(null)}>
              <Text style={{ color: theme.text, fontWeight: '700', fontSize: 12 }}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.bookBtn} onPress={confirmBooking} disabled={submittingBook}>
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>{submittingBook ? 'Booking...' : 'Confirm Booking'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 20, fontWeight: '800' },
  trackBtn: { backgroundColor: '#1A3FA0', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  searchRow: { flexDirection: 'row', gap: 8 },
  input: { flex: 1, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 13 },
  filterBtn: { backgroundColor: '#1A3FA0', paddingHorizontal: 14, justifyContent: 'center', borderRadius: 10 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, marginRight: 8 },
  chipActive: { backgroundColor: '#1A3FA0', borderColor: '#1A3FA0' },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 12 },
  cardTitle: { fontSize: 15, fontWeight: '700' },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 },
  bookBtn: { backgroundColor: '#059669', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  sponsoredPill: { alignSelf: 'flex-start', backgroundColor: '#FEF3C7', color: '#92400E', fontSize: 10, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, marginBottom: 4 },
});
