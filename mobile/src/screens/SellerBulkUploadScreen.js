import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, ScrollView } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { API_BASE_URL } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export default function SellerBulkUploadScreen() {
  const { token } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [fileName, setFileName] = useState(null);

  async function pickAndUpload() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: [
        'text/csv',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ],
      copyToCacheDirectory: true,
    });

    if (picked.canceled) return;
    const file = picked.assets[0];
    setFileName(file.name);
    setBusy(true);
    setResult(null);

    try {
      const formData = new FormData();
      formData.append('file', {
        uri: file.uri,
        name: file.name,
        type: file.mimeType || 'text/csv',
      });

      const res = await fetch(`${API_BASE_URL}/api/bulk-upload/products`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }, // do NOT set Content-Type — RN sets the multipart boundary
        body: formData,
      });
      const data = await res.json();
      setResult(data);
    } catch (err) {
      setResult({ error: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function downloadTemplate() {
    // Opens the CSV template in the device browser / share sheet
    const { Linking } = require('react-native');
    Linking.openURL(`${API_BASE_URL}/api/bulk-upload/template`);
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 20 }}>
      <Text style={styles.title}>Bulk Catalog Upload</Text>
      <Text style={styles.subtitle}>
        Upload a CSV or Excel file to add many products at once, instead of adding them one by one.
      </Text>

      <TouchableOpacity style={styles.templateButton} onPress={downloadTemplate}>
        <Text style={styles.templateButtonText}>Download CSV Template</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.uploadButton} onPress={pickAndUpload} disabled={busy}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.uploadButtonText}>Choose File & Upload</Text>}
      </TouchableOpacity>

      {fileName && <Text style={styles.fileName}>Selected: {fileName}</Text>}

      {result && !result.error && (
        <View style={styles.resultCard}>
          <Text style={styles.resultTitle}>Upload complete</Text>
          <Text style={styles.resultLine}>Total rows: {result.totalRows}</Text>
          <Text style={[styles.resultLine, { color: '#1A9E5C' }]}>Added: {result.successCount}</Text>
          <Text style={[styles.resultLine, { color: theme.red }]}>Errors: {result.errorCount}</Text>

          {result.errors?.length > 0 && (
            <View style={{ marginTop: 10 }}>
              <Text style={styles.errorHeading}>Row-level issues:</Text>
              {result.errors.map((e, i) => (
                <Text key={i} style={styles.errorLine}>Row {e.row}: {e.message}</Text>
              ))}
            </View>
          )}
        </View>
      )}

      {result?.error && (
        <View style={styles.resultCard}>
          <Text style={[styles.resultTitle, { color: theme.red }]}>Upload failed</Text>
          <Text style={styles.resultLine}>{result.error}</Text>
        </View>
      )}

      <Text style={styles.note}>
        Products are added with status "pending" and go through the usual admin
        moderation queue before they appear live on the marketplace.
      </Text>
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    title: { fontSize: 20, fontWeight: '800', color: theme.text, marginBottom: 6 },
    subtitle: { color: theme.textMuted, marginBottom: 20, lineHeight: 20 },
    templateButton: { borderColor: theme.blue, borderWidth: 1.5, borderRadius: 12, padding: 14, alignItems: 'center', marginBottom: 12 },
    templateButtonText: { color: theme.blue, fontWeight: '700' },
    uploadButton: { backgroundColor: theme.red, borderRadius: 12, padding: 16, alignItems: 'center' },
    uploadButtonText: { color: '#fff', fontWeight: '700' },
    fileName: { marginTop: 10, color: theme.textMuted, fontStyle: 'italic' },
    resultCard: { backgroundColor: theme.card, borderRadius: 12, padding: 16, marginTop: 20 },
    resultTitle: { fontWeight: '800', marginBottom: 8, color: theme.text },
    resultLine: { color: theme.text, marginBottom: 2 },
    errorHeading: { fontWeight: '700', marginBottom: 4, color: theme.text },
    errorLine: { color: theme.red, fontSize: 12, marginBottom: 2 },
    note: { color: theme.textMuted, fontSize: 12, marginTop: 20, lineHeight: 18 },
  });
}
