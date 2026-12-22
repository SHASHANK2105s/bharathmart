import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import * as Sharing from 'expo-sharing';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useCart } from '../context/CartContext';
import {
  TruckIcon,
  CheckCircleIcon,
  ShieldIcon,
  PrimeCrownIcon,
} from '../components/AppIcons';

const STEPS = [
  { key: 'PLACED', label: 'Placed', icon: '📝' },
  { key: 'CONFIRMED', label: 'Confirmed', icon: '⚙️' },
  { key: 'SHIPPED', label: 'Dispatched', icon: '🚚' },
  { key: 'OUT_FOR_DELIVERY', label: 'Out for Delivery', icon: '🛵' },
  { key: 'DELIVERED', label: 'Delivered', icon: '📦' },
];

export default function OrderDetailScreen({ route, navigation }) {
  const order = route?.params?.order;
  const { token } = useAuth();
  const { theme } = useTheme();
  const { addToCart } = useCart();
  const styles = getStyles(theme);

  const [currentOrder, setCurrentOrder] = useState(order || null);
  const [tracking, setTracking] = useState(null);
  const [trackingUnavailable, setTrackingUnavailable] = useState(false);
  const [loadingTracking, setLoadingTracking] = useState(Boolean(order?.id));
  const [invoiceBusy, setInvoiceBusy] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!currentOrder?.id || !token) {
      setLoadingTracking(false);
      return;
    }
    (async () => {
      try {
        const tr = await api.getOrderTracking(token, currentOrder.id);
        setTracking(tr);
        setTrackingUnavailable(false);
      } catch {
        setTrackingUnavailable(true);
      } finally {
        setLoadingTracking(false);
      }
    })();
  }, [currentOrder?.id, token]);

  if (!currentOrder) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center', padding: 24 }]}>
        <Text style={[styles.cardHeading, { textAlign: 'center', marginBottom: 8 }]}>Order details unavailable</Text>
        <TouchableOpacity style={styles.invoiceBtn} onPress={() => navigation.goBack()}>
          <Text style={styles.invoiceBtnText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const currentStepIdx = Math.max(
    0,
    STEPS.findIndex((s) => s.key === currentOrder.status)
  );

  async function handleCancelOrder() {
    Alert.alert(
      'Cancel Order',
      'Are you sure you want to cancel this order? This will restore product inventory and cancel delivery.',
      [
        { text: 'Keep Order', style: 'cancel' },
        {
          text: 'Yes, Cancel Order',
          style: 'destructive',
          onPress: async () => {
            setCancelling(true);
            try {
              await api.cancelOrder(token, currentOrder.id, 'Buyer requested cancellation from mobile app');
              setCurrentOrder((prev) => ({ ...prev, status: 'CANCELLED' }));
              Alert.alert('Order Cancelled', 'Your order was successfully cancelled.');
            } catch (err) {
              Alert.alert('Cancellation Error', err.message || 'Could not cancel order');
            } finally {
              setCancelling(false);
            }
          },
        },
      ]
    );
  }

  async function handleDownloadInvoice() {
    setInvoiceBusy(true);
    try {
      const fileUri = await api.downloadInvoice(token, order.id);
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'application/pdf',
          dialogTitle: 'GST Invoice',
        });
      } else {
        Alert.alert('Invoice saved', `Saved to: ${fileUri}`);
      }
    } catch (err) {
      Alert.alert('Download Error', err.message);
    } finally {
      setInvoiceBusy(false);
    }
  }

  async function handleReorder() {
    setReordering(true);
    try {
      for (const item of order.items || []) {
        if (item.product) {
          await addToCart(item.product, item.quantity, item.variantId, item.offerId);
        }
      }
      Alert.alert('Items Added to Cart', 'All items from this order have been placed back into your cart.', [
        { text: 'Go to Cart', onPress: () => navigation.navigate('Cart') },
        { text: 'OK' },
      ]);
    } catch (err) {
      Alert.alert('Reorder Error', err.message);
    } finally {
      setReordering(false);
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
      {/* Top Order Status Card */}
      <View style={styles.card}>
        <View style={styles.statusHeaderRow}>
          <View>
            <Text style={styles.orderNumber}>Order #{currentOrder.id.slice(-8)}</Text>
            <Text style={styles.orderDate}>
              Placed on {new Date(currentOrder.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
            </Text>
          </View>
          <View
            style={[
              styles.statusPill,
              {
                backgroundColor:
                  currentOrder.status === 'DELIVERED'
                    ? '#059669'
                    : currentOrder.status === 'CANCELLED'
                    ? '#DC2626'
                    : '#1A3FA0',
              },
            ]}
          >
            <Text style={styles.statusPillText}>{currentOrder.status}</Text>
          </View>
        </View>

        {currentOrder.status === 'CANCELLED' ? (
          <View style={styles.cancelledBanner}>
            <Text style={styles.cancelledTitle}>🚫 This order has been cancelled</Text>
            <Text style={styles.cancelledSub}>
              {currentOrder.returnReason || 'Cancellation requested before dispatch. Reserved inventory was restored.'}
            </Text>
          </View>
        ) : (
          <>
            {/* Amazon-Style Visual Delivery Progress Stepper */}
            <View style={styles.stepperContainer}>
              <View style={styles.stepperLineBg}>
                <View
                  style={[
                    styles.stepperLineActive,
                    { width: `${(currentStepIdx / (STEPS.length - 1)) * 100}%` },
                  ]}
                />
              </View>

              <View style={styles.stepNodesRow}>
                {STEPS.map((s, idx) => {
                  const isPastOrCurrent = idx <= currentStepIdx;
                  return (
                    <View key={s.key} style={styles.stepNode}>
                      <View
                        style={[
                          styles.stepCircle,
                          isPastOrCurrent ? styles.stepCircleActive : styles.stepCircleInactive,
                        ]}
                      >
                        <Text style={{ fontSize: 10 }}>{s.icon}</Text>
                      </View>
                      <Text
                        style={[
                          styles.stepLabel,
                          isPastOrCurrent ? styles.stepLabelActive : styles.stepLabelInactive,
                        ]}
                      >
                        {s.label}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>

            {/* Live Courier Tracking info */}
            <View style={styles.trackingBox}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                <TruckIcon size={14} color="#1A3FA0" />
                <Text style={styles.trackingProvider}>
                  Carrier: {currentOrder.carrier || 'Pending Carrier'}
                  {currentOrder.trackingNumber ? ` · AWB #${currentOrder.trackingNumber}` : ''}
                </Text>
              </View>
              <Text style={styles.trackingStatusText}>
                Status: {tracking?.currentStatus || currentOrder.status}
                {trackingUnavailable ? ' (Live carrier feed pending)' : ''}
              </Text>
              <Text style={styles.estimatedDelivery}>
                Estimated Delivery:{' '}
                {currentOrder.estimatedDeliveryAt
                  ? new Date(currentOrder.estimatedDeliveryAt).toLocaleDateString('en-IN')
                  : currentOrder.deliverySpeed === 'SAME_DAY'
                  ? 'Same-day dispatch window'
                  : 'Confirmed on dispatch'}
              </Text>
              {Array.isArray(tracking?.trackingTimeline) && tracking.trackingTimeline.length > 0 && (
                <View style={{ marginTop: 8, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 6 }}>
                  {tracking.trackingTimeline.slice(0, 4).map((ev, idx) => (
                    <Text key={idx} style={{ fontSize: 11, color: theme.textMuted, marginTop: 2 }}>
                      • {ev.status}: {ev.description || ev.note || ''}
                    </Text>
                  ))}
                </View>
              )}
            </View>
          </>
        )}
      </View>

      {/* Itemized Products Card */}
      <View style={styles.card}>
        <Text style={styles.cardHeading}>Purchased Items ({order.items?.length || 0})</Text>
        <Text style={styles.sellerName}>Sold by: {order.seller?.companyName || 'Verified Supplier'}</Text>

        {(order.items || []).map((it) => (
          <View key={it.id} style={styles.itemRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemName}>{it.product?.name || 'Catalog Product'}</Text>
              <Text style={styles.itemSub}>
                Qty: {it.quantity}{' '}
                {it.variantLabel
                  ? `· Variant: ${it.variantLabel}`
                  : it.variant
                  ? `· Variant: ${it.variant.name || 'Default'}`
                  : ''}
              </Text>
              {it.offerId && (
                <Text style={styles.buyBoxOfferTag}>Buy Box Winner Offer</Text>
              )}
            </View>
            <Text style={styles.itemPrice}>
              ₹{(Number(it.price) * it.quantity).toLocaleString('en-IN')}
            </Text>
          </View>
        ))}

        {/* Price Breakdown */}
        <View style={styles.priceDivider} />
        <View style={styles.priceBreakdownRow}>
          <Text style={styles.priceLabel}>Items Subtotal</Text>
          <Text style={styles.priceVal}>₹{Number(order.totalAmount).toLocaleString('en-IN')}</Text>
        </View>
        <View style={styles.priceBreakdownRow}>
          <Text style={styles.priceLabel}>Delivery Speed ({order.deliverySpeed || 'STANDARD'})</Text>
          <Text style={[styles.priceVal, { color: '#059669' }]}>
            {order.shippingCharge ? `₹${Number(order.shippingCharge).toLocaleString('en-IN')}` : '₹0'}
          </Text>
        </View>
        <View style={styles.priceBreakdownRow}>
          <Text style={styles.priceLabel}>GST (18% Included)</Text>
          <Text style={styles.priceVal}>Included</Text>
        </View>
        <View style={styles.priceBreakdownRow}>
          <Text style={styles.totalLabel}>Total Paid</Text>
          <Text style={styles.totalVal}>₹{Number(order.totalAmount).toLocaleString('en-IN')}</Text>
        </View>
      </View>

      {/* Shipping Address */}
      <View style={styles.card}>
        <Text style={styles.cardHeading}>Shipping Address</Text>
        {order.address ? (
          <>
            <Text style={styles.addressLine}>
              {order.address.line1}{order.address.line2 ? `, ${order.address.line2}` : ''}, {order.address.city}
            </Text>
            <Text style={styles.addressLine}>
              {order.address.state} - {order.address.pincode}
            </Text>
            {order.address.phone && <Text style={styles.addressPhone}>Phone: {order.address.phone}</Text>}
          </>
        ) : (
          <Text style={styles.addressLine}>Delivery address not attached to this order.</Text>
        )}
      </View>

      {/* Action Buttons */}
      <View style={styles.actionBlock}>
        {(currentOrder.status === 'PLACED' || currentOrder.status === 'CONFIRMED') && (
          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={handleCancelOrder}
            disabled={cancelling}
          >
            {cancelling ? (
              <ActivityIndicator color="#DC2626" />
            ) : (
              <Text style={styles.cancelBtnText}>✕ Cancel Order (Before Dispatch)</Text>
            )}
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={styles.reorderBtn}
          onPress={handleReorder}
          disabled={reordering}
        >
          {reordering ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.reorderBtnText}>🔁 Buy It Again (1-Click Reorder)</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.invoiceBtn}
          onPress={handleDownloadInvoice}
          disabled={invoiceBusy}
        >
          <Text style={styles.invoiceBtnText}>
            {invoiceBusy ? 'Generating PDF…' : '📄 Download Official GST Tax Invoice'}
          </Text>
        </TouchableOpacity>

        {currentOrder.status === 'DELIVERED' && (currentOrder.items || []).length > 0 && (
          <TouchableOpacity
            style={styles.disputeLinkBtn}
            onPress={() => {
              const itemsList = currentOrder.items || [];
              const submitRma = async (item) => {
                try {
                  const rma = await api.requestReturn(
                    token,
                    item.id,
                    1,
                    'Return or defect claim requested via mobile app',
                  );
                  Alert.alert('RMA Created', `RMA ${rma?.rmaNumber || rma?.id || 'submitted'} recorded.`);
                } catch (err) {
                  Alert.alert('Return Unavailable', err?.message || 'Could not submit return.');
                }
              };
              const buttons = itemsList.slice(0, 3).map((it) => ({
                text: `Return: ${it.product?.name || 'Item'}`,
                onPress: () => submitRma(it),
              }));
              Alert.alert(
                'Request RMA Return',
                itemsList.length > 1
                  ? 'Select the order item to submit a return or defect claim:'
                  : `Submit return/claim for ${itemsList[0].product?.name || 'Order item'}?`,
                [{ text: 'Cancel', style: 'cancel' }, ...buttons]
              );
            }}
          >
            <Text style={styles.disputeLinkText}>↩️ Request RMA Return / Replacement</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={styles.disputeLinkBtn}
          onPress={() => navigation.navigate('DisputeDetail', { orderId: order.id })}
        >
          <Text style={styles.disputeLinkText}>⚠️ Need Help or Dispute? Open Case</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    card: {
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 16,
      marginBottom: 14,
      borderWidth: 1,
      borderColor: theme.border,
    },
    statusHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 16,
    },
    orderNumber: {
      fontSize: 16,
      fontWeight: '900',
      color: theme.text,
    },
    orderDate: {
      fontSize: 11.5,
      color: theme.textMuted,
      marginTop: 2,
    },
    statusPill: {
      paddingVertical: 4,
      paddingHorizontal: 10,
      borderRadius: 6,
    },
    statusPillText: {
      color: '#FFFFFF',
      fontSize: 11,
      fontWeight: '900',
    },
    stepperContainer: {
      marginVertical: 12,
      position: 'relative',
    },
    stepperLineBg: {
      position: 'absolute',
      top: 14,
      left: 20,
      right: 20,
      height: 3,
      backgroundColor: theme.surface2,
    },
    stepperLineActive: {
      height: 3,
      backgroundColor: '#10B981',
    },
    stepNodesRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    stepNode: {
      alignItems: 'center',
      width: 60,
    },
    stepCircle: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      marginBottom: 4,
    },
    stepCircleActive: {
      backgroundColor: theme.surface,
      borderColor: '#10B981',
    },
    stepCircleInactive: {
      backgroundColor: theme.surface2,
      borderColor: theme.border,
    },
    stepLabel: {
      fontSize: 10,
      fontWeight: '600',
    },
    stepLabelActive: {
      color: theme.text,
      fontWeight: '700',
    },
    stepLabelInactive: {
      color: theme.textMuted,
    },
    trackingBox: {
      backgroundColor: theme.surface2,
      borderRadius: 10,
      padding: 12,
      marginTop: 14,
      borderWidth: 1,
      borderColor: theme.border,
    },
    trackingProvider: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.blue,
      marginLeft: 6,
    },
    trackingStatusText: {
      fontSize: 12,
      color: theme.text,
      marginTop: 2,
    },
    estimatedDelivery: {
      fontSize: 11.5,
      fontWeight: '700',
      color: '#059669',
      marginTop: 4,
    },
    cardHeading: {
      fontSize: 15,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 4,
    },
    sellerName: {
      fontSize: 11.5,
      color: theme.textMuted,
      marginBottom: 12,
    },
    itemRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderColor: theme.border,
    },
    itemName: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.text,
    },
    itemSub: {
      fontSize: 11.5,
      color: theme.textMuted,
      marginTop: 2,
    },
    buyBoxOfferTag: {
      fontSize: 10,
      color: theme.blue,
      fontWeight: '700',
      marginTop: 2,
    },
    itemPrice: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.text,
    },
    priceDivider: {
      height: 1,
      backgroundColor: theme.border,
      marginVertical: 10,
    },
    priceBreakdownRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginVertical: 3,
    },
    priceLabel: {
      fontSize: 12,
      color: theme.textMuted,
    },
    priceVal: {
      fontSize: 12,
      fontWeight: '600',
      color: theme.text,
    },
    totalLabel: {
      fontSize: 14,
      fontWeight: '800',
      color: theme.text,
      marginTop: 6,
    },
    totalVal: {
      fontSize: 15,
      fontWeight: '900',
      color: theme.blue,
      marginTop: 6,
    },
    addressLine: {
      fontSize: 12.5,
      color: theme.text,
      lineHeight: 18,
    },
    addressPhone: {
      fontSize: 12,
      color: theme.textMuted,
      marginTop: 4,
    },
    actionBlock: {
      gap: 10,
      marginBottom: 30,
    },
    reorderBtn: {
      backgroundColor: '#FF9900',
      borderRadius: 12,
      paddingVertical: 13,
      alignItems: 'center',
    },
    reorderBtnText: {
      color: '#111827',
      fontSize: 13.5,
      fontWeight: '900',
    },
    invoiceBtn: {
      backgroundColor: theme.surface2,
      borderRadius: 12,
      paddingVertical: 12,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    invoiceBtnText: {
      color: theme.text,
      fontSize: 12.5,
      fontWeight: '700',
    },
    disputeLinkBtn: {
      paddingVertical: 8,
      alignItems: 'center',
    },
    disputeLinkText: {
      color: '#EF4444',
      fontSize: 12,
      fontWeight: '700',
    },
    cancelledBanner: {
      backgroundColor: '#FEF2F2',
      borderRadius: 10,
      padding: 12,
      marginVertical: 10,
      borderWidth: 1,
      borderColor: '#FEE2E2',
    },
    cancelledTitle: {
      fontSize: 13,
      fontWeight: '800',
      color: '#DC2626',
      marginBottom: 3,
    },
    cancelledSub: {
      fontSize: 12,
      color: '#991B1B',
      lineHeight: 16,
    },
    cancelBtn: {
      backgroundColor: '#FEF2F2',
      borderRadius: 12,
      paddingVertical: 12,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: '#FCA5A5',
    },
    cancelBtnText: {
      color: '#DC2626',
      fontSize: 13,
      fontWeight: '800',
    },
  });
}

