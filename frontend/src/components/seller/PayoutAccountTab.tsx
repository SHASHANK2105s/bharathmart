import { useEffect, useState } from "react";
import { Landmark, ShieldCheck, AlertTriangle, Check } from "lucide-react";
import { api } from "../../api/client";
import { SellerPayoutAccount } from "../../types";

type FormState = {
  accountHolderName: string;
  accountNumber: string;
  ifscCode: string;
  bankName: string;
  panNumber: string;
  businessType: string;
};

const EMPTY: FormState = {
  accountHolderName: "",
  accountNumber: "",
  ifscCode: "",
  bankName: "",
  panNumber: "",
  businessType: "individual",
};

const businessTypes: { value: string; label: string }[] = [
  { value: "individual", label: "Individual" },
  { value: "proprietorship", label: "Proprietorship" },
  { value: "partnership", label: "Partnership" },
  { value: "private_limited", label: "Private Limited" },
  { value: "llp", label: "LLP" },
  { value: "trust", label: "Trust" },
  { value: "ngo", label: "NGO" },
];

const statusColors: Record<string, string> = {
  PENDING: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30",
  VERIFIED: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  REJECTED: "bg-brand-red/15 text-brand-red border-brand-red/25",
};

export default function PayoutAccountTab() {
  const [account, setAccount] = useState<SellerPayoutAccount | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");

  useEffect(() => {
    api
      .get<SellerPayoutAccount | null>("/sellers/me/payout-account")
      .then((res) => {
        if (res.data) setAccount(res.data);
      })
      .finally(() => setLoading(false));
  }, []);

  async function save() {
    setSaving(true);
    setError("");
    setSaved(false);
    setWarning("");
    try {
      const res = await api.put<SellerPayoutAccount>("/sellers/me/payout-account", {
        accountHolderName: form.accountHolderName,
        accountNumber: form.accountNumber,
        ifscCode: form.ifscCode,
        bankName: form.bankName || undefined,
        panNumber: form.panNumber || undefined,
        businessType: form.businessType,
      });
      setAccount(res.data);
      setForm(EMPTY);
      setSaved(true);
      if (res.data.routeWarning) setWarning(res.data.routeWarning);
      setTimeout(() => setSaved(false), 3000);
    } catch (err: any) {
      const serverMessage = err?.response?.data?.error?.message || err?.response?.data?.error;
      setError(
        typeof serverMessage === "string"
          ? serverMessage
          : "Couldn't save your bank details. Please check the fields and try again."
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-sm text-gray-400">Loading…</p>;

  return (
    <div className="grid md:grid-cols-2 gap-6">
      <div className="card p-5 space-y-3">
        <h3 className="font-semibold text-sm flex items-center gap-1.5">
          <Landmark size={16} /> {account ? "Update Bank Details" : "Add Bank Details"}
        </h3>
        <p className="text-xs text-gray-500 dark:text-dark-textMuted -mt-2">
          Just like other marketplaces, your buyer payments settle straight to your own bank account, minus the
          platform's commission — no manual payouts. Add your details once, then wait for admin verification below.
        </p>

        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">Account holder name</label>
        <input
          value={form.accountHolderName}
          onChange={(e) => setForm({ ...form, accountHolderName: e.target.value })}
          placeholder={account?.accountHolderName || "As it appears on your bank passbook/statement"}
          className="input-glass w-full"
        />

        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">Account number</label>
        <input
          value={form.accountNumber}
          onChange={(e) => setForm({ ...form, accountNumber: e.target.value.replace(/[^0-9]/g, "") })}
          placeholder={account ? `Ending in ${account.accountNumberLast4}` : "9-18 digit account number"}
          className="input-glass w-full"
        />

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">IFSC code</label>
            <input
              value={form.ifscCode}
              onChange={(e) => setForm({ ...form, ifscCode: e.target.value.toUpperCase() })}
              placeholder={account?.ifscCode || "e.g. HDFC0001234"}
              className="input-glass w-full"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">Bank name</label>
            <input
              value={form.bankName}
              onChange={(e) => setForm({ ...form, bankName: e.target.value })}
              placeholder={account?.bankName || "Optional"}
              className="input-glass w-full"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">PAN (for KYC)</label>
            <input
              value={form.panNumber}
              onChange={(e) => setForm({ ...form, panNumber: e.target.value.toUpperCase() })}
              placeholder={account?.panOnFile ? "On file — leave blank to keep" : "e.g. ABCDE1234F"}
              className="input-glass w-full"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">Business type</label>
            <select
              value={form.businessType}
              onChange={(e) => setForm({ ...form, businessType: e.target.value })}
              className="input-glass w-full"
            >
              {businessTypes.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error && <p className="text-brand-red text-xs">{error}</p>}
        {warning && (
          <p className="text-xs text-brand-yellow flex items-start gap-1">
            <AlertTriangle size={13} className="shrink-0 mt-0.5" /> {warning}
          </p>
        )}

        <button
          onClick={save}
          disabled={saving || !form.accountHolderName || !form.accountNumber || !form.ifscCode}
          className="btn-primary w-full flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          {saved ? (
            <>
              <Check size={15} /> Saved
            </>
          ) : saving ? (
            "Saving…"
          ) : account ? (
            "Update Bank Details"
          ) : (
            "Save Bank Details"
          )}
        </button>
      </div>

      <div className="card p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold text-sm">Payout Status</h3>
          {account && (
            <span
              className={`text-xs font-semibold px-2 py-1 rounded-full backdrop-blur-sm border ${statusColors[account.status]}`}
            >
              {account.status}
            </span>
          )}
        </div>

        {!account && <p className="text-sm text-gray-400">No bank details on file yet — add them to start receiving payouts.</p>}

        {account && (
          <div className="space-y-2 text-sm">
            <p>
              <span className="text-gray-500 dark:text-dark-textMuted">Account holder:</span> {account.accountHolderName}
            </p>
            <p>
              <span className="text-gray-500 dark:text-dark-textMuted">Account number:</span> •••• {account.accountNumberLast4}
            </p>
            <p>
              <span className="text-gray-500 dark:text-dark-textMuted">IFSC:</span> {account.ifscCode}
            </p>
            {account.bankName && (
              <p>
                <span className="text-gray-500 dark:text-dark-textMuted">Bank:</span> {account.bankName}
              </p>
            )}
            <p>
              <span className="text-gray-500 dark:text-dark-textMuted">Business type:</span>{" "}
              {businessTypes.find((b) => b.value === account.businessType)?.label || account.businessType}
            </p>

            {account.status === "VERIFIED" && (
              <p className="text-xs text-gray-500 dark:text-dark-textMuted flex items-center gap-1 pt-2 border-t border-white/40 mt-3">
                <ShieldCheck size={13} className="text-brand-blue" /> Verified — your order payments now split
                automatically to this account.
              </p>
            )}
            {account.status === "PENDING" && (
              <p className="text-xs text-gray-500 dark:text-dark-textMuted pt-2 border-t border-white/40 mt-3">
                Awaiting admin review. Until then, your order payments settle to the platform account and get paid
                out to you manually.
              </p>
            )}
            {account.status === "REJECTED" && (
              <p className="text-brand-red text-xs pt-2 border-t border-white/40 mt-3">
                {account.rejectionReason
                  ? `Rejected — ${account.rejectionReason}. Please correct and resubmit above.`
                  : "Your last submission was rejected. Please correct and resubmit above."}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
