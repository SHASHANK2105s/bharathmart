import React, { useEffect, useState } from "react";
import {
  ShieldCheck,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Upload,
  ArrowRight,
  ExternalLink,
  Lock,
  DollarSign,
  FileText,
} from "lucide-react";
import { api } from "../api/client";

export interface EscrowMilestone {
  id: string;
  orderId: string;
  stepNumber: number;
  title: string;
  percentage: number;
  amount: number;
  status:
    | "PENDING_FUNDING"
    | "HELD_IN_ESCROW"
    | "PROOF_SUBMITTED"
    | "RELEASED_TO_SELLER"
    | "DISPUTED_FROZEN"
    | "REFUNDED_TO_BUYER";
  releaseCondition: string;
  proofDocumentUrl?: string;
  proofTrackingNumber?: string;
  proofNotes?: string;
  releasedAt?: string;
}

export interface OrderEscrowRecord {
  orderId: string;
  totalAmount: number;
  escrowVaultBalance: number;
  releasedAmount: number;
  status: "ACTIVE_ESCROW" | "COMPLETED_RELEASED" | "DISPUTED";
  milestones: EscrowMilestone[];
}

interface Props {
  orderId: string;
  isSeller?: boolean;
  isAdmin?: boolean;
  onRefresh?: () => void;
}

export default function EscrowMilestoneTracker({ orderId, isSeller = false, isAdmin = false }: Props) {
  const [data, setData] = useState<OrderEscrowRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  // Proof submission form state
  const [activeProofMilestoneId, setActiveProofMilestoneId] = useState<string | null>(null);
  const [proofTracking, setProofTracking] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const [proofNotes, setProofNotes] = useState("");

  const load = async () => {
    try {
      setLoading(true);
      const res = await api.get<OrderEscrowRecord>(`/escrow/order/${orderId}`);
      setData(res.data);
    } catch (err) {
      console.warn("Could not load escrow milestones:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (orderId) load();
  }, [orderId]);

  const handleRelease = async (milestoneId: string) => {
    if (!confirm("Release this milestone payment from the Escrow Vault to the supplier? This action is binding.")) {
      return;
    }
    setActionBusy(milestoneId);
    try {
      const res = await api.post<OrderEscrowRecord>(`/escrow/order/${orderId}/release`, { milestoneId });
      setData(res.data);
    } catch (err: any) {
      alert(err.response?.data?.error || "Failed to release milestone.");
    } finally {
      setActionBusy(null);
    }
  };

  const handleProofSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProofMilestoneId) return;
    setActionBusy(activeProofMilestoneId);
    try {
      const res = await api.post<OrderEscrowRecord>(`/escrow/order/${orderId}/proof`, {
        milestoneId: activeProofMilestoneId,
        trackingNumber: proofTracking || undefined,
        documentUrl: proofUrl || undefined,
        notes: proofNotes || undefined,
      });
      setData(res.data);
      setActiveProofMilestoneId(null);
      setProofTracking("");
      setProofUrl("");
      setProofNotes("");
    } catch (err: any) {
      alert(err.response?.data?.error || "Failed to submit dispatch proof.");
    } finally {
      setActionBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="p-4 bg-gray-50 rounded-2xl animate-pulse text-xs text-gray-500">
        Loading 100% Escrow Milestone Vault status...
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs overflow-hidden">
      {/* Header with Escrow Vault Badge */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-4 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
            <ShieldCheck size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-extrabold text-gray-900">B2B Wholesale Escrow Protection</h3>
              <span className="text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full border border-emerald-200">
                100% Zero-Fraud Vault
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Funds are held in a neutral trust account and released in milestone tranches upon verification.
            </p>
          </div>
        </div>

        {/* Vault Balance Pills */}
        <div className="flex items-center gap-2">
          <div className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-xs">
            <span className="text-gray-500 font-medium">Locked in Vault: </span>
            <strong className="text-amber-800 font-bold">₹{data.escrowVaultBalance.toLocaleString("en-IN")}</strong>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
            <span className="text-gray-500 font-medium">Released to Seller: </span>
            <strong className="text-emerald-800 font-bold">₹{data.releasedAmount.toLocaleString("en-IN")}</strong>
          </div>
        </div>
      </div>

      {/* Milestone Tranche Timeline */}
      <div className="space-y-3">
        {data.milestones.map((ms) => {
          const isReleased = ms.status === "RELEASED_TO_SELLER";
          const isProof = ms.status === "PROOF_SUBMITTED";
          const isFrozen = ms.status === "DISPUTED_FROZEN";

          return (
            <div
              key={ms.id}
              className={`p-4 rounded-xl border transition-all ${
                isReleased
                  ? "bg-emerald-50/40 border-emerald-200"
                  : isFrozen
                  ? "bg-rose-50/50 border-rose-300"
                  : isProof
                  ? "bg-blue-50/50 border-blue-200"
                  : "bg-gray-50/70 border-gray-200"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3 flex-1 min-w-[240px]">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 ${
                      isReleased
                        ? "bg-emerald-600 text-white"
                        : isProof
                        ? "bg-blue-600 text-white"
                        : "bg-gray-200 text-gray-700"
                    }`}
                  >
                    {isReleased ? <CheckCircle2 size={16} /> : ms.stepNumber}
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-gray-900">{ms.title}</span>
                      <span className="text-xs font-extrabold text-brand-blue">
                        ₹{ms.amount.toLocaleString("en-IN")} ({ms.percentage}%)
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500 mt-1 leading-relaxed">{ms.releaseCondition}</p>

                    {/* Proof Details if attached */}
                    {(ms.proofTrackingNumber || ms.proofDocumentUrl || ms.proofNotes) && (
                      <div className="mt-2.5 p-2.5 rounded-lg bg-white/80 border border-gray-200/80 text-[11px] space-y-1">
                        {ms.proofTrackingNumber && (
                          <div className="text-gray-700">
                            <strong>Transporter Docket / LR: </strong>
                            <span className="font-mono bg-gray-100 px-1.5 py-0.5 rounded">{ms.proofTrackingNumber}</span>
                          </div>
                        )}
                        {ms.proofDocumentUrl && (
                          <div>
                            <a
                              href={ms.proofDocumentUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-brand-blue font-semibold hover:underline inline-flex items-center gap-1"
                            >
                              <FileText size={12} /> View Freight / Inspection Slip <ExternalLink size={10} />
                            </a>
                          </div>
                        )}
                        {ms.proofNotes && (
                          <div className="text-gray-600 italic">"{ms.proofNotes}"</div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Status Badges & Action Buttons */}
                <div className="flex items-center gap-2 shrink-0">
                  {isReleased ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-bold text-xs">
                      <CheckCircle2 size={13} /> Released
                    </span>
                  ) : isFrozen ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 font-bold text-xs">
                      <AlertTriangle size={13} /> Frozen (Dispute)
                    </span>
                  ) : (
                    <>
                      {/* Supplier can submit proof for Phase 2 */}
                      {isSeller && ms.stepNumber === 2 && !ms.proofDocumentUrl && (
                        <button
                          onClick={() => setActiveProofMilestoneId(ms.id)}
                          className="px-3 py-1.5 rounded-lg bg-white hover:bg-gray-100 border border-gray-300 text-gray-800 font-semibold text-xs shadow-2xs inline-flex items-center gap-1.5"
                        >
                          <Upload size={13} /> Upload Dispatch Proof
                        </button>
                      )}

                      {/* Buyer or Admin can Release Milestone */}
                      {(!isSeller || isAdmin) && (
                        <button
                          onClick={() => handleRelease(ms.id)}
                          disabled={actionBusy === ms.id}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-2xs inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <DollarSign size={13} />
                          {actionBusy === ms.id ? "Releasing..." : `Release ₹${ms.amount.toLocaleString("en-IN")}`}
                        </button>
                      )}

                      {!isSeller && !isAdmin && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 font-bold text-xs">
                          <Lock size={12} /> Locked in Vault
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Proof Upload Inline Form for Sellers */}
              {activeProofMilestoneId === ms.id && (
                <form onSubmit={handleProofSubmit} className="mt-3.5 p-3 rounded-xl bg-white border border-blue-200 space-y-2.5">
                  <div className="text-xs font-bold text-gray-800">Submit Freight Dispatch / LR Proof</div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Transporter Docket / LR Number"
                      value={proofTracking}
                      onChange={(e) => setProofTracking(e.target.value)}
                      className="px-3 py-1.5 text-xs rounded-lg border border-gray-300 w-full"
                      required
                    />
                    <input
                      type="url"
                      placeholder="Document URL (or scan link)"
                      value={proofUrl}
                      onChange={(e) => setProofUrl(e.target.value)}
                      className="px-3 py-1.5 text-xs rounded-lg border border-gray-300 w-full"
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="Dispatch notes (transporter name, expected arrival date, etc.)"
                    value={proofNotes}
                    onChange={(e) => setProofNotes(e.target.value)}
                    className="px-3 py-1.5 text-xs rounded-lg border border-gray-300 w-full"
                  />
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setActiveProofMilestoneId(null)}
                      className="px-3 py-1 rounded-lg border border-gray-200 text-xs text-gray-600 hover:bg-gray-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={actionBusy === ms.id}
                      className="px-3.5 py-1 rounded-lg bg-brand-blue hover:bg-brand-blue/90 text-white text-xs font-bold shadow-2xs"
                    >
                      {actionBusy === ms.id ? "Saving..." : "Submit Proof for Release"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}


