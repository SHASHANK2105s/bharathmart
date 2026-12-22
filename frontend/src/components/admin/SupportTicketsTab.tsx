import { useEffect, useState } from "react";
import { AlertTriangle, BookOpen, Bot, LifeBuoy, Lock } from "lucide-react";
import { api } from "../../api/client";
import { Pill, TextAction, RowIcon, StatusBadge } from "./shared";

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

interface TicketMessage {
  id: string;
  isAdmin: boolean;
  isInternal?: boolean;
  message: string;
  createdAt: string;
}

interface Ticket {
  id: string;
  category: Category;
  subject: string;
  status: Status;
  priority?: string;
  assignedToName?: string | null;
  slaDueAt?: string | null;
  escalatedAt?: string | null;
  csatRating?: number | null;
  aiSummary?: string | null;
  createdAt: string;
  user: { name: string; email: string };
  messages: TicketMessage[];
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
  SHIPPING: "Shipping / Delivery",
  REFUND: "Refund issue",
  RETURN: "Return pickup",
  SELLER_COMPLAINT: "Seller complaint",
  PRODUCT_COMPLAINT: "Product complaint",
  RFQ_COMPLAINT: "RFQ / Quote issue",
  OTHER: "Something else",
};

export default function SupportTicketsTab() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [status, setStatus] = useState<(typeof statusFilters)[number]>("OPEN");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedThread, setExpandedThread] = useState<TicketMessage[] | null>(null);
  const [aiAssist, setAiAssist] = useState<any>(null);
  const [reply, setReply] = useState("");
  const [isInternal, setIsInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [kbArticles, setKbArticles] = useState<any[]>([]);
  const [showKb, setShowKb] = useState(false);
  const [kbEditId, setKbEditId] = useState<string | null>(null);
  const [kbForm, setKbForm] = useState({
    slug: "",
    title: "",
    category: "ORDER",
    audience: "ALL",
    summary: "",
    content: "",
  });
  const [kbBusy, setKbBusy] = useState(false);
  const [staffUsers, setStaffUsers] = useState<any[]>([]);
  const [assigneeSelection, setAssigneeSelection] = useState<Record<string, string>>({});
  const [searchQ, setSearchQ] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  function load() {
    setErrorMsg("");
    api
      .get<Ticket[]>("/support", {
        params: {
          status,
          ...(categoryFilter ? { category: categoryFilter } : {}),
          ...(searchQ.trim() ? { q: searchQ.trim() } : {}),
        },
      })
      .then((res) => setTickets(res.data))
      .catch((err: any) => setErrorMsg(err?.response?.data?.error || "Failed to load support tickets."));
  }

  useEffect(() => {
    load();
    api.get("/kb").then((res) => setKbArticles(res.data || [])).catch(() => undefined);
    api.get("/admin/v3/team/employees").then((res) => setStaffUsers(res.data?.staffUsers || [])).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, categoryFilter]);

  async function assignStaff(ticketId: string, staffId: string) {
    setErrorMsg("");
    try {
      const staff = staffUsers.find((s) => s.id === staffId);
      await api.patch(`/support/${ticketId}/assign`, {
        assignedToId: staffId,
        assignedToName: staff?.name || "Support Agent",
      });
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to assign support ticket.");
    }
  }

  async function saveKbArticle(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setKbBusy(true);
    try {
      const normalizedSlug =
        kbForm.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") ||
        kbForm.title.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      if (kbEditId) {
        await api.put(`/kb/${kbEditId}`, {
          title: kbForm.title.trim(),
          category: kbForm.category,
          audience: kbForm.audience,
          summary: kbForm.summary.trim(),
          content: kbForm.content.trim(),
        });
      } else {
        await api.post("/kb", {
          slug: normalizedSlug,
          title: kbForm.title.trim(),
          category: kbForm.category,
          audience: kbForm.audience,
          summary: kbForm.summary.trim(),
          content: kbForm.content.trim(),
          tags: [kbForm.category.toLowerCase()],
        });
      }
      const res = await api.get("/kb");
      setKbArticles(res.data || []);
      setKbEditId(null);
      setKbForm({ slug: "", title: "", category: "ORDER", audience: "ALL", summary: "", content: "" });
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to save Knowledge Base article (Admin / Super Admin required).");
    } finally {
      setKbBusy(false);
    }
  }

  async function expand(id: string) {
    if (expandedId === id) {
      setExpandedId(null);
      setExpandedThread(null);
      setAiAssist(null);
      return;
    }
    setExpandedId(id);
    setAiAssist(null);
    const res = await api.get(`/support/${id}`);
    setExpandedThread(res.data.messages);
  }

  async function runAiAssist(id: string) {
    setBusy(true);
    try {
      const res = await api.post(`/support/${id}/ai-assist`);
      setAiAssist(res.data);
    } finally {
      setBusy(false);
    }
  }

  async function sendReply(id: string) {
    if (!reply.trim()) return;
    setBusy(true);
    try {
      await api.post(`/support/${id}/reply`, { message: reply, isInternal });
      setReply("");
      setIsInternal(false);
      const res = await api.get(`/support/${id}`);
      setExpandedThread(res.data.messages);
      load();
    } finally {
      setBusy(false);
    }
  }

  async function escalateTicket(id: string) {
    await api.post(`/support/${id}/escalate`, { reason: "Escalated from Unified Support Triage Center" });
    load();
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

  async function checkSla() {
    await api.post("/support/check-sla");
    load();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5 flex-wrap">
          {statusFilters.map((s) => (
            <button key={s} onClick={() => setStatus(s)} className={status === s ? "tab-glass-active" : "tab-glass"}>
              {s.replace("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase())}
            </button>
          ))}
        </div>
        <div className="flex gap-2 items-center flex-wrap">
          <input
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") load(); }}
            placeholder="Search tickets..."
            className="input-glass text-xs py-1.5 px-2.5 w-44"
          />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="input-glass text-xs py-1.5 px-2"
          >
            <option value="">All Categories</option>
            {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>{lbl}</option>
            ))}
          </select>
          <Pill variant="outline" onClick={() => setShowKb(!showKb)}>
            <BookOpen size={13} className="inline mr-1" /> Knowledge Base ({kbArticles.length})
          </Pill>
          <Pill variant="outline" onClick={checkSla}>Check Overdue SLAs</Pill>
        </div>
      </div>

      {errorMsg && <div className="card p-3 border-red-300 bg-red-50 text-red-700 text-xs">{errorMsg}</div>}

      {showKb && (
        <div className="card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold text-sm">Published Help Center Knowledge Base</h3>
            {kbEditId && (
              <button
                type="button"
                onClick={() => {
                  setKbEditId(null);
                  setKbForm({ slug: "", title: "", category: "ORDER", audience: "ALL", summary: "", content: "" });
                }}
                className="text-xs text-brand-blue hover:underline"
              >
                + New Article
              </button>
            )}
          </div>
          <form onSubmit={saveKbArticle} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
            <p className="font-semibold">{kbEditId ? "Edit Knowledge Base Article" : "Publish New Knowledge Base Article"}</p>
            <div className="grid sm:grid-cols-2 gap-2">
              <input
                value={kbForm.title}
                onChange={(e) => setKbForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="Article Title *"
                required
                minLength={3}
                className="input-glass text-xs py-1.5 px-2.5"
              />
              {!kbEditId && (
                <input
                  value={kbForm.slug}
                  onChange={(e) => setKbForm((f) => ({ ...f, slug: e.target.value }))}
                  placeholder="slug-url-optional (auto from title)"
                  className="input-glass text-xs py-1.5 px-2.5 font-mono"
                />
              )}
              <select
                value={kbForm.category}
                onChange={(e) => setKbForm((f) => ({ ...f, category: e.target.value }))}
                className="input-glass text-xs py-1.5 px-2"
              >
                {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>{lbl}</option>
                ))}
              </select>
              <select
                value={kbForm.audience}
                onChange={(e) => setKbForm((f) => ({ ...f, audience: e.target.value }))}
                className="input-glass text-xs py-1.5 px-2"
              >
                <option value="ALL">All Users</option>
                <option value="BUYER">Buyers</option>
                <option value="SELLER">Sellers</option>
              </select>
            </div>
            <input
              value={kbForm.summary}
              onChange={(e) => setKbForm((f) => ({ ...f, summary: e.target.value }))}
              placeholder="Short summary (min 5 chars) *"
              required
              minLength={5}
              className="input-glass text-xs py-1.5 px-2.5 w-full"
            />
            <textarea
              value={kbForm.content}
              onChange={(e) => setKbForm((f) => ({ ...f, content: e.target.value }))}
              placeholder="Detailed resolution steps / guide content (min 10 chars) *"
              required
              minLength={10}
              rows={3}
              className="input-glass text-xs py-1.5 px-2.5 w-full"
            />
            <div className="flex justify-end">
              <button type="submit" disabled={kbBusy} className="btn-blue text-xs px-3 py-1.5 disabled:opacity-50">
                {kbBusy ? "Saving..." : kbEditId ? "Update Article" : "Publish Article"}
              </button>
            </div>
          </form>
          {kbArticles.map((a) => (
            <div key={a.id} className="text-xs border-b border-gray-100 pb-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="font-semibold">{a.title}</span> <span className="text-gray-400">[{a.category} · {a.audience}]</span>
                <p className="text-gray-500">{a.summary}</p>
                {a.content && <p className="text-gray-600 mt-1 whitespace-pre-wrap">{a.content}</p>}
              </div>
              <button
                type="button"
                onClick={() => {
                  setKbEditId(a.id);
                  setKbForm({
                    slug: a.slug || "",
                    title: a.title || "",
                    category: a.category || "ORDER",
                    audience: a.audience || "ALL",
                    summary: a.summary || "",
                    content: a.content || "",
                  });
                }}
                className="text-[11px] font-semibold text-brand-blue hover:underline shrink-0"
              >
                Edit
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-3">
        {tickets.map((t) => (
          <div key={t.id} className="card p-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon className="bg-brand-blue/10 text-brand-blue">
                  <LifeBuoy size={16} />
                </RowIcon>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-semibold text-sm">{t.subject}</p>
                    {t.priority && (
                      <StatusBadge
                        label={t.priority}
                        className={t.priority === "URGENT" ? "bg-red-100 text-red-700" : t.priority === "HIGH" ? "bg-amber-100 text-amber-800" : "bg-blue-50 text-blue-700"}
                      />
                    )}
                    {t.escalatedAt && <StatusBadge label="ESCALATED" className="bg-red-100 text-red-700" />}
                    {t.csatRating && <span className="text-xs text-amber-600 font-semibold">CSAT: {t.csatRating}/5 ★</span>}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-dark-textMuted truncate">
                    {CATEGORY_LABELS[t.category] || t.category} · {t.user?.name ?? "User"} ({t.user?.email})
                    {t.slaDueAt && ` · SLA: ${new Date(t.slaDueAt).toLocaleString()}`}
                  </p>
                  {t.messages[0] && <p className="text-xs text-gray-400 truncate mt-1">{t.messages[0].message}</p>}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <StatusBadge label={t.status.replace("_", " ")} className={statusColors[t.status]} />
                <TextAction variant="outline" onClick={() => expand(t.id)}>
                  {expandedId === t.id ? "Hide" : "View & Triage"}
                </TextAction>
              </div>
            </div>

            {expandedId === t.id && (
              <div className="mt-3 pt-3 border-t border-white/40 space-y-3">
                <div className="flex flex-wrap gap-2 items-center">
                  <Pill variant="outline" disabled={busy} onClick={() => runAiAssist(t.id)}>
                    <Bot size={13} className="inline mr-1" /> AI Triage &amp; Draft Reply
                  </Pill>
                  <Pill variant="outline" onClick={() => escalateTicket(t.id)}>
                    <AlertTriangle size={13} className="inline mr-1" /> Escalate
                  </Pill>
                  <select
                    value={assigneeSelection[t.id] || ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAssigneeSelection((prev) => ({ ...prev, [t.id]: val }));
                      if (val) assignStaff(t.id, val);
                    }}
                    className="input-glass text-xs py-1 px-2"
                  >
                    <option value="">{t.assignedToName ? `Assigned: ${t.assignedToName}` : "Assign staff..."}</option>
                    {staffUsers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name} ({s.role})</option>
                    ))}
                  </select>
                </div>

                {aiAssist && (
                  <div className="p-3 rounded-xl bg-brand-blue/5 border border-brand-blue/20 text-xs space-y-2">
                    <p className="font-semibold text-brand-blue">AI Support Copilot (Advisory Only)</p>
                    <p>{aiAssist.summary}</p>
                    <p>Suggested Category: <strong>{aiAssist.suggestedCategory}</strong> · Priority: <strong>{aiAssist.suggestedPriority}</strong></p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {(aiAssist.nextSteps || []).map((s: string, i: number) => <li key={i}>{s}</li>)}
                    </ul>
                    {aiAssist.draftReply && (
                      <TextAction variant="outline" onClick={() => setReply(aiAssist.draftReply)}>
                        Insert AI Draft into Reply Box
                      </TextAction>
                    )}
                  </div>
                )}

                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {expandedThread?.map((m) => (
                    <div
                      key={m.id}
                      className={`p-2.5 rounded-lg text-sm max-w-[85%] ${
                        m.isInternal
                          ? "bg-amber-50 border border-amber-200 ml-auto"
                          : m.isAdmin
                          ? "bg-brand-blue/10 ml-auto"
                          : "bg-gray-100 dark:bg-dark-border"
                      }`}
                    >
                      <p className="text-[10px] text-gray-500 mb-1 flex items-center gap-1">
                        {m.isInternal && <Lock size={10} />}
                        {m.isInternal ? "Internal Staff Note (Hidden from customer)" : m.isAdmin ? "Support Team" : t.user?.name ?? "User"}
                      </p>
                      {m.message}
                    </div>
                  ))}
                </div>
                {t.status !== "CLOSED" && (
                  <>
                    <label className="flex items-center gap-1.5 text-xs text-amber-700">
                      <input type="checkbox" checked={isInternal} onChange={(e) => setIsInternal(e.target.checked)} />
                      Internal staff note only (not visible to buyer/seller)
                    </label>
                    <div className="flex gap-2">
                      <input
                        value={reply}
                        onChange={(e) => setReply(e.target.value)}
                        placeholder={isInternal ? "Add internal investigation note…" : "Reply to customer…"}
                        className="input-glass text-sm flex-1"
                      />
                      <Pill variant="primary" disabled={busy || !reply.trim()} onClick={() => sendReply(t.id)}>
                        Send
                      </Pill>
                    </div>
                    <div className="flex gap-2">
                      {t.status !== "RESOLVED" && (
                        <TextAction variant="outline" disabled={busy} onClick={() => setTicketStatus(t.id, "RESOLVED")}>
                          Mark resolved
                        </TextAction>
                      )}
                      <TextAction variant="outline" disabled={busy} onClick={() => setTicketStatus(t.id, "CLOSED")}>
                        Close ticket
                      </TextAction>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
        {tickets.length === 0 && (
          <div className="card p-10 text-center text-sm text-gray-500 dark:text-dark-textMuted">
            No {status.toLowerCase().replace("_", " ")} support tickets.
          </div>
        )}
      </div>
    </div>
  );
}
