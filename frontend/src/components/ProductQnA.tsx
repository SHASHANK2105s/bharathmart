import { FormEvent, useEffect, useState } from "react";
import { HelpCircle, ThumbsUp, Store } from "lucide-react";
import { api } from "../api/client";
import { ProductQuestion } from "../types";
import { useAuthStore } from "../store/authStore";

export default function ProductQnA({ productId, isOwner }: { productId: string; isOwner: boolean }) {
  const { user } = useAuthStore();
  const [questions, setQuestions] = useState<ProductQuestion[]>([]);
  const [newQuestion, setNewQuestion] = useState("");
  const [posting, setPosting] = useState(false);
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [answering, setAnswering] = useState<string | null>(null);
  // Which answer ids the current user has already up-voted, so the button
  // can render as toggled-on without waiting on a fresh page load.
  const [votedAnswers, setVotedAnswers] = useState<Set<string>>(new Set());
  const [qaError, setQaError] = useState("");

  function load() {
    api
      .get(`/questions/product/${productId}`)
      .then((res) => setQuestions(res.data))
      .catch(() => undefined);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  async function askQuestion(e: FormEvent) {
    e.preventDefault();
    if (!newQuestion.trim()) return;
    setPosting(true);
    setQaError("");
    try {
      await api.post(`/questions/product/${productId}`, { question: newQuestion });
      setNewQuestion("");
      load();
    } catch (err: any) {
      setQaError(err?.response?.data?.error || "Could not post your question.");
    } finally {
      setPosting(false);
    }
  }

  // Legacy seller-only single-answer path — still used when a question has
  // no answers yet and the viewer is the product owner, so a seller can
  // answer straight from the question card without a second form.
  async function answer(questionId: string) {
    const answer = answerDrafts[questionId];
    if (!answer?.trim()) return;
    setQaError("");
    try {
      await api.patch(`/questions/${questionId}/answer`, { answer });
      setAnswerDrafts((prev) => ({ ...prev, [questionId]: "" }));
      load();
    } catch (err: any) {
      setQaError(err?.response?.data?.error || "Could not submit answer.");
    }
  }

  // Community answer path — any signed-in user (including the seller,
  // flagged server-side) can add another answer once the question already
  // has at least one, or once the asker wants a second opinion.
  async function postCommunityAnswer(questionId: string) {
    const body = answerDrafts[questionId];
    if (!body?.trim()) return;
    setAnswering(questionId);
    setQaError("");
    try {
      await api.post(`/questions/${questionId}/answers`, { body });
      setAnswerDrafts((prev) => ({ ...prev, [questionId]: "" }));
      load();
    } catch (err: any) {
      setQaError(err?.response?.data?.error || "Could not post answer.");
    } finally {
      setAnswering(null);
    }
  }

  async function toggleHelpful(answerId: string) {
    if (!user) return;
    try {
      const res = await api.post(`/questions/answers/${answerId}/helpful`);
      setVotedAnswers((prev) => {
        const next = new Set(prev);
        if (res.data.voted) next.add(answerId);
        else next.delete(answerId);
        return next;
      });
      load();
    } catch {
      // non-blocking
    }
  }

  return (
    <div className="mt-12">
      <h2 className="font-display font-bold text-xl mb-4 flex items-center gap-2">
        <HelpCircle size={20} /> Customer Questions & Answers
      </h2>
      {qaError && <p className="text-xs text-red-600 mb-3">{qaError}</p>}

      {user && (
        <form onSubmit={askQuestion} className="card p-4 mb-6 flex gap-2">
          <input
            value={newQuestion}
            onChange={(e) => setNewQuestion(e.target.value)}
            placeholder="Ask a question about this product..."
            className="input-glass flex-1"
          />
          <button type="submit" disabled={posting} className="btn-primary shrink-0">
            {posting ? "Posting..." : "Ask"}
          </button>
        </form>
      )}

      <div className="space-y-4">
        {questions.map((q) => {
          // answers is helpful-vote-sorted server-side already (see
          // question.routes.ts). Fall back to the legacy single `answer`
          // field only when a question predates the multi-answer feature.
          const answers = q.answers ?? [];
          const hasAnyAnswer = answers.length > 0 || !!q.answer;

          return (
            <div key={q.id} className="card p-4">
              <p className="text-sm font-semibold">Q: {q.question}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">
                {q.askedBy?.name ?? "Buyer"} · {new Date(q.createdAt).toLocaleDateString("en-IN")}
              </p>

              {answers.length > 0 ? (
                <div className="mt-2 space-y-2">
                  {answers.map((a) => (
                    <div key={a.id} className="pl-3 border-l-2 border-brand-blue/30">
                      <p className="text-sm text-brand-text/80">
                        <span className="font-semibold text-brand-blue">A: </span>
                        {a.body}
                      </p>
                      <div className="flex items-center gap-3 mt-1">
                        <span className="text-[11px] text-gray-400 flex items-center gap-1">
                          {a.isSellerAnswer && (
                            <span className="inline-flex items-center gap-0.5 text-brand-blue font-semibold">
                              <Store size={11} /> Seller
                            </span>
                          )}
                          {a.answeredBy?.name ?? "Customer"} · {new Date(a.createdAt).toLocaleDateString("en-IN")}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleHelpful(a.id)}
                          disabled={!user}
                          className={`flex items-center gap-1 text-[11px] ${
                            votedAnswers.has(a.id) ? "text-brand-blue font-semibold" : "text-gray-400"
                          } disabled:opacity-50`}
                        >
                          <ThumbsUp size={12} fill={votedAnswers.has(a.id) ? "currentColor" : "none"} />
                          Helpful{a.helpfulCount > 0 ? ` (${a.helpfulCount})` : ""}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : q.answer ? (
                <p className="text-sm text-brand-text/80 mt-2 pl-3 border-l-2 border-brand-blue/30">
                  <span className="font-semibold text-brand-blue">A: </span>
                  {q.answer}
                </p>
              ) : isOwner ? (
                <div className="flex gap-2 mt-2">
                  <input
                    value={answerDrafts[q.id] ?? ""}
                    onChange={(e) => setAnswerDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    placeholder="Write an answer..."
                    className="input-glass flex-1 text-sm"
                  />
                  <button onClick={() => answer(q.id)} className="btn-secondary shrink-0 text-sm">
                    Answer
                  </button>
                </div>
              ) : (
                <p className="text-xs text-gray-400 mt-2">Not yet answered.</p>
              )}

              {/* Community answer box: shown to any signed-in user once the
                  question already has an answer (so it doesn't duplicate the
                  seller's first-answer box above), letting other customers
                  add a second opinion — Amazon-style. */}
              {user && hasAnyAnswer && (
                <div className="flex gap-2 mt-3">
                  <input
                    value={answerDrafts[q.id] ?? ""}
                    onChange={(e) => setAnswerDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    placeholder="Add your own answer..."
                    className="input-glass flex-1 text-sm"
                  />
                  <button
                    onClick={() => postCommunityAnswer(q.id)}
                    disabled={answering === q.id}
                    className="btn-secondary shrink-0 text-sm"
                  >
                    {answering === q.id ? "Posting..." : "Answer"}
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {questions.length === 0 && <p className="text-sm text-gray-400">No questions yet — be the first to ask.</p>}
      </div>
    </div>
  );
}
