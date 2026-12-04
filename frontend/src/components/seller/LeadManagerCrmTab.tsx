import { FormEvent, useEffect, useState } from "react";
import {
  Flame,
  Clock,
  MessageSquare,
  FileText,
  Plus,
  Trash2,
  UserCheck,
  CheckCircle2,
  Bookmark,
  Send,
} from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { LeadUsageSummary, Product } from "../../types";
import QuotationThreadList from "../QuotationThreadList";
import QuotationBuilderModal from "./QuotationBuilderModal";

const CRM_STAGES = [
  { key: "ALL", label: "All Leads" },
  { key: "NEW", label: "New" },
  { key: "HIGH_PRIORITY", label: "High Priority" },
  { key: "FOLLOW_UP_REQUIRED", label: "Follow-up Required" },
  { key: "CONTACTED", label: "Contacted" },
  { key: "QUOTATION_SENT", label: "Quotation Sent" },
  { key: "NEGOTIATION", label: "Negotiation" },
  { key: "WON", label: "Won" },
  { key: "LOST", label: "Lost" },
  { key: "ARCHIVED", label: "Archived" },
] as const;

interface CrmLead {
  id: string;
  leadType: "INQUIRY" | "BUY_REQUIREMENT";
  buyerUserId: string;
  buyerName: string;
  buyerPhone: string | null;
  buyerVerified: boolean;
  title: string;
  description: string;
  quantity?: string | null;
  unitOfMeasurement?: string | null;
  budget?: string | null;
  deliveryCity?: string | null;
  stage: string;
  priority: string;
  creditConsumed: boolean;
  leadSource: string;
  aiScore: number;
  aiTier: "HOT" | "WARM" | "STANDARD";
  aiReasons: string[];
  quotationsCount: number;
  latestQuotationStatus: string | null;
  activitiesCount: number;
  lastActivityNote: string | null;
  reminderAt: string | null;
  isOverdueReminder: boolean;
  assignedToName: string | null;
  notes: string | null;
  createdAt: string;
}

export default function LeadManagerCrmTab({
  products,
  sellerCompanyName,
  onUpgradeTab,
}: {
  products: Product[];
  sellerCompanyName: string;
  onUpgradeTab: () => void;
}) {
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [leadUsage, setLeadUsage] = useState<LeadUsageSummary | null>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [templates, setTemplates] = useState<Array<{ id: string; title: string; body: string }>>([]);
  const [stageFilter, setStageFilter] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);
  const [quotaError, setQuotaError] = useState("");

  const [expandedActivitiesKey, setExpandedActivitiesKey] = useState<string | null>(null);
  const [activitiesMap, setActivitiesMap] = useState<Record<string, any[]>>({});
  const [noteInput, setNoteInput] = useState("");
  const [reminderInput, setReminderInput] = useState("");
  const [assigneeInput, setAssigneeInput] = useState("");
  const [quotingLead, setQuotingLead] = useState<CrmLead | null>(null);
  const [expandedQuotesKey, setExpandedQuotesKey] = useState<string | null>(null);

  const [showTemplateMgr, setShowTemplateMgr] = useState(false);
  const [tplTitle, setTplTitle] = useState("");
  const [tplBody, setTplBody] = useState("");

  async function loadCrm() {
    setLoading(true);
    try {
      const { data } = await api.get("/seller-crm/leads");
      setLeads(data.leads || []);
      setLeadUsage(data.leadUsage || null);
      setAnalytics(data.analytics || null);
      setTemplates(data.templates || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCrm();
  }, []);

  async function updateCrm(lead: CrmLead, payload: Record<string, any>) {
    setQuotaError("");
    try {
      await api.patch(`/seller-crm/leads/${lead.leadType}/${lead.id}`, payload);
      await loadCrm();
      if (expandedActivitiesKey === `${lead.leadType}:${lead.id}`) {
        loadActivities(lead);
      }
    } catch (err: any) {
      if (err?.response?.status === 402) {
        setQuotaError(err.response.data?.error || "Monthly lead limit reached.");
      }
    }
  }

  async function loadActivities(lead: CrmLead) {
    const key = `${lead.leadType}:${lead.id}`;
    if (expandedActivitiesKey === key) {
      setExpandedActivitiesKey(null);
      return;
    }
    setExpandedActivitiesKey(key);
    try {
      const { data } = await api.get(`/seller-crm/leads/${lead.leadType}/${lead.id}/activities`);
      setActivitiesMap((prev) => ({ ...prev, [key]: data || [] }));
    } catch {
      // ignore
    }
  }

  async function addNote(lead: CrmLead) {
    if (!noteInput.trim()) return;
    await api.post(`/seller-crm/leads/${lead.leadType}/${lead.id}/activities`, {
      activityType: "NOTE",
      note: noteInput.trim(),
    });
    setNoteInput("");
    const key = `${lead.leadType}:${lead.id}`;
    const { data } = await api.get(`/seller-crm/leads/${lead.leadType}/${lead.id}/activities`);
    setActivitiesMap((prev) => ({ ...prev, [key]: data || [] }));
    loadCrm();
  }

  async function createTemplate(e: FormEvent) {
    e.preventDefault();
    if (!tplTitle.trim() || !tplBody.trim()) return;
    await api.post("/seller-crm/templates", { title: tplTitle.trim(), body: tplBody.trim() });
    setTplTitle("");
    setTplBody("");
    loadCrm();
  }

  async function deleteTemplate(id: string) {
    await api.delete(`/seller-crm/templates/${id}`);
    loadCrm();
  }

  const filtered = leads.filter((l) => (stageFilter === "ALL" ? true : l.stage === stageFilter));

  if (loading && leads.length === 0) {
    return <div className="card p-6 text-sm text-gray-500">Loading Lead Manager CRM…</div>;
  }

  return (
    <div className="space-y-4">
      {/* Conversion Analytics & Lead Usage Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="card p-3.5">
          <p className="text-[11px] uppercase font-bold text-gray-500">Total Leads</p>
          <p className="text-xl font-black mt-0.5">{analytics?.totalLeads ?? leads.length}</p>
        </div>
        <div className="card p-3.5">
          <p className="text-[11px] uppercase font-bold text-gray-500">Active Pipeline</p>
          <p className="text-xl font-black text-brand-blue mt-0.5">{analytics?.activePipelineCount ?? 0}</p>
        </div>
        <div className="card p-3.5">
          <p className="text-[11px] uppercase font-bold text-gray-500">Won / Converted</p>
          <p className="text-xl font-black text-emerald-600 mt-0.5">{analytics?.wonCount ?? 0}</p>
        </div>
        <div className="card p-3.5">
          <p className="text-[11px] uppercase font-bold text-gray-500">Conversion Rate</p>
          <p className="text-xl font-black mt-0.5">{analytics?.conversionRatePercent ?? 0}%</p>
        </div>
        <div className="card p-3.5">
          <p className="text-[11px] uppercase font-bold text-gray-500">Monthly Quota</p>
          <p className="text-sm font-bold mt-1">
            {leadUsage?.limit === null ? "Unlimited" : `${leadUsage?.used ?? 0} / ${leadUsage?.limit ?? 0}`}
          </p>
          {analytics?.overdueReminders > 0 && (
            <p className="text-[10px] font-bold text-rose-600 mt-0.5">
              {analytics.overdueReminders} overdue follow-up!
            </p>
          )}
        </div>
      </div>

      {quotaError && (
        <div className="card p-4 border-l-4 border-brand-red flex items-center justify-between gap-2">
          <p className="text-xs text-brand-red font-semibold">{quotaError}</p>
          <button onClick={onUpgradeTab} className="btn-primary text-xs">
            Upgrade Plan
          </button>
        </div>
      )}

      {/* Stage Filter Bar + Saved Templates Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {CRM_STAGES.map((st) => (
            <button
              key={st.key}
              type="button"
              onClick={() => setStageFilter(st.key)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                stageFilter === st.key
                  ? "bg-brand-blue text-white border-brand-blue"
                  : "bg-black/5 dark:bg-white/5 border-transparent hover:border-black/15"
              }`}
            >
              {st.label}
              {st.key !== "ALL" && analytics?.byStage?.[st.key] ? ` (${analytics.byStage[st.key]})` : ""}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowTemplateMgr((v) => !v)}
          className="btn-glass text-xs inline-flex items-center gap-1.5"
        >
          <Bookmark size={13} /> Saved Response Templates ({templates.length})
        </button>
      </div>

      {showTemplateMgr && (
        <div className="card p-4 space-y-3 border border-brand-blue/25">
          <h4 className="font-bold text-xs uppercase text-brand-blue">Quick Reply Templates</h4>
          <form onSubmit={createTemplate} className="grid sm:grid-cols-4 gap-2">
            <input
              required
              placeholder="Template title (e.g. Standard MOQ Reply)"
              value={tplTitle}
              onChange={(e) => setTplTitle(e.target.value)}
              className="input-glass text-xs"
            />
            <input
              required
              placeholder="Template message body..."
              value={tplBody}
              onChange={(e) => setTplBody(e.target.value)}
              className="input-glass text-xs sm:col-span-2"
            />
            <button type="submit" className="btn-primary text-xs inline-flex items-center justify-center gap-1">
              <Plus size={13} /> Save Template
            </button>
          </form>
          {templates.length > 0 && (
            <div className="grid sm:grid-cols-2 gap-2">
              {templates.map((t) => (
                <div key={t.id} className="p-2.5 rounded-lg bg-black/5 dark:bg-white/5 text-xs flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold">{t.title}</p>
                    <p className="text-gray-500 line-clamp-2">{t.body}</p>
                  </div>
                  <button type="button" onClick={() => deleteTemplate(t.id)} className="text-red-500 p-1">
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Leads List */}
      <div className="space-y-3">
        {filtered.map((lead) => {
          const actKey = `${lead.leadType}:${lead.id}`;
          const activitiesOpen = expandedActivitiesKey === actKey;
          const quotesOpen = expandedQuotesKey === actKey;

          return (
            <div
              key={actKey}
              className={`card p-4 space-y-3 ${lead.isOverdueReminder ? "border-l-4 border-rose-500" : ""}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-bold text-sm">{lead.buyerName}</p>
                    {lead.buyerVerified && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 inline-flex items-center gap-1">
                        <CheckCircle2 size={10} /> Verified Buyer
                      </span>
                    )}
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue">
                      {lead.leadType === "INQUIRY" ? "Direct Inquiry" : "RFQ Lead"} · {lead.leadSource}
                    </span>
                    <span
                      title={lead.aiReasons.join(" | ")}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                        lead.aiTier === "HOT"
                          ? "bg-orange-100 text-orange-700"
                          : lead.aiTier === "WARM"
                          ? "bg-amber-100 text-amber-700"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      <Flame size={10} /> AI Score {lead.aiScore}/100 ({lead.aiTier})
                    </span>
                    {!lead.creditConsumed && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                        Uses 1 lead credit
                      </span>
                    )}
                  </div>

                  <p className="text-xs font-semibold text-brand-blue">{lead.title}</p>
                  <p className="text-sm text-brand-text/80">{lead.description}</p>

                  {/* Transparent AI Scoring Reasons */}
                  {lead.aiReasons.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {lead.aiReasons.map((reason, idx) => (
                        <span key={idx} className="text-[10px] px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/5 text-gray-500">
                          {reason}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-3 text-[11px] text-gray-500 pt-1">
                    {lead.quantity && <span>Qty: {lead.quantity} {lead.unitOfMeasurement || ""}</span>}
                    {lead.budget && <span>Budget: {lead.budget}</span>}
                    {lead.deliveryCity && <span>Deliver to: {lead.deliveryCity}</span>}
                    {lead.assignedToName && (
                      <span className="inline-flex items-center gap-1 text-indigo-600 font-semibold">
                        <UserCheck size={11} /> Owner: {lead.assignedToName}
                      </span>
                    )}
                    {lead.reminderAt && (
                      <span className={`inline-flex items-center gap-1 font-semibold ${lead.isOverdueReminder ? "text-rose-600" : "text-amber-600"}`}>
                        <Clock size={11} /> Follow-up: {new Date(lead.reminderAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>

                {/* Stage Selector & Actions */}
                <div className="flex flex-col items-end gap-2 shrink-0">
                  <select
                    value={lead.stage}
                    onChange={(e) => updateCrm(lead, { stage: e.target.value })}
                    className="input-glass text-xs font-semibold py-1.5 px-2.5"
                  >
                    {CRM_STAGES.filter((s) => s.key !== "ALL").map((st) => (
                      <option key={st.key} value={st.key}>
                        {st.label}
                      </option>
                    ))}
                  </select>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setQuotingLead(lead)}
                      className="text-xs px-2.5 py-1 rounded-lg bg-brand-blue text-white font-semibold hover:opacity-90 inline-flex items-center gap-1"
                    >
                      <FileText size={12} /> Quote Builder
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedQuotesKey(quotesOpen ? null : actKey)}
                      className="text-xs px-2.5 py-1 rounded-lg bg-black/5 dark:bg-white/10 font-semibold"
                    >
                      Threads ({lead.quotationsCount})
                    </button>
                    <Link
                      to={`/chat?buyerUserId=${lead.buyerUserId}${lead.leadType === "INQUIRY" ? "" : ""}`}
                      className="text-xs px-2.5 py-1 rounded-lg bg-emerald-600/10 text-emerald-700 font-semibold inline-flex items-center gap-1 hover:bg-emerald-600 hover:text-white transition"
                    >
                      <MessageSquare size={12} /> Chat
                    </Link>
                    <button
                      type="button"
                      onClick={() => loadActivities(lead)}
                      className="text-xs px-2.5 py-1 rounded-lg bg-black/5 dark:bg-white/10 font-medium"
                    >
                      CRM Notes ({lead.activitiesCount})
                    </button>
                  </div>
                </div>
              </div>

              {quotesOpen && (
                <div className="pt-2 border-t border-black/10 dark:border-white/10">
                  <QuotationThreadList
                    inquiryId={lead.leadType === "INQUIRY" ? lead.id : undefined}
                    buyRequirementId={lead.leadType === "BUY_REQUIREMENT" ? lead.id : undefined}
                    viewerRole="SELLER"
                  />
                </div>
              )}

              {activitiesOpen && (
                <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5 space-y-3 text-xs">
                  <div className="grid sm:grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] font-bold text-gray-500 block mb-1">Next Follow-Up Reminder</label>
                      <div className="flex gap-1">
                        <input
                          type="datetime-local"
                          value={reminderInput}
                          onChange={(e) => setReminderInput(e.target.value)}
                          className="input-glass text-xs flex-1"
                        />
                        <button
                          type="button"
                          onClick={() => reminderInput && updateCrm(lead, { reminderAt: reminderInput })}
                          className="btn-glass text-xs"
                        >
                          Set
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-gray-500 block mb-1">Assign Staff Owner</label>
                      <div className="flex gap-1">
                        <input
                          placeholder="Rep name"
                          value={assigneeInput}
                          onChange={(e) => setAssigneeInput(e.target.value)}
                          className="input-glass text-xs flex-1"
                        />
                        <button
                          type="button"
                          onClick={() => assigneeInput.trim() && updateCrm(lead, { assignedToName: assigneeInput.trim() })}
                          className="btn-glass text-xs"
                        >
                          Assign
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-gray-500 block mb-1">Insert Saved Template</label>
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          if (e.target.value) setNoteInput(e.target.value);
                        }}
                        className="input-glass text-xs w-full"
                      >
                        <option value="">Choose quick template…</option>
                        {templates.map((t) => (
                          <option key={t.id} value={t.body}>
                            {t.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <input
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="Log call summary, buyer requirement note, or follow-up update..."
                      className="input-glass flex-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => addNote(lead)}
                      className="btn-primary text-xs inline-flex items-center gap-1"
                    >
                      <Send size={12} /> Add Note
                    </button>
                  </div>

                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {(activitiesMap[actKey] || []).map((a) => (
                      <div key={a.id} className="p-2 rounded-lg bg-white/60 dark:bg-slate-900/60 flex justify-between gap-2">
                        <div>
                          <span className="font-bold text-[10px] uppercase text-brand-blue mr-1.5">[{a.activityType}]</span>
                          <span>{a.note}</span>
                        </div>
                        <span className="text-[10px] text-gray-400 shrink-0">
                          {new Date(a.createdAt).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="card p-8 text-center text-sm text-gray-400">
            No leads in "{stageFilter}" stage yet.
          </div>
        )}
      </div>

      {quotingLead && (
        <QuotationBuilderModal
          leadType={quotingLead.leadType}
          leadId={quotingLead.id}
          buyerName={quotingLead.buyerName}
          products={products}
          sellerCompanyName={sellerCompanyName}
          onClose={() => setQuotingLead(null)}
          onSuccess={() => {
            loadCrm();
            setExpandedQuotesKey(`${quotingLead.leadType}:${quotingLead.id}`);
          }}
        />
      )}
    </div>
  );
}
