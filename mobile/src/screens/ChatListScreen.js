import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export default function ChatListScreen({ navigation }) {
  const { token, user } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);
  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!token) {
      setConversations([]);
      return;
    }
    setLoading(true);
    try {
      const data = await api.listConversations(token);
      setConversations(Array.isArray(data) ? data : []);
    } catch {
      setConversations([]);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  return (
    <View style={styles.container}>
      <FlatList
        data={conversations}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        renderItem={({ item }) => {
          const otherParty = user?.role === 'BUYER' ? item.seller : item.buyer;
          return (
            <TouchableOpacity
              style={styles.row}
              onPress={() => navigation.navigate('Chat', {
                conversationId: item.id,
                title: otherParty?.companyName || otherParty?.name || 'Conversation',
              })}
            >
              <Text style={styles.name}>{otherParty?.companyName || otherParty?.name || 'Unknown'}</Text>
              <Text style={styles.sub}>Tap to open conversation</Text>
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={!loading && <Text style={styles.empty}>No conversations yet. Start one from a product page.</Text>}
      />
    </View>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    row: { backgroundColor: theme.card, padding: 16, marginHorizontal: 12, marginTop: 10, borderRadius: 12 },
    name: { fontWeight: '700', color: theme.text },
    sub: { color: theme.textMuted, marginTop: 2, fontSize: 12 },
    empty: { textAlign: 'center', marginTop: 40, color: theme.textMuted, paddingHorizontal: 24 },
  });
}
