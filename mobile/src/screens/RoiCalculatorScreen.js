import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  Linking,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';

const PRESETS = [
  {
    id: 'vffs-multihead',
    name: 'High-Speed Continuous VFFS Line',
    targetPacksPerMin: 100,
    typicalReplacedLabor: 6,
    avgMachineCost: 1800000, // ₹18 Lakh
    powerKw: 4.5,
    description: 'Replaces manual weighing, bag forming, and pouch sealing for snacks, grains & spices.',
  },
  {
    id: 'auger-powder',
    name: 'Precision Servo Auger Powder Line',
    targetPacksPerMin: 50,
    typicalReplacedLabor: 5,
    avgMachineCost: 1400000, // ₹14 Lakh
    powerKw: 3.8,
    description: 'Cleanroom negative-pressure powder dosing for flour, protein, and chemicals.',
  },
  {
    id: 'liquid-bottling',
    name: 'Rotary Ghee & Liquid Bottling Monoblock',
    targetPacksPerMin: 60,
    typicalReplacedLabor: 8,
    avgMachineCost: 2400000, // ₹24 Lakh
    powerKw: 6.2,
    description: 'Automated bottle rinsing, piston filling, nitrogen purge, and chuck capping.',
  },
  {
    id: 'case-packer',
    name: 'End-of-Line Delta Case Packer & Taper',
    targetPacksPerMin: 25,
    typicalReplacedLabor: 10,
    avgMachineCost: 3200000, // ₹32 Lakh
    powerKw: 7.5,
    description: 'High-speed robotic carton erecting, top/bottom tape sealing, and palletizing.',
  },
];

export default function RoiCalculatorScreen({ navigation }) {
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [selectedPresetId, setSelectedPresetId] = useState('vffs-multihead');
  const [workersPerShift, setWorkersPerShift] = useState('6');
  const [monthlyWage, setMonthlyWage] = useState('18000');
  const [shiftsPerDay, setShiftsPerDay] = useState(2);
  const [materialWastageCost, setMaterialWastageCost] = useState('25000'); // Monthly manual scrap/loss

  const selectedPreset = useMemo(
    () => PRESETS.find((p) => p.id === selectedPresetId) || PRESETS[0],
    [selectedPresetId]
  );

  const metrics = useMemo(() => {
    const workers = Math.max(1, parseInt(workersPerShift, 10) || 1);
    const wage = Math.max(5000, parseInt(monthlyWage, 10) || 15000);
    const shifts = Math.max(1, shiftsPerDay);
    const monthlyScrap = Math.max(0, parseInt(materialWastageCost, 10) || 0);

    const totalWorkers = workers * shifts;
    const monthlyLaborCost = totalWorkers * wage;
    const annualLaborCost = monthlyLaborCost * 12;

    // Machine saves ~85% of manual packaging labor + 75% of film scrap
    const annualLaborSavings = annualLaborCost * 0.85;
    const annualMaterialSavings = monthlyScrap * 12 * 0.75;
    const totalAnnualSavings = annualLaborSavings + annualMaterialSavings;

    const machineCost = selectedPreset.avgMachineCost;
    const paybackMonths = totalAnnualSavings > 0
      ? Number(((machineCost / totalAnnualSavings) * 12).toFixed(1))
      : 12.0;

    const fiveYearNetRoi = (totalAnnualSavings * 5) - machineCost;

    return {
      totalWorkers,
      annualLaborSavings,
      annualMaterialSavings,
      totalAnnualSavings,
      paybackMonths,
      fiveYearNetRoi,
    };
  }, [selectedPreset, workersPerShift, monthlyWage, shiftsPerDay, materialWastageCost]);

  function handleSelectPreset(preset) {
    setSelectedPresetId(preset.id);
    setWorkersPerShift(preset.typicalReplacedLabor.toString());
  }

  function handleRequestQuotation() {
    navigation.navigate('PostRfq', {
      prefilledTitle: `Turnkey Quote: ${selectedPreset.name}`,
      prefilledCategory: 'Packaging Machinery',
      prefilledSpecs: `Estimated Speed: ${selectedPreset.targetPacksPerMin} PPM, Target Shifts: ${shiftsPerDay}, Payback: ${metrics.paybackMonths} Months`,
    });
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      {/* Header Banner */}
      <View style={styles.heroBanner}>
        <Text style={styles.heroBadge}>⚡ COIMBATORE WORKS ENGINEERING TOOLS</Text>
        <Text style={styles.heroTitle}>Packaging Automation ROI & Payback Estimator</Text>
        <Text style={styles.heroSub}>
          Calculate quantifiable labor savings, output multipliers, and investment recovery time for Technopac industrial machinery lines.
        </Text>
      </View>

      {/* Preset Selector */}
      <Text style={styles.sectionTitle}>1. Select Target Packaging Machine Line</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.presetScroll}>
        {PRESETS.map((p) => {
          const isSelected = p.id === selectedPresetId;
          return (
            <TouchableOpacity
              key={p.id}
              style={[styles.presetCard, isSelected && styles.presetCardActive]}
              onPress={() => handleSelectPreset(p)}
              activeOpacity={0.8}
            >
              <Text style={[styles.presetName, isSelected && styles.presetNameActive]}>{p.name}</Text>
              <Text style={styles.presetSpeed}>{p.targetPacksPerMin} Packs / Min</Text>
              <Text style={styles.presetPrice}>Est. ₹{(p.avgMachineCost / 100000).toFixed(1)} Lakh</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Operational Inputs */}
      <View style={styles.inputsCard}>
        <Text style={styles.sectionTitle}>2. Your Current Factory Production Parameters</Text>

        <View style={styles.inputRow}>
          <View style={{ flex: 1, marginRight: 10 }}>
            <Text style={styles.inputLabel}>Manual Workers / Shift</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={workersPerShift}
              onChangeText={setWorkersPerShift}
              placeholder="e.g. 6"
              placeholderTextColor={theme.textMuted}
            />
          </View>

          <View style={{ flex: 1 }}>
            <Text style={styles.inputLabel}>Avg. Monthly Wage (₹)</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={monthlyWage}
              onChangeText={setMonthlyWage}
              placeholder="e.g. 18000"
              placeholderTextColor={theme.textMuted}
            />
          </View>
        </View>

        {/* Operating Shifts Radio */}
        <Text style={[styles.inputLabel, { marginTop: 12 }]}>Operating Shifts / Day</Text>
        <View style={styles.shiftSelector}>
          {[1, 2, 3].map((s) => (
            <TouchableOpacity
              key={s}
              style={[styles.shiftBtn, shiftsPerDay === s && styles.shiftBtnActive]}
              onPress={() => setShiftsPerDay(s)}
            >
              <Text style={[styles.shiftBtnText, shiftsPerDay === s && styles.shiftBtnTextActive]}>
                {s} Shift{s > 1 ? 's' : ''} ({s * 8} Hours)
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={{ marginTop: 12 }}>
          <Text style={styles.inputLabel}>Current Monthly Film/Product Scrap Loss (₹)</Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            value={materialWastageCost}
            onChangeText={setMaterialWastageCost}
            placeholder="e.g. 25000"
            placeholderTextColor={theme.textMuted}
          />
        </View>
      </View>

      {/* ROI & Payback Highlights Card */}
      <View style={styles.resultsCard}>
        <Text style={styles.resultsHeader}>📊 Quantifiable Financial Impact</Text>

        <View style={styles.kpiRow}>
          <View style={styles.kpiBox}>
            <Text style={styles.kpiLabel}>Payback Period</Text>
            <Text style={styles.kpiValueHighlight}>{metrics.paybackMonths} Months</Text>
            <Text style={styles.kpiSub}>Full capital recovery</Text>
          </View>

          <View style={styles.kpiBox}>
            <Text style={styles.kpiLabel}>Annual Savings</Text>
            <Text style={styles.kpiValue}>₹{Math.round(metrics.totalAnnualSavings).toLocaleString('en-IN')}</Text>
            <Text style={styles.kpiSub}>Labor & scrap savings</Text>
          </View>
        </View>

        <View style={styles.breakdownList}>
          <View style={styles.breakdownItem}>
            <Text style={styles.breakdownText}>Direct Annual Labor Savings:</Text>
            <Text style={styles.breakdownNumber}>₹{Math.round(metrics.annualLaborSavings).toLocaleString('en-IN')}</Text>
          </View>
          <View style={styles.breakdownItem}>
            <Text style={styles.breakdownText}>Reduced Packaging Scrap & Spillage:</Text>
            <Text style={styles.breakdownNumber}>₹{Math.round(metrics.annualMaterialSavings).toLocaleString('en-IN')}</Text>
          </View>
          <View style={styles.breakdownItem}>
            <Text style={styles.breakdownText}>5-Year Cumulative Net Profit Added:</Text>
            <Text style={[styles.breakdownNumber, { color: '#10B981', fontWeight: '800' }]}>
              +₹{Math.round(metrics.fiveYearNetRoi).toLocaleString('en-IN')}
            </Text>
          </View>
        </View>

        {/* Action CTAs */}
        <TouchableOpacity style={styles.proposalBtn} onPress={handleRequestQuotation} activeOpacity={0.88}>
          <Text style={styles.proposalBtnText}>📄 Request Official Technopac Commercial Proposal ➔</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.callEngineerBtn}
          onPress={() => Linking.openURL('tel:+919843262378')}
          activeOpacity={0.88}
        >
          <Text style={styles.callEngineerBtnText}>📞 Consult Chief Engineer (+91 98432 62378)</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.bg,
    },
    heroBanner: {
      backgroundColor: '#0F172A',
      padding: 16,
      borderRadius: 14,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: '#10B98144',
    },
    heroBadge: {
      color: '#10B981',
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.8,
      marginBottom: 6,
    },
    heroTitle: {
      color: '#ffffff',
      fontSize: 18,
      fontWeight: '800',
      marginBottom: 6,
    },
    heroSub: {
      color: '#94A3B8',
      fontSize: 12,
      lineHeight: 18,
    },
    sectionTitle: {
      color: theme.text,
      fontSize: 14,
      fontWeight: '700',
      marginBottom: 10,
    },
    presetScroll: {
      marginBottom: 16,
    },
    presetCard: {
      backgroundColor: theme.card,
      width: 170,
      padding: 12,
      borderRadius: 12,
      marginRight: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    presetCardActive: {
      borderColor: '#10B981',
      backgroundColor: '#064E3B22',
    },
    presetName: {
      color: theme.text,
      fontSize: 12,
      fontWeight: '700',
      marginBottom: 4,
    },
    presetNameActive: {
      color: '#10B981',
    },
    presetSpeed: {
      color: theme.textMuted,
      fontSize: 11,
      marginBottom: 2,
    },
    presetPrice: {
      color: '#10B981',
      fontSize: 11,
      fontWeight: '700',
    },
    inputsCard: {
      backgroundColor: theme.card,
      padding: 14,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: 16,
    },
    inputRow: {
      flexDirection: 'row',
    },
    inputLabel: {
      color: theme.textMuted,
      fontSize: 11,
      fontWeight: '600',
      marginBottom: 6,
    },
    input: {
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 8,
      color: theme.text,
      paddingHorizontal: 10,
      paddingVertical: 8,
      fontSize: 13,
    },
    shiftSelector: {
      flexDirection: 'row',
      gap: 6,
    },
    shiftBtn: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
    },
    shiftBtnActive: {
      backgroundColor: '#10B981',
      borderColor: '#10B981',
    },
    shiftBtnText: {
      color: theme.textMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    shiftBtnTextActive: {
      color: '#ffffff',
      fontWeight: '800',
    },
    resultsCard: {
      backgroundColor: theme.surface,
      borderRadius: 14,
      padding: 16,
      borderWidth: 1,
      borderColor: '#10B98166',
    },
    resultsHeader: {
      fontSize: 15,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 12,
    },
    kpiRow: {
      flexDirection: 'row',
      gap: 10,
      marginBottom: 14,
    },
    kpiBox: {
      flex: 1,
      backgroundColor: theme.card,
      padding: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
    },
    kpiLabel: {
      fontSize: 11,
      color: theme.textMuted,
      fontWeight: '600',
      marginBottom: 4,
    },
    kpiValueHighlight: {
      fontSize: 18,
      fontWeight: '800',
      color: '#10B981',
      marginBottom: 2,
    },
    kpiValue: {
      fontSize: 16,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 2,
    },
    kpiSub: {
      fontSize: 9,
      color: theme.textMuted,
    },
    breakdownList: {
      backgroundColor: theme.card,
      borderRadius: 8,
      padding: 10,
      gap: 6,
      marginBottom: 14,
    },
    breakdownItem: {
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    breakdownText: {
      fontSize: 11,
      color: theme.textMuted,
    },
    breakdownNumber: {
      fontSize: 11,
      color: theme.text,
      fontWeight: '600',
    },
    proposalBtn: {
      backgroundColor: '#10B981',
      paddingVertical: 12,
      borderRadius: 10,
      alignItems: 'center',
      marginBottom: 8,
    },
    proposalBtnText: {
      color: '#ffffff',
      fontWeight: '800',
      fontSize: 12.5,
    },
    callEngineerBtn: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      paddingVertical: 10,
      borderRadius: 10,
      alignItems: 'center',
    },
    callEngineerBtnText: {
      color: theme.blue,
      fontWeight: '700',
      fontSize: 12,
    },
  });
}
