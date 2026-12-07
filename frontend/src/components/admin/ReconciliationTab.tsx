import { useEffect, useState } from "react";
import { Download, Play, RefreshCw, Scale } from "lucide-react";
import { api } from "../../api/client";
import { Pill, StatusBadge, TextAction } from "./shared";

export default function ReconciliationTab() {
  const [summary, setSummary] = useState<any>(null);
  const [records, setRecords] = useState<any[]>([]);
  const [ledger, setLedger] = useState<any[]>([]);
  const [webhooks, setWebhooks] = useState<any[]>([]);
  const [view, setView] = useState<"records" | "ledger" | "webhooks" | "periods" | "notes">("records");
  const [periods, setPeriods] = useState<any[]>([]);
  const [notes, setNotes] = useState<any[]>([]);
  const [periodForm, setPeriodForm] = useState({ periodKey: "2026-12", periodType: "MONTHLY" });
  const [noteForm, setNoteForm] = useState({ noteType: "CREDIT_NOTE", orderId: "", amountInr: "", reason: "" });
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolutionNote, setResolutionNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const [sRes, rRes, lRes, wRes, pRes, nRes] = await Promise.all([
      api.get("/admin/v3/reconciliation/summary"),
      api.get("/admin/v3/reconciliation/records", { params: { status: statusFilter } }),
      api.get("/admin/v3/reconciliation/ledger"),
      api.get("/admin/v3/reconciliation/webhooks"),
      api.get("/admin/v3/reconciliation/periods").catch(() => ({ data: [] })),
      api.get("/admin/v3/reconciliation/notes").catch(() => ({ data: [] })),
    ]);
    setSummary(sRes.data);
    setRecords(rRes.data);
    setLedger(lRes.data);
    setWebhooks(wRes.data);
    setPeriods(pRes.data || []);
    setNotes(nRes.data || []);
  }

  async function createPeriod(e: React.FormEvent) {
    e.preventDefault();
    const [y, m] = periodForm.periodKey.split("-").map(Number);
    const start = y && m ? new Date(Date.UTC(y, m - 1, 1)) : new Date(Date.UTC(2026, 11, 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0, 23, 59, 59));
    await api.post("/admin/v3/reconciliation/periods", {
      periodKey: periodForm.periodKey,
      periodType: periodForm.periodType,
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
    });
    await load();
  }

  async function closePeriod(id: string, lock: boolean) {
    await api.post(`/admin/v3/reconciliation/periods/${id}/close`, { lock });
    await load();
  }

  async function createNote(e: React.FormEvent) {
    e.preventDefault();
    await api.post("/admin/v3/reconciliation/notes", {
      noteType: noteForm.noteType,
      orderId: noteForm.orderId,
      amountInr: Number(noteForm.amountInr),
      reason: noteForm.reason,
    });
    setNoteForm({ noteType: "CREDIT_NOTE", orderId: "", amountInr: "", reason: "" });
    await load();
  }

  async function downloadNotePdf(id: string, noteNumber: string) {
    const res = await api.get(`/admin/v3/reconciliation/notes/${id}/pdf`, { responseType: "blob" });
    const url = window.URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${noteNumber}.pdf`;
    a.click();
    window.URL.revokeObjectURL(url);
  }

  useEffect(() => {
    load().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  async function runReconciliation() {
    setBusy(true);
    try {
      await api.post("/admin/v3/reconciliation/run");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function resolveRecord(id: string) {
    if (resolutionNote.trim().length < 3) return;
    await api.post(`/admin/v3/reconciliation/records/${id}/resolve`, {
      resolutionNote: resolutionNote.trim(),
      createAdjustment: false,
    });
    setResolvingId(null);
    setResolutionNote("");
    await load();
  }

  async function exportCsv() {
    const res = await api.get("/admin/v3/reconciliation/export", { responseType: "blob" });
    const url = window.URL.createObjectURL(new Blob([res.data], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "BharathMart_Reconciliation_Report.csv";
    a.click();
    window.URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Scale size={20} className="text-brand-blue" />
            Financial Reconciliation Center &amp; Immutable Ledger
          </h2>
          <p className="text-xs text-gray-500">Paise-exact transaction matching, duplicate/mismatch detection, compensating ledger entries, and webhook audit.</p>
        </div>
        <div className="flex gap-2">
          <Pill variant="outline" onClick={exportCsv}><Download size={14} className="inline mr-1" /> Export CSV</Pill>
          <Pill variant="primary" disabled={busy} onClick={runReconciliation}>
            <Play size={14} className="inline mr-1" /> {busy ? "Reconciling..." : "Run Reconciliation"}
          </Pill>
        </div>
      </div>

      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          {Object.entries(summary.statusCounts || {}).map(([k, v]) => (
            <div key={k} className="card p-3">
              <p className="text-[11px] text-gray-500 truncate">{k}</p>
              <p className={`text-lg font-bold ${k !== "MATCHED" && k !== "RESOLVED" && Number(v) > 0 ? "text-red-600" : ""}`}>{String(v)}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <button onClick={() => setView("records")} className={view === "records" ? "tab-glass-active" : "tab-glass"}>Reconciliation Records</button>
          <button onClick={() => setView("ledger")} className={view === "ledger" ? "tab-glass-active" : "tab-glass"}>Immutable Ledger</button>
          <button onClick={() => setView("periods")} className={view === "periods" ? "tab-glass-active" : "tab-glass"}>Accounting Periods ({periods.length})</button>
          <button onClick={() => setView("notes")} className={view === "notes" ? "tab-glass-active" : "tab-glass"}>Credit &amp; Debit Notes ({notes.length})</button>
          <button onClick={() => setView("webhooks")} className={view === "webhooks" ? "tab-glass-active" : "tab-glass"}>Webhook Audit Log</button>
        </div>
        {view === "records" && (
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="input-glass text-xs">
            <option value="ALL">All Statuses</option>
            {["MATCHED", "UNMATCHED_ORDER", "UNMATCHED_GATEWAY", "AMOUNT_MISMATCH", "DUPLICATE_DETECTED", "DELAYED_CONFIRMATION", "FAILED_REFUND", "SETTLEMENT_DIFF", "INVESTIGATING", "RESOLVED"].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        )}
      </div>

      {view === "records" && (
        <div className="space-y-2">
          {records.map((r) => (
            <div key={r.id} className="card p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-mono font-semibold">Order #{r.orderId?.slice(-8) || "N/A"}</span>
                  <span className="ml-2 text-gray-500">Provider: {r.provider} · Expected: ₹{r.expectedInr} · Actual: ₹{r.actualInr} · Diff: ₹{r.discrepancyInr}</span>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge label={r.status} className={r.status === "MATCHED" || r.status === "RESOLVED" ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"} />
                  {r.status !== "MATCHED" && r.status !== "RESOLVED" && (
                    <TextAction variant="outline" onClick={() => setResolvingId(resolvingId === r.id ? null : r.id)}>Resolve</TextAction>
                  )}
                </div>
              </div>
              {resolvingId === r.id && (
                <div className="flex gap-2 pt-2 border-t border-gray-100">
                  <input value={resolutionNote} onChange={(e) => setResolutionNote(e.target.value)} placeholder="Resolution note..." className="input-glass text-xs flex-1" />
                  <Pill variant="primary" onClick={() => resolveRecord(r.id)}>Confirm Resolved</Pill>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {view === "ledger" && (
        <div className="card p-4 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-gray-500 border-b">
                <th className="pb-2">Type</th>
                <th className="pb-2">Direction</th>
                <th className="pb-2">Amount (INR)</th>
                <th className="pb-2">Description</th>
                <th className="pb-2">Idempotency Key</th>
                <th className="pb-2">Date</th>
              </tr>
            </thead>
            <tbody>
              {ledger.map((e) => (
                <tr key={e.id} className="border-b border-gray-100 dark:border-dark-border">
                  <td className="py-2 font-mono">{e.entryType}</td>
                  <td className={`py-2 font-semibold ${e.direction === "CREDIT" ? "text-emerald-600" : "text-red-600"}`}>{e.direction}</td>
                  <td className="py-2 font-semibold">₹{e.amountInr}</td>
                  <td className="py-2">{e.description}</td>
                  <td className="py-2 font-mono text-[10px] text-gray-400">{e.idempotencyKey}</td>
                  <td className="py-2 text-gray-400">{new Date(e.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {view === "periods" && (
        <div className="space-y-3">
          <form onSubmit={createPeriod} className="card p-4 flex flex-wrap gap-2 text-xs items-center">
            <input required value={periodForm.periodKey} onChange={(e) => setPeriodForm({ ...periodForm, periodKey: e.target.value })} placeholder="YYYY-MM (e.g. 2026-12)" className="input-glass w-40" />
            <select value={periodForm.periodType} onChange={(e) => setPeriodForm({ ...periodForm, periodType: e.target.value })} className="input-glass">
              <option value="MONTHLY">MONTHLY</option>
              <option value="QUARTERLY">QUARTERLY</option>
              <option value="ANNUAL">ANNUAL</option>
            </select>
            <button type="submit" className="btn-blue text-xs px-3 py-1.5">Open Financial Period</button>
          </form>
          {periods.map((p) => (
            <div key={p.id} className="card p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span><strong>{p.periodKey}</strong> ({p.periodType}) · {new Date(p.startsAt).toLocaleDateString()} – {new Date(p.endsAt).toLocaleDateString()}</span>
              <div className="flex items-center gap-2">
                <StatusBadge label={p.status} className={p.status === "LOCKED" ? "bg-red-100 text-red-700" : "bg-blue-100 text-blue-700"} />
                {p.status === "OPEN" && <TextAction variant="outline" onClick={() => closePeriod(p.id, false)}>Soft Close</TextAction>}
                {p.status !== "LOCKED" && <TextAction variant="outline" onClick={() => closePeriod(p.id, true)}>Close &amp; Lock Period</TextAction>}
              </div>
            </div>
          ))}
        </div>
      )}

      {view === "notes" && (
        <div className="space-y-3">
          <form onSubmit={createNote} className="card p-4 grid md:grid-cols-5 gap-2 text-xs">
            <select value={noteForm.noteType} onChange={(e) => setNoteForm({ ...noteForm, noteType: e.target.value })} className="input-glass">
              <option value="CREDIT_NOTE">CREDIT_NOTE</option>
              <option value="DEBIT_NOTE">DEBIT_NOTE</option>
            </select>
            <input required value={noteForm.orderId} onChange={(e) => setNoteForm({ ...noteForm, orderId: e.target.value })} placeholder="Order ID" className="input-glass" />
            <input required type="number" step="0.01" value={noteForm.amountInr} onChange={(e) => setNoteForm({ ...noteForm, amountInr: e.target.value })} placeholder="Amount ₹" className="input-glass" />
            <input required value={noteForm.reason} onChange={(e) => setNoteForm({ ...noteForm, reason: e.target.value })} placeholder="Tax adjustment reason" className="input-glass" />
            <button type="submit" className="btn-blue text-xs px-3">Issue GST Note</button>
          </form>
          {notes.map((n) => (
            <div key={n.id} className="card p-3 flex flex-wrap justify-between items-center gap-2 text-xs">
              <span><strong className="font-mono">{n.noteNumber}</strong> ({n.noteType}) · Order #{n.orderId.slice(-8)} · ₹{n.totalInr} — {n.reason}</span>
              <div className="flex items-center gap-2">
                <StatusBadge label={n.status} className="bg-green-100 text-green-700" />
                <TextAction variant="outline" onClick={() => downloadNotePdf(n.id, n.noteNumber)}>PDF</TextAction>
              </div>
            </div>
          ))}
        </div>
      )}

      {view === "webhooks" && (
        <div className="card p-4 space-y-2">
          {webhooks.map((w) => (
            <div key={w.id} className="flex justify-between text-xs border-b border-gray-100 pb-1">
              <span><strong>{w.provider}</strong> · {w.eventType} · EventID: <span className="font-mono">{w.eventId}</span></span>
              <StatusBadge label={w.status} className={w.signatureValid ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"} />
            </div>
          ))}
          {webhooks.length === 0 && <p className="text-xs text-gray-400">No webhook events logged yet.</p>}
        </div>
      )}
    </div>
  );
}
