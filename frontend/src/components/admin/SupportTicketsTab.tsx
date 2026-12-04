import { useEffect, useState } from "react";
import { LifeBuoy } from "lucide-react";
import { api } from "../../api/client";
import { Pill, TextAction, RowIcon, StatusBadge } from "./shared";

type Category = "ACCOUNT" | "PAYMENT" | "TECHNICAL" | "ORDER" | "OTHER";
type Status = "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";

interface TicketMessage {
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
  user: { name: string; email: string };
  messages: TicketMessage[]; // list view only sends the first message (take: 1) — see support.routes.ts's GET /
}

const statusFilters = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"] as const;

const statusColors: Record<Status, string> = {
  OPEN: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30",
  IN_PROGRESS: "bg-brand-blue/10 text-brand-blue border-brand-blue/20",
  RESOLVED: "bg-green-100/60 text-green-700 border-green-200/60",
  CLOSED: "bg-gray-100/60 text-gray-500 border-gray-200/60",
};

const CATEGORY_LABELS: Record<Category, string> = {
  ACCOUNT: "Account issue",
  PAYMENT: "Payment problem",
  TECHNICAL: "Technical bug",
  ORDER: "Order question",
  OTHER: "Something else",
};

// Admin (and FINANCE_ADMIN — payment-category tickets are exactly the
// kind of thing that role needs to see, same reasoning as
// dispute.routes.ts's requireRole) triage queue for the general
// SupportTicket system — separate from DisputesTab.tsx, which only
// covers order-specific buyer/seller disputes. Modeled directly on that
// file's row pattern since it already works well for this shape of data.
export default function SupportTicketsTab() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [status, setStatus] = useState<(typeof statusFilters)[number]>("OPEN");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedThread, setExpandedThread] = useState<TicketMessage[] | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);

  function load() {
    api.get<Ticket[]>("/support", { params: { status } }).then((res) => setTickets(res.data));
  }

  useEffect(load, [status]);

  async function expand(id: string) {
    if (expandedId === id) {
      setExpandedId(null);
      setExpandedThread(null);
      return;
    }
    setExpandedId(id);
    const res = await api.get(`/support/${id}`);
    setExpandedThread(res.data.messages);
  }

  async function sendReply(id: string) {
    if (!reply.trim()) return;
    setBusy(true);
    try {
      await api.post(`/support/${id}/reply`, { message: reply });
      setReply("");
      const res = await api.get(`/support/${id}`);
      setExpandedThread(res.data.messages);
      load(); // status likely just moved to IN_PROGRESS — refresh the list/filter counts
    } finally {
      setBusy(false);
    }
  }

  async function setTicketStatus(id: string, newStatus: "RESOLVED" | "CLOSED") {
    setBusy(true);
    try {
      await api.patch(`/support/${id}/status`, { status: newStatus });
      setExpandedId(null);
      setExpandedThread(null);
      load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="flex gap-1.5 mb-4 flex-wrap">
        {statusFilters.map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={status === s ? "tab-glass-active" : "tab-glass"}>
            {s.replace("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase())}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {tickets.map((t) => (
          <div key={t.id} className="card p-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon className="bg-brand-blue/10 text-brand-blue">
                  <LifeBuoy size={16} />
                </RowIcon>
                <div className="min-w-0">
                  <p className="font-semibold text-sm">{t.subject}</p>
                  <p className="text-xs text-gray-500 dark:text-dark-textMuted truncate">
                    {CATEGORY_LABELS[t.category]} · {t.user?.name ?? "User"} ({t.user?.email})
                  </p>
                  {t.messages[0] && <p className="text-xs text-gray-400 truncate mt-1">{t.messages[0].message}</p>}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <StatusBadge label={t.status.replace("_", " ")} className={statusColors[t.status]} />
                <TextAction variant="outline" onClick={() => expand(t.id)}>
                  {expandedId === t.id ? "Hide" : "View"}
                </TextAction>
              </div>
            </div>

            {expandedId === t.id && (
              <div className="mt-3 pt-3 border-t border-white/40 space-y-3">
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {expandedThread?.map((m) => (
                    <div
                      key={m.id}
                      className={`p-2.5 rounded-lg text-sm max-w-[85%] ${m.isAdmin ? "bg-brand-blue/10 ml-auto" : "bg-gray-100 dark:bg-dark-border"}`}
                    >
                      <p className="text-[10px] text-gray-400 mb-1">{m.isAdmin ? "Support Team" : t.user?.name ?? "User"}</p>
                      {m.message}
                    </div>
                  ))}
                </div>
                {t.status !== "CLOSED" && (
                  <>
                    <div className="flex gap-2">
                      <input
                        value={reply}
                        onChange={(e) => setReply(e.target.value)}
                        placeholder="Reply to this ticket…"
                        className="input-glass text-sm flex-1"
                      />
                      <Pill variant="primary" disabled={busy || !reply.trim()} onClick={() => sendReply(t.id)}>
                        Send
                      </Pill>
                    </div>
                    <div className="flex gap-2">
                      <TextAction variant="outline" onClick={() => setTicketStatus(t.id, "RESOLVED")}>
                        Mark resolved
                      </TextAction>
                      <TextAction variant="outline" onClick={() => setTicketStatus(t.id, "CLOSED")}>
                        Close ticket
                      </TextAction>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
        {tickets.length === 0 && <p className="text-sm text-gray-400">No tickets in this status.</p>}
      </div>
    </div>
  );
}
