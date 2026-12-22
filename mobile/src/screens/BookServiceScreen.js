import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  Linking,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';
import { TECHNOPAC_COMPANY } from '../data/technopacData';

const SERVICE_TYPES = [
  {
    id: 'breakdown',
    title: 'Emergency Breakdown',
    icon: '🚨',
    sla: '2-4 hrs response',
    desc: 'Critical production stoppage, PLC error, pneumatic or mechanical failure.',
  },
  {
    id: 'amc',
    title: 'AMC Contract',
    icon: '📜',
    sla: 'Scheduled Care',
    desc: 'Comprehensive annual maintenance contract with preventive health checks.',
  },
  {
    id: 'spares',
    title: 'Genuine Spare Parts',
    icon: '⚙️',
    sla: '24h Air Dispatch',
    desc: 'OEM heating jaws, teflon strips, auger screws, pneumatic cylinders & sensors.',
  },
  {
    id: 'calibration',
    title: 'Calibration & FAT',
    icon: '📏',
    sla: 'ISO Certified',
    desc: 'Loadcell re-calibration, temperature PID tuning, speed optimization.',
  },
  {
    id: 'training',
    title: 'Operator Training',
    icon: '👨‍🏫',
    sla: 'On-Site / Virtual',
    desc: 'Operator SOP certification, rapid changeover techniques, and daily maintenance.',
  },
];

const AMC_TIERS = [
  {
    name: 'Gold Comprehensive',
    color: '#F59E0B',
    highlight: 'Zero Downtime Guarantee',
    points: [
      '12 Monthly Preventive Visits',
      'All OEM Wear Parts Included',
      '2-Hour Emergency Response SLA',
      'Free Remote PLC Diagnostics',
    ],
  },
  {
    name: 'Silver Preventive',
    color: '#06B6D4',
    highlight: 'Production Reliability',
    points: [
      '4 Quarterly Comprehensive PMs',
      '15% Discount on Spare Parts',
      '24-Hour Engineer Dispatch',
      'Annual Operator Refresher',
    ],
  },
  {
    name: 'Bronze On-Demand',
    color: '#10B981',
    highlight: 'Flexible Pay-As-You-Go',
    points: [
      'Incident-Based Field Callouts',
      'Genuine Parts Guarantee',
      'Standard 48-Hour Response',
      'Formal FAT Calibration Report',
    ],
  },
];

export default function BookServiceScreen({ navigation, route }) {
  const { theme } = useTheme();
  const { token, user } = useAuth();
  const styles = getStyles(theme);
  const linkedOrderId = route?.params?.orderId;

  const [selectedType, setSelectedType] = useState('breakdown');
  const [machineModel, setMachineModel] = useState('');
  const [serialNo, setSerialNo] = useState(linkedOrderId ? `Order #${String(linkedOrderId).slice(-8)}` : '');
  const [plantLocation, setPlantLocation] = useState('');
  const [contactName, setContactName] = useState(user?.name || '');
  const [contactPhone, setContactPhone] = useState(user?.phone || '');
  const [description, setDescription] = useState(
    linkedOrderId ? `Service / installation request for Order #${String(linkedOrderId).slice(-8)}: ` : ''
  );
  const [submitting, setSubmitting] = useState(false);
  const [submittedTicket, setSubmittedTicket] = useState(null);

  const handleSubmit = async () => {
    if (!plantLocation.trim() || !contactPhone.trim() || !description.trim()) {
      Alert.alert('Required Fields', 'Please fill in Plant Location, Contact Phone, and Issue Description.');
      return;
    }
    if (!token) {
      Alert.alert('Sign In Required', 'Please sign in first to submit and track your service request.', [
        { text: 'Sign In', onPress: () => navigation.navigate('Login') },
        { text: 'Cancel', style: 'cancel' },
      ]);
      return;
    }
    setSubmitting(true);
    try {
      const mappedType =
        selectedType === 'spares'
          ? 'SPARES_INSTALL'
          : selectedType === 'amc' || selectedType === 'training'
          ? 'PREVENTIVE'
          : selectedType.toUpperCase();
      const res = await api.createServiceTicket(token, {
        ticketType: mappedType,
        priority: selectedType === 'breakdown' ? 'CRITICAL' : 'MEDIUM',
        title: `${SERVICE_TYPES.find((t) => t.id === selectedType)?.title || selectedType}${machineModel ? ` — ${machineModel}` : ''}`,
        issueDescription: `${description}${serialNo ? ` (Serial: ${serialNo})` : ''}`,
        plantLocation: plantLocation.trim(),
        contactPerson: contactName.trim() || user?.name || 'Plant In-Charge',
        contactPhone: contactPhone.trim(),
      });
      const ticketNo = res?.ticket?.ticketNumber || res?.ticket?.id;
      setSubmittedTicket({
        ticketNo,
        type: SERVICE_TYPES.find((t) => t.id === selectedType)?.title || selectedType,
        plantLocation,
        contactName: contactName || 'Plant In-Charge',
        phone: contactPhone,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    } catch (err) {
      Alert.alert('Submission Failed', err?.message || 'Could not log service ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDialHotline = () => {
    Linking.openURL(`tel:${TECHNOPAC_COMPANY.hotlineRaw}`).catch(() => {
      Alert.alert('Error', 'Unable to initiate phone call.');
    });
  };

  const handleWhatsApp = () => {
    const text = encodeURIComponent(
      `Hello Technopac Service Desk, I need ${selectedType} support for machine: ${machineModel || 'Packaging Machine'} at ${plantLocation || 'our plant'}.`
    );
    Linking.openURL(`https://wa.me/91${TECHNOPAC_COMPANY.hotlineRaw}?text=${text}`).catch(() => {
      Alert.alert('Error', 'Unable to open WhatsApp.');
    });
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Hotline Alert Banner */}
      <View style={styles.emergencyBanner}>
        <View style={{ flex: 1 }}>
          <Text style={styles.emergencyTitle}>🚨 24/7 Machine Emergency Desk</Text>
          <Text style={styles.emergencySub}>Direct technical support for running lines across India & abroad.</Text>
        </View>
        <TouchableOpacity style={styles.callHotlineBtn} onPress={handleDialHotline}>
          <Text style={styles.callHotlineBtnText}>📞 {TECHNOPAC_COMPANY.hotline}</Text>
        </TouchableOpacity>
      </View>

      {/* Ticket Confirmation Card (When Submitted) */}
      {submittedTicket && (
        <View style={styles.ticketCard}>
          <View style={styles.ticketBadge}>
            <Text style={styles.ticketBadgeText}>SERVICE TICKET GENERATED</Text>
          </View>
          <Text style={styles.ticketNo}>{submittedTicket.ticketNo}</Text>
          <Text style={styles.ticketDetail}>
            Service: <Text style={styles.bold}>{submittedTicket.type}</Text>
          </Text>
          <Text style={styles.ticketDetail}>
            Location: <Text style={styles.bold}>{submittedTicket.plantLocation}</Text>
          </Text>
          <Text style={styles.ticketDetail}>
            Contact: <Text style={styles.bold}>{submittedTicket.contactName} ({submittedTicket.phone})</Text>
          </Text>
          <Text style={styles.ticketTime}>Logged at {submittedTicket.timestamp} • Lead engineer dispatched within 2 hours</Text>

          <View style={styles.ticketActionRow}>
            <TouchableOpacity style={styles.ticketCallBtn} onPress={handleDialHotline}>
              <Text style={styles.ticketBtnText}>📞 Call Desk</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.ticketWaBtn} onPress={handleWhatsApp}>
              <Text style={styles.ticketBtnText}>💬 WhatsApp Ticket</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Service Type Selector */}
      <Text style={styles.sectionTitle}>SELECT SERVICE REQUIREMENT</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.typeScroll}>
        {SERVICE_TYPES.map((t) => {
          const isSelected = selectedType === t.id;
          return (
            <TouchableOpacity
              key={t.id}
              style={[styles.typeCard, isSelected && styles.typeCardSelected]}
              onPress={() => setSelectedType(t.id)}
            >
              <Text style={styles.typeIcon}>{t.icon}</Text>
              <Text style={[styles.typeTitle, isSelected && styles.typeTitleSelected]}>{t.title}</Text>
              <Text style={styles.typeSla}>{t.sla}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Booking Form */}
      <View style={styles.formCard}>
        <Text style={styles.formHeading}>
          Book {SERVICE_TYPES.find((t) => t.id === selectedType)?.title}
        </Text>
        <Text style={styles.formSub}>
          {SERVICE_TYPES.find((t) => t.id === selectedType)?.desc}
        </Text>

        <Text style={styles.label}>Machine Model / Line Type</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. VFFS Multihead, Auger Filler, Ribbon Blender..."
          placeholderTextColor={theme.textMuted}
          value={machineModel}
          onChangeText={setMachineModel}
        />

        <View style={styles.row}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={styles.label}>Machine Serial No. (Optional)</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. TP-2023-412"
              placeholderTextColor={theme.textMuted}
              value={serialNo}
              onChangeText={setSerialNo}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Plant Location *</Text>
            <TextInput
              style={styles.input}
              placeholder="City, State"
              placeholderTextColor={theme.textMuted}
              value={plantLocation}
              onChangeText={setPlantLocation}
            />
          </View>
        </View>

        <View style={styles.row}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={styles.label}>Contact Name</Text>
            <TextInput
              style={styles.input}
              placeholder="Engineer / Manager"
              placeholderTextColor={theme.textMuted}
              value={contactName}
              onChangeText={setContactName}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Phone Number *</Text>
            <TextInput
              style={styles.input}
              placeholder="+91 98765 43210"
              keyboardType="phone-pad"
              placeholderTextColor={theme.textMuted}
              value={contactPhone}
              onChangeText={setContactPhone}
            />
          </View>
        </View>

        <Text style={styles.label}>Issue Description / Service Scope *</Text>
        <TextInput
          style={[styles.input, { height: 80, textAlignVertical: 'top' }]}
          placeholder="Describe symptoms, PLC error code, spare parts required, or AMC scope..."
          placeholderTextColor={theme.textMuted}
          multiline
          numberOfLines={4}
          value={description}
          onChangeText={setDescription}
        />

        <TouchableOpacity style={styles.submitBtn} onPress={handleSubmit}>
          <Text style={styles.submitBtnText}>Dispatch Service Request ➔</Text>
        </TouchableOpacity>
      </View>

      {/* AMC Packages Section */}
      <Text style={styles.sectionTitle}>ANNUAL MAINTENANCE CONTRACTS (AMC)</Text>
      <View style={styles.amcContainer}>
        {AMC_TIERS.map((tier) => (
          <View key={tier.name} style={[styles.amcCard, { borderTopColor: tier.color }]}>
            <Text style={[styles.amcName, { color: tier.color }]}>{tier.name}</Text>
            <Text style={styles.amcHighlight}>{tier.highlight}</Text>
            {tier.points.map((p, i) => (
              <Text key={i} style={styles.amcPoint}>• {p}</Text>
            ))}
          </View>
        ))}
      </View>

      {/* Service Hubs */}
      <View style={styles.hubsCard}>
        <Text style={styles.hubsTitle}>📍 Regional Service Hubs & Response Times</Text>
        <Text style={styles.hubItem}>• <Text style={styles.bold}>Coimbatore Works (HQ):</Text> Immediate engineer dispatch, master spares warehouse</Text>
        <Text style={styles.hubItem}>• <Text style={styles.bold}>Hyderabad Hub:</Text> Supporting Telangana & Andhra industrial clusters</Text>
        <Text style={styles.hubItem}>• <Text style={styles.bold}>Mysuru Hub:</Text> Rapid response for Karnataka food & pharma corridors</Text>
        <Text style={styles.hubItem}>• <Text style={styles.bold}>Overseas Support:</Text> China, Sri Lanka, Hong Kong, Kenya partners</Text>
      </View>
    </ScrollView>
  );
}

function getStyles(theme) {
  const isDark = theme.mode === 'dark';
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: isDark ? '#0B0F19' : '#F8FAFC',
    },
    content: {
      padding: 16,
      paddingBottom: 40,
    },
    emergencyBanner: {
      backgroundColor: '#DC2626',
      borderRadius: 14,
      padding: 14,
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 16,
      shadowColor: '#DC2626',
      shadowOpacity: 0.3,
      shadowRadius: 8,
      elevation: 4,
    },
    emergencyTitle: {
      color: '#fff',
      fontSize: 14,
      fontWeight: '900',
    },
    emergencySub: {
      color: 'rgba(255,255,255,0.9)',
      fontSize: 11,
      marginTop: 2,
    },
    callHotlineBtn: {
      backgroundColor: '#fff',
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
      marginLeft: 10,
    },
    callHotlineBtnText: {
      color: '#DC2626',
      fontSize: 11,
      fontWeight: '900',
    },
    ticketCard: {
      backgroundColor: isDark ? '#0F231D' : '#ECFDF5',
      borderColor: '#10B981',
      borderWidth: 1.5,
      borderRadius: 14,
      padding: 16,
      marginBottom: 16,
    },
    ticketBadge: {
      backgroundColor: '#10B981',
      alignSelf: 'flex-start',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
      marginBottom: 6,
    },
    ticketBadgeText: {
      color: '#fff',
      fontSize: 10,
      fontWeight: '900',
    },
    ticketNo: {
      fontSize: 20,
      fontWeight: '900',
      color: isDark ? '#34D399' : '#065F46',
      marginBottom: 6,
    },
    ticketDetail: {
      fontSize: 12,
      color: isDark ? '#D1D5DB' : '#374151',
      marginBottom: 3,
    },
    ticketTime: {
      fontSize: 11,
      color: isDark ? '#9CA3AF' : '#6B7280',
      marginTop: 6,
      fontStyle: 'italic',
    },
    ticketActionRow: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 12,
    },
    ticketCallBtn: {
      flex: 1,
      backgroundColor: '#059669',
      paddingVertical: 10,
      borderRadius: 10,
      alignItems: 'center',
    },
    ticketWaBtn: {
      flex: 1,
      backgroundColor: '#25D366',
      paddingVertical: 10,
      borderRadius: 10,
      alignItems: 'center',
    },
    ticketBtnText: {
      color: '#fff',
      fontSize: 12,
      fontWeight: '800',
    },
    sectionTitle: {
      fontSize: 12,
      fontWeight: '900',
      color: isDark ? '#9CA3AF' : '#64748B',
      letterSpacing: 0.8,
      marginBottom: 10,
      marginTop: 6,
    },
    typeScroll: {
      marginBottom: 16,
    },
    typeCard: {
      backgroundColor: isDark ? '#1E293B' : '#fff',
      borderColor: isDark ? '#334155' : '#E2E8F0',
      borderWidth: 1,
      borderRadius: 12,
      padding: 12,
      marginRight: 10,
      width: 140,
      alignItems: 'center',
    },
    typeCardSelected: {
      borderColor: '#0284C7',
      backgroundColor: isDark ? '#0C2A44' : '#E0F2FE',
      borderWidth: 2,
    },
    typeIcon: {
      fontSize: 24,
      marginBottom: 4,
    },
    typeTitle: {
      fontSize: 12,
      fontWeight: '700',
      color: isDark ? '#F1F5F9' : '#1E293B',
      textAlign: 'center',
    },
    typeTitleSelected: {
      color: '#0284C7',
    },
    typeSla: {
      fontSize: 10,
      fontWeight: '600',
      color: '#059669',
      marginTop: 4,
    },
    formCard: {
      backgroundColor: isDark ? '#1E293B' : '#fff',
      borderColor: isDark ? '#334155' : '#E2E8F0',
      borderWidth: 1,
      borderRadius: 16,
      padding: 16,
      marginBottom: 20,
    },
    formHeading: {
      fontSize: 16,
      fontWeight: '800',
      color: isDark ? '#F8FAFC' : '#0F172A',
    },
    formSub: {
      fontSize: 11,
      color: isDark ? '#94A3B8' : '#64748B',
      marginBottom: 14,
      marginTop: 2,
    },
    label: {
      fontSize: 11,
      fontWeight: '700',
      color: isDark ? '#CBD5E1' : '#475569',
      marginBottom: 4,
      marginTop: 8,
    },
    input: {
      backgroundColor: isDark ? '#0F172A' : '#F8FAFC',
      borderColor: isDark ? '#334155' : '#CBD5E1',
      borderWidth: 1,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      fontSize: 12,
      color: isDark ? '#F8FAFC' : '#0F172A',
    },
    row: {
      flexDirection: 'row',
    },
    submitBtn: {
      backgroundColor: '#0284C7',
      borderRadius: 12,
      paddingVertical: 12,
      alignItems: 'center',
      marginTop: 16,
    },
    submitBtnText: {
      color: '#fff',
      fontSize: 13,
      fontWeight: '900',
    },
    amcContainer: {
      gap: 10,
      marginBottom: 20,
    },
    amcCard: {
      backgroundColor: isDark ? '#1E293B' : '#fff',
      borderColor: isDark ? '#334155' : '#E2E8F0',
      borderWidth: 1,
      borderTopWidth: 4,
      borderRadius: 12,
      padding: 14,
    },
    amcName: {
      fontSize: 14,
      fontWeight: '900',
    },
    amcHighlight: {
      fontSize: 11,
      fontWeight: '700',
      color: isDark ? '#94A3B8' : '#64748B',
      marginBottom: 8,
      marginTop: 2,
    },
    amcPoint: {
      fontSize: 11,
      color: isDark ? '#CBD5E1' : '#475569',
      marginVertical: 1,
    },
    hubsCard: {
      backgroundColor: isDark ? '#1E293B' : '#F1F5F9',
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: isDark ? '#334155' : '#CBD5E1',
    },
    hubsTitle: {
      fontSize: 12,
      fontWeight: '800',
      color: isDark ? '#F8FAFC' : '#0F172A',
      marginBottom: 8,
    },
    hubItem: {
      fontSize: 11,
      color: isDark ? '#CBD5E1' : '#475569',
      marginVertical: 2,
      lineHeight: 16,
    },
    bold: {
      fontWeight: '700',
      color: isDark ? '#F8FAFC' : '#0F172A',
    },
  });
}
