import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, TextInput, Alert, Image } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { resolveMediaUrl } from '../utils/productImage';

// Dispute resolution / buyer protection (mobile parity catch-up). Handles
// two states in one screen, same reasoning as InquiryThreadScreen.js
// folding "not yet quoted" and "negotiating" together: a dispute on this
// order either doesn't exist yet (show the "open a dispute" form) or
// already does (show its evidence/status and let either party add more
// evidence) — same underlying object, just at different points in its
// lifecycle, so one screen handling both avoids a confusing extra
// navigation step for the common "report a problem" path.
export default function DisputeDetailScreen({ route }) {
  const { orderId, disputeId: initialDisputeId } = route?.params || {};
  const { token } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [dispute, setDispute] = useState(null); // null while loading; 'none' if no dispute exists yet
  const [reason, setReason] = useState('');
  const [opening, setOpening] = useState(false);
  const [note, setNote] = useState('');
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    if (!token || (!initialDisputeId && !orderId)) {
      setDispute('none');
      return;
    }
    try {
      if (initialDisputeId) {
        const d = await api.getDispute(token, initialDisputeId);
        setDispute(d);
        return;
      }
      const existing = await api.disputesForOrder(token, orderId);
      const active = existing.find((d) => d.status !== 'RESOLVED') ?? existing[0];
      setDispute(active ?? 'none');
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }, [token, orderId, initialDisputeId]);

  useEffect(() => {
    load();
  }, [load]);

  async function openDispute() {
    if (reason.trim().length < 10) {
      Alert.alert('Tell us more', 'Please describe the problem in at least 10 characters.');
      return;
    }
    setOpening(true);
    try {
      const created = await api.openDispute(token, orderId, reason);
      setDispute(created);
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setOpening(false);
    }
  }

  async function addEvidence() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission needed', 'Photo library permission is required to attach evidence.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.8 });
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];

    setUploading(true);
    try {
      // Two-step, same as ChatScreen.js's own attachment flow: upload the
      // file to get a real URL, then submit that URL as evidence.
      const uploaded = await api.uploadChatAttachment(token, {
        uri: asset.uri,
        name: asset.fileName || 'evidence.jpg',
        mimeType: asset.mimeType || 'image/jpeg',
      });
      await api.submitDisputeEvidence(token, dispute.id, uploaded.url, note || undefined);
      setNote('');
      await load();
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setUploading(false);
    }
  }

  if (dispute === null) return <Text style={[styles.empty, { marginTop: 40 }]}>Loading…</Text>;

  if (dispute === 'none') {
    return (
      <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
        <Text style={styles.sectionTitle}>Report a Problem</Text>
        <Text style={styles.helper}>
          Describe what went wrong with this order. An admin will review it within 72 hours.
        </Text>
        <TextInput
          style={styles.textArea}
          placeholder="What happened?"
          placeholderTextColor={theme.textMuted}
          value={reason}
          onChangeText={setReason}
          multiline
        />
        <TouchableOpacity style={styles.primaryButton} onPress={openDispute} disabled={opening}>
          <Text style={styles.primaryButtonText}>{opening ? 'Submitting…' : 'Open Dispute'}</Text>
        </TouchableOpacity>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>Dispute</Text>
        <Text style={styles.status}>{dispute.status.replace('_', ' ')}</Text>
      </View>
      <Text style={styles.reason}>{dispute.reason}</Text>

      <Text style={[styles.sectionTitle, { marginTop: 20, fontSize: 14 }]}>Evidence</Text>
      {dispute.evidence?.map((e) => {
        const evUri = resolveMediaUrl(e.url);
        return (
        <View key={e.id} style={styles.evidenceCard}>
          {e.kind === 'image' && evUri && <Image source={{ uri: evUri }} style={styles.evidenceImage} />}
          {e.note && <Text style={styles.evidenceNote}>{e.note}</Text>}
        </View>
        );
      })}
      {dispute.evidence?.length === 0 && <Text style={styles.helper}>No evidence submitted yet.</Text>}

      {dispute.status !== 'RESOLVED' && (
        <View style={styles.formCard}>
          <TextInput
            style={styles.input}
            placeholder="Note about this evidence (optional)"
            placeholderTextColor={theme.textMuted}
            value={note}
            onChangeText={setNote}
          />
          <TouchableOpacity style={styles.primaryButton} onPress={addEvidence} disabled={uploading}>
            <Text style={styles.primaryButtonText}>{uploading ? 'Uploading…' : 'Add photo evidence'}</Text>
          </TouchableOpacity>
        </View>
      )}
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    sectionTitle: { fontWeight: '800', fontSize: 16, color: theme.text },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
    status: { color: theme.blue, fontWeight: '700', fontSize: 12 },
    helper: { color: theme.textMuted, fontSize: 13, marginBottom: 12, lineHeight: 18 },
    reason: { color: theme.text, fontSize: 14, marginBottom: 8 },
    textArea: {
      backgroundColor: theme.surface2,
      borderRadius: 10,
      padding: 12,
      color: theme.text,
      minHeight: 90,
      textAlignVertical: 'top',
      marginBottom: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    input: {
      backgroundColor: theme.surface2,
      borderRadius: 10,
      padding: 12,
      color: theme.text,
      marginBottom: 8,
      borderWidth: 1,
      borderColor: theme.border,
    },
    primaryButton: { backgroundColor: theme.blue, borderRadius: 10, padding: 12, alignItems: 'center' },
    primaryButtonText: { color: '#fff', fontWeight: '700' },
    formCard: { marginTop: 16 },
    evidenceCard: { marginBottom: 10 },
    evidenceImage: { width: 120, height: 120, borderRadius: 10 },
    evidenceNote: { color: theme.textMuted, fontSize: 12, marginTop: 4 },
    empty: { textAlign: 'center', color: theme.textMuted },
  });
}
