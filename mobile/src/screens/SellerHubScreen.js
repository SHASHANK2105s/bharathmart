import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  Modal,
  TextInput,
  Alert,
  ScrollView,
} from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import {
  BuildingIcon,
  RfqIcon,
  OrdersIcon,
  AwardIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  ShieldIcon,
  TruckIcon,
} from '../components/AppIcons';

export default function SellerHubScreen({ navigation }) {
  const { token, user } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [activeTab, setActiveTab] = useState('LEADS'); // LEADS | ORDERS | OFFERS
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Data states
  const [profile, setProfile] = useState(null);
  const [inquiries, setInquiries] = useState([]);
  const [orders, setOrders] = useState([]);
  const [offers, setOffers] = useState([]);

  // Quotation Modal state
  const [quoteModalVisible, setQuoteModalVisible] = useState(false);
  const [selectedInquiry, setSelectedInquiry] = useState(null);
  const [quotePrice, setQuotePrice] = useState('');
  const [quoteMoq, setQuoteMoq] = useState('1');
  const [quoteDeliveryDays, setQuoteDeliveryDays] = useState('3');
  const [quoteTerms, setQuoteTerms] = useState('Standard 100% payment before dispatch, 18% GST extra.');
  const [submittingQuote, setSubmittingQuote] = useState(false);

  // Dispatch Modal state
  const [dispatchModalVisible, setDispatchModalVisible] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [carrier, setCarrier] = useState('BlueDart Express');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [submittingDispatch, setSubmittingDispatch] = useState(false);

  // Quick Offer Edit Modal
  const [offerModalVisible, setOfferModalVisible] = useState(false);
  const [selectedOffer, setSelectedOffer] = useState(null);
  const [offerPrice, setOfferPrice] = useState('');
  const [offerStock, setOfferStock] = useState('');
  const [submittingOffer, setSubmittingOffer] = useState(false);

  // Single Product Creation Modal
  const [createProdModalVisible, setCreateProdModalVisible] = useState(false);
  const [newProdName, setNewProdName] = useState('');
  const [newProdCategory, setNewProdCategory] = useState('Machinery');
  const [newProdPrice, setNewProdPrice] = useState('');
  const [newProdStock, setNewProdStock] = useState('10');
  const [newProdSku, setNewProdSku] = useState('');
  const [submittingNewProd, setSubmittingNewProd] = useState(false);

  // Payout Bank Account Modal
  const [payoutModalVisible, setPayoutModalVisible] = useState(false);
  const [bankHolder, setBankHolder] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccNumber, setBankAccNumber] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [bankUpi, setBankUpi] = useState('');
  const [savingPayout, setSavingPayout] = useState(false);

  const loadData = useCallback(async () => {
    if (!token) return;
    try {
      const [profData, inqData, ordData, offData] = await Promise.all([
        api.getSellerProfile(token).catch(() => null),
        api.getSellerInquiries(token).catch(() => []),
        api.getSellerOrders(token).catch(() => []),
        api.getMyOffers(token).catch(() => []),
      ]);
      if (profData) setProfile(profData);
      setInquiries(Array.isArray(inqData) ? inqData : []);
      setOrders(Array.isArray(ordData) ? ordData : []);
      setOffers(Array.isArray(offData) ? offData : []);
    } catch (err) {
      console.warn('Failed to load seller hub data', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Handle Quotation Submission
  async function handleSendQuote() {
    if (!quotePrice || isNaN(Number(quotePrice)) || Number(quotePrice) <= 0) {
      Alert.alert('Invalid Price', 'Please enter a valid unit price.');
      return;
    }
    setSubmittingQuote(true);
    try {
      const validUntil = new Date();
      validUntil.setDate(validUntil.getDate() + 14); // 14 days validity

      await api.submitQuotationForInquiry(token, selectedInquiry.id, {
        unitPrice: Number(quotePrice),
        moq: Number(quoteMoq) || 1,
        deliveryTimeDays: Number(quoteDeliveryDays) || 3,
        validUntil,
        terms: quoteTerms,
      });
      Alert.alert('Success', 'Quotation submitted successfully to the buyer!');
      setQuoteModalVisible(false);
      loadData();
    } catch (err) {
      Alert.alert('Quotation Failed', err.message);
    } finally {
      setSubmittingQuote(false);
    }
  }

  // Handle Order Dispatch
  async function handleDispatchOrder() {
    if (!trackingNumber.trim()) {
      Alert.alert('Tracking Number Required', 'Please provide courier tracking / AWB number.');
      return;
    }
    setSubmittingDispatch(true);
    try {
      await api.updateOrderStatusDetailed(token, selectedOrder.id, {
        status: 'SHIPPED',
        carrier,
        trackingNumber: trackingNumber.trim(),
      });
      Alert.alert('Order Dispatched', `Order #${selectedOrder.id.slice(-8)} marked as Dispatched.`);
      setDispatchModalVisible(false);
      loadData();
    } catch (err) {
      Alert.alert('Dispatch Error', err.message);
    } finally {
      setSubmittingDispatch(false);
    }
  }

  // Handle Single Product Creation
  async function handleCreateProduct() {
    if (!newProdName.trim() || !newProdPrice || isNaN(Number(newProdPrice)) || Number(newProdPrice) <= 0) {
      Alert.alert('Validation Error', 'Enter a valid product name and positive price.');
      return;
    }
    setSubmittingNewProd(true);
    try {
      await api.createProduct(token, {
        name: newProdName.trim(),
        category: newProdCategory.trim() || 'Machinery',
        priceType: 'FIXED',
        priceFixed: Number(newProdPrice),
        stock: Number(newProdStock) || 0,
        sku: newProdSku.trim() || undefined,
      });
      Alert.alert('Product Created', 'Catalog product published and ready for orders.');
      setCreateProdModalVisible(false);
      setNewProdName('');
      setNewProdPrice('');
      setNewProdSku('');
      loadData();
    } catch (err) {
      Alert.alert('Creation Failed', err?.message || 'Could not create product.');
    } finally {
      setSubmittingNewProd(false);
    }
  }

  // Open & Save Payout Bank Account
  async function openPayoutSetup() {
    setPayoutModalVisible(true);
    try {
      const existing = await api.getSellerPayoutAccount(token);
      if (existing) {
        setBankHolder(existing.accountHolderName || '');
        setBankName(existing.bankName || '');
        setBankAccNumber(existing.accountNumber || '');
        setBankIfsc(existing.ifscCode || '');
        setBankUpi(existing.upiId || '');
      }
    } catch {
      // keep editable blank form
    }
  }

  async function handleSavePayoutAccount() {
    if (!bankHolder.trim() || !bankAccNumber.trim() || !bankIfsc.trim()) {
      Alert.alert('Required Fields', 'Account holder, account number, and IFSC code are required.');
      return;
    }
    setSavingPayout(true);
    try {
      await api.updateSellerPayoutAccount(token, {
        accountHolderName: bankHolder.trim(),
        bankName: bankName.trim() || 'Primary Bank',
        accountNumber: bankAccNumber.trim(),
        ifscCode: bankIfsc.trim().toUpperCase(),
        upiId: bankUpi.trim() || undefined,
      });
      Alert.alert('Bank Saved', 'Seller settlement bank account updated.');
      setPayoutModalVisible(false);
    } catch (err) {
      Alert.alert('Update Failed', err?.message || 'Could not save bank details.');
    } finally {
      setSavingPayout(false);
    }
  }

  // Handle Offer Quick Update
  async function handleUpdateOffer() {
    if (!offerPrice || isNaN(Number(offerPrice))) {
      Alert.alert('Invalid Price', 'Please provide a valid price.');
      return;
    }
    setSubmittingOffer(true);
    try {
      await api.updateOffer(token, selectedOffer.id, {
        price: Number(offerPrice),
        stock: Number(offerStock) || 0,
      });
      Alert.alert('Offer Updated', 'Price and stock updated in the Buy Box pool.');
      setOfferModalVisible(false);
      loadData();
    } catch (err) {
      Alert.alert('Update Failed', err.message);
    } finally {
      setSubmittingOffer(false);
    }
  }

  const renderHeader = () => (
    <View>
      {/* Seller Identity & Metrics Card */}
      <View style={styles.profileCard}>
        <View style={styles.profileHeader}>
          <View style={styles.avatarBox}>
            <BuildingIcon size={26} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={styles.companyName} numberOfLines={1}>
              {profile?.companyName || user?.name || 'Verified Merchant'}
            </Text>
            <View style={styles.badgeRow}>
              <View style={styles.tierPill}>
                <AwardIcon size={12} color="#FF9900" />
                <Text style={styles.tierPillText}>
                  {profile?.membershipTier || 'STAR'} SELLER
                </Text>
              </View>
              {profile?.trustBadgeTier === 'TRUSTSEAL' && (
                <View style={styles.verifiedPill}>
                  <CheckCircleIcon size={12} color="#F97316" />
                  <Text style={styles.verifiedPillText}>BharathAssure</Text>
                </View>
              )}
              {profile?.trustBadgeTier === 'VERIFIED_EXPORTER' && (
                <View style={styles.verifiedPill}>
                  <CheckCircleIcon size={12} color="#059669" />
                  <Text style={styles.verifiedPillText}>Global Exporter</Text>
                </View>
              )}
            </View>
          </View>
        </View>

        {/* 3 Metric Tiles */}
        <View style={styles.metricsRow}>
          <View style={styles.metricTile}>
            <Text style={styles.metricVal}>{profile?.leadCredits ?? 25}</Text>
            <Text style={styles.metricLbl}>Lead Credits</Text>
          </View>
          <View style={styles.metricTile}>
            <Text style={styles.metricVal}>{orders.length}</Text>
            <Text style={styles.metricLbl}>Orders</Text>
          </View>
          <View style={styles.metricTile}>
            <Text style={styles.metricVal}>{offers.length}</Text>
            <Text style={styles.metricLbl}>Live Offers</Text>
          </View>
        </View>
      </View>

      {/* V2 Operations & Quick Commerce Actions */}
      <TouchableOpacity
        style={{
          marginHorizontal: 14,
          marginTop: 10,
          backgroundColor: '#1E293B',
          borderRadius: 10,
          paddingVertical: 10,
          paddingHorizontal: 14,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
        onPress={() => navigation.navigate('SellerOperations')}
      >
        <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }}>
          🚀 CRM, Account Health, TradeKhata, Inventory & Ads
        </Text>
        <Text style={{ color: '#93C5FD', fontWeight: '800', fontSize: 13 }}>Open ➔</Text>
      </TouchableOpacity>

      <View style={{ flexDirection: 'row', gap: 8, marginHorizontal: 14, marginTop: 8 }}>
        <TouchableOpacity
          style={[styles.primaryBtn, { flex: 1, backgroundColor: '#059669' }]}
          onPress={() => setCreateProdModalVisible(true)}
        >
          <Text style={styles.primaryBtnText}>+ Add Product</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.secondaryBtn, { flex: 1 }]}
          onPress={openPayoutSetup}
        >
          <Text style={styles.secondaryBtnText}>🏦 Payout Bank</Text>
        </TouchableOpacity>
      </View>

      {/* Tabs Switcher */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabItem, activeTab === 'LEADS' && styles.tabItemActive]}
          onPress={() => setActiveTab('LEADS')}
        >
          <Text style={[styles.tabText, activeTab === 'LEADS' && styles.tabTextActive]}>
            Leads & RFQs ({inquiries.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabItem, activeTab === 'ORDERS' && styles.tabItemActive]}
          onPress={() => setActiveTab('ORDERS')}
        >
          <Text style={[styles.tabText, activeTab === 'ORDERS' && styles.tabTextActive]}>
            Orders ({orders.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabItem, activeTab === 'OFFERS' && styles.tabItemActive]}
          onPress={() => setActiveTab('OFFERS')}
        >
          <Text style={[styles.tabText, activeTab === 'OFFERS' && styles.tabTextActive]}>
            Buy Box ({offers.length})
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      {renderHeader()}

      {loading ? (
        <View style={styles.center}>
          <Text style={styles.emptyText}>Loading Seller Hub…</Text>
        </View>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadData();
              }}
            />
          }
        >
          {/* TAB 1: LEADS & RFQS */}
          {activeTab === 'LEADS' && (
            <View>
              {inquiries.length === 0 ? (
                <View style={styles.emptyState}>
                  <Text style={{ fontSize: 40, marginBottom: 8 }}>📋</Text>
                  <Text style={styles.emptyStateTitle}>No Buyer Leads Yet</Text>
                  <Text style={styles.emptyStateSub}>
                    When buyers post RFQs or request quotes matching your catalog, they will appear here.
                  </Text>
                </View>
              ) : (
                inquiries.map((inq) => (
                  <View key={inq.id} style={styles.card}>
                    <View style={styles.cardHeader}>
                      <Text style={styles.cardTitle}>
                        Requirement: {inq.product?.name || 'General Wholesale Sourcing'}
                      </Text>
                      <View style={styles.statusPill}>
                        <Text style={styles.statusPillText}>{inq.status}</Text>
                      </View>
                    </View>

                    <Text style={styles.inqMessage}>"{inq.message}"</Text>

                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>Buyer: </Text>
                      <Text style={styles.infoVal}>{inq.buyer?.name || inq.name || 'Verified Buyer'}</Text>
                    </View>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>Contact: </Text>
                      <Text style={styles.infoVal}>{inq.buyer?.phone || inq.phone || 'Available with Quote'}</Text>
                    </View>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>Received: </Text>
                      <Text style={styles.infoVal}>
                        {new Date(inq.createdAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Text>
                    </View>

                    <View style={styles.actionRow}>
                      <TouchableOpacity
                        style={styles.primaryBtn}
                        onPress={() => {
                          setSelectedInquiry(inq);
                          setQuotePrice(inq.product?.priceFixed ? String(inq.product.priceFixed) : '');
                          setQuoteModalVisible(true);
                        }}
                      >
                        <Text style={styles.primaryBtnText}>⚡ Send Quotation</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </View>
          )}

          {/* TAB 2: ORDERS & FULFILLMENT */}
          {activeTab === 'ORDERS' && (
            <View>
              {orders.length === 0 ? (
                <View style={styles.emptyState}>
                  <Text style={{ fontSize: 40, marginBottom: 8 }}>📦</Text>
                  <Text style={styles.emptyStateTitle}>No Orders Yet</Text>
                  <Text style={styles.emptyStateSub}>
                    Buyer orders from your listings and Buy Box wins will appear here for one-click fulfillment.
                  </Text>
                </View>
              ) : (
                orders.map((ord) => (
                  <View key={ord.id} style={styles.card}>
                    <View style={styles.cardHeader}>
                      <Text style={styles.cardTitle}>Order #{ord.id.slice(-8)}</Text>
                      <Text
                        style={[
                          styles.statusPillText,
                          {
                            color:
                              ord.status === 'DELIVERED'
                                ? '#10B981'
                                : ord.status === 'SHIPPED' || ord.status === 'OUT_FOR_DELIVERY'
                                ? '#3B82F6'
                                : '#F59E0B',
                          },
                        ]}
                      >
                        {ord.status}
                      </Text>
                    </View>

                    <Text style={styles.orderAmount}>
                      ₹{Number(ord.totalAmount).toLocaleString('en-IN')}
                    </Text>

                    {ord.items?.map((it) => (
                      <Text key={it.id} style={styles.itemLine}>
                        • {it.product?.name} × {it.quantity}
                      </Text>
                    ))}

                    {ord.address && (
                      <View style={{ marginTop: 8 }}>
                        <Text style={styles.infoLabel}>Delivery Destination:</Text>
                        <Text style={styles.addressLine}>
                          {ord.address.line1 || ord.address.street}, {ord.address.city}, {ord.address.state} - {ord.address.pincode}
                        </Text>
                      </View>
                    )}

                    {ord.trackingNumber && (
                      <View style={styles.trackingBox}>
                        <TruckIcon size={14} color="#3B82F6" />
                        <Text style={styles.trackingText}>
                          {ord.carrier || 'Courier'}: {ord.trackingNumber}
                        </Text>
                      </View>
                    )}

                    <View style={styles.actionRow}>
                      {ord.status === 'PLACED' ? (
                        <TouchableOpacity
                          style={[styles.primaryBtn, { backgroundColor: '#1A3FA0' }]}
                          onPress={async () => {
                            try {
                              await api.updateOrderStatus(token, ord.id, 'CONFIRMED');
                              Alert.alert('Confirmed', 'Order confirmed! You can now pack and mark shipped.');
                              loadData();
                            } catch (e) {
                              Alert.alert('Error', e.message);
                            }
                          }}
                        >
                          <Text style={styles.primaryBtnText}>✓ Confirm Order</Text>
                        </TouchableOpacity>
                      ) : ord.status === 'CONFIRMED' || ord.status === 'PROCESSING' ? (
                        <TouchableOpacity
                          style={styles.primaryBtn}
                          onPress={() => {
                            setSelectedOrder(ord);
                            setDispatchModalVisible(true);
                          }}
                        >
                          <Text style={styles.primaryBtnText}>🚚 Fulfill / Mark Shipped</Text>
                        </TouchableOpacity>
                      ) : ord.status === 'SHIPPED' || ord.status === 'OUT_FOR_DELIVERY' ? (
                        <TouchableOpacity
                          style={[styles.primaryBtn, { backgroundColor: '#10B981' }]}
                          onPress={async () => {
                            try {
                              await api.updateOrderStatus(token, ord.id, 'DELIVERED');
                              Alert.alert('Delivered', 'Order marked as Delivered!');
                              loadData();
                            } catch (e) {
                              Alert.alert('Error', e.message);
                            }
                          }}
                        >
                          <Text style={styles.primaryBtnText}>✓ Mark as Delivered</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                ))
              )}
            </View>
          )}

          {/* TAB 3: BUY BOX OFFERS */}
          {activeTab === 'OFFERS' && (
            <View>
              {offers.length === 0 ? (
                <View style={styles.emptyState}>
                  <Text style={{ fontSize: 40, marginBottom: 8 }}>🏷️</Text>
                  <Text style={styles.emptyStateTitle}>No Active Buy Box Offers</Text>
                  <Text style={styles.emptyStateSub}>
                    List competing offers on catalog products to win the Buy Box with best pricing and delivery speed.
                  </Text>
                </View>
              ) : (
                offers.map((off) => (
                  <View key={off.id} style={styles.card}>
                    <View style={styles.cardHeader}>
                      <Text style={styles.cardTitle}>{off.product?.name || 'Catalog Listing'}</Text>
                      <View style={styles.tierPill}>
                        <Text style={styles.tierPillText}>{off.condition || 'NEW'}</Text>
                      </View>
                    </View>

                    <View style={styles.offerStatsRow}>
                      <View>
                        <Text style={styles.infoLabel}>Offer Price</Text>
                        <Text style={styles.offerPriceVal}>₹{Number(off.price).toLocaleString('en-IN')}</Text>
                      </View>
                      <View>
                        <Text style={styles.infoLabel}>Stock</Text>
                        <Text style={styles.offerPriceVal}>{off.stock} units</Text>
                      </View>
                      <View>
                        <Text style={styles.infoLabel}>Dispatch</Text>
                        <Text style={styles.infoVal}>{off.deliveryDays ?? 2} Days</Text>
                      </View>
                    </View>

                    <View style={styles.actionRow}>
                      <TouchableOpacity
                        style={styles.secondaryBtn}
                        onPress={() => {
                          setSelectedOffer(off);
                          setOfferPrice(String(off.price));
                          setOfferStock(String(off.stock));
                          setOfferModalVisible(true);
                        }}
                      >
                        <Text style={styles.secondaryBtnText}>✏️ Quick Adjust Price / Stock</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </View>
          )}
        </ScrollView>
      )}

      {/* QUOTATION MODAL */}
      <Modal visible={quoteModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Send B2B Quotation</Text>
            <Text style={styles.modalSub}>
              For inquiry on: {selectedInquiry?.product?.name || 'Wholesale Sourcing'}
            </Text>

            <Text style={styles.inputLabel}>Unit Price (₹)</Text>
            <TextInput
              style={styles.input}
              value={quotePrice}
              onChangeText={setQuotePrice}
              placeholder="e.g. 450"
              placeholderTextColor={theme.textMuted}
              keyboardType="numeric"
            />

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Min Order (MOQ)</Text>
                <TextInput
                  style={styles.input}
                  value={quoteMoq}
                  onChangeText={setQuoteMoq}
                  keyboardType="numeric"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Dispatch (Days)</Text>
                <TextInput
                  style={styles.input}
                  value={quoteDeliveryDays}
                  onChangeText={setQuoteDeliveryDays}
                  keyboardType="numeric"
                />
              </View>
            </View>

            <Text style={styles.inputLabel}>Payment & Delivery Terms</Text>
            <TextInput
              style={[styles.input, { height: 60, textAlignVertical: 'top' }]}
              value={quoteTerms}
              onChangeText={setQuoteTerms}
              multiline
            />

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setQuoteModalVisible(false)}
                disabled={submittingQuote}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSubmitBtn}
                onPress={handleSendQuote}
                disabled={submittingQuote}
              >
                <Text style={styles.modalSubmitText}>
                  {submittingQuote ? 'Sending…' : 'Submit Quotation ➔'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* DISPATCH FULFILLMENT MODAL */}
      <Modal visible={dispatchModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Dispatch Order #{selectedOrder?.id.slice(-8)}</Text>
            <Text style={styles.modalSub}>
              Enter carrier shipment details to generate live tracking for the buyer.
            </Text>

            <Text style={styles.inputLabel}>Courier / Carrier Name</Text>
            <TextInput
              style={styles.input}
              value={carrier}
              onChangeText={setCarrier}
              placeholder="e.g. BlueDart Express, Delhivery, DTDC"
              placeholderTextColor={theme.textMuted}
            />

            <Text style={styles.inputLabel}>AWB / Tracking Number</Text>
            <TextInput
              style={styles.input}
              value={trackingNumber}
              onChangeText={setTrackingNumber}
              placeholder="e.g. BLU-98472918"
              placeholderTextColor={theme.textMuted}
            />

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setDispatchModalVisible(false)}
                disabled={submittingDispatch}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, { backgroundColor: '#3B82F6' }]}
                onPress={handleDispatchOrder}
                disabled={submittingDispatch}
              >
                <Text style={styles.modalSubmitText}>
                  {submittingDispatch ? 'Saving…' : 'Confirm Dispatch ➔'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* QUICK OFFER MODAL */}
      <Modal visible={offerModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Adjust Buy Box Offer</Text>
            <Text style={styles.modalSub}>{selectedOffer?.product?.name}</Text>

            <Text style={styles.inputLabel}>Landed Price (₹)</Text>
            <TextInput
              style={styles.input}
              value={offerPrice}
              onChangeText={setOfferPrice}
              keyboardType="numeric"
            />

            <Text style={styles.inputLabel}>Units in Stock</Text>
            <TextInput
              style={styles.input}
              value={offerStock}
              onChangeText={setOfferStock}
              keyboardType="numeric"
            />

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setOfferModalVisible(false)}
                disabled={submittingOffer}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSubmitBtn}
                onPress={handleUpdateOffer}
                disabled={submittingOffer}
              >
                <Text style={styles.modalSubmitText}>
                  {submittingOffer ? 'Saving…' : 'Save Changes'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* CREATE SINGLE PRODUCT MODAL */}
      <Modal visible={createProdModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Create Catalog Product</Text>
            <Text style={styles.modalSub}>Publish a product directly to your BharathMart storefront.</Text>

            <Text style={styles.inputLabel}>Product Title *</Text>
            <TextInput
              style={styles.input}
              value={newProdName}
              onChangeText={setNewProdName}
              placeholder="e.g. Heavy Duty Vacuum Sealer"
              placeholderTextColor={theme.textMuted}
            />
            <Text style={styles.inputLabel}>Category</Text>
            <TextInput
              style={styles.input}
              value={newProdCategory}
              onChangeText={setNewProdCategory}
              placeholder="Machinery / Packaging"
              placeholderTextColor={theme.textMuted}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Price (₹) *</Text>
                <TextInput style={styles.input} value={newProdPrice} onChangeText={setNewProdPrice} keyboardType="numeric" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Stock Qty</Text>
                <TextInput style={styles.input} value={newProdStock} onChangeText={setNewProdStock} keyboardType="numeric" />
              </View>
            </View>
            <Text style={styles.inputLabel}>SKU (Optional)</Text>
            <TextInput style={styles.input} value={newProdSku} onChangeText={setNewProdSku} placeholder="BM-SKU-001" placeholderTextColor={theme.textMuted} />

            <View style={styles.modalBtnRow}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setCreateProdModalVisible(false)} disabled={submittingNewProd}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSubmitBtn} onPress={handleCreateProduct} disabled={submittingNewProd}>
                <Text style={styles.modalSubmitText}>{submittingNewProd ? 'Publishing…' : 'Publish Product'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* PAYOUT BANK ACCOUNT MODAL */}
      <Modal visible={payoutModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Settlement Bank Account</Text>
            <Text style={styles.modalSub}>Configure beneficiary bank and IFSC for automated seller payouts.</Text>

            <Text style={styles.inputLabel}>Account Holder Name *</Text>
            <TextInput style={styles.input} value={bankHolder} onChangeText={setBankHolder} />
            <Text style={styles.inputLabel}>Bank Name</Text>
            <TextInput style={styles.input} value={bankName} onChangeText={setBankName} />
            <Text style={styles.inputLabel}>Account Number *</Text>
            <TextInput style={styles.input} value={bankAccNumber} onChangeText={setBankAccNumber} keyboardType="numeric" />
            <Text style={styles.inputLabel}>IFSC Code *</Text>
            <TextInput style={styles.input} value={bankIfsc} onChangeText={setBankIfsc} autoCapitalize="characters" />
            <Text style={styles.inputLabel}>UPI ID (Optional)</Text>
            <TextInput style={styles.input} value={bankUpi} onChangeText={setBankUpi} />

            <View style={styles.modalBtnRow}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setPayoutModalVisible(false)} disabled={savingPayout}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSubmitBtn} onPress={handleSavePayoutAccount} disabled={savingPayout}>
                <Text style={styles.modalSubmitText}>{savingPayout ? 'Saving…' : 'Save Bank Account'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    emptyText: { color: theme.textMuted, fontSize: 14 },
    profileCard: {
      backgroundColor: theme.card,
      padding: 16,
      borderBottomWidth: 1,
      borderColor: theme.border,
    },
    profileHeader: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    avatarBox: {
      width: 48,
      height: 48,
      borderRadius: 12,
      backgroundColor: '#1A3FA0',
      alignItems: 'center',
      justifyContent: 'center',
    },
    companyName: {
      fontSize: 16,
      fontWeight: '800',
      color: theme.text,
    },
    badgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 4,
    },
    tierPill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: '#FFFBEB',
      borderWidth: 1,
      borderColor: '#FDE68A',
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
      gap: 4,
    },
    tierPillText: {
      fontSize: 10,
      fontWeight: '800',
      color: '#B45309',
    },
    verifiedPill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: '#ECFDF5',
      borderWidth: 1,
      borderColor: '#A7F3D0',
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
      gap: 4,
    },
    verifiedPillText: {
      fontSize: 10,
      fontWeight: '800',
      color: '#065F46',
    },
    metricsRow: {
      flexDirection: 'row',
      marginTop: 14,
      backgroundColor: theme.surface2 || '#F8FAFC',
      borderRadius: 10,
      padding: 10,
    },
    metricTile: {
      flex: 1,
      alignItems: 'center',
    },
    metricVal: {
      fontSize: 17,
      fontWeight: '900',
      color: theme.text,
    },
    metricLbl: {
      fontSize: 11,
      fontWeight: '600',
      color: theme.textMuted,
      marginTop: 2,
    },
    tabBar: {
      flexDirection: 'row',
      backgroundColor: theme.surface,
      borderBottomWidth: 1,
      borderColor: theme.border,
    },
    tabItem: {
      flex: 1,
      paddingVertical: 12,
      alignItems: 'center',
      borderBottomWidth: 2,
      borderBottomColor: 'transparent',
    },
    tabItemActive: {
      borderBottomColor: '#1A3FA0',
    },
    tabText: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textMuted,
    },
    tabTextActive: {
      color: '#1A3FA0',
      fontWeight: '800',
    },
    card: {
      backgroundColor: theme.card,
      borderRadius: 12,
      padding: 14,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 6,
    },
    cardTitle: {
      fontSize: 14,
      fontWeight: '800',
      color: theme.text,
      flex: 1,
      marginRight: 8,
    },
    statusPill: {
      backgroundColor: '#EFF6FF',
      borderRadius: 6,
      paddingHorizontal: 6,
      paddingVertical: 2,
    },
    statusPillText: {
      fontSize: 11,
      fontWeight: '800',
      color: '#2563EB',
    },
    inqMessage: {
      fontSize: 13,
      fontStyle: 'italic',
      color: theme.textMuted,
      marginVertical: 6,
      lineHeight: 18,
    },
    infoRow: {
      flexDirection: 'row',
      marginVertical: 2,
    },
    infoLabel: {
      fontSize: 11.5,
      fontWeight: '600',
      color: theme.textMuted,
    },
    infoVal: {
      fontSize: 11.5,
      fontWeight: '700',
      color: theme.text,
    },
    orderAmount: {
      fontSize: 16,
      fontWeight: '900',
      color: '#1A3FA0',
      marginVertical: 4,
    },
    itemLine: {
      fontSize: 12,
      color: theme.textMuted,
      marginVertical: 1,
    },
    addressLine: {
      fontSize: 11.5,
      color: theme.text,
      fontWeight: '600',
      marginTop: 2,
    },
    trackingBox: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: '#EFF6FF',
      padding: 8,
      borderRadius: 8,
      marginTop: 8,
      gap: 6,
    },
    trackingText: {
      fontSize: 12,
      fontWeight: '700',
      color: '#1D4ED8',
    },
    offerStatsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginVertical: 8,
      backgroundColor: theme.surface2 || '#F8FAFC',
      padding: 8,
      borderRadius: 8,
    },
    offerPriceVal: {
      fontSize: 14,
      fontWeight: '800',
      color: theme.text,
      marginTop: 2,
    },
    actionRow: {
      marginTop: 12,
      borderTopWidth: 1,
      borderColor: theme.border,
      paddingTop: 10,
    },
    primaryBtn: {
      backgroundColor: '#1A3FA0',
      borderRadius: 8,
      paddingVertical: 10,
      alignItems: 'center',
    },
    primaryBtnText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '800',
    },
    secondaryBtn: {
      backgroundColor: theme.surface2 || '#F1F5F9',
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 8,
      paddingVertical: 9,
      alignItems: 'center',
    },
    secondaryBtnText: {
      color: theme.text,
      fontSize: 12.5,
      fontWeight: '700',
    },
    emptyState: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 50,
      paddingHorizontal: 20,
    },
    emptyStateTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 6,
    },
    emptyStateSub: {
      fontSize: 12.5,
      color: theme.textMuted,
      textAlign: 'center',
      lineHeight: 18,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.5)',
      justifyContent: 'flex-end',
    },
    modalContent: {
      backgroundColor: theme.card,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      padding: 20,
      paddingBottom: 36,
    },
    modalTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 4,
    },
    modalSub: {
      fontSize: 12.5,
      color: theme.textMuted,
      marginBottom: 16,
    },
    inputLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textMuted,
      marginBottom: 4,
    },
    input: {
      backgroundColor: theme.surface2 || '#F8FAFC',
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14,
      color: theme.text,
      marginBottom: 12,
    },
    modalBtnRow: {
      flexDirection: 'row',
      gap: 12,
      marginTop: 8,
    },
    modalCancelBtn: {
      flex: 1,
      backgroundColor: theme.surface2 || '#E2E8F0',
      paddingVertical: 12,
      borderRadius: 10,
      alignItems: 'center',
    },
    modalCancelText: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.text,
    },
    modalSubmitBtn: {
      flex: 2,
      backgroundColor: '#1A3FA0',
      paddingVertical: 12,
      borderRadius: 10,
      alignItems: 'center',
    },
    modalSubmitText: {
      fontSize: 13,
      fontWeight: '800',
      color: '#FFFFFF',
    },
  });
}

