import { useEffect, useState } from "react";
import { Download, IndianRupee, Receipt, Lock } from "lucide-react";
import { api } from "../../api/client";

export default function FinancialStatementsTab() {
  const [summary, setSummary] = useState<any>(null);
  const [settlements, setSettlements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    Promise.all([api.get("/seller-finance/summary"), api.get("/seller-finance/settlements")])
      .then(([sumRes, setRes]) => {
        setSummary(sumRes.data);
        setSettlements(setRes.data || []);
      })
      .catch((err: any) => setErrorMsg(err?.response?.data?.error || "Could not load financial statements."))
      .finally(() => setLoading(false));
  }, []);

  async function downloadCsv() {
    setErrorMsg("");
    try {
      const res = await api.get("/seller-finance/settlements?format=csv", { responseType: "blob" });
      const blob = new Blob([res.data], { type: "text/csv;charset=utf-8;" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "BharathMart_Settlement_Ledger.csv";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to export settlement CSV.");
    }
  }

  if (loading) return <div className="card p-6 text-sm text-gray-500">Loading Financial Statements…</div>;

  return (
    <div className="space-y-5">
      {errorMsg && <div className="card p-3 border-red-300 bg-red-50 text-red-700 text-xs">{errorMsg}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3 card p-5">
        <div>
          <h2 className="font-bold text-base flex items-center gap-2">
            <Receipt size={18} className="text-brand-blue" /> Financial Statements, Commission &amp; Tax Ledger
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Live order-by-order settlement ledger with marketplace commission ({summary?.commissionPercentApplied ?? 5}%), 1% Section 194O / GST-TCS withholding, GST collected, and escrow balances.
          </p>
        </div>
        <button type="button" onClick={downloadCsv} className="btn-primary text-xs inline-flex items-center gap-1.5">
          <Download size={14} /> Export Settlement CSV
        </button>
      </div>

      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="card p-4">
            <p className="text-[11px] uppercase font-bold text-gray-500 flex items-center gap-1">
              <IndianRupee size={12} /> Gross Active GMV
            </p>
            <p className="text-xl font-black mt-1">₹{Number(summary.grossGmv || 0).toLocaleString("en-IN")}</p>
          </div>
          <div className="card p-4">
            <p className="text-[11px] uppercase font-bold text-gray-500">Net Settled (Delivered)</p>
            <p className="text-xl font-black text-emerald-600 mt-1">₹{Number(summary.netSettledEarnings || 0).toLocaleString("en-IN")}</p>
          </div>
          <div className="card p-4">
            <p className="text-[11px] uppercase font-bold text-gray-500 flex items-center gap-1">
              <Lock size={12} /> Escrow Pending Release
            </p>
            <p className="text-xl font-black text-amber-600 mt-1">₹{Number(summary.escrowPendingRelease || 0).toLocaleString("en-IN")}</p>
          </div>
          <div className="card p-4">
            <p className="text-[11px] uppercase font-bold text-gray-500">Commission + TCS (1%)</p>
            <p className="text-base font-black text-slate-700 dark:text-slate-200 mt-1">
              ₹{Number((summary.totalCommission || 0) + (summary.totalTcsDeduction || 0)).toLocaleString("en-IN")}
            </p>
            <p className="text-[10px] text-gray-500">
              Comm ₹{Number(summary.totalCommission || 0).toLocaleString("en-IN")} · TCS ₹{Number(summary.totalTcsDeduction || 0).toLocaleString("en-IN")}
            </p>
          </div>
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-black/5 dark:bg-white/5 text-gray-500">
              <tr>
                <th className="p-3">Order / Invoice</th>
                <th className="p-3">Date</th>
                <th className="p-3">Buyer</th>
                <th className="p-3">Status</th>
                <th className="p-3">Gross (₹)</th>
                <th className="p-3">Commission</th>
                <th className="p-3">TCS (1%)</th>
                <th className="p-3">Net Payout</th>
                <th className="p-3">Escrow</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {settlements.map((s) => (
                <tr key={s.orderId}>
                  <td className="p-3 font-mono font-semibold">
                    #{s.orderId.slice(-8)}
                    {s.invoiceNumber && <span className="block text-[10px] text-brand-blue">{s.invoiceNumber}</span>}
                  </td>
                  <td className="p-3">{new Date(s.date).toLocaleDateString("en-IN")}</td>
                  <td className="p-3">{s.buyerName}</td>
                  <td className="p-3">
                    <span className="px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 font-semibold">{s.orderStatus}</span>
                  </td>
                  <td className="p-3 font-semibold">₹{Number(s.grossTotal).toLocaleString("en-IN")}</td>
                  <td className="p-3 text-rose-600">-₹{Number(s.platformCommission).toLocaleString("en-IN")}</td>
                  <td className="p-3 text-amber-700">-₹{Number(s.tcsDeduction).toLocaleString("en-IN")}</td>
                  <td className="p-3 font-black text-emerald-700 dark:text-emerald-400">₹{Number(s.netSellerPayout).toLocaleString("en-IN")}</td>
                  <td className="p-3 text-[11px]">{s.escrowStatus || s.paymentStatus}</td>
                </tr>
              ))}
              {settlements.length === 0 && (
                <tr>
                  <td colSpan={9} className="p-6 text-center text-gray-400">
                    No order settlements recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
