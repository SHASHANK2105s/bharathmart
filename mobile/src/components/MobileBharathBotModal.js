import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Modal,
  ScrollView,
  Image,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Alert,
  Linking,
} from 'react-native';
import { api } from '../api/client';
import { getProductImageUrl } from '../utils/productImage';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';

export default function MobileBharathBotModal({
  visible,
  onClose,
  product = null,
  navigation,
}) {
  const { addToCart } = useCart();
  const { user, token } = useAuth();

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState([]);
  const scrollViewRef = useRef(null);

  // Initialize conversation when opened
  useEffect(() => {
    if (!visible) return;

    if (messages.length === 0) {
      const initialChips = product
        ? [
            'What is the MOQ?',
            'How fast is express delivery?',
            'How does 100% Escrow protect me?',
            'What are technical specifications?',
            'Can I get wholesale volume discount?',
          ]
        : [
            'How does TechnoMart Escrow work?',
            'How to post a custom RFQ buy requirement?',
            'What is the difference between B2B and B2C?',
            'Search machinery and tools',
          ];

      const welcomeText = product
        ? `Namaste! I am **TechnoBot AI**, your dedicated assistant for **${product.name}**.\n\nI have instant access to this product's factory specs, volume pricing slabs, inventory status, and zero-fraud escrow protection.\n\nWhat doubt can I clear for you today?`
        : `Namaste! I am **TechnoBot AI**, your smart marketplace copilot for TechnoMart.\n\nAsk me about finding verified suppliers, order policies, MOQ, bulk RFQs, or buyer escrow protection!`;

      setMessages([
        {
          id: 'welcome-1',
          sender: 'bot',
          text: welcomeText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          suggestedQuestions: initialChips,
        },
      ]);
    }
  }, [visible, product]);

  const handleSend = async (questionText) => {
    const query = (questionText || input).trim();
    if (!query || loading) return;

    const userMsg = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: query,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await api.askChatbot(query, product?.id || undefined, {
        platform: 'mobile',
        role: user?.role || 'BUYER',
      });

      const botReply = {
        id: `bot-${Date.now()}`,
        sender: 'bot',
        text: res.reply || "I've processed your request. How else may I assist you?",
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        suggestedQuestions: res.suggestedQuestions || [],
        actions: res.actions || [],
        productContext: res.product || (product ? {
          id: product.id,
          name: product.name,
          image: product.images?.[0],
          price: product.priceFixed ?? product.priceMin,
          moq: product.moq,
          sellerName: product.seller?.companyName,
        } : null),
      };

      setMessages((prev) => [...prev, botReply]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-err-${Date.now()}`,
          sender: 'bot',
          text: `⚠️ TechnoBot: ${err.message || 'Unable to connect to AI engine. Please check your network.'}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setLoading(false);
      setTimeout(() => {
        scrollViewRef.current?.scrollToEnd({ animated: true });
      }, 150);
    }
  };

  const handleAction = async (action) => {
    if (!action) return;

    if (action.type === 'ADD_TO_CART' || action.type === 'BUY_NOW') {
      const targetProduct = action.payload || product;
      if (targetProduct) {
        addToCart(targetProduct, targetProduct.moq || 1);
        Alert.alert(
          'Added to Cart! 🛒',
          `${targetProduct.name} has been added.`,
          [
            { text: 'Continue Chat', style: 'cancel' },
            {
              text: 'Go to Cart',
              onPress: () => {
                onClose();
                navigation?.navigate('Cart');
              },
            },
          ]
        );
      }
    } else if (action.type === 'VIEW_PRODUCT') {
      if (action.payload?.id) {
        onClose();
        navigation?.navigate('ProductDetail', { productId: action.payload.id });
      }
    } else if (action.type === 'CALL') {
      if (product?.sellerId) {
        try {
          const { maskedNumber } = await api.getMaskedCallNumber(product.sellerId, product.id);
          Linking.openURL(`tel:${maskedNumber}`);
        } catch (e) {
          Alert.alert('Call Failed', e.message);
        }
      }
    } else if (action.type === 'WHATSAPP') {
      if (product?.seller?.whatsappNumber) {
        const text = encodeURIComponent(
          `Hi ${product.seller.companyName}, I have doubts about "${product.name}" on TechnoMart: https://technomart.up.railway.app/products/${product.id}`
        );
        Linking.openURL(`https://wa.me/${product.seller.whatsappNumber}?text=${text}`);
      }
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.modalOverlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheetContainer}>
          {/* Header */}
          <View style={styles.sheetHeader}>
            <View style={styles.headerTitleWrap}>
              <View style={styles.botAvatar}>
                <Text style={styles.botAvatarText}>TM</Text>
                <View style={styles.onlineBadge} />
              </View>
              <View>
                <View style={styles.brandTitleRow}>
                  <Text style={styles.botTitle}>TechnoBot AI</Text>
                  <View style={styles.aiTag}>
                    <Text style={styles.aiTagText}>SMART DOUBT SOLVER</Text>
                  </View>
                </View>
                <Text style={styles.botSubtitle}>
                  {product ? `Analyzing ${product.name.slice(0, 24)}...` : 'Instant 24/7 Verified Sourcing AI'}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Active Product Bar (if contextual) */}
          {product && (
            <View style={styles.productStrip}>
              <Image source={{ uri: getProductImageUrl(product) }} style={styles.productThumb} />
              <View style={{ flex: 1 }}>
                <Text style={styles.productStripName} numberOfLines={1}>
                  {product.name}
                </Text>
                <Text style={styles.productStripMeta}>
                  ₹{(product.priceFixed ?? product.priceMin ?? 0).toLocaleString('en-IN')}
                  {product.moq ? ` • Min Order: ${product.moq} pcs` : ''}
                </Text>
              </View>
              <View style={styles.escrowChip}>
                <Text style={styles.escrowChipText}>🛡️ Escrow Protected</Text>
              </View>
            </View>
          )}

          {/* Chat Messages */}
          <ScrollView
            ref={scrollViewRef}
            style={styles.chatScroll}
            contentContainerStyle={{ padding: 14, paddingBottom: 20 }}
            onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
          >
            {messages.map((m) => {
              const isUser = m.sender === 'user';
              return (
                <View
                  key={m.id}
                  style={[
                    styles.messageRow,
                    isUser ? styles.messageRowUser : styles.messageRowBot,
                  ]}
                >
                  {!isUser && (
                    <View style={styles.msgAvatar}>
                      <Text style={styles.msgAvatarText}>🤖</Text>
                    </View>
                  )}
                  <View
                    style={[
                      styles.messageBubble,
                      isUser ? styles.messageBubbleUser : styles.messageBubbleBot,
                    ]}
                  >
                    <Text
                      style={[
                        styles.messageText,
                        isUser ? styles.messageTextUser : styles.messageTextBot,
                      ]}
                    >
                      {m.text}
                    </Text>
                    <Text
                      style={[
                        styles.msgTime,
                        isUser ? styles.msgTimeUser : styles.msgTimeBot,
                      ]}
                    >
                      {m.timestamp}
                    </Text>

                    {/* Interactive Action Buttons */}
                    {m.actions && m.actions.length > 0 && (
                      <View style={styles.actionBtnRow}>
                        {m.actions.map((act, idx) => (
                          <TouchableOpacity
                            key={idx}
                            style={[
                              styles.actionBtn,
                              act.type === 'BUY_NOW' && styles.actionBtnBuyNow,
                              act.type === 'ADD_TO_CART' && styles.actionBtnCart,
                            ]}
                            onPress={() => handleAction(act)}
                          >
                            <Text
                              style={[
                                styles.actionBtnText,
                                act.type === 'BUY_NOW' && styles.actionBtnTextBuyNow,
                              ]}
                            >
                              {act.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}

                    {/* Suggestion Chips */}
                    {m.suggestedQuestions && m.suggestedQuestions.length > 0 && (
                      <View style={styles.chipsContainer}>
                        <Text style={styles.chipsTitle}>💡 Suggested Doubts:</Text>
                        {m.suggestedQuestions.map((q, idx) => (
                          <TouchableOpacity
                            key={idx}
                            style={styles.chip}
                            onPress={() => handleSend(q)}
                            disabled={loading}
                          >
                            <Text style={styles.chipText}>{q}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                </View>
              );
            })}

            {loading && (
              <View style={[styles.messageRow, styles.messageRowBot]}>
                <View style={styles.msgAvatar}>
                  <Text style={styles.msgAvatarText}>🤖</Text>
                </View>
                <View style={[styles.messageBubble, styles.messageBubbleBot, { paddingVertical: 12 }]}>
                  <ActivityIndicator size="small" color="#1A3FA0" />
                  <Text style={styles.thinkingText}>TechnoBot is checking catalog & specs...</Text>
                </View>
              </View>
            )}
          </ScrollView>

          {/* Input Bar */}
          <View style={styles.inputBar}>
            <TextInput
              style={styles.inputField}
              value={input}
              onChangeText={setInput}
              placeholder={product ? "Ask doubt about this product..." : "Ask TechnoBot anything..."}
              placeholderTextColor="#94A3B8"
              onSubmitEditing={() => handleSend(input)}
              returnKeyType="send"
              editable={!loading}
            />
            <TouchableOpacity
              style={[styles.sendBtn, (!input.trim() || loading) && styles.sendBtnDisabled]}
              onPress={() => handleSend(input)}
              disabled={!input.trim() || loading}
            >
              <Text style={styles.sendBtnText}>➤</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    height: '84%',
    backgroundColor: '#F8FAFC',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  botAvatar: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#1A3FA0',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  botAvatarText: {
    color: '#FF9900',
    fontWeight: '900',
    fontSize: 14,
    letterSpacing: -0.5,
  },
  onlineBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: '#10B981',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  brandTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  botTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  aiTag: {
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  aiTagText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#4F46E5',
    letterSpacing: 0.5,
  },
  botSubtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: {
    fontSize: 16,
    color: '#64748B',
    fontWeight: '700',
  },
  productStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FEF3C7',
    borderBottomWidth: 1,
    borderBottomColor: '#FDE68A',
    gap: 10,
  },
  productThumb: {
    width: 36,
    height: 36,
    borderRadius: 8,
  },
  productStripName: {
    fontSize: 12,
    fontWeight: '700',
    color: '#78350F',
  },
  productStripMeta: {
    fontSize: 11,
    color: '#92400E',
    marginTop: 1,
  },
  escrowChip: {
    backgroundColor: '#D1FAE5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#6EE7B7',
  },
  escrowChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#065F46',
  },
  chatScroll: {
    flex: 1,
  },
  messageRow: {
    flexDirection: 'row',
    marginBottom: 14,
    alignItems: 'flex-start',
  },
  messageRowUser: {
    justifyContent: 'flex-end',
  },
  messageRowBot: {
    justifyContent: 'flex-start',
  },
  msgAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    marginTop: 2,
  },
  msgAvatarText: {
    fontSize: 14,
  },
  messageBubble: {
    maxWidth: '82%',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  messageBubbleUser: {
    backgroundColor: '#1A3FA0',
    borderBottomRightRadius: 4,
  },
  messageBubbleBot: {
    backgroundColor: '#FFFFFF',
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  messageText: {
    fontSize: 13,
    lineHeight: 19,
  },
  messageTextUser: {
    color: '#FFFFFF',
    fontWeight: '500',
  },
  messageTextBot: {
    color: '#1E293B',
  },
  msgTime: {
    fontSize: 10,
    marginTop: 4,
  },
  msgTimeUser: {
    color: '#93C5FD',
    textAlign: 'right',
  },
  msgTimeBot: {
    color: '#94A3B8',
  },
  thinkingText: {
    fontSize: 12,
    color: '#64748B',
    fontStyle: 'italic',
    marginTop: 4,
  },
  actionBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  actionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  actionBtnCart: {
    backgroundColor: '#1A3FA0',
    borderColor: '#1A3FA0',
  },
  actionBtnBuyNow: {
    backgroundColor: '#FFA41C',
    borderColor: '#FF8F00',
  },
  actionBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4F46E5',
  },
  actionBtnTextBuyNow: {
    color: '#0F172A',
  },
  chipsContainer: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  chipsTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
    marginBottom: 6,
  },
  chip: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  chipText: {
    fontSize: 11,
    color: '#1E293B',
    fontWeight: '500',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    gap: 8,
  },
  inputField: {
    flex: 1,
    height: 42,
    backgroundColor: '#F1F5F9',
    borderRadius: 21,
    paddingHorizontal: 16,
    fontSize: 13,
    color: '#0F172A',
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#1A3FA0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    backgroundColor: '#CBD5E1',
  },
  sendBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
});

export { MobileBharathBotModal as MobileTechnoBotModal };

