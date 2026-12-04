import { useEffect, useState } from "react";
import { LifeBuoy, Send, Plus, X } from "lucide-react";
import { api } from "../api/client";

// Deployment-readiness gap-analysis item: DisputeCase only covers an
// order-specific buyer/seller disagreement — there was nowhere to raise
// an account issue, a payment problem unrelated to a specific order, or
// a general question. Backed by the new /api/support endpoints (see
// support.routes.ts). Shared between BuyerDashboard and SellerDashboard
// since both account types need general support, same as PrivacyDataTab.

type Category = "ACCOUNT" | "PAYMENT" | "TECHNICAL" | "ORDER" | "OTHER";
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
  createdAt: string;
  messages: Message[];
}

const CATEGORY_LABELS: Record<Category, string> = {
  ACCOUNT: "Account issue",
  PAYMENT: "Payment problem",
  TECHNICAL: "Technical bug",
  ORDER: "Order question",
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

  const [category, setCategory] = useState<Category>("ACCOUNT");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [reply, setReply] = useState("");
  const [replying, setReplying] = useState(false);

  function loadTickets() {
    setLoading(true);
    api
      .get("/support/mine")
      .then((res) => setTickets(res.data))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadTickets();
  }, []);

  async function submitNewTicket() {
    if (!subject.trim() || !message.trim()) return;
    setSubmitting(true);
    try {
      await api.post("/support", { category, subject, message });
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

  if (selected) {
    return (
      <div className="card p-5">
        <button onClick={() => setSelected(null)} className="text-xs text-brand-blue underline mb-3">
          ← Back to all tickets
        </button>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold text-sm">{selected.subject}</h3>
          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${STATUS_STYLES[selected.status]}`}>
            {selected.status.replace("_", " ")}
          </span>
        </div>
        <div className="space-y-3 max-h-96 overflow-y-auto mb-4">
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
          <p className="text-xs text-gray-400">This ticket is closed. Raise a new one if you need further help.</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-sm flex items-center gap-2">
          <LifeBuoy size={16} className="text-brand-blue" /> Support Tickets
        </h3>
        <button onClick={() => setShowNewForm((v) => !v)} className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1">
          {showNewForm ? <X size={13} /> : <Plus size={13} />} {showNewForm ? "Cancel" : "New ticket"}
        </button>
      </div>

      {showNewForm && (
        <div className="card p-4 space-y-2">
          <select value={category} onChange={(e) => setCategory(e.target.value as Category)} className="input-glass text-sm w-full">
            {(Object.keys(CATEGORY_LABELS) as Category[]).map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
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
                <p className="text-xs text-gray-400">{CATEGORY_LABELS[t.category]}</p>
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
