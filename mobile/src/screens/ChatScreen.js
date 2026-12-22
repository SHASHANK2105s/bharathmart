import React, { useEffect, useState, useRef, useCallback } from 'react';
import { View, Text, TextInput, TouchableOpacity, FlatList, StyleSheet, KeyboardAvoidingView, Platform, Alert, Image, Modal, Linking } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getSocket } from '../api/socket';
import { resolveMediaUrl } from '../utils/productImage';

export default function ChatScreen({ route, navigation }) {
  const { conversationId, title } = route?.params || {};
  const { token, user } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [uploading, setUploading] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState(null);
  const listRef = useRef(null);

  useEffect(() => {
    navigation.setOptions({ title: title || 'Chat' });
  }, [navigation, title]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!token || !conversationId) return;
      try {
        const history = await api.getMessages(token, conversationId);
        if (active) setMessages(Array.isArray(history) ? history : []);
      } catch (err) {
        if (active) Alert.alert('Chat error', err?.message || 'Unable to load conversation messages.');
      }
    })();

    const socket = getSocket();
    if (!socket) return;

    socket.emit('join', { conversationId });

    function handleNewMessage(message) {
      if (message.conversationId === conversationId) {
        setMessages((prev) => [...prev, message]);
      }
    }

    function handleMessageError(payload) {
      if (payload?.conversationId !== conversationId) return;
      const friendly =
        payload?.error === 'Forbidden'
          ? "You don't have access to this conversation."
          : payload?.error || 'Something went wrong with this chat.';
      Alert.alert('Chat error', friendly);
    }

    socket.on('message:new', handleNewMessage);
    socket.on('message:error', handleMessageError);
    return () => {
      socket.off('message:new', handleNewMessage);
      socket.off('message:error', handleMessageError);
    };
  }, [conversationId, token]);

  const sendMessage = useCallback(() => {
    if (!input.trim()) return;
    const socket = getSocket();
    if (!socket) {
      Alert.alert('Connecting', 'Chat connection is still initializing. Please try again in a moment.');
      return;
    }
    socket.emit('message:send', { conversationId, text: input.trim() });
    setInput('');
  }, [input, conversationId]);

  const uploadAndSendAttachment = useCallback(
    async (file) => {
      setUploading(true);
      try {
        const { url, type } = await api.uploadChatAttachment(token, file);
        const socket = getSocket();
        if (!socket) {
          Alert.alert('Connecting', 'Chat socket offline — attachment uploaded but could not send message.');
          return;
        }
        socket.emit('message:send', { conversationId, attachmentUrl: url, attachmentType: type });
      } catch (err) {
        Alert.alert('Chat error', err.message || 'Failed to upload attachment.');
      } finally {
        setUploading(false);
      }
    },
    [token, conversationId]
  );

  const pickImage = useCallback(async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Chat error', 'Photo library permission is required to attach an image.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
    });
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    uploadAndSendAttachment({
      uri: asset.uri,
      name: asset.fileName || 'photo.jpg',
      mimeType: asset.mimeType || 'image/jpeg',
    });
  }, [uploadAndSendAttachment]);

  const pickDocument = useCallback(async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf' });
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    uploadAndSendAttachment({
      uri: asset.uri,
      name: asset.name || 'document.pdf',
      mimeType: asset.mimeType || 'application/pdf',
    });
  }, [uploadAndSendAttachment]);

  const openAttachmentPicker = useCallback(() => {
    Alert.alert('Attach', 'Choose what to attach', [
      { text: 'Photo', onPress: pickImage },
      { text: 'PDF document', onPress: pickDocument },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [pickImage, pickDocument]);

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
          const mine = Boolean(user?.id && item.senderId === user.id);
          const bubbleTextStyle = mine ? styles.bubbleTextMine : styles.bubbleTextTheirs;
          const attachmentUrl = resolveMediaUrl(item.attachmentUrl);
          return (
            <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
              {item.attachmentType === 'IMAGE' && attachmentUrl && (
                <TouchableOpacity onPress={() => setPreviewImageUrl(attachmentUrl)}>
                  <Image source={{ uri: attachmentUrl }} style={styles.attachmentThumb} />
                </TouchableOpacity>
              )}
              {item.attachmentType === 'PDF' && attachmentUrl && (
                <TouchableOpacity style={styles.pdfRow} onPress={() => Linking.openURL(attachmentUrl)}>
                  <Text style={styles.pdfIcon}>📄</Text>
                  <Text style={[styles.pdfName, bubbleTextStyle]} numberOfLines={1}>
                    {attachmentUrl.split('/').pop()}
                  </Text>
                </TouchableOpacity>
              )}
              {!!item.text && <Text style={bubbleTextStyle}>{item.text}</Text>}
            </View>
          );
        }}
      />
      <View style={styles.inputRow}>
        <TouchableOpacity style={styles.attachButton} onPress={openAttachmentPicker} disabled={uploading}>
          <Text style={styles.attachText}>{uploading ? '…' : '📎'}</Text>
        </TouchableOpacity>
        <TextInput
          style={styles.input}
          value={input}
          onChangeText={setInput}
          placeholder="Type a message..."
          placeholderTextColor={theme.textMuted}
          onSubmitEditing={sendMessage}
        />
        <TouchableOpacity style={styles.sendButton} onPress={sendMessage}>
          <Text style={styles.sendText}>Send</Text>
        </TouchableOpacity>
      </View>

      <Modal visible={!!previewImageUrl} transparent onRequestClose={() => setPreviewImageUrl(null)}>
        <TouchableOpacity style={styles.previewBackdrop} activeOpacity={1} onPress={() => setPreviewImageUrl(null)}>
          {previewImageUrl && <Image source={{ uri: previewImageUrl }} style={styles.previewImage} resizeMode="contain" />}
        </TouchableOpacity>
      </Modal>
    </KeyboardAvoidingView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    bubble: { maxWidth: '75%', padding: 10, borderRadius: 14, marginBottom: 8 },
    bubbleMine: { backgroundColor: theme.blue, alignSelf: 'flex-end', borderBottomRightRadius: 2 },
    bubbleTheirs: { backgroundColor: theme.card, alignSelf: 'flex-start', borderBottomLeftRadius: 2 },
    bubbleTextMine: { color: '#fff' },
    bubbleTextTheirs: { color: theme.text },
    inputRow: {
      flexDirection: 'row', padding: 10, backgroundColor: theme.surface,
      borderTopWidth: 1, borderColor: theme.border, alignItems: 'center',
    },
    input: { flex: 1, backgroundColor: theme.surface2, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, marginRight: 8, color: theme.text },
    sendButton: { backgroundColor: theme.red, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10 },
    sendText: { color: '#fff', fontWeight: '700' },
    attachButton: { paddingHorizontal: 8, paddingVertical: 8, marginRight: 4 },
    attachText: { fontSize: 22 },
    attachmentThumb: { width: 180, height: 180, borderRadius: 10, marginBottom: 6, backgroundColor: theme.border },
    pdfRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6, maxWidth: 220 },
    pdfIcon: { fontSize: 20, marginRight: 6 },
    pdfName: { flexShrink: 1, textDecorationLine: 'underline' },
    previewBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', alignItems: 'center' },
    previewImage: { width: '100%', height: '80%' },
  });
}
