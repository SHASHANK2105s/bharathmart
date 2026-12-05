import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Linking,
  Alert,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { TECHNOPAC_COMPANY, TURNKEY_CONFIGURATOR } from '../data/technopacData';

export default function TurnkeyLineScreen({ navigation }) {
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [selectedIndustry, setSelectedIndustry] = useState('food');
  const [materialState, setMaterialState] = useState('powder');
  const [format, setFormat] = useState('vffs');
  const [targetBpm, setTargetBpm] = useState(60);

  const stages = [
    { name: '1. Material Intake & Storage', equipment: 'Sanitary Storage Silo + Dust Collector', tag: 'STATION 01' },
    {
      name: '2. Precision Processing & Mixing',
      equipment: materialState === 'powder' ? 'Double Helical Ribbon Blender (TP-RB-1000L)' : 'Jacketed Homogenizer Reaction Vessel',
      tag: 'STATION 02',
    },
    {
      name: '3. Incline Material Transfer',
      equipment: materialState === 'powder' ? 'Sanitary Z-Bucket Elevator (TP-ZE-400)' : 'Positive Displacement Lobe Pump',
      tag: 'STATION 03',
    },
    {
      name: '4. Primary Dosing & Packaging',
      equipment: format === 'vffs'
        ? 'High-Speed Servo VFFS (TP-VFFS-100S) + Auger Filler'
        : format === 'bottle'
        ? 'Rotary Liquid Piston Monoblock Bottling Loop'
        : 'Heavy-Duty Open Mouth Bagging System (TP-OM-50)',
      tag: 'STATION 04',
    },
    {
      name: '5. Quality Assurance & Inspection',
      equipment: 'Dynamic High-Speed Checkweigher (TP-CW-500) + DSP Metal Detector',
      tag: 'STATION 05',
    },
    {
      name: '6. End-of-Line Secondary Packaging',
      equipment: 'Robotic Pick & Place Case Packer (TP-RP-CASE) + Auto Flap Taper',
      tag: 'STATION 06',
    },
  ];

  function handleCallHotline() {
    Linking.openURL(`tel:${TECHNOPAC_COMPANY.hotlineRaw}`).catch(() => {
      Alert.alert('Error', 'Unable to initiate telephone call on this device.');
    });
  }

  function handleWhatsappHotline() {
    const text = encodeURIComponent(
      `Hello Technopac Engineering Desk,\nI would like an automated turnkey line consultation for:\n• Industry: ${selectedIndustry.toUpperCase()}\n• Format: ${format.toUpperCase()}\n• Speed: ${targetBpm} BPM\n• Plant Location: India\nPlease connect me with a senior application engineer.`
    );
    Linking.openURL(`https://wa.me/91${TECHNOPAC_COMPANY.hotlineRaw}?text=${text}`).catch(() => {
      Alert.alert('WhatsApp Error', 'WhatsApp does not appear to be installed on this device.');
    });
  }

  function handleProceedToRfq() {
    const prefilledTitle = `Turnkey Automated ${selectedIndustry.toUpperCase()} ${format.toUpperCase()} Packaging Line (${targetBpm} BPM)`;
    const prefilledDesc = `Requirement for complete turnkey automated processing and packaging plant:\n\n• Industry: ${selectedIndustry}\n• Material State: ${materialState}\n• Container Format: ${format}\n• Target Output Speed: ${targetBpm} BPM / Units\n• Line Scope: Multi-stage integrated system with SCADA controls, FAT staging at Coimbatore plant, and site commissioning.`;

    navigation.navigate('PostRfq', {
      initialTitle: prefilledTitle,
      initialDescription: prefilledDesc,
      initialCategory: 'turnkey-projects',
    });
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Header Banner */}
      <View style={styles.heroBox}>
        <Text style={styles.heroBadge}>TECHNOPAC TURNKEY ENGINEERING</Text>
        <Text style={styles.heroTitle}>Multi-Stage Automated Packaging Line Configurator</Text>
        <Text style={styles.heroDesc}>
          Simulate complete automated packaging plants engineered to Technopac’s Coimbatore benchmark.
        </Text>
        <View style={styles.statsRow}>
          <View style={styles.statPill}><Text style={styles.statText}>⚡ 25+ Years</Text></View>
          <View style={styles.statPill}><Text style={styles.statText}>🏭 500+ Plants</Text></View>
          <View style={styles.statPill}><Text style={styles.statText}>🛡️ ISO 9001 & CE</Text></View>
        </View>
      </View>

      {/* Step 1: Industry */}
      <View style={styles.card}>
        <Text style={styles.stepTitle}>Step 1: Select Industry Sector</Text>
        <View style={styles.optionsGrid}>
          {TURNKEY_CONFIGURATOR.industries.map((ind) => (
            <TouchableOpacity
              key={ind.id}
              style={[styles.optionBtn, selectedIndustry === ind.id && styles.optionBtnActive]}
              onPress={() => setSelectedIndustry(ind.id)}
            >
              <Text style={styles.optionIcon}>{ind.icon}</Text>
              <Text style={[styles.optionText, selectedIndustry === ind.id && styles.optionTextActive]}>
                {ind.name}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Step 2: Material State */}
      <View style={styles.card}>
        <Text style={styles.stepTitle}>Step 2: Material Physical State</Text>
        <View style={styles.pillsRow}>
          {[
            { id: 'powder', label: 'Dry Powder / Spices' },
            { id: 'granules', label: 'Free Granules' },
            { id: 'liquid', label: 'Liquid / Syrup' },
            { id: 'bulk', label: 'Agro / Coir Bulk' },
          ].map((item) => (
            <TouchableOpacity
              key={item.id}
              style={[styles.pillBtn, materialState === item.id && styles.pillBtnActive]}
              onPress={() => setMaterialState(item.id)}
            >
              <Text style={[styles.pillText, materialState === item.id && styles.pillTextActive]}>
                {item.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Step 3: Packaging Format */}
      <View style={styles.card}>
        <Text style={styles.stepTitle}>Step 3: Primary Packaging Format</Text>
        <View style={styles.optionsList}>
          {TURNKEY_CONFIGURATOR.formats.map((fmt) => (
            <TouchableOpacity
              key={fmt.id}
              style={[styles.formatRow, format === fmt.id && styles.formatRowActive]}
              onPress={() => setFormat(fmt.id)}
            >
              <View style={styles.radioOuter}>
                {format === fmt.id && <View style={styles.radioInner} />}
              </View>
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={[styles.formatTitle, format === fmt.id && styles.formatTitleActive]}>
                  {fmt.name}
                </Text>
                <Text style={styles.formatSub}>Operating range: {fmt.speedRange}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Step 4: Line Stages Simulation */}
      <View style={styles.card}>
        <View style={styles.stageHeader}>
          <Text style={styles.stepTitle}>Simulated 6-Stage Line Architecture</Text>
          <Text style={styles.stageSub}>Autonomous synchronized SCADA loop</Text>
        </View>

        {stages.map((stg, idx) => (
          <View key={idx} style={styles.stageCard}>
            <View style={styles.stageTop}>
              <Text style={styles.stageTag}>{stg.tag}</Text>
              <Text style={styles.stageStatus}>SYNC OK</Text>
            </View>
            <Text style={styles.stageName}>{stg.name}</Text>
            <Text style={styles.stageEquipment}>{stg.equipment}</Text>
          </View>
        ))}
      </View>

      {/* Action Buttons */}
      <TouchableOpacity style={styles.primaryCta} onPress={handleProceedToRfq}>
        <Text style={styles.primaryCtaText}>📝 Request Turnkey Line Quotation ➔</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.secondaryRoiCta}
        onPress={() => navigation.navigate('RoiCalculator')}
      >
        <Text style={styles.secondaryRoiCtaText}>📊 Calculate Line Payback & ROI ➔</Text>
      </TouchableOpacity>

      <View style={styles.hotlineRow}>
        <TouchableOpacity style={styles.callBtn} onPress={handleCallHotline}>
          <Text style={styles.callBtnText}>📞 Call {TECHNOPAC_COMPANY.hotline}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.whatsappBtn} onPress={handleWhatsappHotline}>
          <Text style={styles.whatsappBtnText}>💬 WhatsApp Hotline</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function getStyles(theme) {
  const isDark = theme === 'dark' || theme?.isDark === true || theme?.bg === '#0B1220' || theme?.bg === '#0F172A';
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: isDark ? '#0B1528' : '#F8FAFC',
    },
    content: {
      padding: 16,
      paddingBottom: 40,
    },
    heroBox: {
      backgroundColor: '#0B1528',
      borderRadius: 14,
      padding: 18,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: '#059669',
    },
    heroBadge: {
      color: '#34D399',
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 1,
      marginBottom: 6,
    },
    heroTitle: {
      color: '#FFFFFF',
      fontSize: 20,
      fontWeight: '800',
      lineHeight: 26,
      marginBottom: 6,
    },
    heroDesc: {
      color: '#94A3B8',
      fontSize: 12,
      lineHeight: 18,
      marginBottom: 12,
    },
    statsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    statPill: {
      backgroundColor: 'rgba(5, 150, 105, 0.2)',
      paddingVertical: 4,
      paddingHorizontal: 10,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: '#059669',
    },
    statText: {
      color: '#A7F3D0',
      fontSize: 11,
      fontWeight: '700',
    },
    card: {
      backgroundColor: isDark ? '#131F37' : '#FFFFFF',
      borderRadius: 12,
      padding: 16,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: isDark ? '#1E293B' : '#E2E8F0',
    },
    stepTitle: {
      fontSize: 14,
      fontWeight: '800',
      color: isDark ? '#FFFFFF' : '#0F172A',
      marginBottom: 12,
    },
    optionsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    optionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: isDark ? '#334155' : '#CBD5E1',
      backgroundColor: isDark ? '#1E293B' : '#F1F5F9',
      marginBottom: 4,
    },
    optionBtnActive: {
      borderColor: '#059669',
      backgroundColor: 'rgba(5, 150, 105, 0.15)',
    },
    optionIcon: {
      fontSize: 16,
      marginRight: 6,
    },
    optionText: {
      fontSize: 12,
      fontWeight: '600',
      color: isDark ? '#CBD5E1' : '#334155',
    },
    optionTextActive: {
      color: '#059669',
      fontWeight: '800',
    },
    pillsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    pillBtn: {
      paddingVertical: 7,
      paddingHorizontal: 12,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: isDark ? '#334155' : '#CBD5E1',
      backgroundColor: isDark ? '#1E293B' : '#F8FAFC',
    },
    pillBtnActive: {
      borderColor: '#0284C7',
      backgroundColor: 'rgba(2, 132, 199, 0.15)',
    },
    pillText: {
      fontSize: 12,
      fontWeight: '600',
      color: isDark ? '#94A3B8' : '#475569',
    },
    pillTextActive: {
      color: '#0284C7',
      fontWeight: '800',
    },
    optionsList: {
      gap: 10,
    },
    formatRow: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: isDark ? '#334155' : '#E2E8F0',
      backgroundColor: isDark ? '#1E293B' : '#F8FAFC',
    },
    formatRowActive: {
      borderColor: '#059669',
      backgroundColor: 'rgba(5, 150, 105, 0.08)',
    },
    radioOuter: {
      width: 18,
      height: 18,
      borderRadius: 9,
      borderWidth: 2,
      borderColor: '#059669',
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioInner: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: '#059669',
    },
    formatTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: isDark ? '#FFFFFF' : '#0F172A',
    },
    formatTitleActive: {
      color: '#059669',
    },
    formatSub: {
      fontSize: 11,
      color: isDark ? '#94A3B8' : '#64748B',
      marginTop: 2,
    },
    stageHeader: {
      marginBottom: 12,
    },
    stageSub: {
      fontSize: 11,
      color: '#059669',
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    stageCard: {
      padding: 12,
      borderRadius: 8,
      borderLeftWidth: 3,
      borderLeftColor: '#059669',
      backgroundColor: isDark ? '#1E293B' : '#F8FAFC',
      marginBottom: 8,
      borderWidth: 1,
      borderColor: isDark ? '#334155' : '#E2E8F0',
    },
    stageTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 4,
    },
    stageTag: {
      fontSize: 10,
      fontWeight: '800',
      color: '#059669',
      letterSpacing: 0.5,
    },
    stageStatus: {
      fontSize: 9,
      fontWeight: '800',
      color: '#34D399',
      backgroundColor: 'rgba(5, 150, 105, 0.2)',
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
    },
    stageName: {
      fontSize: 13,
      fontWeight: '800',
      color: isDark ? '#F1F5F9' : '#0F172A',
    },
    stageEquipment: {
      fontSize: 11,
      color: isDark ? '#94A3B8' : '#64748B',
      marginTop: 2,
      fontWeight: '500',
    },
    primaryCta: {
      backgroundColor: '#059669',
      paddingVertical: 14,
      borderRadius: 10,
      alignItems: 'center',
      marginBottom: 12,
      shadowColor: '#059669',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 6,
      elevation: 4,
    },
    primaryCtaText: {
      color: '#FFFFFF',
      fontSize: 15,
      fontWeight: '800',
    },
    secondaryRoiCta: {
      backgroundColor: isDark ? '#1E1B4B' : '#EEF2FF',
      borderColor: '#6366F1',
      borderWidth: 1.5,
      paddingVertical: 12,
      borderRadius: 10,
      alignItems: 'center',
      marginBottom: 12,
    },
    secondaryRoiCtaText: {
      color: isDark ? '#A5B4FC' : '#4F46E5',
      fontSize: 14,
      fontWeight: '800',
    },
    hotlineRow: {
      flexDirection: 'row',
      gap: 10,
    },
    callBtn: {
      flex: 1,
      backgroundColor: isDark ? '#1E293B' : '#0F172A',
      paddingVertical: 12,
      borderRadius: 8,
      alignItems: 'center',
    },
    callBtnText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '700',
    },
    whatsappBtn: {
      flex: 1,
      backgroundColor: '#25D366',
      paddingVertical: 12,
      borderRadius: 8,
      alignItems: 'center',
    },
    whatsappBtnText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '700',
    },
  });
}
