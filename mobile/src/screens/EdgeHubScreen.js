import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const TABS = [
  { key: 'auctions', label: 'Reverse Auctions' },
  { key: 'bom', label: '1-Click BOM' },
  { key: 'groupBuy', label: 'Group Buys' },
  { key: 'passport', label: 'QR Passport' },
  { key: 'credit', label: 'Net Credit Line' },
  { key: 'whatsapp', label: 'WhatsApp Bot' },
];

export default function EdgeHubScreen() {
  const { user } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [tab, setTab] = useState('auctions');
  const [loading, setLoading] = useState(false);
  const [auctions, setAuctions] = useState([]);
  const [bidMap, setBidMap] = useState({});
  const [bomText, setBomText] = useState('Rotary Pouch Machine, 2, 84223000\nSS304 Conveyor Roller, 8, 84283300');
  const [bomSessions, setBomSessions] = useState([]);
  const [creditLines, setCreditLines] = useState([]);
  const [waMsg, setWaMsg] = useState('500 kilo packing machine chahiye Pune mein');
  const [waReply, setWaReply] = useState(null);
  const [pools, setPools] = useState([]);
  const [dppCode, setDppCode] = useState('');
  const [dppData, setDppData] = useState(null);
  const [loadError, setLoadError] = useState('');

  async function loadTab(target) {
    setLoading(true);
    setLoadError('');
    try {
      if (target === 'auctions') {
        const res = await api.get('/api/edge/auctions');
        setAuctions(res.data?.auctions || []);
      } else if (target === 'bom') {
        const res = await api.get('/api/edge/bom/sessions');
        setBomSessions(res.data?.sessions || []);
      } else if (target === 'credit') {
        const res = await api.get('/api/edge/credit-lines/mine');
        setCreditLines(res.data?.creditLines || []);
      } else if (target === 'groupBuy') {
        const res = await api.get('/api/future/group-buys');
        setPools(res.data?.pools || []);
      }
    } catch (err) {
      setLoadError(err?.message || 'Unable to load latest B2B Edge data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTab(tab);
  }, [tab]);

  async function submitBid(auctionId) {
    const val = Number(bidMap[auctionId]);
    if (!val || val <= 0) return;
    try {
      await api.post(`/api/edge/auctions/${auctionId}/bids`, { totalPrice: val, leadTimeDays: 5, warrantyMonths: 18 });
      Alert.alert('Bid Placed', 'Your L1 counter-bid is live.');
      loadTab('auctions');
    } catch (err) {
      Alert.alert('Rejected', err?.message || 'Check bid decrement rules.');
    }
  }

  async function parseBom() {
    try {
      const res = await api.post('/api/edge/bom/parse', { title: 'Mobile BOM Import', rawText: bomText });
      Alert.alert('BOM Parsed', `${res.data.matchedCount} matched / ${res.data.unmatchedCount} unmatched.`);
      loadTab('bom');
    } catch (err) {
      Alert.alert('Error', err?.message || 'Could not parse BOM.');
    }
  }

  async function joinPool(poolId) {
    try {
      await api.post(`/api/future/group-buys/${poolId}/join`, { quantity: 2 });
      Alert.alert('Joined Pool', 'Committed 2 units toward cluster tier price.');
      loadTab('groupBuy');
    } catch (err) {
      Alert.alert('Error', err?.message || 'Could not join pool.');
    }
  }

  async function scanPassport() {
    if (!dppCode.trim()) return;
    try {
      const res = await api.get(`/api/future/asset-passports/scan/${encodeURIComponent(dppCode.trim())}`);
      setDppData(res.data);
    } catch {
      Alert.alert('Not Found', 'Digital Asset Passport not found.');
    }
  }

  async function simulateWhatsapp() {
    try {
      const res = await api.post('/api/edge/whatsapp/simulate', { message: waMsg });
      setWaReply(res.data);
    } catch (err) {
      Alert.alert('Error', err?.message || 'Simulator unavailable.');
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 40 }}>
      <View style={styles.headerCard}>
        <Text style={styles.title}>BharathMart B2B Edge Hub</Text>
        <Text style={styles.subtitle}>Live Reverse Auctions, 1-Click BOM, Net-30 Credit & Vernacular WhatsApp Bot</Text>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabRow}>
        {TABS.map((t) => (
          <TouchableOpacity
            key={t.key}
            style={[styles.tabPill, tab === t.key && styles.tabPillActive]}
            onPress={() => setTab(t.key)}
          >
            <Text style={[styles.tabText, tab === t.key && styles.tabTextActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {loading && <ActivityIndicator size="small" color="#1A3FA0" style={{ marginVertical: 16 }} />}
      {!!loadError && (
        <View style={{ marginHorizontal: 14, marginBottom: 10, padding: 10, backgroundColor: '#FEF2F2', borderColor: '#FECACA', borderWidth: 1, borderRadius: 10 }}>
          <Text style={{ color: '#991B1B', fontSize: 12, fontWeight: '600' }}>{loadError}</Text>
        </View>
      )}

      {tab === 'auctions' && auctions.map((a) => (
        <View key={a.id} style={styles.card}>
          <Text style={styles.cardTitle}>{a.title}</Text>
          <Text style={styles.meta}>
            {a.status} • Qty {a.quantity} {a.unit} • L1 ₹{Number(a.currentLowestPrice ?? a.startingCeilingPrice).toLocaleString('en-IN')}
          </Text>
          {user?.role === 'SELLER' && ['LIVE', 'EXTENDED'].includes(a.status) && (
            <View style={styles.row}>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                placeholder="Lower bid total ₹"
                placeholderTextColor={theme.textMuted}
                value={bidMap[a.id] || ''}
                onChangeText={(txt) => setBidMap((p) => ({ ...p, [a.id]: txt }))}
              />
              <TouchableOpacity style={styles.primaryBtn} onPress={() => submitBid(a.id)}>
                <Text style={styles.btnText}>Bid L1</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      ))}

      {tab === 'bom' && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Paste CSV / Spec BOM</Text>
          <TextInput
            style={[styles.input, { minHeight: 88, textAlignVertical: 'top', width: '100%' }]}
            multiline
            value={bomText}
            onChangeText={setBomText}
          />
          <TouchableOpacity style={[styles.primaryBtn, { marginTop: 10, alignSelf: 'flex-start' }]} onPress={parseBom}>
            <Text style={styles.btnText}>Parse & Match Catalog</Text>
          </TouchableOpacity>
          {bomSessions.slice(0, 5).map((s) => (
            <Text key={s.id} style={styles.meta}>
              • {s.title}: {s.matchedCount} matched / {s.unmatchedCount} RFQ • ₹{Math.round(s.estimatedTotalInr || 0).toLocaleString('en-IN')}
            </Text>
          ))}
        </View>
      )}

      {tab === 'credit' && creditLines.map((c) => (
        <View key={c.id} style={styles.card}>
          <Text style={styles.cardTitle}>{c.buyerCompany} (Net-{c.netDays})</Text>
          <Text style={styles.meta}>
            Limit ₹{Number(c.approvedLimitInr).toLocaleString('en-IN')} • Available ₹{Number(c.availableLimitInr).toLocaleString('en-IN')} • {c.status}
          </Text>
        </View>
      ))}

      {tab === 'groupBuy' && pools.map((p) => (
        <View key={p.id} style={styles.card}>
          <Text style={styles.cardTitle}>{p.title} ({p.status})</Text>
          <Text style={styles.meta}>
            Pooled ₹{Number(p.pooledTierPriceInr).toLocaleString('en-IN')} ({p.savingsPercent}% Off) • {p.committedQuantity}/{p.targetQuantity} {p.unit}
          </Text>
          <TouchableOpacity style={[styles.primaryBtn, { marginTop: 8, alignSelf: 'flex-start' }]} onPress={() => joinPool(p.id)}>
            <Text style={styles.btnText}>Commit +2 {p.unit}</Text>
          </TouchableOpacity>
        </View>
      ))}

      {tab === 'passport' && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Scan Machinery QR Passport</Text>
          <View style={styles.row}>
            <TextInput
              style={styles.input}
              placeholder="BM-DPP-..."
              placeholderTextColor={theme.textMuted}
              value={dppCode}
              onChangeText={setDppCode}
            />
            <TouchableOpacity style={styles.primaryBtn} onPress={scanPassport}>
              <Text style={styles.btnText}>Lookup</Text>
            </TouchableOpacity>
          </View>
          {dppData?.passport && (
            <Text style={styles.meta}>
              {dppData.passport.productName} • Serial {dppData.passport.serialNumber || 'N/A'} • Spares: {(dppData.compatibleSpares || []).length}
            </Text>
          )}
        </View>
      )}

      {tab === 'whatsapp' && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>WhatsApp Vernacular Bot Simulator</Text>
          <TextInput
            style={[styles.input, { width: '100%', marginVertical: 8 }]}
            value={waMsg}
            onChangeText={setWaMsg}
            placeholder="Type Hindi/English RFQ, STATUS, or REORDER"
            placeholderTextColor={theme.textMuted}
          />
          <TouchableOpacity style={[styles.primaryBtn, { alignSelf: 'flex-start' }]} onPress={simulateWhatsapp}>
            <Text style={styles.btnText}>Send Test Message</Text>
          </TouchableOpacity>
          {waReply && (
            <View style={{ marginTop: 10, padding: 10, backgroundColor: theme.bg, borderRadius: 8 }}>
              <Text style={[styles.cardTitle, { fontSize: 12 }]}>Intent: {waReply.intent}</Text>
              <Text style={styles.meta}>{waReply.reply}</Text>
            </View>
          )}
        </View>
      )}
    </ScrollView>
  );
}

const getStyles = (theme) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg, padding: 14 },
    headerCard: { backgroundColor: '#0F172A', padding: 16, borderRadius: 14, marginBottom: 12 },
    title: { color: '#fff', fontSize: 18, fontWeight: '800' },
    subtitle: { color: '#CBD5E1', fontSize: 12, marginTop: 4 },
    tabRow: { marginBottom: 12 },
    tabPill: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: theme.surface, marginRight: 8, borderWidth: 1, borderColor: theme.border },
    tabPillActive: { backgroundColor: '#1A3FA0', borderColor: '#1A3FA0' },
    tabText: { color: theme.text, fontSize: 12, fontWeight: '700' },
    tabTextActive: { color: '#fff' },
    card: { backgroundColor: theme.surface, padding: 14, borderRadius: 12, marginBottom: 10, borderWidth: 1, borderColor: theme.border },
    cardTitle: { color: theme.text, fontSize: 14, fontWeight: '800' },
    meta: { color: theme.textMuted, fontSize: 12, marginTop: 4 },
    row: { flexDirection: 'row', gap: 8, marginTop: 10, alignItems: 'center' },
    input: { flex: 1, borderWidth: 1, borderColor: theme.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: theme.text, fontSize: 13 },
    primaryBtn: { backgroundColor: '#F97316', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 8 },
    btnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  });
