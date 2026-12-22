import React, { useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Image,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCart } from '../context/CartContext';
import { useTheme } from '../context/ThemeContext';
import { useGstMode, computeGstBreakdown } from '../context/BusinessGstContext';
import { resolveMediaUrl } from '../utils/productImage';
import { TruckIcon, ShieldIcon, CheckCircleIcon } from '../components/AppIcons';

export default function CartScreen({ navigation }) {
  const { items, savedItems = [], refresh, updateQty, removeItem, saveForLater, moveToCart, removeSaved } = useCart();
  const { theme } = useTheme();
  const { businessMode } = useGstMode();
  const insets = useSafeAreaInsets();
  const styles = getStyles(theme, insets);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const itemPrice = (item) =>
    item.offer?.price != null
      ? item.offer.price
      : (item.Product?.priceFixed ?? item.Product?.priceMin ?? 0);

  const subtotal = items.reduce((sum, item) => sum + item.qty * itemPrice(item), 0);
  const totalItcSavings = items.reduce((sum, item) => sum + computeGstBreakdown(itemPrice(item), item.Product?.gstRatePercent).gstAmount * item.qty, 0);
  const totalItemsCount = items.reduce((sum, item) => sum + item.qty, 0);

  const renderHeader = () => (
    <View>
      {/* Prime Free Delivery Banner */}
      <View style={styles.primeBanner}>
        <CheckCircleIcon size={16} color={subtotal >= 999 ? '#10B981' : '#D97706'} />
        <View style={{ marginLeft: 8, flex: 1 }}>
          <Text style={styles.primeBannerTitle}>
            {subtotal >= 999 ? (
              <>
                Your order qualifies for <Text style={{ color: '#10B981', fontWeight: '900' }}>FREE Delivery</Text>
              </>
            ) : (
              <>
                Add <Text style={{ color: '#D97706', fontWeight: '900' }}>₹{(999 - subtotal).toLocaleString('en-IN')}</Text> more for FREE Delivery
              </>
            )}
          </Text>
          <Text style={styles.primeBannerSub}>Fast verified carrier dispatch with transit protection</Text>
        </View>
      </View>

      {/* Subtotal Card */}
      <View style={styles.summaryCard}>
        <View style={styles.summaryRow}>
          <Text style={styles.subtotalLabel}>
            Subtotal ({totalItemsCount} {totalItemsCount === 1 ? 'item' : 'items'}):
          </Text>
          <Text style={styles.subtotalAmount}>₹{subtotal.toLocaleString('en-IN')}</Text>
        </View>

        <TouchableOpacity
          style={styles.proceedBtn}
          onPress={() => navigation.navigate('Checkout')}
          activeOpacity={0.88}
        >
          <Text style={styles.proceedBtnText}>Proceed to Buy ({totalItemsCount} items)</Text>
        </TouchableOpacity>

        <View style={styles.buyerProtectionNote}>
          <ShieldIcon size={14} color="#059669" />
          <Text style={styles.protectionText}>100% BharathMart Buyer Protection & GST Invoicing</Text>
        </View>
      </View>
    </View>
  );

  const renderFooter = () => {
    if (!savedItems || savedItems.length === 0) return null;
    return (
      <View style={styles.savedSection}>
        <View style={styles.savedHeaderRow}>
          <Text style={styles.savedSectionTitle}>
            Saved for later ({savedItems.length} {savedItems.length === 1 ? 'item' : 'items'})
          </Text>
        </View>

        {savedItems.map((sItem) => {
          const sPrice = itemPrice(sItem);
          const sImg = resolveMediaUrl(sItem.Product?.images?.[0]);
          return (
            <View key={`saved-${sItem.id}:${sItem.variantId ?? ''}:${sItem.offerId ?? ''}`} style={styles.savedCard}>
              <TouchableOpacity
                style={styles.itemTopRow}
                onPress={() => navigation.navigate('ProductDetail', { productId: sItem.id })}
                activeOpacity={0.85}
              >
                {sImg ? (
                  <Image source={{ uri: sImg }} style={styles.itemImage} resizeMode="cover" />
                ) : (
                  <View style={[styles.itemImage, { backgroundColor: theme.surface2 }]} />
                )}
                <View style={styles.itemDetails}>
                  <Text style={styles.itemName} numberOfLines={2}>
                    {sItem.Product?.name}
                  </Text>
                  <Text style={styles.itemPrice}>₹{sPrice.toLocaleString('en-IN')}</Text>
                  <Text style={styles.sellerName}>
                    Sold by {sItem.Product?.seller?.companyName || 'Verified Supplier'}
                  </Text>
                </View>
              </TouchableOpacity>

              <View style={styles.savedActionsRow}>
                <TouchableOpacity
                  style={styles.moveToCartBtn}
                  onPress={() => moveToCart(sItem.id, sItem.variantId, sItem.offerId)}
                >
                  <Text style={styles.moveToCartBtnText}>Move to Cart</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.deleteSavedBtn}
                  onPress={() => removeSaved(sItem.id, sItem.variantId, sItem.offerId)}
                >
                  <Text style={styles.deleteText}>Delete</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <FlatList
        data={items}
        keyExtractor={(item) => `${item.id}:${item.variantId ?? ''}:${item.offerId ?? ''}`}
        ListHeaderComponent={items.length > 0 ? renderHeader : null}
        contentContainerStyle={{ padding: 12, paddingBottom: 100 + (insets?.bottom || 0) }}
        renderItem={({ item }) => {
          const price = itemPrice(item);
          const isBuyBox = !!item.offer;
          const itemImg = resolveMediaUrl(item.Product?.images?.[0]);

          return (
            <View style={styles.itemCard}>
              <TouchableOpacity
                style={styles.itemTopRow}
                onPress={() => navigation.navigate('ProductDetail', { productId: item.id })}
                activeOpacity={0.85}
              >
                {itemImg ? (
                  <Image source={{ uri: itemImg }} style={styles.itemImage} resizeMode="cover" />
                ) : (
                  <View style={[styles.itemImage, { backgroundColor: theme.surface2 }]} />
                )}

                <View style={styles.itemDetails}>
                  <Text style={styles.itemName} numberOfLines={2}>
                    {item.Product?.name}
                  </Text>

                  {/* Price */}
                  <Text style={styles.itemPrice}>₹{price.toLocaleString('en-IN')}</Text>

                  {/* Buy Box Seller Attribution */}
                  {isBuyBox ? (
                    <View style={styles.buyBoxBadge}>
                      <Text style={styles.buyBoxBadgeText}>
                        ⚡ Sold by {item.offer.seller?.companyName || 'Verified Seller'} (Buy Box Winner)
                      </Text>
                    </View>
                  ) : (
                    <Text style={styles.sellerName}>
                      Sold by {item.Product?.seller?.companyName || 'Verified Supplier'}
                    </Text>
                  )}

                  {/* Delivery Promise */}
                  <View style={styles.deliveryBadge}>
                    <TruckIcon size={12} color="#059669" />
                    <Text style={styles.deliveryText}>
                      {subtotal >= 999 ? 'FREE Delivery Eligible' : 'Fast Tracked Courier'}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>

              {/* Quantity Stepper & Actions */}
              <View style={styles.itemActionRow}>
                <View style={styles.qtyBox}>
                  <TouchableOpacity
                    style={styles.qtyBtn}
                    onPress={() => updateQty(item.id, Math.max(1, item.qty - 1), item.variantId, item.offerId)}
                  >
                    <Text style={styles.qtyBtnText}>-</Text>
                  </TouchableOpacity>
                  <Text style={styles.qtyText}>{item.qty}</Text>
                  <TouchableOpacity
                    style={styles.qtyBtn}
                    onPress={() => updateQty(item.id, item.qty + 1, item.variantId, item.offerId)}
                  >
                    <Text style={styles.qtyBtnText}>+</Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={styles.deleteBtn}
                  onPress={() => removeItem(item.id, item.variantId, item.offerId)}
                >
                  <Text style={styles.deleteText}>Delete</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.saveLaterBtn}
                  onPress={() => saveForLater(item.id, item.variantId, item.offerId)}
                >
                  <Text style={styles.saveLaterText}>Save for later</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        }}
        ListFooterComponent={renderFooter}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={{ fontSize: 50, marginBottom: 12 }}>🛒</Text>
            <Text style={styles.emptyHeading}>Your BharathMart Cart is empty</Text>
            <Text style={styles.emptySub}>Explore thousands of industrial machinery, wholesale products, and services.</Text>
            <TouchableOpacity
              style={styles.shopNowBtn}
              onPress={() => navigation.navigate('Main', { screen: 'HomeTab' })}
            >
              <Text style={styles.shopNowBtnText}>Start Shopping ➔</Text>
            </TouchableOpacity>
          </View>
        }
      />
      {items.length > 0 && (
        <View style={[styles.stickyCheckoutBar, { paddingBottom: Math.max(insets?.bottom || 0, 12) }]}>
          <View>
            <Text style={styles.stickyLabel}>
              Subtotal ({totalItemsCount}){businessMode && totalItcSavings > 0 ? ` • Save ₹${totalItcSavings.toLocaleString('en-IN')} ITC` : ''}
            </Text>
            <Text style={styles.stickyTotal}>₹{subtotal.toLocaleString('en-IN')}</Text>
          </View>
          <TouchableOpacity
            style={styles.stickyBuyBtn}
            onPress={() => navigation.navigate('Checkout')}
            activeOpacity={0.9}
          >
            <Text style={styles.stickyBuyBtnText}>Proceed to Buy ➔</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

function getStyles(theme, insets = { bottom: 0 }) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    primeBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.mode === 'dark' ? '#0F261D' : '#F0FDF4',
      borderRadius: 12,
      padding: 12,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: '#86EFAC',
    },
    primeBannerTitle: {
      fontSize: 12.5,
      fontWeight: '700',
      color: theme.text,
    },
    primeBannerSub: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 2,
    },
    summaryCard: {
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 16,
      marginBottom: 14,
      borderWidth: 1,
      borderColor: theme.border,
    },
    summaryRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      marginBottom: 12,
    },
    subtotalLabel: {
      fontSize: 14,
      color: theme.text,
      fontWeight: '600',
    },
    subtotalAmount: {
      fontSize: 18,
      fontWeight: '900',
      color: theme.blue,
      marginLeft: 6,
    },
    proceedBtn: {
      backgroundColor: '#FF9900',
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: 'center',
      marginBottom: 10,
    },
    proceedBtnText: {
      color: '#111827',
      fontSize: 14,
      fontWeight: '900',
    },
    buyerProtectionNote: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    stickyCheckoutBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingVertical: 10,
      backgroundColor: theme.surface,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    stickyLabel: { fontSize: 11, color: theme.textMuted, fontWeight: '600' },
    stickyTotal: { fontSize: 17, fontWeight: '900', color: theme.blue },
    stickyBuyBtn: {
      backgroundColor: '#FF9900',
      borderRadius: 10,
      paddingHorizontal: 18,
      paddingVertical: 11,
    },
    stickyBuyBtnText: { color: '#111827', fontSize: 13, fontWeight: '900' },
    protectionText: {
      fontSize: 11,
      fontWeight: '700',
      color: '#059669',
    },
    itemCard: {
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 14,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    itemTopRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
    },
    itemImage: {
      width: 80,
      height: 80,
      borderRadius: 10,
    },
    itemDetails: {
      flex: 1,
      marginLeft: 12,
    },
    itemName: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.text,
      lineHeight: 18,
    },
    itemPrice: {
      fontSize: 15,
      fontWeight: '900',
      color: theme.blue,
      marginTop: 4,
    },
    buyBoxBadge: {
      backgroundColor: theme.mode === 'dark' ? '#131E38' : '#EFF6FF',
      borderRadius: 4,
      paddingVertical: 2,
      paddingHorizontal: 6,
      alignSelf: 'flex-start',
      marginTop: 4,
    },
    buyBoxBadgeText: {
      fontSize: 10,
      fontWeight: '700',
      color: theme.blue,
    },
    sellerName: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 3,
    },
    deliveryBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginTop: 4,
    },
    deliveryText: {
      fontSize: 10.5,
      fontWeight: '700',
      color: '#059669',
    },
    itemActionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 12,
      paddingTop: 10,
      borderTopWidth: 1,
      borderColor: theme.border,
    },
    qtyBox: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.surface2,
      borderRadius: 8,
      padding: 2,
      borderWidth: 1,
      borderColor: theme.border,
    },
    qtyBtn: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },
    qtyBtnText: {
      fontSize: 16,
      fontWeight: '800',
      color: theme.text,
    },
    qtyText: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.text,
      paddingHorizontal: 10,
    },
    deleteBtn: {
      marginLeft: 16,
      paddingVertical: 4,
      paddingHorizontal: 8,
    },
    deleteText: {
      fontSize: 12,
      fontWeight: '700',
      color: '#EF4444',
    },
    saveLaterBtn: {
      marginLeft: 8,
      paddingVertical: 4,
      paddingHorizontal: 8,
    },
    saveLaterText: {
      fontSize: 12,
      fontWeight: '600',
      color: theme.textMuted,
    },
    emptyContainer: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 60,
      paddingHorizontal: 20,
    },
    emptyHeading: {
      fontSize: 18,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 6,
    },
    emptySub: {
      fontSize: 12.5,
      color: theme.textMuted,
      textAlign: 'center',
      lineHeight: 18,
      marginBottom: 20,
    },
    shopNowBtn: {
      backgroundColor: theme.blue,
      borderRadius: 10,
      paddingVertical: 12,
      paddingHorizontal: 24,
    },
    shopNowBtnText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '800',
    },
    savedSection: {
      marginTop: 20,
      paddingTop: 16,
      borderTopWidth: 1,
      borderColor: theme.border,
    },
    savedHeaderRow: {
      marginBottom: 12,
    },
    savedSectionTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: theme.text,
    },
    savedCard: {
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 12,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    savedActionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 10,
      paddingTop: 10,
      borderTopWidth: 1,
      borderColor: theme.border,
      gap: 12,
    },
    moveToCartBtn: {
      backgroundColor: theme.blue,
      borderRadius: 8,
      paddingVertical: 7,
      paddingHorizontal: 16,
    },
    moveToCartBtnText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '700',
    },
    deleteSavedBtn: {
      paddingVertical: 7,
      paddingHorizontal: 10,
    },
  });
}
