import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, TextInput, Alert } from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

// Product Q&A (mobile parity catch-up) — mobile had zero Q&A code at all
// before this, not even the older single-answer version this schema
// still supports for backward compatibility (see ProductQuestion.answer's
// own schema comment). Built straight to the newer multi-answer,
// helpful-vote-sorted version rather than the legacy one, since there's
// no existing mobile behaviour here to preserve compatibility with.
export default function ProductQnA({ productId }) {
  const { token, user } = useAuth();
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [newQuestion, setNewQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [answerDrafts, setAnswerDrafts] = useState({}); // { [questionId]: text }
  const [submittingAnswerFor, setSubmittingAnswerFor] = useState(null);
  const [votedAnswers, setVotedAnswers] = useState({}); // { [answerId]: boolean } — only known once the user actually votes this session; see client.js's comment on why the list endpoint can't tell us this upfront (it's public, no auth).

  const load = useCallback(async () => {
    try {
      const data = await api.getQuestions(productId);
      setQuestions(data);
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    load();
  }, [load]);

  async function submitQuestion() {
    if (!token) {
      Alert.alert('Sign in required', 'Please log in to ask a question.');
      return;
    }
    if (!newQuestion.trim()) return;
    setAsking(true);
    try {
      await api.askQuestion(token, productId, newQuestion);
      setNewQuestion('');
      await load();
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setAsking(false);
    }
  }

  async function submitAnswer(questionId) {
    const body = answerDrafts[questionId];
    if (!token) {
      Alert.alert('Sign in required', 'Please log in to answer.');
      return;
    }
    if (!body?.trim()) return;
    setSubmittingAnswerFor(questionId);
    try {
      await api.answerQuestion(token, questionId, body);
      setAnswerDrafts((prev) => ({ ...prev, [questionId]: '' }));
      await load();
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setSubmittingAnswerFor(null);
    }
  }

  async function toggleHelpful(answerId, questionId) {
    if (!token) {
      Alert.alert('Sign in required', 'Please log in to vote.');
      return;
    }
    try {
      const result = await api.toggleAnswerHelpful(token, answerId);
      setVotedAnswers((prev) => ({ ...prev, [answerId]: result.voted }));
      // Patch just this answer's count locally rather than a full reload
      // — avoids the vote-sort order visibly jumping the list around
      // mid-interaction.
      setQuestions((prev) =>
        prev.map((q) =>
          q.id !== questionId
            ? q
            : { ...q, answers: q.answers.map((a) => (a.id === answerId ? { ...a, helpfulCount: result.helpfulCount } : a)) }
        )
      );
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  if (loading) return null;

  return (
    <View style={styles.container}>
      <Text style={styles.sectionTitle}>Questions & Answers</Text>

      <View style={styles.askRow}>
        <TextInput
          style={styles.askInput}
          placeholder="Ask a question about this product…"
          placeholderTextColor={theme.textMuted}
          value={newQuestion}
          onChangeText={setNewQuestion}
        />
        <TouchableOpacity style={styles.askButton} onPress={submitQuestion} disabled={asking}>
          <Text style={styles.askButtonText}>{asking ? '…' : 'Ask'}</Text>
        </TouchableOpacity>
      </View>

      {questions.length === 0 && <Text style={styles.empty}>No questions yet — be the first to ask.</Text>}

      {questions.map((q) => {
        // Fall back to the legacy single-answer field only if the newer
        // `answers` list is empty — same precedence the web app's
        // ProductQnA.tsx uses, for a question answered before the
        // multi-answer migration ran.
        const hasNewAnswers = q.answers && q.answers.length > 0;
        return (
          <View key={q.id} style={styles.questionCard}>
            <Text style={styles.questionText}>Q: {q.question}</Text>
            <Text style={styles.askedBy}>— {q.askedBy?.name || 'Buyer'}</Text>

            {hasNewAnswers
              ? q.answers.map((a) => (
                  <View key={a.id} style={styles.answerRow}>
                    <Text style={styles.answerText}>
                      {a.isSellerAnswer ? '🏪 ' : ''}
                      {a.body}
                    </Text>
                    <View style={styles.answerMetaRow}>
                      <Text style={styles.answeredBy}>
                        {a.answeredBy?.name || 'User'}
                        {a.isSellerAnswer ? ' (Seller)' : ''}
                      </Text>
                      <TouchableOpacity onPress={() => toggleHelpful(a.id, q.id)}>
                        <Text style={[styles.helpfulLink, votedAnswers[a.id] && styles.helpfulLinkActive]}>
                          👍 Helpful ({a.helpfulCount})
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              : q.answer && (
                  <View style={styles.answerRow}>
                    <Text style={styles.answerText}>{q.answer}</Text>
                    <Text style={styles.answeredBy}>{q.answeredBy?.name || 'Seller'} (Seller)</Text>
                  </View>
                )}

            <View style={styles.answerFormRow}>
              <TextInput
                style={styles.answerInput}
                placeholder={user ? 'Write an answer…' : 'Log in to answer'}
                placeholderTextColor={theme.textMuted}
                value={answerDrafts[q.id] || ''}
                onChangeText={(text) => setAnswerDrafts((prev) => ({ ...prev, [q.id]: text }))}
                editable={!!user}
              />
              <TouchableOpacity onPress={() => submitAnswer(q.id)} disabled={submittingAnswerFor === q.id}>
                <Text style={styles.answerSubmit}>{submittingAnswerFor === q.id ? '…' : 'Reply'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: { marginTop: 20 },
    sectionTitle: { fontWeight: '800', fontSize: 16, color: theme.text, marginBottom: 10 },
    askRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
    askInput: {
      flex: 1,
      backgroundColor: theme.surface2,
      borderRadius: 10,
      padding: 10,
      color: theme.text,
      borderWidth: 1,
      borderColor: theme.border,
    },
    askButton: { backgroundColor: theme.blue, borderRadius: 10, paddingHorizontal: 16, justifyContent: 'center' },
    askButtonText: { color: '#fff', fontWeight: '700' },
    empty: { color: theme.textMuted, fontSize: 13 },
    questionCard: { backgroundColor: theme.card, borderRadius: 12, padding: 12, marginBottom: 10 },
    questionText: { fontWeight: '700', color: theme.text },
    askedBy: { fontSize: 11, color: theme.textMuted, marginBottom: 6 },
    answerRow: { marginTop: 6, paddingLeft: 10, borderLeftWidth: 2, borderColor: theme.border },
    answerText: { color: theme.text, fontSize: 13 },
    answerMetaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
    answeredBy: { fontSize: 11, color: theme.textMuted },
    helpfulLink: { fontSize: 11, color: theme.textMuted, fontWeight: '600' },
    helpfulLinkActive: { color: theme.blue },
    answerFormRow: { flexDirection: 'row', gap: 8, marginTop: 10, alignItems: 'center' },
    answerInput: {
      flex: 1,
      backgroundColor: theme.surface2,
      borderRadius: 8,
      padding: 8,
      color: theme.text,
      fontSize: 13,
      borderWidth: 1,
      borderColor: theme.border,
    },
    answerSubmit: { color: theme.blue, fontWeight: '700', fontSize: 13 },
  });
}
