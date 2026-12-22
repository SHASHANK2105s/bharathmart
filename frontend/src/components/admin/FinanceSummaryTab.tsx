import { useEffect, useState } from "react";
import {
  IndianRupee,
  AlertTriangle,
  FileText,
  ShieldCheck,
  CheckCircle2,
  Clock,
  Landmark,
  Download,
  Building2,
  RefreshCw,
  ExternalLink,
  ChevronRight,
  TrendingUp,
  Receipt,
  Layers,
} from "lucide-react";
import { api } from "../../api/client";
import { openInvoicePdf } from "../../utils/invoice";

interface FinanceSummary {
  totalOrders: number;
  totalGMV: number;
  taxableTurnover: number;
  totalSellerPayouts: number;
  totalPlatformCommission: number;
  totalEscrowInVault: number;
  totalEscrowReleased: number;
  tcsSec52Liability: number;
  payoutAccountsByStatus: Record<string, number>;
  ordersMissingTransfer: number;
}

interface EscrowMilestone {
  id: string;
  stepNumber: number;
  title: string;
  percentage: number;
  amount: number;
  status: string;
  releaseCondition: string;
  proofDocumentUrl?: string;
  proofTrackingNumber?: string;
  proofNotes?: string;
  releasedAt?: string;
}

interface EscrowOrder {
  orderId: string;
  orderNumber: string;
  totalAmount: number;
  createdAt: string;
  paymentStatus: string;
  buyer: { name: string; email: string; phone?: string };
  seller: { companyName: string; user: { name: string; email: string } };
  status: string;
  escrowVaultBalance: number;
  releasedAmount: number;
  milestones: EscrowMilestone[];
}

interface HsnRow {
  hsn: string;
  category: string;
  taxRate: string;
  salesVolume: number;
  taxableValue: number;
  gstAmount: number;
  tcsSec52: number;
}

interface MonthlyGstRow {
  month: string;
  grossSales: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  tcsSec52: number;
  returnStatus: string;
}

interface GstReport {
  summary: {
    totalGrossSales: number;
    taxableTurnover: number;
    totalGstCollected: number;
    cgstCollected: number;
    sgstCollected: number;
    igstCollected: number;
    tcsSec52Liability: number;
    financialYear: string;
  };
  hsnBreakdown: HsnRow[];
  monthlyLedger: MonthlyGstRow[];
}

interface PayoutOrder {
  orderId: string;
  orderNumber: string;
  totalAmount: number;
  sellerPayoutAmount: number;
  platformCommission: number;
  createdAt: string;
  razorpayPaymentId?: string;
  razorpayTransferId?: string;
  status: string;
  seller: { companyName: string; user: { name: string; email: string } };
  buyer: { name: string; email: string };
  bankAccount?: {
    bankName: string;
    ifscCode: string;
    accountHolderName: string;
    accountNumberLast4: string;
    status: string;
  } | null;
}

function money(n: number) {
  return `₹${(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

export default function FinanceSummaryTab() {
  const [activeSection, setActiveSection] = useState<"overview" | "escrow" | "gst" | "payouts" | "invoice">("overview");

  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [escrows, setEscrows] = useState<EscrowOrder[]>([]);
  const [gstReport, setGstReport] = useState<GstReport | null>(null);
  const [payouts, setPayouts] = useState<PayoutOrder[]>([]);
  const [loading, setLoading] = useState(true);

  // Invoice Lookup state
  const [orderId, setOrderId] = useState("");
  const [invoiceBusy, setInvoiceBusy] = useState(false);
  const [invoiceError, setInvoiceError] = useState("");

  // Action states
  const [releasingMilestoneId, setReleasingMilestoneId] = useState<string | null>(null);
  const [processingPayoutId, setProcessingPayoutId] = useState<string | null>(null);
  const [utrInputs, setUtrInputs] = useState<Record<string, string>>({});
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    loadAllFinanceData();
  }, []);

  async function loadAllFinanceData() {
    setLoading(true);
    try {
      const [sumRes, escRes, gstRes, payRes] = await Promise.allSettled([
        api.get<FinanceSummary>("/admin/finance-summary"),
        api.get<EscrowOrder[]>("/admin/escrow-transactions"),
        api.get<GstReport>("/admin/gst-report"),
        api.get<PayoutOrder[]>("/admin/payouts"),
      ]);

      if (sumRes.status === "fulfilled") setSummary(sumRes.value.data);
      if (escRes.status === "fulfilled") setEscrows(escRes.value.data);
      if (gstRes.status === "fulfilled") setGstReport(gstRes.value.data);
      if (payRes.status === "fulfilled") setPayouts(payRes.value.data);
    } finally {
      setLoading(false);
    }
  }

  async function handleReleaseMilestone(orderId: string, milestoneId: string) {
    setReleasingMilestoneId(milestoneId);
    setActionSuccess(null);
    try {
      await api.post(`/admin/escrow/${orderId}/milestone/${milestoneId}/release`);
      setActionSuccess(`Milestone payment released successfully from Escrow Vault to supplier!`);
      loadAllFinanceData();
    } catch (err: any) {
      alert(err?.response?.data?.error || "Failed to release milestone payment");
    } finally {
      setReleasingMilestoneId(null);
    }
  }

  async function handleProcessPayout(orderId: string) {
    setProcessingPayoutId(orderId);
    setActionSuccess(null);
    setActionError(null);
    try {
      const bankReferenceUtr = (utrInputs[orderId] || "").trim() || undefined;
      const res = await api.post(`/admin/payouts/${orderId}/process`, bankReferenceUtr ? { bankReferenceUtr } : {});
      setActionSuccess(`Payout processed! Bank UTR: ${res.data?.utr}`);
      loadAllFinanceData();
    } catch (err: any) {
      setActionError(err?.response?.data?.error || "Failed to settle seller payout");
    } finally {
      setProcessingPayoutId(null);
    }
  }

  async function lookupInvoice() {
    const id = orderId.trim();
    if (!id) return;
    setInvoiceBusy(true);
    setInvoiceError("");
    try {
      await openInvoicePdf(api, id);
    } catch (err: any) {
      setInvoiceError(err?.response?.data?.error ?? "Couldn't find an invoice for that order ID.");
    } finally {
      setInvoiceBusy(false);
    }
  }

  function exportGstCsv() {
    if (!gstReport) return;
    let csv = "Month,Gross Sales,Taxable Value,CGST (9%),SGST (9%),IGST (18%),TCS Sec 52 (1%),Status\n";
    for (const r of gstReport.monthlyLedger) {
      csv += `"${r.month}",${r.grossSales},${r.taxableValue},${r.cgst},${r.sgst},${r.igst},${r.tcsSec52},"${r.returnStatus}"\n`;
    }
    csv += "\nHSN Code,Category Description,Tax Rate,Sales Volume,Taxable Value,GST Amount,TCS (1%)\n";
    for (const h of gstReport.hsnBreakdown) {
      csv += `"${h.hsn}","${h.category}","${h.taxRate}",${h.salesVolume},${h.taxableValue},${h.gstAmount},${h.tcsSec52}\n`;
    }

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `BharathMart_GSTR8_TCS_Report_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  if (loading && !summary) {
    return (
      <div className="p-8 text-center text-gray-400 flex items-center justify-center gap-2">
        <RefreshCw size={18} className="animate-spin text-sky-400" />
        <span>Loading IndiaMART-grade Finance Reconciliation Engine…</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* IndiaMART Sub-navigation Bar */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-gray-800">
        <button
          onClick={() => setActiveSection("overview")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
            activeSection === "overview"
              ? "bg-sky-500/20 text-sky-400 border border-sky-500/30"
              : "text-gray-400 hover:text-white hover:bg-slate-800/60"
          }`}
        >
          <TrendingUp size={15} /> Financial Overview
        </button>
        <button
          onClick={() => setActiveSection("escrow")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
            activeSection === "escrow"
              ? "bg-amber-500/20 text-amber-400 border border-amber-500/30"
              : "text-gray-400 hover:text-white hover:bg-slate-800/60"
          }`}
        >
          <ShieldCheck size={15} /> B2B Escrow Milestones ({escrows.length})
        </button>
        <button
          onClick={() => setActiveSection("gst")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
            activeSection === "gst"
              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
              : "text-gray-400 hover:text-white hover:bg-slate-800/60"
          }`}
        >
          <Receipt size={15} /> GST &amp; GSTR-8 Compliance
        </button>
        <button
          onClick={() => setActiveSection("payouts")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
            activeSection === "payouts"
              ? "bg-indigo-500/20 text-indigo-400 border border-indigo-500/30"
              : "text-gray-400 hover:text-white hover:bg-slate-800/60"
          }`}
        >
          <Landmark size={15} /> Seller Payouts &amp; Settlements
        </button>
        <button
          onClick={() => setActiveSection("invoice")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
            activeSection === "invoice"
              ? "bg-purple-500/20 text-purple-400 border border-purple-500/30"
              : "text-gray-400 hover:text-white hover:bg-slate-800/60"
          }`}
        >
          <FileText size={15} /> GST Invoicing Desk
        </button>
      </div>

      {actionError && (
        <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs">{actionError}</div>
      )}
      {activeSection === "payouts" && payouts.length === 0 && (
        <p className="text-xs text-gray-400 py-4 text-center">No seller payouts matching current orders.</p>
      )}
      {actionSuccess && (
        <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs text-emerald-300 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 size={16} /> {actionSuccess}
          </span>
          <button onClick={() => setActionSuccess(null)} className="text-gray-400 hover:text-white text-xs">
            ✕
          </button>
        </div>
      )}

      {/* SECTION 1: OVERVIEW */}
      {activeSection === "overview" && summary && (
        <div className="space-y-6 animate-fadeIn">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="card p-5 bg-slate-900/80 border border-slate-800 relative overflow-hidden group">
              <div className="absolute right-3 top-3 text-sky-500/20 group-hover:text-sky-500/40 transition">
                <TrendingUp size={36} />
              </div>
              <p className="text-xs font-medium text-gray-400 flex items-center gap-1.5 uppercase tracking-wider">
                <IndianRupee size={12} className="text-sky-400" /> Total GMV
              </p>
              <h2 className="font-display font-extrabold text-2xl text-white mt-1.5">{money(summary.totalGMV)}</h2>
              <p className="text-xs text-gray-500 mt-1">Across {summary.totalOrders} commercial orders</p>
            </div>

            <div className="card p-5 bg-slate-900/80 border border-slate-800 relative overflow-hidden group">
              <div className="absolute right-3 top-3 text-amber-500/20 group-hover:text-amber-500/40 transition">
                <ShieldCheck size={36} />
              </div>
              <p className="text-xs font-medium text-gray-400 flex items-center gap-1.5 uppercase tracking-wider">
                <ShieldCheck size={12} className="text-amber-400" /> In-Transit Escrow
              </p>
              <h2 className="font-display font-extrabold text-2xl text-amber-400 mt-1.5">
                {money(summary.totalEscrowInVault || 0)}
              </h2>
              <p className="text-xs text-gray-500 mt-1">Held securely in platform vault</p>
            </div>

            <div className="card p-5 bg-slate-900/80 border border-slate-800 relative overflow-hidden group">
              <div className="absolute right-3 top-3 text-emerald-500/20 group-hover:text-emerald-500/40 transition">
                <Landmark size={36} />
              </div>
              <p className="text-xs font-medium text-gray-400 flex items-center gap-1.5 uppercase tracking-wider">
                <Landmark size={12} className="text-emerald-400" /> Seller Disbursals
              </p>
              <h2 className="font-display font-extrabold text-2xl text-white mt-1.5">{money(summary.totalSellerPayouts)}</h2>
              <p className="text-xs text-gray-500 mt-1">Split directly to manufacturer bank accounts</p>
            </div>

            <div className="card p-5 bg-slate-900/80 border border-slate-800 relative overflow-hidden group">
              <div className="absolute right-3 top-3 text-indigo-500/20 group-hover:text-indigo-500/40 transition">
                <Receipt size={36} />
              </div>
              <p className="text-xs font-medium text-gray-400 flex items-center gap-1.5 uppercase tracking-wider">
                <Receipt size={12} className="text-indigo-400" /> Platform Commission
              </p>
              <h2 className="font-display font-extrabold text-2xl text-indigo-400 mt-1.5">
                {money(summary.totalPlatformCommission)}
              </h2>
              <p className="text-xs text-gray-500 mt-1">Retained marketplace revenue</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="card p-5 bg-slate-900/70 border border-slate-800">
              <h3 className="font-bold text-sm text-white mb-3 flex items-center gap-2">
                <Building2 size={16} className="text-sky-400" /> Seller Payout Verification Health
              </h3>
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                  <span className="text-xs text-gray-400">Pending Review</span>
                  <p className="text-xl font-bold text-amber-400 mt-0.5">
                    {summary.payoutAccountsByStatus.PENDING || 0}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                  <span className="text-xs text-gray-400">Verified &amp; Active</span>
                  <p className="text-xl font-bold text-emerald-400 mt-0.5">
                    {summary.payoutAccountsByStatus.VERIFIED || 0}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                  <span className="text-xs text-gray-400">Flagged / Rejected</span>
                  <p className="text-xl font-bold text-red-400 mt-0.5">
                    {summary.payoutAccountsByStatus.REJECTED || 0}
                  </p>
                </div>
              </div>
            </div>

            <div className="card p-5 bg-slate-900/70 border border-slate-800">
              <h3 className="font-bold text-sm text-white mb-3 flex items-center gap-2">
                <Receipt size={16} className="text-emerald-400" /> India Section 52 GST TCS Liability
              </h3>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between p-2 rounded-lg bg-slate-950/50">
                  <span className="text-gray-400">Estimated Taxable Supplies:</span>
                  <span className="font-bold text-white">{money(summary.taxableTurnover || 0)}</span>
                </div>
                <div className="flex justify-between p-2 rounded-lg bg-slate-950/50">
                  <span className="text-gray-400">TCS Deducted @ 1% (Sec 52 CGST Act):</span>
                  <span className="font-bold text-emerald-400">{money(summary.tcsSec52Liability || 0)}</span>
                </div>
                <p className="text-[11px] text-gray-500 italic mt-1">
                  * BharathMart remits 1% TCS to Central/State tax accounts under GSTIN rules for online marketplaces.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: B2B ESCROW & MILESTONES DESK */}
      {activeSection === "escrow" && (
        <div className="space-y-4 animate-fadeIn">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <ShieldCheck size={18} className="text-amber-400" /> B2B High-Value Escrow &amp; Milestone Vault
              </h3>
              <p className="text-xs text-gray-400">
                Packaging plants, VFFS machines, and industrial conveyors milestone payment management.
              </p>
            </div>
            <button onClick={loadAllFinanceData} className="btn-secondary text-xs flex items-center gap-1 py-1.5 px-3">
              <RefreshCw size={12} /> Refresh Vault
            </button>
          </div>

          {escrows.length === 0 ? (
            <div className="card p-8 text-center text-gray-400">
              <ShieldCheck size={32} className="mx-auto text-gray-600 mb-2" />
              <p className="text-sm font-semibold">No active escrow holds at this moment.</p>
              <p className="text-xs text-gray-500 mt-1">Orders with total amount &gt; ₹25,000 appear here automatically.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {escrows.map((order) => (
                <div key={order.orderId} className="card p-5 bg-slate-900/90 border border-slate-800 space-y-4">
                  <div className="flex items-start justify-between flex-wrap gap-2 pb-3 border-b border-slate-800">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-slate-800 text-sky-400">
                          #{order.orderNumber}
                        </span>
                        <span className="text-xs text-gray-400">
                          {new Date(order.createdAt).toLocaleDateString("en-IN", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                            order.status === "COMPLETED_RELEASED"
                              ? "bg-emerald-500/20 text-emerald-400"
                              : "bg-amber-500/20 text-amber-400"
                          }`}
                        >
                          {order.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 mt-2 text-xs">
                        <p className="text-gray-300">
                          <span className="text-gray-500">Buyer:</span> <strong>{order.buyer?.name}</strong> (
                          {order.buyer?.email})
                        </p>
                        <p className="text-gray-300">
                          <span className="text-gray-500">Manufacturer:</span>{" "}
                          <strong>{order.seller?.companyName || "Direct Supplier"}</strong>
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-xs text-gray-400">Total Contract Value</span>
                      <p className="text-xl font-extrabold text-white">{money(order.totalAmount)}</p>
                      <p className="text-xs text-amber-400 mt-0.5">
                        Vault Balance: {money(order.escrowVaultBalance)}
                      </p>
                    </div>
                  </div>

                  {/* Milestones Stepper */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {order.milestones.map((m) => {
                      const isReleased = m.status === "RELEASED_TO_SELLER";
                      const isProofSubmitted = m.status === "PROOF_SUBMITTED";
                      return (
                        <div
                          key={m.id}
                          className={`p-3.5 rounded-xl border transition ${
                            isReleased
                              ? "bg-emerald-950/20 border-emerald-800/50"
                              : isProofSubmitted
                              ? "bg-sky-950/20 border-sky-800/50"
                              : "bg-slate-950/40 border-slate-800"
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wide">
                              Step {m.stepNumber} ({m.percentage}%)
                            </span>
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                isReleased
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : isProofSubmitted
                                  ? "bg-sky-500/20 text-sky-300"
                                  : "bg-amber-500/20 text-amber-300"
                              }`}
                            >
                              {m.status.replace(/_/g, " ")}
                            </span>
                          </div>
                          <h4 className="text-xs font-semibold text-white mb-1">{m.title}</h4>
                          <p className="text-base font-extrabold text-white mb-2">{money(m.amount)}</p>

                          {m.proofTrackingNumber && (
                            <div className="p-2 mb-2 bg-slate-900 rounded border border-slate-800 text-[11px]">
                              <span className="text-gray-400">Transporter LR / Docket:</span>
                              <p className="font-mono font-bold text-sky-400">{m.proofTrackingNumber}</p>
                            </div>
                          )}

                          {!isReleased ? (
                            <button
                              onClick={() => handleReleaseMilestone(order.orderId, m.id)}
                              disabled={releasingMilestoneId === m.id}
                              className="w-full py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold transition flex items-center justify-center gap-1"
                            >
                              {releasingMilestoneId === m.id ? (
                                <RefreshCw size={12} className="animate-spin" />
                              ) : (
                                <CheckCircle2 size={12} />
                              )}
                              <span>Release {money(m.amount)}</span>
                            </button>
                          ) : (
                            <div className="text-[11px] text-emerald-400 font-medium flex items-center gap-1 justify-center py-1">
                              <CheckCircle2 size={12} /> Disbursed to Supplier
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: GST & GSTR-8 REPORT */}
      {activeSection === "gst" && gstReport && (
        <div className="space-y-6 animate-fadeIn">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Receipt size={18} className="text-emerald-400" /> GST Compliance &amp; GSTR-8 Marketplace Report
              </h3>
              <p className="text-xs text-gray-400">
                Form GSTR-8 (Statement for tax collection at source under Section 52) · FY {gstReport.summary.financialYear}
              </p>
            </div>
            <button onClick={exportGstCsv} className="btn-secondary text-xs flex items-center gap-1.5 py-2 px-3">
              <Download size={13} /> Export GSTR-8 CSV
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-4 bg-slate-900 rounded-xl border border-slate-800">
              <span className="text-xs text-gray-400">Gross Sourcing Volume</span>
              <p className="text-lg font-bold text-white mt-1">{money(gstReport.summary.totalGrossSales)}</p>
            </div>
            <div className="p-4 bg-slate-900 rounded-xl border border-slate-800">
              <span className="text-xs text-gray-400">Net Taxable Turnover</span>
              <p className="text-lg font-bold text-sky-400 mt-1">{money(gstReport.summary.taxableTurnover)}</p>
            </div>
            <div className="p-4 bg-slate-900 rounded-xl border border-slate-800">
              <span className="text-xs text-gray-400">Total GST Calculated (18%)</span>
              <p className="text-lg font-bold text-amber-400 mt-1">{money(gstReport.summary.totalGstCollected)}</p>
            </div>
            <div className="p-4 bg-slate-900 rounded-xl border border-slate-800">
              <span className="text-xs text-gray-400">TCS Withheld (1% Sec 52)</span>
              <p className="text-lg font-bold text-emerald-400 mt-1">{money(gstReport.summary.tcsSec52Liability)}</p>
            </div>
          </div>

          {/* Monthly Filing Ledger */}
          <div className="card p-5 bg-slate-900/80 border border-slate-800">
            <h4 className="text-sm font-bold text-white mb-3">Monthly GSTR-8 Tax Return Summary</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950/80 text-gray-400 font-semibold border-b border-slate-800">
                  <tr>
                    <th className="py-2.5 px-3">Month</th>
                    <th className="py-2.5 px-3">Gross Sales</th>
                    <th className="py-2.5 px-3">Taxable Value</th>
                    <th className="py-2.5 px-3">CGST (9%)</th>
                    <th className="py-2.5 px-3">SGST (9%)</th>
                    <th className="py-2.5 px-3">IGST (18%)</th>
                    <th className="py-2.5 px-3">TCS (1%)</th>
                    <th className="py-2.5 px-3">Filing Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-gray-300">
                  {gstReport.monthlyLedger.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-800/30">
                      <td className="py-2.5 px-3 font-semibold text-white">{row.month}</td>
                      <td className="py-2.5 px-3">{money(row.grossSales)}</td>
                      <td className="py-2.5 px-3 text-sky-400">{money(row.taxableValue)}</td>
                      <td className="py-2.5 px-3">{money(row.cgst)}</td>
                      <td className="py-2.5 px-3">{money(row.sgst)}</td>
                      <td className="py-2.5 px-3">{money(row.igst)}</td>
                      <td className="py-2.5 px-3 font-bold text-emerald-400">{money(row.tcsSec52)}</td>
                      <td className="py-2.5 px-3">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                          {row.returnStatus}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* HSN Machinery Breakdown */}
          <div className="card p-5 bg-slate-900/80 border border-slate-800">
            <h4 className="text-sm font-bold text-white mb-3">Industrial Machinery HSN Breakdown</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950/80 text-gray-400 font-semibold border-b border-slate-800">
                  <tr>
                    <th className="py-2.5 px-3">HSN Code</th>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3">GST Rate</th>
                    <th className="py-2.5 px-3">Gross Sales</th>
                    <th className="py-2.5 px-3">Taxable Value</th>
                    <th className="py-2.5 px-3">GST Amount</th>
                    <th className="py-2.5 px-3">TCS (1%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-gray-300">
                  {gstReport.hsnBreakdown.map((row) => (
                    <tr key={row.hsn} className="hover:bg-slate-800/30">
                      <td className="py-2.5 px-3 font-mono font-bold text-sky-400">{row.hsn}</td>
                      <td className="py-2.5 px-3 text-white font-medium">{row.category}</td>
                      <td className="py-2.5 px-3 font-semibold text-amber-400">{row.taxRate}</td>
                      <td className="py-2.5 px-3">{money(row.salesVolume)}</td>
                      <td className="py-2.5 px-3">{money(row.taxableValue)}</td>
                      <td className="py-2.5 px-3">{money(row.gstAmount)}</td>
                      <td className="py-2.5 px-3 font-bold text-emerald-400">{money(row.tcsSec52)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: SELLER PAYOUTS & SETTLEMENTS */}
      {activeSection === "payouts" && (
        <div className="space-y-4 animate-fadeIn">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Landmark size={18} className="text-indigo-400" /> Seller Payouts &amp; Direct Bank Settlement
              </h3>
              <p className="text-xs text-gray-400">
                Disburse merchant balances directly to verified Indian bank accounts (NEFT / RTGS / Razorpay Route).
              </p>
            </div>
            <button onClick={loadAllFinanceData} className="btn-secondary text-xs flex items-center gap-1 py-1.5 px-3">
              <RefreshCw size={12} /> Refresh Disbursals
            </button>
          </div>

          <div className="card p-5 bg-slate-900/90 border border-slate-800">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950/80 text-gray-400 font-semibold border-b border-slate-800">
                  <tr>
                    <th className="py-2.5 px-3">Order</th>
                    <th className="py-2.5 px-3">Manufacturer / Store</th>
                    <th className="py-2.5 px-3">Gross</th>
                    <th className="py-2.5 px-3">Fee</th>
                    <th className="py-2.5 px-3">Net Payout</th>
                    <th className="py-2.5 px-3">Bank Details</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-gray-300">
                  {payouts.map((p) => {
                    const isSettled = p.status === "SETTLED" || !!p.razorpayTransferId;
                    return (
                      <tr key={p.orderId} className="hover:bg-slate-800/30">
                        <td className="py-2.5 px-3 font-mono text-sky-400">#{p.orderNumber}</td>
                        <td className="py-2.5 px-3 font-semibold text-white">{p.seller?.companyName}</td>
                        <td className="py-2.5 px-3">{money(p.totalAmount)}</td>
                        <td className="py-2.5 px-3 text-red-400">-{money(p.platformCommission)}</td>
                        <td className="py-2.5 px-3 font-bold text-emerald-400">{money(p.sellerPayoutAmount)}</td>
                        <td className="py-2.5 px-3 text-gray-400">
                          {p.bankAccount ? (
                            <span>
                              {p.bankAccount.bankName} (..{p.bankAccount.accountNumberLast4})
                            </span>
                          ) : (
                            <span className="text-amber-500">No bank on file</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                              isSettled ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"
                            }`}
                          >
                            {isSettled ? "SETTLED" : "PENDING RELEASE"}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {!isSettled ? (
                            <div className="flex items-center justify-end gap-1.5">
                              <input
                                value={utrInputs[p.orderId] || ""}
                                onChange={(e) => setUtrInputs((prev) => ({ ...prev, [p.orderId]: e.target.value }))}
                                placeholder="NEFT/IMPS UTR"
                                className="input-glass text-[11px] py-1 px-2 w-28"
                              />
                              <button
                                onClick={() => handleProcessPayout(p.orderId)}
                                disabled={processingPayoutId === p.orderId}
                                className="py-1 px-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-xs font-bold transition flex items-center gap-1"
                              >
                                {processingPayoutId === p.orderId ? (
                                  <RefreshCw size={11} className="animate-spin" />
                                ) : (
                                  <Landmark size={11} />
                                )}
                                <span>Disburse</span>
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-gray-400 font-mono">
                              {p.razorpayTransferId?.slice(0, 14)}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 5: GST INVOICE LOOKUP */}
      {activeSection === "invoice" && (
        <div className="card p-6 bg-slate-900/80 border border-slate-800 space-y-4 animate-fadeIn">
          <div className="flex items-center gap-2">
            <FileText size={18} className="text-purple-400" />
            <h3 className="font-bold text-sm text-white">Direct GST Invoice Retrieval Desk</h3>
          </div>
          <p className="text-xs text-gray-400 leading-relaxed">
            Generate and inspect legally compliant GST tax invoices (HSN breakdown, supplier GSTIN, buyer GSTIN, CGST/SGST/IGST tax splits) for auditing or buyer dispute resolution.
          </p>

          <div className="flex gap-2 max-w-md">
            <input
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              placeholder="Enter 25-character Order ID (or last 8 characters)"
              className="input-glass text-xs flex-1"
            />
            <button
              onClick={lookupInvoice}
              disabled={invoiceBusy || !orderId.trim()}
              className="btn-secondary text-xs py-2 px-4"
            >
              {invoiceBusy ? "Fetching…" : "Open Tax Invoice"}
            </button>
          </div>
          {invoiceError && <p className="text-red-400 text-xs">{invoiceError}</p>}
        </div>
      )}
    </div>
  );
}
