import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import {
  Package,
  Layers,
  FileText,
  ShieldCheck,
  CheckCircle2,
  Clock,
  ArrowRight,
  TrendingUp,
  Download,
  Upload,
  Building2,
  PhoneCall
} from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { TECHNOPAC_COMPANY } from "../data/technopacCompany";
import { useSeo } from "../utils/useSeo";

interface ProcurementTender {
  id: string;
  category: string;
  title: string;
  quantity: string;
  specs: string;
  closingDate: string;
  status: "OPEN" | "REVIEWING" | "AWARDED";
}

const SAMPLE_TENDERS: ProcurementTender[] = [
  {
    id: "TP-PROC-2024-088",
    category: "Stainless Steel Raw Materials",
    title: "SS304 & SS316L Sheet Plates (2B / No. 4 Food-Grade Finish)",
    quantity: "25 Metric Tons",
    specs: "Thickness 1.5mm, 2.0mm, 3.0mm with chemical composition mill test certificate (MTC).",
    closingDate: "28 Nov 2024",
    status: "OPEN",
  },
  {
    id: "TP-PROC-2024-085",
    category: "Pneumatics & Automation",
    title: "Festo & SMC ISO Standard Pneumatic Cylinders & Valve Terminals",
    quantity: "150 Sets",
    specs: "DNC / DSNU series cylinders with 24VDC IP65 solenoid manifolds.",
    closingDate: "25 Nov 2024",
    status: "OPEN",
  },
  {
    id: "TP-PROC-2024-082",
    category: "Motors & Motion Control",
    title: "Delta / Siemens 750W & 1.5kW High-Torque AC Servo Systems",
    quantity: "60 Sets",
    specs: "EtherCAT / Modbus RTU communication with absolute multi-turn encoders.",
    closingDate: "22 Nov 2024",
    status: "REVIEWING",
  },
];

export default function SupplierPanel() {
  useSeo({ title: "OEM Component Supplier Hub", robots: "noindex,nofollow" });
  const { user } = useAuthStore();
  const [activeTab, setActiveTab] = useState<"tenders" | "pos" | "mtc" | "invoices">("tenders");
  const [tenderApplied, setTenderApplied] = useState<string | null>(null);
  const [tenders, setTenders] = useState<ProcurementTender[]>(SAMPLE_TENDERS);
  const [purchaseOrders, setPurchaseOrders] = useState<
    { poNumber: string; item: string; qty: string; status: string; due: string; totalAmount?: number }[]
  >([
    { poNumber: "PO-TP-2024-9912", item: "SS304 2B Sheets 2.0mm x 1250mm x 2500mm", qty: "12 Metric Tons", status: "In Transit to Coimbatore", due: "22 Nov 2024" },
    { poNumber: "PO-TP-2024-9844", item: "Delta B3 750W AC Servo Motor + Drive Sets", qty: "24 Sets", status: "Gate Inward Passed", due: "Received" },
  ]);
  const [biddingTenderId, setBiddingTenderId] = useState<string | null>(null);
  const [bidForm, setBidForm] = useState({ bidPricePerUnit: "", totalBidAmount: "", leadTimeDays: "14", notes: "" });
  const [bidError, setBidError] = useState("");
  const [bidSubmitting, setBidSubmitting] = useState(false);
  const [mtcUploading, setMtcUploading] = useState(false);
  const [mtcUrl, setMtcUrl] = useState("");
  const [mtcError, setMtcError] = useState("");

  function loadSupplierPortal() {
    if (!user) return;
    api.get("/portal/supplier/tenders")
      .then((res) => {
        if (res.data?.tenders && res.data.tenders.length > 0) {
          setTenders(res.data.tenders.map((t: any) => ({
            id: t.id,
            category: t.category.replace(/_/g, " "),
            title: t.title,
            quantity: `${t.quantityRequired} ${t.unit}`,
            specs: t.specifications,
            closingDate: new Date(t.deadline).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }),
            status: t.status === "OPEN" ? "OPEN" : "REVIEWING",
          })));
        }
        if (Array.isArray(res.data?.purchaseOrders) && res.data.purchaseOrders.length > 0) {
          setPurchaseOrders(
            res.data.purchaseOrders.map((po: any) => ({
              poNumber: po.poNumber || po.id,
              item: po.itemsSummary || po.description || "OEM Component Batch",
              qty: po.quantity ? `${po.quantity} units` : "Batch Lot",
              status: po.status || "CONFIRMED",
              due: po.expectedDelivery ? new Date(po.expectedDelivery).toLocaleDateString("en-IN") : "Scheduled",
              totalAmount: po.totalAmount,
            }))
          );
        }
      })
      .catch((err: any) => {
        setBidError(err?.response?.data?.error || "Showing sample tender preview; live tenders unavailable.");
      });
  }

  useEffect(() => {
    loadSupplierPortal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function submitTenderBid(tender: ProcurementTender) {
    setBidError("");
    setBidSubmitting(true);
    try {
      await api.post("/portal/supplier/bid", {
        tenderId: tender.id,
        bidPricePerUnit: Number(bidForm.bidPricePerUnit),
        totalBidAmount: Number(bidForm.totalBidAmount),
        leadTimeDays: Number(bidForm.leadTimeDays) || 14,
        notes: bidForm.notes.trim() || undefined,
        mtcSampleUrl: mtcUrl || undefined,
      });
      setTenderApplied(tender.title);
      setBiddingTenderId(null);
      setBidForm({ bidPricePerUnit: "", totalBidAmount: "", leadTimeDays: "14", notes: "" });
      loadSupplierPortal();
    } catch (err: any) {
      setBidError(err?.response?.data?.error || "Could not register tender quotation.");
    } finally {
      setBidSubmitting(false);
    }
  }

  function downloadPoSummary(po: { poNumber: string; item: string; qty: string; status: string; due: string; totalAmount?: number }) {
    const content = [
      `BharathMart / Technopac Purchase Order Summary`,
      `PO Number: ${po.poNumber}`,
      `Item: ${po.item}`,
      `Quantity: ${po.qty}`,
      `Status: ${po.status}`,
      `Delivery Due: ${po.due}`,
      po.totalAmount ? `Total Amount: ₹${po.totalAmount.toLocaleString("en-IN")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${po.poNumber}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  async function handleMtcUpload(file: File | undefined) {
    if (!file) return;
    setMtcError("");
    setMtcUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await api.post("/uploads/requirement-doc", form);
      setMtcUrl(res.data?.url || "uploaded");
    } catch (err: any) {
      setMtcError(err?.response?.data?.error || "Failed to upload MTC certificate.");
    } finally {
      setMtcUploading(false);
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="space-y-6 text-slate-100">
        {!user && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-center justify-between gap-2">
            <span>Sign in as a verified OEM Supplier to submit live bids and MTC certificates.</span>
            <Link to="/login" className="px-3 py-1 rounded-lg bg-[#0F172A] text-white font-semibold shrink-0">
              Sign In
            </Link>
          </div>
        )}
        {/* Top Header */}
        <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-mono uppercase font-bold border border-emerald-500/30 flex items-center gap-1.5">
                <Package size={13} /> OEM Component Vendor Portal
              </span>
              <span className="text-xs text-slate-400">• Procurement Hub: Coimbatore 50,000 Sq. Ft. Works</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white font-display">
              Supplier & Partner Procurement Gateway
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl">
              Bid on raw material tenders, manage confirmed Purchase Orders (POs), upload Mill Test Certificates (MTC), and submit delivery gate passes for Technopac Coimbatore manufacturing operations.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-300">
              Vendor Code: <strong className="text-white font-mono">TP-VND-4081</strong>
            </div>
            <a
              href={`mailto:${TECHNOPAC_COMPANY.contact.emailPrimary}?subject=OEM Supplier Inquiry`}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase tracking-wider transition shadow-lg"
            >
              Contact Procurement Desk
            </a>
          </div>
        </div>

        {/* Tab Controls */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-white/10 text-xs sm:text-sm font-semibold">
          {[
            { id: "tenders", label: `Open Component Tenders (${tenders.length})`, icon: Layers },
            { id: "pos", label: "Confirmed Purchase Orders (POs)", icon: FileText },
            { id: "mtc", label: "MTC Quality Compliance Upload", icon: ShieldCheck },
            { id: "invoices", label: "Billing & MSME Settlement", icon: TrendingUp },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-4 py-3 rounded-2xl transition-all flex items-center gap-2 shrink-0 ${
                  active
                    ? "bg-emerald-600 text-white shadow-lg shadow-emerald-600/30 font-bold"
                    : "text-slate-400 hover:text-white hover:bg-white/5"
                }`}
              >
                <Icon size={16} className={active ? "text-white" : "text-slate-400"} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab 1: Open Tenders */}
        {activeTab === "tenders" && (
          <div className="space-y-6">
            {tenderApplied && (
              <div className="p-4 bg-emerald-950/60 border border-emerald-500/40 rounded-xl text-xs text-emerald-300 flex items-center justify-between">
                <span>✓ Tender bid registered for <strong>{tenderApplied}</strong>. Procurement officer will review your quotation.</span>
                <button onClick={() => setTenderApplied(null)} className="text-slate-400 hover:text-white">Dismiss</button>
              </div>
            )}

            <div className="space-y-4">
              {tenders.map((tender) => (
                <div
                  key={tender.id}
                  className="bg-slate-900/80 border border-white/10 rounded-2xl p-5 hover:border-emerald-500/40 transition space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                        {tender.id}
                      </span>
                      <span className="text-xs text-slate-300 font-semibold">{tender.category}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          tender.status === "OPEN"
                            ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                            : "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                        }`}
                      >
                        ● {tender.status}
                      </span>
                    </div>
                    <span className="text-xs text-slate-400">Closing Date: {tender.closingDate}</span>
                  </div>

                  <div>
                    <h3 className="text-base font-bold text-white">{tender.title}</h3>
                    <p className="text-xs text-slate-300 mt-1">{tender.specs}</p>
                    <div className="flex items-center gap-4 text-xs text-slate-400 pt-2">
                      <span>Requirement: <strong className="text-white">{tender.quantity}</strong></span>
                      <span>Delivery Site: Coimbatore Factory Works</span>
                    </div>
                  </div>

                  {bidError && biddingTenderId === tender.id && (
                    <p className="text-xs text-red-400">{bidError}</p>
                  )}

                  {biddingTenderId === tender.id ? (
                    <div className="bg-black/30 border border-emerald-500/30 rounded-xl p-3 space-y-2">
                      <div className="grid sm:grid-cols-3 gap-2">
                        <input
                          type="number"
                          min="1"
                          placeholder="Unit price (₹)"
                          value={bidForm.bidPricePerUnit}
                          onChange={(e) => setBidForm((p) => ({ ...p, bidPricePerUnit: e.target.value }))}
                          className="bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        />
                        <input
                          type="number"
                          min="1"
                          placeholder="Total bid amount (₹)"
                          value={bidForm.totalBidAmount}
                          onChange={(e) => setBidForm((p) => ({ ...p, totalBidAmount: e.target.value }))}
                          className="bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        />
                        <input
                          type="number"
                          min="1"
                          placeholder="Lead time (days)"
                          value={bidForm.leadTimeDays}
                          onChange={(e) => setBidForm((p) => ({ ...p, leadTimeDays: e.target.value }))}
                          className="bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        />
                      </div>
                      <input
                        placeholder="Commercial notes / ISO compliance reference (optional)"
                        value={bidForm.notes}
                        onChange={(e) => setBidForm((p) => ({ ...p, notes: e.target.value }))}
                        className="w-full bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setBiddingTenderId(null)}
                          className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={bidSubmitting}
                          onClick={() => submitTenderBid(tender)}
                          className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold disabled:opacity-50"
                        >
                          {bidSubmitting ? "Submitting..." : "Confirm & Submit Bid"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-end gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBidError("");
                          setBiddingTenderId(tender.id);
                        }}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-md"
                      >
                        <span>Submit Commercial Tender Quotation</span>
                        <ArrowRight size={13} />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 2: Purchase Orders */}
        {activeTab === "pos" && (
          <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-6 space-y-6">
            <h3 className="text-lg font-bold text-white">Active Purchase Orders (PO)</h3>
            <div className="divide-y divide-white/5">
              {purchaseOrders.map((po, idx) => (
                <div key={idx} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="font-mono text-xs font-bold text-emerald-400 block mb-0.5">{po.poNumber}</span>
                    <h4 className="text-sm font-bold text-white">{po.item}</h4>
                    <p className="text-xs text-slate-400 mt-0.5">Quantity: {po.qty} • Delivery Due: {po.due}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold px-2.5 py-1 bg-white/5 border border-white/10 rounded-lg text-slate-200">
                      {po.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => downloadPoSummary(po)}
                      className="px-3.5 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-semibold transition"
                    >
                      Download PO
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 3: MTC Quality Compliance */}
        {activeTab === "mtc" && (
          <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-6 space-y-6">
            <h3 className="text-lg font-bold text-white">Mill Test Certificate (MTC) Repository</h3>
            <p className="text-xs text-slate-400">
              Technopac ISO 9001:2015 & CE guidelines mandate chemical composition and mechanical tensile certificates for all incoming raw materials prior to laser cutting.
            </p>
            <div className="p-8 border-2 border-dashed border-white/15 rounded-2xl text-center space-y-3">
              <Upload size={32} className="mx-auto text-emerald-400" />
              <p className="text-sm font-bold text-white">Upload Material Test Certificate (MTC) PDF</p>
              <p className="text-xs text-slate-400">Attach batch heat number, carbon % and tensile yield report</p>
              <label className="inline-block cursor-pointer px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl transition">
                {mtcUploading ? "Uploading MTC..." : "Browse & Upload MTC"}
                <input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  className="hidden"
                  disabled={mtcUploading}
                  onChange={(e) => handleMtcUpload(e.target.files?.[0])}
                />
              </label>
              {mtcUrl && <p className="text-xs text-emerald-300">MTC uploaded &amp; attached to vendor quotations ✓</p>}
              {mtcError && <p className="text-xs text-red-400">{mtcError}</p>}
            </div>
          </div>
        )}

        {/* Tab 4: Invoices */}
        {activeTab === "invoices" && (
          <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-6 space-y-6">
            <h3 className="text-lg font-bold text-white">Commercial Invoicing & Payments</h3>
            <div className="bg-black/30 border border-white/10 rounded-xl p-4 flex items-center justify-between text-xs">
              <div>
                <p className="font-bold text-white">Vendor Payment Settlement Terms: Net 30 Days (MSME Compliant)</p>
                <p className="text-slate-400">Coimbatore Finance Office: +91 98432 62378</p>
              </div>
              <span className="text-emerald-400 font-bold font-mono">Status: Up to Date</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
