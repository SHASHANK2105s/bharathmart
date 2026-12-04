import { useEffect, useState } from "react";
import { Landmark } from "lucide-react";
import { api } from "../../api/client";
import { Pill, TextAction, StatusBadge, RowIcon } from "./shared";

interface PendingPayoutAccount {
  id: string;
  accountHolderName: string;
  accountNumberLast4: string;
  ifscCode: string;
  bankName?: string | null;
  panOnFile: boolean;
  businessType: string;
  razorpayAccountId?: string | null;
  status: "PENDING" | "VERIFIED" | "REJECTED";
  seller: {
    companyName: string;
    user: { name: string; email: string };
  };
}

export default function PayoutAccountsTab() {
  const [accounts, setAccounts] = useState<PendingPayoutAccount[]>([]);
  const [rejectReason, setRejectReason] = useState<Record<string, string>>({});
  const [error, setError] = useState<Record<string, string>>({});

  function load() {
    api.get("/admin/payout-accounts/pending").then((res) => setAccounts(res.data));
  }

  useEffect(load, []);

  async function verify(id: string, status: "VERIFIED" | "REJECTED") {
    setError((e) => ({ ...e, [id]: "" }));
    try {
      await api.patch(`/admin/payout-accounts/${id}/verify`, {
        status,
        rejectionReason: status === "REJECTED" ? rejectReason[id] || undefined : undefined,
      });
      load();
    } catch (err: any) {
      setError((e) => ({ ...e, [id]: err?.response?.data?.error || "Couldn't update this account." }));
    }
  }

  return (
    <div>
      <p className="text-xs text-gray-500 dark:text-dark-textMuted mb-4">
        Sellers' own bank details, submitted from their dashboard for the Amazon-style split-payment flow. Verify
        here once their details check out — future order payments for that seller then split automatically to this
        account. Never shows the full account number or PAN, only the last 4 digits.
      </p>
      <div className="space-y-3">
        {accounts.map((a) => (
          <div key={a.id} className="card p-4">
            <div className="flex items-start justify-between flex-wrap gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <RowIcon className="bg-brand-blue/10 text-brand-blue mt-0.5">
                  <Landmark size={16} />
                </RowIcon>
                <div className="min-w-0">
                  <p className="font-semibold text-sm flex items-center gap-2 flex-wrap">
                    {a.seller.companyName}
                    {!a.razorpayAccountId && (
                      <StatusBadge label="No Razorpay linked account" className="bg-brand-red/10 text-brand-red border-brand-red/20" />
                    )}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-dark-textMuted truncate">
                    {a.seller.user.name} · {a.seller.user.email}
                  </p>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-xs text-gray-400">
                    <span>Holder: {a.accountHolderName}</span>
                    <span>Account: •••• {a.accountNumberLast4}</span>
                    <span>IFSC: {a.ifscCode}</span>
                    {a.bankName && <span>Bank: {a.bankName}</span>}
                    <span>Type: {a.businessType}</span>
                    <span>PAN on file: {a.panOnFile ? "Yes" : "No"}</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0 flex-wrap justify-end">
                <Pill variant="primary" onClick={() => verify(a.id, "VERIFIED")}>
                  Verify
                </Pill>
                <TextAction variant="danger" onClick={() => verify(a.id, "REJECTED")}>
                  Reject
                </TextAction>
              </div>
            </div>

            <div className="flex items-center gap-2 mt-3 pt-3 border-t border-white/40 flex-wrap">
              <span className="text-xs text-gray-400">Rejection reason (optional):</span>
              <input
                value={rejectReason[a.id] ?? ""}
                onChange={(e) => setRejectReason((r) => ({ ...r, [a.id]: e.target.value }))}
                placeholder="Reason shown to the seller"
                className="input-glass text-xs py-1.5 px-2 w-56"
              />
            </div>
            {error[a.id] && <p className="text-brand-red text-xs mt-2">{error[a.id]}</p>}
          </div>
        ))}
        {accounts.length === 0 && <p className="text-sm text-gray-400">No payout accounts awaiting review.</p>}
      </div>
    </div>
  );
}
