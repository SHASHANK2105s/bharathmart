import { FormEvent, useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, BookOpenCheck, MessageSquare, Plus, Trash2 } from "lucide-react";
import { api } from "../../api/client";
import { AlertBanner, EmptyState, KpiCard, SurfaceCard } from "../ui";

interface KhataParty {
  partyName: string;
  partyPhone: string | null;
  partyGstin: string | null;
  totalGave: number;
  totalReceived: number;
  netBalance: number;
  overdueInr: number;
  lastEntryAt: string;
}

interface KhataEntry {
  id: string;
  partyName: string;
  partyPhone?: string | null;
  partyGstin?: string | null;
  entryType: "GAVE_CREDIT" | "RECEIVED_PAYMENT";
  amountInr: number;
  invoiceNumber?: string | null;
  dueDate?: string | null;
  paymentMode: string;
  notes?: string | null;
  reminderSentAt?: string | null;
  createdAt: string;
}

interface KhataResponse {
  summary: {
    totalCreditGiven: number;
    totalReceived: number;
    totalReceivableInr: number;
    totalAdvancePayableInr: number;
    overduePartiesCount: number;
    partyCount: number;
  };
  parties: KhataParty[];
  entries: KhataEntry[];
}

export default function TradeKhataTab() {
  const [data, setData] = useState<KhataResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reminderBox, setReminderBox] = useState<{ partyName: string; reminderText: string; whatsappUrl?: string | null } | null>(null);
  const [form, setForm] = useState({
    partyName: "",
    partyPhone: "",
    partyGstin: "",
    entryType: "GAVE_CREDIT" as "GAVE_CREDIT" | "RECEIVED_PAYMENT",
    amountInr: "",
    invoiceNumber: "",
    dueDate: "",
    paymentMode: "UPI" as "UPI" | "NEFT" | "CASH" | "CHEQUE" | "CARD",
    notes: "",
  });

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await api.get<KhataResponse>("/panels/trade-khata");
      setData(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load TradeKhata party ledger.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function addEntry(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await api.post("/panels/trade-khata/entries", {
        partyName: form.partyName.trim(),
        partyPhone: form.partyPhone.trim() || undefined,
        partyGstin: form.partyGstin.trim() || undefined,
        entryType: form.entryType,
        amountInr: Number(form.amountInr),
        invoiceNumber: form.invoiceNumber.trim() || undefined,
        dueDate: form.dueDate || undefined,
        paymentMode: form.paymentMode,
        notes: form.notes.trim() || undefined,
      });
      setForm({
        partyName: "",
        partyPhone: "",
        partyGstin: "",
        entryType: "GAVE_CREDIT",
        amountInr: "",
        invoiceNumber: "",
        dueDate: "",
        paymentMode: "UPI",
        notes: "",
      });
      setNotice("TradeKhata ledger entry recorded.");
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not record ledger entry.");
    }
  }

  async function sendReminder(partyName: string) {
    setError("");
    try {
      const res = await api.post("/panels/trade-khata/remind", { partyName });
      setReminderBox({
        partyName,
        reminderText: res.data.reminderText,
        whatsappUrl: res.data.whatsappUrl,
      });
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not generate payment reminder.");
    }
  }

  async function deleteEntry(id: string) {
    setError("");
    try {
      await api.delete(`/panels/trade-khata/entries/${id}`);
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not remove entry.");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <BookOpenCheck size={20} className="text-brand-blue" />
          TradeKhata — Digital MSME Party Ledger
        </h2>
        <p className="text-xs text-slate-500">
          IndiaMART TradeKhata-style buyer credit tracking, GST invoice due dates, and WhatsApp payment reminders.
        </p>
      </div>

      {notice && <AlertBanner tone="success" title="Saved" message={notice} onDismiss={() => setNotice("")} />}
      {error && <AlertBanner tone="error" title="Error" message={error} onDismiss={() => setError("")} />}

      {reminderBox && (
        <SurfaceCard className="p-4 border-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-emerald-800 dark:text-emerald-200">
              Payment Reminder Prepared for {reminderBox.partyName}
            </p>
            <button type="button" onClick={() => setReminderBox(null)} className="text-xs text-slate-500 underline">
              Dismiss
            </button>
          </div>
          <p className="text-xs text-slate-700 dark:text-slate-200">{reminderBox.reminderText}</p>
          {reminderBox.whatsappUrl && (
            <a
              href={reminderBox.whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 underline"
            >
              <MessageSquare size={13} /> Open in WhatsApp
            </a>
          )}
        </SurfaceCard>
      )}

      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            title="You Will Get (Receivable)"
            value={`₹${data.summary.totalReceivableInr.toLocaleString("en-IN")}`}
            subtitle={`${data.summary.partyCount} parties`}
            icon={<ArrowUpRight size={16} />}
          />
          <KpiCard
            title="Total Collected"
            value={`₹${data.summary.totalReceived.toLocaleString("en-IN")}`}
            icon={<ArrowDownLeft size={16} />}
          />
          <KpiCard
            title="Overdue Parties"
            value={data.summary.overduePartiesCount}
            subtitle="Past due date"
            icon={<MessageSquare size={16} />}
          />
          <KpiCard
            title="Credit Advance / Payable"
            value={`₹${data.summary.totalAdvancePayableInr.toLocaleString("en-IN")}`}
            icon={<BookOpenCheck size={16} />}
          />
        </div>
      )}

      <SurfaceCard className="p-5">
        <h3 className="font-bold text-sm mb-3 flex items-center gap-1.5">
          <Plus size={15} className="text-brand-blue" /> Record Party Transaction
        </h3>
        <form onSubmit={addEntry} className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <input
            required
            placeholder="Business / Buyer Party Name *"
            value={form.partyName}
            onChange={(e) => setForm({ ...form, partyName: e.target.value })}
            className="input-glass"
          />
          <select
            value={form.entryType}
            onChange={(e) => setForm({ ...form, entryType: e.target.value as "GAVE_CREDIT" | "RECEIVED_PAYMENT" })}
            className="input-glass"
          >
            <option value="GAVE_CREDIT">Credit Given / Invoice Billed</option>
            <option value="RECEIVED_PAYMENT">Payment Received</option>
          </select>
          <input
            required
            type="number"
            min="1"
            step="0.01"
            placeholder="Amount ₹ *"
            value={form.amountInr}
            onChange={(e) => setForm({ ...form, amountInr: e.target.value })}
            className="input-glass"
          />
          <select
            value={form.paymentMode}
            onChange={(e) => setForm({ ...form, paymentMode: e.target.value as any })}
            className="input-glass"
          >
            {["UPI", "NEFT", "CASH", "CHEQUE", "CARD"].map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
          <input
            placeholder="Phone (+91...)"
            value={form.partyPhone}
            onChange={(e) => setForm({ ...form, partyPhone: e.target.value })}
            className="input-glass"
          />
          <input
            placeholder="Party GSTIN (optional)"
            value={form.partyGstin}
            onChange={(e) => setForm({ ...form, partyGstin: e.target.value })}
            className="input-glass"
          />
          <input
            placeholder="Invoice # (e.g. INV-204)"
            value={form.invoiceNumber}
            onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
            className="input-glass"
          />
          <input
            type="date"
            value={form.dueDate}
            onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
            className="input-glass"
          />
          <input
            placeholder="Notes / dispatch details…"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            className="input-glass md:col-span-3"
          />
          <button type="submit" className="btn-primary text-xs py-2 px-4">
            Save Entry
          </button>
        </form>
      </SurfaceCard>

      {loading && !data ? (
        <SurfaceCard className="p-6 text-xs text-slate-400">Loading TradeKhata entries…</SurfaceCard>
      ) : data && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <SurfaceCard className="p-5 space-y-3">
            <h3 className="font-bold text-sm">Party Balances ({data.parties.length})</h3>
            {data.parties.length === 0 ? (
              <EmptyState title="No TradeKhata parties yet" description="Record your first B2B invoice or collection above." />
            ) : (
              data.parties.map((p) => (
                <div key={p.partyName} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">{p.partyName}</p>
                    <p className="text-slate-500">
                      {p.partyPhone || "No phone"} {p.partyGstin ? `· GSTIN ${p.partyGstin}` : ""}
                      {p.overdueInr > 0 && <span className="text-red-600 font-semibold"> · Overdue ₹{p.overdueInr.toLocaleString("en-IN")}</span>}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`font-bold ${p.netBalance > 0 ? "text-amber-700" : "text-emerald-700"}`}>
                      {p.netBalance >= 0 ? `Get ₹${p.netBalance.toLocaleString("en-IN")}` : `Adv ₹${Math.abs(p.netBalance).toLocaleString("en-IN")}`}
                    </span>
                    {p.netBalance > 0 && (
                      <button
                        type="button"
                        onClick={() => sendReminder(p.partyName)}
                        className="tab-glass text-[11px] px-2.5 py-1"
                      >
                        Remind
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </SurfaceCard>

          <SurfaceCard className="p-5 space-y-3">
            <h3 className="font-bold text-sm">Recent Ledger Entries ({data.entries.length})</h3>
            {data.entries.length === 0 ? (
              <p className="text-xs text-slate-500">No entries recorded yet.</p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {data.entries.map((e) => (
                  <div key={e.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">
                        {e.partyName} · {e.invoiceNumber ? `${e.invoiceNumber} · ` : ""}{e.paymentMode}
                      </p>
                      <p className="text-slate-500 text-[11px]">
                        {new Date(e.createdAt).toLocaleDateString("en-IN")}
                        {e.dueDate ? ` · Due ${new Date(e.dueDate).toLocaleDateString("en-IN")}` : ""}
                        {e.reminderSentAt ? " · Reminded" : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`font-bold ${e.entryType === "GAVE_CREDIT" ? "text-amber-700" : "text-emerald-700"}`}>
                        {e.entryType === "GAVE_CREDIT" ? "-" : "+"}₹{e.amountInr.toLocaleString("en-IN")}
                      </span>
                      <button type="button" onClick={() => deleteEntry(e.id)} className="text-slate-400 hover:text-red-600" aria-label="Delete entry">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </div>
      )}
    </div>
  );
}
