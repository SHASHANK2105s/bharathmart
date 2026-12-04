import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';

const TABS = [
  { id: 'CRM', label: 'Lead CRM' },
  { id: 'LISTING_IQ', label: 'Listing IQ' },
  { id: 'PRICING', label: 'Margin' },
  { id: 'INVENTORY', label: 'Inventory' },
  { id: 'ADS', label: 'Ads' },
  { id: 'FINANCE', label: 'Finance' },
];

export default function SellerOperationsScreen() {
  const { token } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [tab, setTab] = useState('CRM');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [crmLeads, setCrmLeads] = useState([]);
  const [listingIq, setListingIq] = useState([]);
  const [pricingItems, setPricingItems] = useState([]);
  const [inventoryData, setInventoryData] = useState({ warehouses: [], lowStockAlerts: [], balances: [] });
  const [campaigns, setCampaigns] = useState([]);
  const [financeSummary, setFinanceSummary] = useState(null);

  async function loadAll() {
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const [crm, iq, pr, inv, ads, fin] = await Promise.all([
        api.getSellerCrmLeads(token).catch(() => ({ leads: [] })),
        api.getSellerListingIq(token).catch(() => ({ items: [] })),
        api.getSellerPricing(token).catch(() => ({ items: [] })),
        api.getSellerInventory(token).catch(() => ({ warehouses: [], lowStockAlerts: [], balances: [] })),
        api.getSellerAdCampaigns(token).catch(() => ({ campaigns: [] })),
        api.getSellerFinancials(token).catch(() => null),
      ]);
      setCrmLeads(crm?.leads || (Array.isArray(crm) ? crm : []));
      setListingIq(iq?.items || (Array.isArray(iq) ? iq : []));
      setPricingItems(pr?.items || []);
      setInventoryData(inv || { warehouses: [], lowStockAlerts: [], balances: [] });
      setCampaigns(ads?.campaigns || (Array.isArray(ads) ? ads : []));
      setFinanceSummary(fin);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [token]);

  async function advanceLeadStage(lead, nextStage) {
    try {
      await api.updateSellerCrmLead(token, lead.leadType, lead.leadId, { crmStage: nextStage });
      Alert.alert('Updated', `Lead moved to ${nextStage}`);
      loadAll();
    } catch (err) {
      Alert.alert('CRM Error', err.message);
    }
  }

  return (
    <View style={styles.container}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabScroll}>
        {TABS.map((t) => (
          <TouchableOpacity
            key={t.id}
            style={[styles.tabPill, tab === t.id && styles.tabPillActive]}
            onPress={() => setTab(t.id)}
          >
            <Text style={[styles.tabText, tab === t.id && styles.tabTextActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.blue} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadAll(); }} />}
        >
          {tab === 'CRM' &&
            (crmLeads.length === 0 ? (
              <Text style={styles.empty}>No active buyer leads or RFQs yet.</Text>
            ) : (
              crmLeads.map((l) => (
                <View key={`${l.leadType}-${l.leadId}`} style={styles.card}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.cardTitle}>{l.buyerName || l.title || 'Buyer Lead'}</Text>
                    <View style={styles.scorePill}>
                      <Text style={styles.scoreText}>Score {l.leadScore ?? '-'}</Text>
                    </View>
                  </View>
                  <Text style={styles.sub}>Stage: {l.crmStage || l.status} · {l.leadType}</Text>
                  <Text style={styles.body}>{l.message || l.description || '-'}</Text>
                  {Array.isArray(l.scoreReasons) && l.scoreReasons.length > 0 && (
                    <Text style={styles.reason}>Signals: {l.scoreReasons.slice(0, 2).join('; ')}</Text>
                  )}
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                    {['CONTACTED', 'QUOTATION_SENT', 'WON'].map((st) => (
                      <TouchableOpacity key={st} style={styles.miniBtn} onPress={() => advanceLeadStage(l, st)}>
                        <Text style={styles.miniBtnText}>{st.replace('_', ' ')}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ))
            ))}

          {tab === 'LISTING_IQ' &&
            (listingIq.length === 0 ? (
              <Text style={styles.empty}>No listings evaluated yet.</Text>
            ) : (
              listingIq.map((item) => (
                <View key={item.productId} style={styles.card}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.cardTitle} numberOfLines={1}>{item.name}</Text>
                    <View style={styles.scorePill}>
                      <Text style={styles.scoreText}>{item.score}/100 ({item.grade})</Text>
                    </View>
                  </View>
                  {(item.recommendations || []).slice(0, 3).map((rec, i) => (
                    <Text key={i} style={styles.reason}>• {rec}</Text>
                  ))}
                </View>
              ))
            ))}

          {tab === 'PRICING' &&
            (pricingItems.length === 0 ? (
              <Text style={styles.empty}>No catalog items available for margin analysis.</Text>
            ) : (
              pricingItems.map((p) => (
                <View key={p.productId} style={styles.card}>
                  <Text style={styles.cardTitle} numberOfLines={1}>{p.name}</Text>
                  <Text style={styles.sub}>
                    Sell: ₹{Number(p.sellingPrice || 0).toLocaleString('en-IN')} · Net Margin:{' '}
                    {p.netMarginPercent != null ? `${p.netMarginPercent}%` : 'Add purchase cost'}
                  </Text>
                  {p.recommendedRange && (
                    <Text style={styles.reason}>
                      Recommended Range: ₹{p.recommendedRange.min} – ₹{p.recommendedRange.max}
                    </Text>
                  )}
                </View>
              ))
            ))}

          {tab === 'INVENTORY' && (
            <View>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Warehouses ({inventoryData.warehouses?.length || 0})</Text>
                {(inventoryData.warehouses || []).map((w) => (
                  <Text key={w.id} style={styles.sub}>• {w.name} ({w.code}) — {w.city}, {w.state}</Text>
                ))}
              </View>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Low-Stock Alerts ({inventoryData.lowStockAlerts?.length || 0})</Text>
                {(inventoryData.lowStockAlerts || []).length === 0 ? (
                  <Text style={styles.sub}>All warehouse balances above reorder thresholds.</Text>
                ) : (
                  inventoryData.lowStockAlerts.map((b) => (
                    <Text key={b.id} style={[styles.sub, { color: '#DC2626' }]}>
                      • {b.product?.name} @ {b.warehouse?.code}: {b.availableQty} left (threshold {b.reorderThreshold})
                    </Text>
                  ))
                )}
              </View>
            </View>
          )}

          {tab === 'ADS' &&
            (campaigns.length === 0 ? (
              <Text style={styles.empty}>No Sponsored Product campaigns created yet.</Text>
            ) : (
              campaigns.map((c) => (
                <View key={c.id} style={styles.card}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.cardTitle}>{c.name}</Text>
                    <Text style={styles.sub}>{c.status}</Text>
                  </View>
                  <Text style={styles.sub}>
                    CPC ₹{c.cpcBid} · Spent ₹{c.totalSpent} / ₹{c.totalBudget}
                  </Text>
                  {c.metrics && (
                    <Text style={styles.reason}>
                      Impressions: {c.metrics.impressions} · Clicks: {c.metrics.validClicks} (Blocked: {c.metrics.fraudBlockedClicks}) · ROI: {c.metrics.roiPercent}%
                    </Text>
                  )}
                </View>
              ))
            ))}

          {tab === 'FINANCE' &&
            (!financeSummary ? (
              <Text style={styles.empty}>No financial statement available.</Text>
            ) : (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Financial & Statutory Summary</Text>
                <Text style={styles.sub}>Gross GMV: ₹{Number(financeSummary.grossGmv || 0).toLocaleString('en-IN')}</Text>
                <Text style={styles.sub}>Net Settled Earnings: ₹{Number(financeSummary.netSettledEarnings || 0).toLocaleString('en-IN')}</Text>
                <Text style={styles.sub}>Escrow Locked: ₹{Number(financeSummary.escrowPendingRelease || 0).toLocaleString('en-IN')}</Text>
                <Text style={styles.sub}>Platform Commission ({financeSummary.commissionPercentApplied}%): ₹{Number(financeSummary.totalCommission || 0).toLocaleString('en-IN')}</Text>
                <Text style={styles.sub}>GST-TCS (1%): ₹{Number(financeSummary.totalTcsDeduction || 0).toLocaleString('en-IN')}</Text>
                <Text style={styles.sub}>Ad Spend: ₹{Number(financeSummary.totalAdSpend || 0).toLocaleString('en-IN')}</Text>
              </View>
            ))}
        </ScrollView>
      )}
    </View>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    tabScroll: {
      flexGrow: 0,
      backgroundColor: theme.surface,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      paddingHorizontal: 10,
      paddingVertical: 10,
    },
    tabPill: {
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 16,
      backgroundColor: theme.surface2,
      marginRight: 8,
    },
    tabPillActive: { backgroundColor: '#1A3FA0' },
    tabText: { fontSize: 12.5, fontWeight: '700', color: theme.textMuted },
    tabTextActive: { color: '#FFFFFF' },
    card: {
      backgroundColor: theme.surface,
      borderRadius: 12,
      padding: 14,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    cardTitle: { fontSize: 14.5, fontWeight: '800', color: theme.text, flex: 1 },
    scorePill: { backgroundColor: '#DBEAFE', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
    scoreText: { fontSize: 11, fontWeight: '800', color: '#1E3A8A' },
    sub: { fontSize: 12.5, color: theme.textMuted, marginTop: 4 },
    body: { fontSize: 12.5, color: theme.text, marginTop: 6 },
    reason: { fontSize: 11.5, color: '#059669', marginTop: 4 },
    miniBtn: {
      backgroundColor: theme.surface2,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 6,
    },
    miniBtnText: { fontSize: 11, fontWeight: '700', color: theme.text },
    empty: { textAlign: 'center', color: theme.textMuted, marginTop: 32, fontSize: 13.5 },
  });
}
