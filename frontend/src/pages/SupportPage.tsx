import { FormEvent, useEffect, useState } from "react";
import { LifeBuoy, Send, X } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { SupportTicket } from "../types";

const statusColors: Record<SupportTicket["status"], string> = {
  OPEN: "bg-brand-yellow/25 text-brand-text border-brand-yellow/30",
  IN_PROGRESS: "bg-brand-blue/10 text-brand-blue border-brand-blue/20",
  RESOLVED: "bg-green-100/60 text-green-700 border-green-200/60",
  CLOSED: "bg-gray-100/60 text-gray-500 border-gray-200/60",
};

// Buyer/seller-facing support helpdesk (Phase 9) — separate from chat
// (that's buyer<->seller) and from a dispute (that's order-specific with
// a binding admin ruling). This is "I have a question/problem for
// TechnoMart itself." See components/admin/SupportTab.tsx for the staff
// triage side of the same SupportTicket data.
export default function SupportPage() {
  const { user } = useAuthStore();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selected, setSelected] = useState<SupportTicket | null>(null);
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState<"ACCOUNT" | "PAYMENT" | "TECHNICAL" | "ORDER" | "OTHER">("ORDER");
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState("");
  const [opening, setOpening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function load() {
    api.get<SupportTicket[]>("/support/mine").then((res) => setTickets(res.data)).catch(() => {});
  }

  useEffect(() => {
    if (user) load();
  }, [user]);

  async function openTicket(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await api.post<SupportTicket>("/support", { category, subject, message });
      setSubject("");
      setMessage("");
      setOpening(false);
      load();
      setSelected(res.data);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not create support ticket.");
    } finally {
      setBusy(false);
    }
  }

  async function sendReply(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      await api.post(`/support/${selected.id}/reply`, { message: reply });
      setReply("");
      const res = await api.get<SupportTicket>(`/support/${selected.id}`);
      setSelected(res.data);
      load();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not send reply.");
    } finally {
      setBusy(false);
    }
  }

  async function closeTicket() {
    if (!selected) return;
    setError("");
    try {
      const res = await api.patch<SupportTicket>(`/support/${selected.id}/close`);
      setSelected(res.data);
      load();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not close ticket.");
    }
  }

  if (!user) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center">
        <LifeBuoy size={32} className="mx-auto text-brand-blue mb-3" />
        <h1 className="font-display font-bold text-xl mb-2">Support</h1>
        <p className="text-sm text-gray-500 mb-4">Log in to open or view a support ticket.</p>
        <a href="/login" className="btn-primary text-sm">
          Log in
        </a>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-4">
        <h1 className="font-display font-bold text-xl flex items-center gap-2">
          <LifeBuoy size={20} className="text-brand-blue" /> Support
        </h1>
        {!opening && !selected && (
          <button onClick={() => setOpening(true)} className="btn-primary text-sm">
            Open a ticket
          </button>
        )}
      </div>

      {error && <p className="text-xs text-brand-red mb-3">{error}</p>}

      {opening && (
        <form onSubmit={openTicket} className="card p-4 space-y-2 mb-4">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as any)}
            className="input-glass w-full text-sm"
          >
            <option value="ORDER">Order / Delivery Issue</option>
            <option value="PAYMENT">Payment / Refund / Invoice</option>
            <option value="ACCOUNT">Account &amp; Verification</option>
            <option value="TECHNICAL">Technical Support</option>
            <option value="OTHER">Other Inquiry</option>
          </select>
          <input
            required
            placeholder="What's this about?"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="input-glass w-full"
          />
          <textarea
            required
            placeholder="Describe your issue…"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="input-glass w-full"
            rows={4}
          />
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="btn-primary text-sm disabled:opacity-50">
              {busy ? "Sending…" : "Submit"}
            </button>
            <button type="button" onClick={() => setOpening(false)} className="btn-secondary text-sm">
              Cancel
            </button>
          </div>
        </form>
      )}

      {selected ? (
        <div className="card p-4">
          <button onClick={() => setSelected(null)} className="text-xs text-gray-400 hover:text-gray-600 mb-3 inline-flex items-center gap-1">
            <X size={12} /> Back to all tickets
          </button>
          <div className="flex items-center justify-between gap-3 mb-3">
            <p className="font-semibold text-sm">{selected.subject}</p>
            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${statusColors[selected.status]}`}>{selected.status}</span>
          </div>
          <div className="space-y-3 mb-4 max-h-96 overflow-y-auto">
            {(selected.messages || []).map((m: any) => (
              <div
                key={m.id}
                className={`text-sm rounded-lg p-2.5 ${(m.authorId ?? m.authorUserId) === user.id ? "bg-brand-blue/10 ml-8" : "bg-white/60 dark:bg-slate-800/60 mr-8"}`}
              >
                <p>{m.message ?? m.body}</p>
                <p className="text-[10px] text-gray-400 mt-1">{new Date(m.createdAt).toLocaleString()}</p>
              </div>
            ))}
          </div>
          {selected.status !== "CLOSED" ? (
            <form onSubmit={sendReply} className="flex gap-2">
              <input
                required
                placeholder="Reply…"
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                className="input-glass flex-1"
              />
              <button type="submit" disabled={busy} className="btn-primary text-sm inline-flex items-center gap-1 disabled:opacity-50">
                <Send size={13} /> Send
              </button>
              <button type="button" onClick={closeTicket} className="btn-secondary text-sm">
                Close
              </button>
            </form>
          ) : (
            <p className="text-xs text-gray-400">This ticket is closed.</p>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {tickets.map((t) => (
            <button
              key={t.id}
              onClick={() => setSelected(t)}
              className="card p-3 w-full text-left flex items-center justify-between gap-3 hover:bg-white/60 transition-all"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{t.subject}</p>
                <p className="text-xs text-gray-400">Updated {new Date(t.updatedAt).toLocaleDateString()}</p>
              </div>
              <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border shrink-0 ${statusColors[t.status]}`}>{t.status}</span>
            </button>
          ))}
          {tickets.length === 0 && !opening && <p className="text-sm text-gray-400">No support tickets yet.</p>}
        </div>
      )}
    </div>
  );
}

