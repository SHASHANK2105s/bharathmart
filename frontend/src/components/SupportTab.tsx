import { useEffect, useState } from "react";
import { BookOpen, LifeBuoy, Send, Plus, RotateCcw, Star, X } from "lucide-react";
import { api } from "../api/client";

type Category =
  | "ACCOUNT"
  | "PAYMENT"
  | "TECHNICAL"
  | "ORDER"
  | "SHIPPING"
  | "REFUND"
  | "RETURN"
  | "SELLER_COMPLAINT"
  | "PRODUCT_COMPLAINT"
  | "RFQ_COMPLAINT"
  | "OTHER";
type Status = "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";

interface Message {
  id: string;
  isAdmin: boolean;
  message: string;
  createdAt: string;
}

interface Ticket {
  id: string;
  category: Category;
  subject: string;
  status: Status;
  priority?: string;
  csatRating?: number | null;
  createdAt: string;
  messages: Message[];
}

const CATEGORY_LABELS: Record<Category, string> = {
  ACCOUNT: "Account issue",
  PAYMENT: "Payment problem",
  TECHNICAL: "Technical bug",
  ORDER: "Order question",
  SHIPPING: "Shipping / Delivery",
  REFUND: "Refund tracking",
  RETURN: "Return issue",
  SELLER_COMPLAINT: "Seller complaint",
  PRODUCT_COMPLAINT: "Product quality",
  RFQ_COMPLAINT: "RFQ / Quotation",
  OTHER: "Something else",
};

const STATUS_STYLES: Record<Status, string> = {
  OPEN: "bg-brand-yellow/20 text-brand-yellow",
  IN_PROGRESS: "bg-brand-blue/20 text-brand-blue",
  RESOLVED: "bg-green-600/10 text-green-700",
  CLOSED: "bg-gray-500/10 text-gray-500",
};

export default function SupportTab() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [showNewForm, setShowNewForm] = useState(false);

  const [category, setCategory] = useState<Category>("ORDER");
  const [priority, setPriority] = useState<"LOW" | "MEDIUM" | "HIGH" | "URGENT">("MEDIUM");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [reply, setReply] = useState("");
  const [replying, setReplying] = useState(false);

  const [kbQuery, setKbQuery] = useState("");
  const [kbArticles, setKbArticles] = useState<any[]>([]);
  const [expandedKbId, setExpandedKbId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");

  function loadTickets() {
    setLoading(true);
    setErrorMsg("");
    api
      .get("/support/mine")
      .then((res) => setTickets(res.data))
      .catch((err: any) => setErrorMsg(err?.response?.data?.error || "Failed to load tickets."))
      .finally(() => setLoading(false));
  }

  function loadKb(q = kbQuery) {
    api.get("/kb", { params: q.trim() ? { q: q.trim() } : undefined }).then((res) => setKbArticles(res.data || [])).catch(() => undefined);
  }

  useEffect(() => {
    loadTickets();
    loadKb("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submitNewTicket() {
    if (!subject.trim() || !message.trim()) return;
    setSubmitting(true);
    try {
      await api.post("/support", { category, priority, subject, message });
      setSubject("");
      setMessage("");
      setShowNewForm(false);
      loadTickets();
    } finally {
      setSubmitting(false);
    }
  }

  async function submitReply() {
    if (!selected || !reply.trim()) return;
    setReplying(true);
    try {
      const res = await api.post(`/support/${selected.id}/reply`, { message: reply });
      const updatedTicket = { ...selected, status: "IN_PROGRESS" as Status, messages: [...selected.messages, res.data] };
      setSelected(updatedTicket);
      setTickets((prev) => prev.map((t) => (t.id === updatedTicket.id ? updatedTicket : t)));
      setReply("");
    } finally {
      setReplying(false);
    }
  }

  async function reopenTicket(id: string) {
    const res = await api.post(`/support/${id}/reopen`, { reason: "Customer requested further follow-up" });
    setSelected(res.data);
    loadTickets();
  }

  async function rateTicket(id: string, rating: number) {
    const res = await api.post(`/support/${id}/csat`, { rating });
    setSelected((prev) => (prev ? { ...prev, csatRating: res.data.csatRating } : prev));
    loadTickets();
  }

  if (selected) {
    return (
      <div className="card p-5 space-y-3">
        <button onClick={() => setSelected(null)} className="text-xs text-brand-blue underline">
          ← Back to all tickets
        </button>
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-sm">{selected.subject}</h3>
            <p className="text-xs text-gray-400">{CATEGORY_LABELS[selected.category] || selected.category} · Priority: {selected.priority || "MEDIUM"}</p>
          </div>
          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${STATUS_STYLES[selected.status]}`}>
            {selected.status.replace("_", " ")}
          </span>
        </div>
        <div className="space-y-3 max-h-96 overflow-y-auto">
          {selected.messages.map((m) => (
            <div key={m.id} className={`p-3 rounded-lg text-sm max-w-[85%] ${m.isAdmin ? "bg-brand-blue/10 ml-auto" : "bg-gray-100 dark:bg-dark-border"}`}>
              <p className="text-[10px] text-gray-400 mb-1">{m.isAdmin ? "Support Team" : "You"}</p>
              {m.message}
            </div>
          ))}
        </div>
        {selected.status !== "CLOSED" ? (
          <div className="flex gap-2">
            <input
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder="Type a reply…"
              className="input-glass text-sm flex-1"
            />
            <button onClick={submitReply} disabled={replying || !reply.trim()} className="btn-primary text-xs py-2 px-3">
              <Send size={14} />
            </button>
          </div>
        ) : (
          <button onClick={() => reopenTicket(selected.id)} className="btn-secondary text-xs py-1.5 px-3 inline-flex items-center gap-1">
            <RotateCcw size={12} /> Reopen Ticket
          </button>
        )}

        {(selected.status === "RESOLVED" || selected.status === "CLOSED") && (
          <div className="pt-2 border-t border-gray-100 flex items-center gap-2 text-xs">
            <span>Rate support experience:</span>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                onClick={() => rateTicket(selected.id, n)}
                className={`p-1 rounded ${selected.csatRating && selected.csatRating >= n ? "text-amber-500" : "text-gray-300"}`}
              >
                <Star size={15} fill={selected.csatRating && selected.csatRating >= n ? "currentColor" : "none"} />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Knowledge Base Search */}
      <div className="card p-4 space-y-3">
        <h3 className="font-semibold text-sm flex items-center gap-2">
          <BookOpen size={16} className="text-brand-blue" /> Self-Service Help Center &amp; Knowledge Base
        </h3>
        <div className="flex gap-2">
          <input
            value={kbQuery}
            onChange={(e) => setKbQuery(e.target.value)}
            placeholder="Search guides (UPI, UTR, returns, refunds, RFQ, GST KYC)..."
            className="input-glass text-xs flex-1"
          />
          <button onClick={() => loadKb(kbQuery)} className="btn-secondary text-xs py-1.5 px-3">Search</button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {kbArticles.slice(0, 6).map((a) => (
            <button
              type="button"
              key={a.id}
              onClick={() => setExpandedKbId(expandedKbId === a.id ? null : a.id)}
              className="border border-gray-200/70 dark:border-dark-border rounded-lg p-2.5 text-xs text-left hover:bg-gray-50 dark:hover:bg-dark-border/30"
            >
              <p className="font-semibold text-brand-blue">{a.title}</p>
              <p className="text-gray-500 mt-0.5">{a.summary}</p>
              {expandedKbId === a.id && a.content && (
                <p className="text-gray-700 dark:text-gray-300 mt-2 pt-2 border-t border-gray-100 whitespace-pre-wrap">{a.content}</p>
              )}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && <div className="card p-3 border-red-300 bg-red-50 text-red-700 text-xs">{errorMsg}</div>}

      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-sm flex items-center gap-2">
          <LifeBuoy size={16} className="text-brand-blue" /> My Support Tickets
        </h3>
        <button onClick={() => setShowNewForm((v) => !v)} className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1">
          {showNewForm ? <X size={13} /> : <Plus size={13} />} {showNewForm ? "Cancel" : "New ticket"}
        </button>
      </div>

      {showNewForm && (
        <div className="card p-4 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select value={category} onChange={(e) => setCategory(e.target.value as Category)} className="input-glass text-sm w-full">
              {(Object.keys(CATEGORY_LABELS) as Category[]).map((c) => (
                <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
              ))}
            </select>
            <select value={priority} onChange={(e) => setPriority(e.target.value as any)} className="input-glass text-sm w-full">
              <option value="LOW">Low Priority</option>
              <option value="MEDIUM">Medium Priority</option>
              <option value="HIGH">High Priority</option>
              <option value="URGENT">Urgent</option>
            </select>
          </div>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
            className="input-glass text-sm w-full"
          />
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Describe your issue…"
            rows={3}
            className="input-glass text-sm w-full"
          />
          <button
            onClick={submitNewTicket}
            disabled={submitting || !subject.trim() || !message.trim()}
            className="btn-primary text-xs py-2 px-4"
          >
            {submitting ? "Submitting…" : "Submit ticket"}
          </button>
        </div>
      )}

      {loading ? (
        <p className="text-xs text-gray-400">Loading…</p>
      ) : tickets.length === 0 ? (
        <p className="text-xs text-gray-400">No support tickets yet.</p>
      ) : (
        <div className="space-y-2">
          {tickets.map((t) => (
            <button
              key={t.id}
              onClick={() => setSelected(t)}
              className="card p-3 w-full text-left flex items-center justify-between hover:bg-gray-50 dark:hover:bg-dark-border/50"
            >
              <div>
                <p className="text-sm font-medium">{t.subject}</p>
                <p className="text-xs text-gray-400">{CATEGORY_LABELS[t.category] || t.category} · {t.priority || "MEDIUM"}</p>
              </div>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${STATUS_STYLES[t.status]}`}>
                {t.status.replace("_", " ")}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
