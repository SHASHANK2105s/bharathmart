import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  Alert,
  Linking,
  Modal,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';
import { ChevronRightIcon } from '../components/AppIcons';

const OPENINGS = [
  {
    id: 'job-welder',
    title: 'TIG / MIG Precision Welder',
    dept: 'Plant Fabrication & Assembly',
    location: 'Coimbatore, TN (Saravanampatti Facility)',
    type: 'Full-Time',
    experience: '3–6 Years',
    salary: '₹28,000 – ₹42,000 / month',
    summary: 'Sanitary orbital & TIG welding for SS316L and SS304 food-grade / pharma liquid filling and powder blending vessels.',
    responsibilities: [
      'Precision TIG argon welding of SS316L pressure vessels and blenders',
      'Mirror-finish grinding and passivated seam finishing (Ra < 0.4 µm)',
      'Adherence to ISO 9001:2015 fabrication tolerances and FAT pressure tests',
    ],
  },
  {
    id: 'job-cnc',
    title: 'CNC Fiber Laser & Press Brake Operator',
    dept: 'Machine Shop & Sheet Metal',
    location: 'Coimbatore, TN',
    type: 'Full-Time',
    experience: '2–5 Years',
    salary: '₹26,000 – ₹38,000 / month',
    summary: 'Operate 4kW Fiber Laser cutting table and multi-axis CNC bending press for packaging machine chassis and guard enclosures.',
    responsibilities: [
      'Sheet nesting with CypCut / Lantek software for minimum scrap ratio',
      'Precision air and bottom-die bending with ±0.2mm angle tolerance',
      'Preventive daily maintenance of laser optics and hydraulic cylinders',
    ],
  },
  {
    id: 'job-plc',
    title: 'PLC Automation & Motion Control Engineer',
    dept: 'Electrical Engineering & R&D',
    location: 'Coimbatore / Regional Field Travel',
    type: 'Full-Time',
    experience: '3–7 Years',
    salary: '₹45,000 – ₹75,000 / month',
    summary: 'Programming, motion tuning, and HMI development for high-speed continuous VFFS machines, multihead weighers, and SCADA bottling lines.',
    responsibilities: [
      'PLC ladder & structured text programming for Siemens S7-1500 / Omron / Delta',
      'Multi-axis brushless servo motion tuning (VFFS jaw timing, auger indexing)',
      'SCADA system integration with 21 CFR Part 11 audit trails for pharma lines',
      'On-site FAT commissioning and customer operator SOP training',
    ],
  },
  {
    id: 'job-sales',
    title: 'Technical Sales & Turnkey Project Engineer',
    dept: 'Commercial Engineering',
    location: 'Hyderabad / Mysuru / Coimbatore',
    type: 'Full-Time',
    experience: '2–6 Years',
    salary: '₹35,000 – ₹60,000 + Sales Incentives',
    summary: 'Drive B2B capital machinery sales across Food, Chemical, Pharma, and FMCG sectors with layout planning and commercial proposals.',
    responsibilities: [
      'Evaluate client packaging substrate, throughput (BPM/tons), and plant layout',
      'Prepare turnkey budgetary techno-commercial quotations and P&ID diagrams',
      'Client liaison from initial inquiry through Coimbatore FAT sign-off',
    ],
  },
];

export default function CareersScreen() {
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [selectedJob, setSelectedJob] = useState(null);
  const [applicantName, setApplicantName] = useState('');
  const [applicantPhone, setApplicantPhone] = useState('');
  const [applicantEmail, setApplicantEmail] = useState('');
  const [experienceYears, setExperienceYears] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  function handleOpenApply(job) {
    setSelectedJob(job);
    setSubmitted(false);
  }

  async function handleSubmitApplication() {
    if (!applicantName.trim() || !applicantPhone.trim() || !applicantEmail.trim()) {
      Alert.alert('Required Fields', 'Please enter your Name, Phone Number, and Email Address.');
      return;
    }
    setSubmitting(true);
    try {
      await api.submitPublicIntake({
        name: applicantName.trim(),
        email: applicantEmail.trim(),
        phone: applicantPhone.trim(),
        subject: `Career Application: ${selectedJob?.title || 'Industrial Operations'}`,
        message: notes.trim() || `Interested in ${selectedJob?.title || 'Technopac Works opening'}.`,
        source: 'CAREERS_APPLICATION',
        jobId: selectedJob?.id,
        experience: experienceYears.trim() || undefined,
      });
      setSubmitted(true);
    } catch (err) {
      Alert.alert('Submission Failed', err?.message || 'Unable to submit application right now.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleCallHR() {
    Linking.openURL('tel:+919843262378').catch(() => {
      Alert.alert('Unable to dial', 'Call HR directly at +91 98432 62378');
    });
  }

  function handleEmailHR() {
    Linking.openURL('mailto:careers@technopac.net?subject=Job%20Inquiry%20BharathMart').catch(() => {
      Alert.alert('Email', 'Send your CV to careers@technopac.net');
    });
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 16 }}>
      {/* Hero Banner */}
      <View style={styles.heroBanner}>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>⚙️ COIMBATORE WORKS HIRING</Text>
        </View>
        <Text style={styles.heroTitle}>Build Industrial Packaging Automation</Text>
        <Text style={styles.heroSub}>
          Join Technopac &amp; BharathMart at our 50,000+ sq. ft. precision engineering facility in Coimbatore, Tamil Nadu.
        </Text>

        <View style={styles.heroStats}>
          <View style={styles.heroStatItem}>
            <Text style={styles.heroStatNum}>25+</Text>
            <Text style={styles.heroStatLabel}>Years OEM</Text>
          </View>
          <View style={styles.heroStatItem}>
            <Text style={styles.heroStatNum}>500+</Text>
            <Text style={styles.heroStatLabel}>Plants Live</Text>
          </View>
          <View style={styles.heroStatItem}>
            <Text style={styles.heroStatNum}>100%</Text>
            <Text style={styles.heroStatLabel}>Make in India</Text>
          </View>
        </View>
      </View>

      {/* Quick HR Hotline */}
      <View style={styles.hotlineCard}>
        <View style={{ flex: 1 }}>
          <Text style={styles.hotlineTitle}>Direct Recruitment Desk</Text>
          <Text style={styles.hotlineText}>Have questions about open roles or relocation?</Text>
        </View>
        <TouchableOpacity style={styles.callButton} onPress={handleCallHR}>
          <Text style={styles.callButtonText}>📞 Call HR</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.sectionTitle}>Active Engineering & Plant Openings ({OPENINGS.length})</Text>

      {OPENINGS.map((job) => (
        <View key={job.id} style={styles.jobCard}>
          <View style={styles.jobHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.jobTitle}>{job.title}</Text>
              <Text style={styles.jobDept}>{job.dept} • {job.location}</Text>
            </View>
            <View style={styles.typePill}>
              <Text style={styles.typePillText}>{job.type}</Text>
            </View>
          </View>

          <Text style={styles.jobSummary}>{job.summary}</Text>

          <View style={styles.jobMetaRow}>
            <View style={styles.jobMetaBadge}>
              <Text style={styles.jobMetaText}>⏳ Exp: {job.experience}</Text>
            </View>
            <View style={styles.jobMetaBadge}>
              <Text style={styles.jobMetaText}>💰 {job.salary}</Text>
            </View>
          </View>

          <View style={styles.respBox}>
            <Text style={styles.respHeader}>Key Responsibilities:</Text>
            {job.responsibilities.map((r, idx) => (
              <Text key={idx} style={styles.respItem}>• {r}</Text>
            ))}
          </View>

          <TouchableOpacity style={styles.applyButton} onPress={() => handleOpenApply(job)}>
            <Text style={styles.applyButtonText}>Apply for this Role ➔</Text>
          </TouchableOpacity>
        </View>
      ))}

      {/* Modal for Application Submission */}
      <Modal visible={!!selectedJob} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Apply: {selectedJob?.title}</Text>
              <TouchableOpacity onPress={() => setSelectedJob(null)}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>

            {submitted ? (
              <View style={styles.successBox}>
                <Text style={{ fontSize: 40, marginBottom: 10 }}>🎉</Text>
                <Text style={styles.successTitle}>Application Registered!</Text>
                <Text style={styles.successSub}>
                  Thank you {applicantName}. Our Technical HR desk in Coimbatore will review your profile and reach out at {applicantPhone} within 48 business hours.
                </Text>
                <TouchableOpacity style={styles.doneBtn} onPress={() => setSelectedJob(null)}>
                  <Text style={styles.doneBtnText}>Close Window</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 420 }}>
                <Text style={styles.inputLabel}>Full Name *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. Ramesh Kumar"
                  placeholderTextColor={theme.textMuted}
                  value={applicantName}
                  onChangeText={setApplicantName}
                />

                <Text style={styles.inputLabel}>Mobile Phone (WhatsApp) *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. 9843262378"
                  placeholderTextColor={theme.textMuted}
                  keyboardType="phone-pad"
                  value={applicantPhone}
                  onChangeText={setApplicantPhone}
                />

                <Text style={styles.inputLabel}>Email Address *</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. ramesh@example.com"
                  placeholderTextColor={theme.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={applicantEmail}
                  onChangeText={setApplicantEmail}
                />

                <Text style={styles.inputLabel}>Years of Relevant Experience</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="e.g. 4 Years"
                  placeholderTextColor={theme.textMuted}
                  value={experienceYears}
                  onChangeText={setExperienceYears}
                />

                <Text style={styles.inputLabel}>Key Skills / Machinery Handled</Text>
                <TextInput
                  style={[styles.textInput, { height: 70 }]}
                  placeholder="e.g. TIG welding SS316, Siemens PLC, VFFS packing lines"
                  placeholderTextColor={theme.textMuted}
                  multiline
                  value={notes}
                  onChangeText={setNotes}
                />

                <TouchableOpacity style={styles.submitBtn} onPress={handleSubmitApplication}>
                  <Text style={styles.submitBtnText}>Submit Job Application</Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.emailDirectBtn} onPress={handleEmailHR}>
                  <Text style={styles.emailDirectText}>Or Email CV to careers@technopac.net</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.bg },
    heroBanner: {
      backgroundColor: '#0F172A',
      borderRadius: 16,
      padding: 18,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: '#1E293B',
    },
    badge: {
      backgroundColor: '#0284C7',
      alignSelf: 'flex-start',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
      marginBottom: 8,
    },
    badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
    heroTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '900', marginBottom: 6 },
    heroSub: { color: '#94A3B8', fontSize: 12, lineHeight: 18, marginBottom: 14 },
    heroStats: {
      flexDirection: 'row',
      backgroundColor: 'rgba(255,255,255,0.06)',
      borderRadius: 10,
      padding: 10,
      justifyContent: 'space-around',
    },
    heroStatItem: { alignItems: 'center' },
    heroStatNum: { color: '#38BDF8', fontSize: 16, fontWeight: '900' },
    heroStatLabel: { color: '#94A3B8', fontSize: 10, fontWeight: '600' },
    hotlineCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 14,
      marginBottom: 18,
      borderWidth: 1,
      borderColor: theme.border,
    },
    hotlineTitle: { fontSize: 13, fontWeight: '800', color: theme.text },
    hotlineText: { fontSize: 11, color: theme.textMuted, marginTop: 2 },
    callButton: {
      backgroundColor: '#10B981',
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
    },
    callButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
    sectionTitle: {
      fontSize: 15,
      fontWeight: '900',
      color: theme.text,
      marginBottom: 12,
    },
    jobCard: {
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 16,
      marginBottom: 14,
      borderWidth: 1,
      borderColor: theme.border,
    },
    jobHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
    jobTitle: { fontSize: 15, fontWeight: '900', color: theme.text, marginBottom: 2 },
    jobDept: { fontSize: 11, color: theme.textMuted },
    typePill: {
      backgroundColor: '#E0F2FE',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    typePillText: { color: '#0369A1', fontSize: 10, fontWeight: '800' },
    jobSummary: {
      fontSize: 12,
      color: theme.text,
      lineHeight: 18,
      marginTop: 8,
      marginBottom: 10,
    },
    jobMetaRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
    jobMetaBadge: {
      backgroundColor: theme.mode === 'dark' ? '#1E293B' : '#F1F5F9',
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
    },
    jobMetaText: { fontSize: 11, color: theme.text, fontWeight: '700' },
    respBox: {
      backgroundColor: theme.mode === 'dark' ? '#0F172A' : '#F8FAFC',
      padding: 10,
      borderRadius: 8,
      marginBottom: 12,
    },
    respHeader: { fontSize: 11, fontWeight: '800', color: theme.textMuted, marginBottom: 4 },
    respItem: { fontSize: 11, color: theme.text, lineHeight: 16 },
    applyButton: {
      backgroundColor: '#1A3FA0',
      paddingVertical: 10,
      borderRadius: 10,
      alignItems: 'center',
    },
    applyButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'flex-end',
    },
    modalContent: {
      backgroundColor: theme.card,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      padding: 20,
      maxHeight: '85%',
    },
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 14,
    },
    modalTitle: { fontSize: 16, fontWeight: '900', color: theme.text },
    modalClose: { fontSize: 18, color: theme.textMuted, padding: 4 },
    inputLabel: { fontSize: 11, fontWeight: '800', color: theme.textMuted, marginTop: 10, marginBottom: 4 },
    textInput: {
      backgroundColor: theme.mode === 'dark' ? '#1E293B' : '#F8FAFC',
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 8,
      padding: 10,
      fontSize: 13,
      color: theme.text,
    },
    submitBtn: {
      backgroundColor: '#10B981',
      paddingVertical: 12,
      borderRadius: 10,
      alignItems: 'center',
      marginTop: 16,
    },
    submitBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
    emailDirectBtn: {
      alignItems: 'center',
      paddingVertical: 12,
    },
    emailDirectText: { color: '#1A3FA0', fontSize: 11, fontWeight: '700' },
    successBox: { alignItems: 'center', padding: 20 },
    successTitle: { fontSize: 18, fontWeight: '900', color: '#10B981', marginBottom: 8 },
    successSub: { fontSize: 12, color: theme.text, textAlign: 'center', lineHeight: 18, marginBottom: 16 },
    doneBtn: {
      backgroundColor: '#1A3FA0',
      paddingHorizontal: 24,
      paddingVertical: 10,
      borderRadius: 8,
    },
    doneBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  });
}
