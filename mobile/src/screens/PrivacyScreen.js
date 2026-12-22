import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Switch, TextInput, Alert, ScrollView } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

// DPDP Act 2023 compliance (deployment-readiness gap-analysis item) —
// mobile's half of frontend/src/components/PrivacyDataTab.tsx. Same three
// capabilities: cookie/analytics consent toggles, a real data export (here
// shared via the OS share sheet rather than a browser download, since
// that's the mobile-native equivalent — see downloadInvoice's existing
// share-sheet pattern in api/client.js for precedent), and account
// deletion requiring password re-confirmation.
export default function PrivacyScreen() {
  const { token, logout } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [analyticsCookies, setAnalyticsCookies] = useState(false);
  const [marketingCookies, setMarketingCookies] = useState(false);
  const [consentLoading, setConsentLoading] = useState(true);

  const [exporting, setExporting] = useState(false);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [sessionsCount, setSessionsCount] = useState(null);
  const [mfaEnabled, setMfaEnabled] = useState(false);

  useEffect(() => {
    api
      .getConsent(token)
      .then((data) => {
        setAnalyticsCookies(!!data.analyticsCookies);
        setMarketingCookies(!!data.marketingCookies);
      })
      .catch(() => {})
      .finally(() => setConsentLoading(false));

    api.getSecuritySessions(token).then((rows) => setSessionsCount(Array.isArray(rows) ? rows.length : 0)).catch(() => {});
    api.getMfaStatus(token).then((s) => setMfaEnabled(Boolean(s?.isEnabled))).catch(() => {});
  }, [token]);

  async function updateConsent(next) {
    setAnalyticsCookies(next.analyticsCookies);
    setMarketingCookies(next.marketingCookies);
    try {
      await api.setConsent(token, next.analyticsCookies, next.marketingCookies);
    } catch {
      // Non-critical — the toggle state still reflects what the person
      // chose even if the save silently failed; they can retry by
      // toggling again.
    }
  }

  async function downloadMyData() {
    setExporting(true);
    try {
      const data = await api.getMyData(token);
      const fileUri = `${FileSystem.cacheDirectory}bharathmart-my-data.json`;
      await FileSystem.writeAsStringAsync(fileUri, JSON.stringify(data, null, 2));
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(fileUri, { mimeType: 'application/json', dialogTitle: 'My BharathMart Data' });
      } else {
        Alert.alert('Data export ready', `Saved to: ${fileUri}`);
      }
    } catch (err) {
      Alert.alert("Couldn't prepare your data export", err.message);
    } finally {
      setExporting(false);
    }
  }

  async function confirmDelete() {
    setDeleting(true);
    try {
      await api.deleteAccount(token, password);
      logout();
    } catch (err) {
      Alert.alert("Couldn't delete your account", err.message);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>🍪 Cookie & Analytics Consent</Text>
        <Text style={styles.cardDesc}>
          Necessary cookies always stay on since the app can't function without them. These two are optional.
        </Text>
        {!consentLoading && (
          <>
            <View style={styles.toggleRow}>
              <Text style={styles.toggleLabel}>Analytics</Text>
              <Switch
                value={analyticsCookies}
                onValueChange={(v) => updateConsent({ analyticsCookies: v, marketingCookies })}
              />
            </View>
            <View style={styles.toggleRow}>
              <Text style={styles.toggleLabel}>Marketing</Text>
              <Switch
                value={marketingCookies}
                onValueChange={(v) => updateConsent({ analyticsCookies, marketingCookies: v })}
              />
            </View>
          </>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>⬇️ Download Your Data</Text>
        <Text style={styles.cardDesc}>
          Get a copy of your orders, reviews, inquiries, and everything else tied to your account — your right to
          access your data under the DPDP Act, 2023.
        </Text>
        <TouchableOpacity style={styles.secondaryButton} onPress={downloadMyData} disabled={exporting}>
          <Text style={styles.secondaryButtonText}>{exporting ? 'Preparing…' : 'Download my data'}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>🔐 Account Security &amp; Active Sessions</Text>
        <Text style={styles.cardDesc}>
          Authenticator MFA: {mfaEnabled ? 'Enabled' : 'Optional / Not Enabled'} · Active Refresh Sessions: {sessionsCount ?? '—'}
        </Text>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Sign out all active sessions"
          style={styles.secondaryButton}
          onPress={async () => {
            try {
              const r = await api.revokeAllOtherSessions(token);
              Alert.alert('Sessions Updated', `Revoked ${r?.revokedCount || 0} active session(s).`);
              setSessionsCount(0);
            } catch (err) {
              Alert.alert('Error', err.message || 'Could not revoke sessions');
            }
          }}
        >
          <Text style={styles.secondaryButtonText}>Revoke Active Refresh Sessions</Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.card, { borderWidth: 1, borderColor: theme.red + '4D' }]}>
        <Text style={[styles.cardTitle, { color: theme.red }]}>⚠️ Delete Your Account</Text>
        <Text style={styles.cardDesc}>
          This permanently removes your name, email, and phone number from your account. Order/review history stays
          (the other party has a legitimate right to their own record), but won't be linked to you personally. This
          can't be undone.
        </Text>
        {!showDeleteConfirm ? (
          <TouchableOpacity style={styles.dangerButton} onPress={() => setShowDeleteConfirm(true)}>
            <Text style={styles.dangerButtonText}>Delete my account</Text>
          </TouchableOpacity>
        ) : (
          <View style={{ marginTop: 8 }}>
            <TextInput
              style={styles.input}
              placeholder="Confirm your password"
              placeholderTextColor={theme.textMuted}
              secureTextEntry
              value={password}
              onChangeText={setPassword}
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              <TouchableOpacity
                style={[styles.dangerButton, { flex: 1 }]}
                onPress={confirmDelete}
                disabled={deleting || !password}
              >
                <Text style={styles.dangerButtonText}>{deleting ? 'Deleting…' : 'Yes, delete'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.secondaryButton, { flex: 1 }]}
                onPress={() => {
                  setShowDeleteConfirm(false);
                  setPassword('');
                }}
              >
                <Text style={styles.secondaryButtonText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    card: { backgroundColor: theme.card, borderRadius: 12, padding: 16, marginBottom: 14 },
    cardTitle: { fontWeight: '700', color: theme.text, marginBottom: 4 },
    cardDesc: { color: theme.textMuted, fontSize: 13, marginBottom: 10, lineHeight: 18 },
    toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
    toggleLabel: { color: theme.text, fontWeight: '600' },
    secondaryButton: { backgroundColor: theme.surface2, borderRadius: 10, padding: 12, alignItems: 'center' },
    secondaryButtonText: { color: theme.blue, fontWeight: '700' },
    dangerButton: { backgroundColor: theme.red, borderRadius: 10, padding: 12, alignItems: 'center' },
    dangerButtonText: { color: '#fff', fontWeight: '700' },
    input: {
      backgroundColor: theme.surface2,
      borderRadius: 10,
      padding: 12,
      color: theme.text,
      borderWidth: 1,
      borderColor: theme.border,
    },
  });
}
