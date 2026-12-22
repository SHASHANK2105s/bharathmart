import React, { useEffect, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet, TextInput, Modal, ScrollView, Alert } from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const CATEGORIES = [
  { value: 'ACCOUNT', label: 'Account issue' },
  { value: 'PAYMENT', label: 'Payment problem' },
  { value: 'TECHNICAL', label: 'Technical bug' },
  { value: 'ORDER', label: 'Order question' },
  { value: 'OTHER', label: 'Something else' },
];

// General customer support tickets (deployment-readiness gap-analysis
// item) — mirrors frontend/src/components/SupportTab.tsx. Separate from
// order disputes, which mobile doesn't have a screen for yet either (not
// tackled in this pass — flagged in RELEASE-PREP-NOTES.md).
export default function SupportScreen() {
  const { token } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showNewForm, setShowNewForm] = useState(false);
  const [category, setCategory] = useState('ACCOUNT');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [openTicket, setOpenTicket] = useState(null);
  const [reply, setReply] = useState('');
  const [replying, setReplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  function load() {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    api
      .myTickets(token)
      .then((res) => setTickets(Array.isArray(res) ? res : []))
      .catch((err) => setErrorMsg(err?.message || 'Unable to load support tickets.'))
      .finally(() => setLoading(false));
  }

  useEffect(load, [token]);

  async function submitNewTicket() {
    if (!subject.trim() || !message.trim()) return;
    setSubmitting(true);
    try {
      await api.createSupportTicket(token, category, subject, message);
      setSubject('');
      setMessage('');
      setShowNewForm(false);
      load();
    } catch (err) {
      Alert.alert('Ticket Error', err?.message || 'Could not submit support ticket.');
    } finally {
      setSubmitting(false);
    }
  }

  async function openThread(id) {
    try {
      const ticket = await api.getTicket(token, id);
      setOpenTicket(ticket);
    } catch (err) {
      Alert.alert('Load Error', err?.message || 'Unable to load support ticket details.');
    }
  }

  async function sendReply() {
    if (!openTicket || !reply.trim()) return;
    setReplying(true);
    try {
      await api.replyToTicket(token, openTicket.id, reply);
      const updated = await api.getTicket(token, openTicket.id);
      setOpenTicket(updated);
      setReply('');
      load();
    } catch (err) {
      Alert.alert('Reply Error', err?.message || 'Unable to send reply.');
    } finally {
      setReplying(false);
    }
  }

  if (!token) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center', padding: 24 }]}>
        <Text style={styles.empty}>Please sign in to raise and track support tickets.</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {errorMsg ? (
        <View style={{ margin: 12, padding: 10, borderRadius: 8, backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA' }}>
          <Text style={{ fontSize: 12, color: '#991B1B' }}>{errorMsg}</Text>
        </View>
      ) : null}
      <TouchableOpacity style={styles.newButton} onPress={() => setShowNewForm(true)}>
        <Text style={styles.newButtonText}>+ New ticket</Text>
      </TouchableOpacity>

      {loading ? (
        <Text style={styles.empty}>Loading…</Text>
      ) : (
        <FlatList
          contentContainerStyle={{ padding: 12 }}
          data={tickets}
          keyExtractor={(t) => t.id}
          renderItem={({ item }) => (
            <TouchableOpacity style={styles.card} onPress={() => openThread(item.id)}>
              <Text style={styles.subject}>{item.subject}</Text>
              <Text style={styles.category}>{CATEGORIES.find((c) => c.value === item.category)?.label}</Text>
              <Text style={styles.status}>{item.status.replace('_', ' ')}</Text>
            </TouchableOpacity>
          )}
          ListEmptyComponent={<Text style={styles.empty}>No support tickets yet.</Text>}
        />
      )}

      {/* New ticket modal */}
      <Modal visible={showNewForm} animationType="slide" onRequestClose={() => setShowNewForm(false)}>
        <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
          <Text style={styles.modalTitle}>New support ticket</Text>
          <View style={styles.categoryRow}>
            {CATEGORIES.map((c) => (
              <TouchableOpacity
                key={c.value}
                onPress={() => setCategory(c.value)}
                style={[styles.categoryChip, category === c.value && styles.categoryChipActive]}
              >
                <Text style={category === c.value ? styles.categoryChipTextActive : styles.categoryChipText}>
                  {c.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput
            style={styles.input}
            placeholder="Subject"
            placeholderTextColor={theme.textMuted}
            value={subject}
            onChangeText={setSubject}
          />
          <TextInput
            style={[styles.input, { height: 100, textAlignVertical: 'top' }]}
            placeholder="Describe your issue…"
            placeholderTextColor={theme.textMuted}
            value={message}
            onChangeText={setMessage}
            multiline
          />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
            <TouchableOpacity
              style={[styles.primaryButton, { flex: 1 }]}
              onPress={submitNewTicket}
              disabled={submitting || !subject.trim() || !message.trim()}
            >
              <Text style={styles.primaryButtonText}>{submitting ? 'Submitting…' : 'Submit'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.secondaryButton, { flex: 1 }]} onPress={() => setShowNewForm(false)}>
              <Text style={styles.secondaryButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </Modal>

      {/* Thread modal */}
      <Modal visible={!!openTicket} animationType="slide" onRequestClose={() => setOpenTicket(null)}>
        <View style={styles.container}>
          <TouchableOpacity onPress={() => setOpenTicket(null)} style={{ padding: 16 }}>
            <Text style={{ color: theme.blue }}>‹ Back</Text>
          </TouchableOpacity>
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            <Text style={styles.modalTitle}>{openTicket?.subject}</Text>
            {openTicket?.messages?.map((m) => (
              <View key={m.id} style={[styles.bubble, m.isAdmin ? styles.bubbleAdmin : styles.bubbleMine]}>
                <Text style={styles.bubbleAuthor}>{m.isAdmin ? 'Support Team' : 'You'}</Text>
                <Text style={styles.bubbleText}>{m.message}</Text>
              </View>
            ))}
          </ScrollView>
          {openTicket?.status !== 'CLOSED' && (
            <View style={styles.replyRow}>
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
                placeholder="Type a reply…"
                placeholderTextColor={theme.textMuted}
                value={reply}
                onChangeText={setReply}
              />
              <TouchableOpacity onPress={sendReply} disabled={replying || !reply.trim()} style={styles.sendButton}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>Send</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    newButton: { margin: 12, backgroundColor: theme.blue, borderRadius: 10, padding: 12, alignItems: 'center' },
    newButtonText: { color: '#fff', fontWeight: '700' },
    card: { backgroundColor: theme.card, borderRadius: 12, padding: 14, marginBottom: 10 },
    subject: { fontWeight: '700', color: theme.text },
    category: { color: theme.textMuted, fontSize: 12, marginTop: 2 },
    status: { color: theme.blue, fontSize: 12, fontWeight: '600', marginTop: 4 },
    empty: { textAlign: 'center', color: theme.textMuted, marginTop: 40 },
    modalTitle: { fontSize: 18, fontWeight: '800', color: theme.text, marginBottom: 12 },
    categoryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
    categoryChip: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 16, backgroundColor: theme.surface2 },
    categoryChipActive: { backgroundColor: theme.blue },
    categoryChipText: { color: theme.text, fontSize: 12 },
    categoryChipTextActive: { color: '#fff', fontSize: 12, fontWeight: '700' },
    input: {
      backgroundColor: theme.surface2,
      borderRadius: 10,
      padding: 12,
      color: theme.text,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    primaryButton: { backgroundColor: theme.blue, borderRadius: 10, padding: 12, alignItems: 'center' },
    primaryButtonText: { color: '#fff', fontWeight: '700' },
    secondaryButton: { backgroundColor: theme.surface2, borderRadius: 10, padding: 12, alignItems: 'center' },
    secondaryButtonText: { color: theme.text, fontWeight: '700' },
    bubble: { padding: 10, borderRadius: 10, marginBottom: 8, maxWidth: '85%' },
    bubbleMine: { backgroundColor: theme.surface2, alignSelf: 'flex-start' },
    bubbleAdmin: { backgroundColor: theme.blue + '22', alignSelf: 'flex-end' },
    bubbleAuthor: { fontSize: 10, color: theme.textMuted, marginBottom: 2 },
    bubbleText: { color: theme.text },
    replyRow: {
      flexDirection: 'row',
      padding: 12,
      gap: 8,
      borderTopWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    sendButton: { backgroundColor: theme.blue, borderRadius: 10, paddingHorizontal: 16, justifyContent: 'center' },
  });
}
