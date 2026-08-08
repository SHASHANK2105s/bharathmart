import React, { useEffect, useState, useRef, useCallback } from 'react';
import { View, Text, TextInput, TouchableOpacity, FlatList, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { getSocket } from '../api/socket';

export default function ChatScreen({ route, navigation }) {
  const { conversationId, title } = route.params;
  const { token, user } = useAuth();
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const listRef = useRef(null);

  useEffect(() => {
    navigation.setOptions({ title: title || 'Chat' });
  }, [navigation, title]);

  useEffect(() => {
    (async () => {
      const history = await api.getMessages(token, conversationId);
      setMessages(history);
    })();

    const socket = getSocket();
    if (!socket) return;

    socket.emit('join', { conversationId });

    function handleNewMessage(message) {
      if (message.conversationId === conversationId) {
        setMessages((prev) => [...prev, message]);
      }
    }

    socket.on('message:new', handleNewMessage);
    return () => socket.off('message:new', handleNewMessage);
  }, [conversationId, token]);

  const sendMessage = useCallback(() => {
    if (!input.trim()) return;
    const socket = getSocket();
    socket.emit('message:send', { conversationId, text: input.trim() });
    setInput('');
  }, [input, conversationId]);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 12 }}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        renderItem={({ item }) => {
          const mine = item.senderId === user.id;
          return (
            <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
              <Text style={mine ? styles.bubbleTextMine : styles.bubbleTextTheirs}>{item.text}</Text>
            </View>
          );
        }}
      />
      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          value={input}
          onChangeText={setInput}
          placeholder="Type a message..."
          onSubmitEditing={sendMessage}
        />
        <TouchableOpacity style={styles.sendButton} onPress={sendMessage}>
          <Text style={styles.sendText}>Send</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F7F8FA' },
  bubble: { maxWidth: '75%', padding: 10, borderRadius: 14, marginBottom: 8 },
  bubbleMine: { backgroundColor: '#1A3FA0', alignSelf: 'flex-end', borderBottomRightRadius: 2 },
  bubbleTheirs: { backgroundColor: '#fff', alignSelf: 'flex-start', borderBottomLeftRadius: 2 },
  bubbleTextMine: { color: '#fff' },
  bubbleTextTheirs: { color: '#1F2430' },
  inputRow: {
    flexDirection: 'row', padding: 10, backgroundColor: '#fff',
    borderTopWidth: 1, borderColor: '#E1E4EA', alignItems: 'center',
  },
  input: { flex: 1, backgroundColor: '#F7F8FA', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, marginRight: 8 },
  sendButton: { backgroundColor: '#E63946', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10 },
  sendText: { color: '#fff', fontWeight: '700' },
});
