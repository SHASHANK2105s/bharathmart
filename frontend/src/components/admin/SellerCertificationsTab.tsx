import { useEffect, useState } from "react";
import { Award } from "lucide-react";
import { api } from "../../api/client";
import { Pill, TextAction, RowIcon } from "./shared";

interface PendingCertification {
  id: string;
  name: string;
  issuingBody: string | null;
  documentUrl: string | null;
  createdAt: string;
  seller: { companyName: string };
}

export default function SellerCertificationsTab() {
  const [requests, setRequests] = useState<PendingCertification[]>([]);

  function load() {
    api.get("/admin/seller-certifications").then((res) => setRequests(res.data));
  }

  useEffect(load, []);

  async function decide(id: string, decision: "VERIFIED" | "REJECTED") {
    await api.patch(`/admin/seller-certifications/${id}/decision`, { decision });
    load();
  }

  return (
    <div>
      <p className="text-xs text-gray-500 dark:text-dark-textMuted mb-4">
        Seller-submitted certifications (ISO, ISI, etc.) — verify against the attached document before approving;
        once verified, the certification shows publicly on the seller's storefront.
      </p>
      <div className="space-y-3">
        {requests.map((r) => (
          <div key={r.id} className="card p-4">
            <div className="flex items-start justify-between flex-wrap gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <RowIcon className="bg-brand-blue/10 text-brand-blue mt-0.5">
                  <Award size={16} />
                </RowIcon>
                <div className="min-w-0">
                  <p className="font-semibold text-sm">{r.name}</p>
                  <p className="text-xs text-gray-500 dark:text-dark-textMuted">
                    {r.seller.companyName} {r.issuingBody ? `· ${r.issuingBody}` : ""}
                  </p>
                  {r.documentUrl && (
                    <a href={r.documentUrl} target="_blank" rel="noreferrer" className="text-xs text-brand-blue underline">
                      View document
                    </a>
                  )}
                </div>
              </div>
              <div className="flex gap-2 shrink-0">
                <Pill variant="primary" onClick={() => decide(r.id, "VERIFIED")}>
                  Verify
                </Pill>
                <TextAction variant="danger" onClick={() => decide(r.id, "REJECTED")}>
                  Reject
                </TextAction>
              </div>
            </div>
          </div>
        ))}
        {requests.length === 0 && <p className="text-sm text-gray-400">No pending certification requests.</p>}
      </div>
    </div>
  );
}
