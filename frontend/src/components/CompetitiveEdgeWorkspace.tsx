import { FormEvent, useEffect, useState } from "react";
import { Gavel, FileSpreadsheet, Landmark, Video, MessageSquare, Sparkles, Radio, Download, CheckCircle2, ArrowRight, RefreshCw } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

type SubTab = "auctions" | "bom" | "credit" | "fat" | "whatsapp" | "tco";

interface AuctionBid {
  id: string;
  rank: number;
  sellerName: string;
  isMine: boolean;
  unitPrice: number;
  totalPrice: number;
  gstRatePercent: number;
  leadTimeDays: number;
  warrantyMonths: number;
  isWinning: boolean;
  createdAt: string;
}

interface ReverseAuctionItem {
  id: string;
  title: string;
  description?: string | null;
  quantity: number;
  unit: string;
  deliveryCity?: string | null;
  startingCeilingPrice: number;
  currentLowestPrice?: number | null;
  minDecrementInr: number;
  endsAt: string;
  extensionCount: number;
  status: string;
  bidCount: number;
  bids: AuctionBid[];
}

export default function CompetitiveEdgeWorkspace({ defaultTab = "auctions" }: { defaultTab?: SubTab }) {
  const { user } = useAuthStore();
  const isBuyer = user?.role === "BUYER";
  const isSeller = user?.role === "SELLER";
  const isStaff = ["ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"].includes(user?.role || "");

  const [tab, setTab] = useState<SubTab>(defaultTab);
  const [banner, setBanner] = useState<string>("");

  // Reverse Auctions
  const [auctions, setAuctions] = useState<ReverseAuctionItem[]>([]);
  const [newAucTitle, setNewAucTitle] = useState("");
  const [newAucQty, setNewAucQty] = useState("10");
  const [newAucCeiling, setNewAucCeiling] = useState("250000");
  const [bidDrafts, setBidDrafts] = useState<Record<string, string>>({});

  // BOM Importer
  const [bomTitle, setBomTitle] = useState("Factory Spares & Line BOM");
  const [bomText, setBomText] = useState("Rotary Pouch Packing Machine, 2, 84223000\nSS304 High Speed Nozzle Kit, 10, 848180");
  const [bomSessions, setBomSessions] = useState<any[]>([]);

  // Credit Lines
  const [creditLines, setCreditLines] = useState<any[]>([]);
  const [repayAmounts, setRepayAmounts] = useState<Record<string, string>>({});

  // Video FAT-Escrow
  const [inspections, setInspections] = useState<any[]>([]);
  const [fatOrderId, setFatOrderId] = useState("");
  const [fatVideoUrl, setFatVideoUrl] = useState("");
  const [fatCertUrl, setFatCertUrl] = useState("");

  // WhatsApp & GST
  const [waMsg, setWaMsg] = useState("500 kg masala packing machine chahiye Pune mein 1 week mein");
  const [waReply, setWaReply] = useState<any>(null);
  const [waSessions, setWaSessions] = useState<any[]>([]);
  const [gstOrderId, setGstOrderId] = useState("");
  const [ewayPreview, setEwayPreview] = useState<any>(null);

  // TCO Comparator
  const [tcoJson, setTcoJson] = useState(
    JSON.stringify(
      [
        { id: "Q1", sellerName: "Coimbatore Engineering Works", totalPrice: 285000, freightInr: 6500, deliveryDays: 12, warrantyMonths: 12, sellerRating: 4.5, verified: true },
        { id: "Q2", sellerName: "Technopac OEM Direct", totalPrice: 278000, freightInr: 3000, deliveryDays: 5, warrantyMonths: 24, sellerRating: 4.9, verified: true },
      ],
      null,
      2
    )
  );
  const [tcoResults, setTcoResults] = useState<any[]>([]);

  async function loadTabData(target: SubTab) {
    try {
      if (target === "auctions") {
        const res = await api.get("/edge/auctions");
        setAuctions(res.data?.auctions || []);
      } else if (target === "bom") {
        const res = await api.get("/edge/bom/sessions");
        setBomSessions(res.data?.sessions || []);
      } else if (target === "credit") {
        const res = await api.get("/edge/credit-lines/mine");
        setCreditLines(res.data?.creditLines || []);
      } else if (target === "fat") {
        const res = await api.get("/edge/inspection-escrow");
        setInspections(res.data?.inspections || []);
      } else if (target === "whatsapp") {
        const res = await api.get("/edge/whatsapp/sessions");
        setWaSessions(res.data?.sessions || []);
      }
    } catch {
      // Non-blocking initial load
    }
  }

  useEffect(() => {
    loadTabData(tab);
  }, [tab]);

  // Live auto-refresh every 5s while viewing active reverse auctions (pairs with Socket.IO /socket.io events for mobile & multi-tab clients)
  useEffect(() => {
    if (tab !== "auctions") return;
    const hasActive = auctions.some((a) => ["LIVE", "EXTENDED"].includes(a.status));
    if (!hasActive) return;
    const timer = window.setInterval(() => {
      loadTabData("auctions");
    }, 5000);
    return () => window.clearInterval(timer);
  }, [tab, auctions.length]);

  async function handleCreateAuction(e: FormEvent) {
    e.preventDefault();
    setBanner("");
    try {
      await api.post("/edge/auctions", {
        title: newAucTitle,
        quantity: Number(newAucQty) || 1,
        startingCeilingPrice: Number(newAucCeiling) || 50000,
        minDecrementInr: 1000,
        durationHours: 24,
      });
      setNewAucTitle("");
      setBanner("Live reverse auction launched! Suppliers are notified to bid.");
      await loadTabData("auctions");
    } catch (err: any) {
      setBanner(err?.response?.data?.error || "Failed to launch auction.");
    }
  }

  async function handlePlaceBid(auctionId: string) {
    const val = Number(bidDrafts[auctionId]);
    if (!val || val <= 0) return;
    setBanner("");
    try {
      const res = await api.post(`/edge/auctions/${auctionId}/bids`, { totalPrice: val, leadTimeDays: 5, warrantyMonths: 18 });
      setBanner(res.data?.extended ? "Bid placed! Auto-extended +2 min under popcorn rule." : "L1 Bid placed cleanly.");
      await loadTabData("auctions");
    } catch (err: any) {
      setBanner(err?.response?.data?.error || "Bid rejected.");
    }
  }

  async function handleAward(auctionId: string, bidId: string) {
    try {
      await api.post(`/edge/auctions/${auctionId}/award`, { bidId });
      setBanner("Reverse auction awarded cleanly.");
      await loadTabData("auctions");
    } catch (err: any) {
      setBanner(err?.response?.data?.error || "Award failed.");
    }
  }

  async function handleParseBom(e: FormEvent) {
    e.preventDefault();
    setBanner("");
    try {
      const res = await api.post("/edge/bom/parse", { title: bomTitle, rawText: bomText });
      setBanner(`BOM parsed: ${res.data.matchedCount} matched catalog SKU(s), ${res.data.unmatchedCount} ready for auto-RFQ.`);
      await loadTabData("bom");
    } catch (err: any) {
      setBanner(err?.response?.data?.error || "BOM parse failed.");
    }
  }

  async function handleConvertBom(sessionId: string) {
    try {
      const res = await api.post(`/edge/bom/${sessionId}/convert`, { mode: "BOTH" });
      setBanner(`Converted BOM: ${res.data.addedToCart} SKU(s) added to Cart + ${res.data.createdRfqCount} custom RFQ(s) dispatched!`);
      await loadTabData("bom");
    } catch (err: any) {
      setBanner(err?.response?.data?.error || "Conversion failed.");
    }
  }

  async function handleRepayCredit(lineId: string) {
    const amt = Number(repayAmounts[lineId]);
    if (!amt || amt <= 0) return;
    try {
      await api.post(`/edge/credit-lines/${lineId}/repay`, { amountInr: amt });
      setBanner(`Posted ₹${amt.toLocaleString("en-IN")} credit repayment.`);
      await loadTabData("credit");
    } catch (err: any) {
      setBanner(err?.response?.data?.error || "Repayment failed.");
    }
  }

  async function handleSubmitFatProof(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post("/edge/inspection-escrow", {
        orderId: fatOrderId.trim(),
        videoWalkthroughUrl: fatVideoUrl.trim(),
        calibrationCertUrl: fatCertUrl.trim() || undefined,
        testParameters: { speedVerified: true, safetyInterlockPass: true },
      });
      setFatOrderId("");
      setFatVideoUrl("");
      setBanner("Pre-dispatch Video FAT proof submitted to buyer.");
      await loadTabData("fat");
    } catch (err: any) {
      setBanner(err?.response?.data?.error || "Submission failed.");
    }
  }

  async function handleApproveFat(id: string) {
    try {
      const res = await api.post(`/edge/inspection-escrow/${id}/approve`, { requestCommissioning: true });
      setBanner(res.data.commissioningAutoDispatched ? "FAT approved, escrow milestone released & commissioning dispatched!" : "FAT approved & escrow released.");
      await loadTabData("fat");
    } catch (err: any) {
      setBanner(err?.response?.data?.error || "Approval failed.");
    }
  }

  async function handleWhatsappSim(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await api.post("/edge/whatsapp/simulate", { message: waMsg });
      setWaReply(res.data);
      await loadTabData("whatsapp");
    } catch (err: any) {
      setBanner(err?.response?.data?.error || "WhatsApp simulator failed.");
    }
  }

  async function handleEwayLookup() {
    if (!gstOrderId.trim()) return;
    try {
      const res = await api.get(`/edge/gst/orders/${gstOrderId.trim()}/eway-bill`);
      setEwayPreview(res.data);
    } catch (err: any) {
      setBanner(err?.response?.data?.error || "Could not load E-Way Bill JSON.");
    }
  }

  async function handleRunTco() {
    try {
      const quotes = JSON.parse(tcoJson);
      const res = await api.post("/edge/ai/tco-compare", { buyerHasGst: true, quotes });
      setTcoResults(res.data?.analysis || []);
    } catch (err: any) {
      setBanner(err?.response?.data?.error || "Invalid quote JSON or TCO error.");
    }
  }

  const tabs: { key: SubTab; label: string; icon: typeof Gavel }[] = [
    { key: "auctions", label: "Reverse Auctions", icon: Gavel },
    { key: "bom", label: "1-Click BOM", icon: FileSpreadsheet },
    { key: "credit", label: "B2B Credit Line", icon: Landmark },
    { key: "fat", label: "Video FAT -> Escrow", icon: Video },
    { key: "whatsapp", label: "WhatsApp & GST Exports", icon: MessageSquare },
    { key: "tco", label: "AI TCO Analyzer", icon: Sparkles },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Radio size={18} className="text-orange-500" /> BharathMart Competitive Edge Hub
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Live Reverse Auctions, 1-Click BOM Cart/RFQ Splitter, Net-30 Credit Ledger, Video FAT-Escrow, GST E-Way/Tally & AI TCO
          </p>
        </div>
        <button type="button" onClick={() => loadTabData(tab)} className="btn-secondary text-xs inline-flex items-center gap-1.5">
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                active
                  ? "bg-brand-blue text-white border-brand-blue shadow-xs"
                  : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-brand-blue"
              }`}
            >
              <Icon size={13} /> {item.label}
            </button>
          );
        })}
      </div>

      {banner && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/40 px-4 py-2.5 text-xs font-medium text-blue-800 dark:text-blue-200">
          {banner}
        </div>
      )}

      {tab === "auctions" && (
        <div className="space-y-4">
          {(isBuyer || isStaff) && (
            <form onSubmit={handleCreateAuction} className="card p-4 grid sm:grid-cols-4 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Auction Title</label>
                <input value={newAucTitle} onChange={(e) => setNewAucTitle(e.target.value)} required placeholder="e.g. 500 Kg SS304 Spice Pulverizer Tender" className="input-glass w-full mt-1 text-sm" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Qty / Ceiling (₹)</label>
                <div className="flex gap-2 mt-1">
                  <input value={newAucQty} onChange={(e) => setNewAucQty(e.target.value)} type="number" min={1} className="input-glass w-20 text-sm" />
                  <input value={newAucCeiling} onChange={(e) => setNewAucCeiling(e.target.value)} type="number" min={1000} className="input-glass flex-1 text-sm" />
                </div>
              </div>
              <button type="submit" className="btn-primary text-xs py-2.5">Launch Live Auction</button>
            </form>
          )}

          {auctions.length === 0 ? (
            <div className="card p-6 text-center text-xs text-slate-500">No live reverse auctions right now.</div>
          ) : (
            <div className="space-y-3">
              {auctions.map((auc) => (
                <div key={auc.id} className="card p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 mr-2">{auc.status}</span>
                      <span className="font-bold text-sm text-slate-900 dark:text-white">{auc.title}</span>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {auc.quantity} {auc.unit} • Ceiling ₹{auc.startingCeilingPrice.toLocaleString("en-IN")} • Min step ₹{auc.minDecrementInr.toLocaleString("en-IN")} • Ends {new Date(auc.endsAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] text-slate-400">Current L1 Lowest</div>
                      <div className="text-lg font-black text-emerald-600">
                        ₹{(auc.currentLowestPrice ?? auc.startingCeilingPrice).toLocaleString("en-IN")}
                      </div>
                    </div>
                  </div>

                  {auc.bids.length > 0 && (
                    <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-2">
                      {auc.bids.slice(0, 5).map((b) => (
                        <div key={b.id} className="flex items-center justify-between text-xs py-1 px-2 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                          <span className="font-semibold">
                            #{b.rank} {b.sellerName} {b.isMine && "(You)"}
                          </span>
                          <div className="flex items-center gap-3">
                            <span>{b.leadTimeDays}d dispatch • {b.warrantyMonths}m warranty</span>
                            <span className="font-bold text-slate-900 dark:text-white">₹{b.totalPrice.toLocaleString("en-IN")}</span>
                            {(isBuyer || isStaff) && auc.status !== "AWARDED" && (
                              <button type="button" onClick={() => handleAward(auc.id, b.id)} className="px-2 py-0.5 rounded bg-brand-blue text-white font-semibold">
                                Award
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {(isSeller || isStaff) && ["LIVE", "EXTENDED"].includes(auc.status) && (
                    <div className="flex gap-2 pt-1">
                      <input
                        type="number"
                        placeholder={`Bid <= ₹${Math.max(1, (auc.currentLowestPrice ?? auc.startingCeilingPrice) - (auc.currentLowestPrice ? auc.minDecrementInr : 0)).toLocaleString("en-IN")}`}
                        value={bidDrafts[auc.id] || ""}
                        onChange={(e) => setBidDrafts((prev) => ({ ...prev, [auc.id]: e.target.value }))}
                        className="input-glass text-xs flex-1"
                      />
                      <button type="button" onClick={() => handlePlaceBid(auc.id)} className="btn-primary text-xs">
                        Drop Counter-Bid
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "bom" && (
        <div className="space-y-4">
          <form onSubmit={handleParseBom} className="card p-4 space-y-3">
            <div className="flex flex-wrap gap-3 items-center justify-between">
              <input value={bomTitle} onChange={(e) => setBomTitle(e.target.value)} className="input-glass text-sm flex-1" placeholder="BOM Session Title" />
              <button type="submit" className="btn-primary text-xs">Parse & Match Catalog BOM</button>
            </div>
            <textarea value={bomText} onChange={(e) => setBomText(e.target.value)} rows={4} className="input-glass w-full text-xs font-mono" placeholder="Item Name, Qty, HSN/Specs (one per line)" />
          </form>

          {bomSessions.map((s) => (
            <div key={s.id} className="card p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-sm">{s.title}</h4>
                  <p className="text-xs text-slate-500">
                    Matched: <strong>{s.matchedCount}</strong> • Unmatched: <strong>{s.unmatchedCount}</strong> • Est. Total ₹{Number(s.estimatedTotalInr || 0).toLocaleString("en-IN")} (Save ₹{Math.round(s.estimatedItcInr || 0).toLocaleString("en-IN")} GST ITC)
                  </p>
                </div>
                <button type="button" onClick={() => handleConvertBom(s.id)} className="btn-primary text-xs inline-flex items-center gap-1">
                  1-Click Cart + Auto-RFQ <ArrowRight size={12} />
                </button>
              </div>
              <div className="space-y-1">
                {(s.lines || []).map((line: any) => (
                  <div key={line.id} className="flex items-center justify-between text-xs py-1 px-2 rounded bg-slate-50 dark:bg-slate-800/50">
                    <span>#{line.lineNumber} {line.itemName} (×{line.quantity})</span>
                    <span className="font-semibold">{line.matchStatus}{line.matchedProductName ? ` -> ${line.matchedProductName}` : ""}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "credit" && (
        <div className="space-y-3">
          {creditLines.length === 0 ? (
            <div className="card p-6 text-center text-xs text-slate-500">No active B2B Net-Terms revolving credit lines on this account yet.</div>
          ) : (
            creditLines.map((cl) => (
              <div key={cl.id} className="card p-4 space-y-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-sm">{cl.buyerCompany} — Net-{cl.netDays} ({cl.status})</h4>
                    <p className="text-xs text-slate-500">Limit ₹{cl.approvedLimitInr.toLocaleString("en-IN")} • Utilized ₹{cl.utilizedInr.toLocaleString("en-IN")} • Available ₹{cl.availableLimitInr.toLocaleString("en-IN")}</p>
                  </div>
                  <div className="flex gap-2">
                    <input type="number" placeholder="Repay ₹" value={repayAmounts[cl.id] || ""} onChange={(e) => setRepayAmounts((p) => ({ ...p, [cl.id]: e.target.value }))} className="input-glass w-28 text-xs" />
                    <button type="button" onClick={() => handleRepayCredit(cl.id)} className="btn-secondary text-xs">Post Repay</button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === "fat" && (
        <div className="space-y-4">
          {(isSeller || isStaff) && (
            <form onSubmit={handleSubmitFatProof} className="card p-4 grid sm:grid-cols-4 gap-2 items-end">
              <input value={fatOrderId} onChange={(e) => setFatOrderId(e.target.value)} required placeholder="Order ID" className="input-glass text-xs" />
              <input value={fatVideoUrl} onChange={(e) => setFatVideoUrl(e.target.value)} required placeholder="FAT Video Walkthrough URL" className="input-glass text-xs sm:col-span-2" />
              <button type="submit" className="btn-primary text-xs">Upload FAT Proof</button>
            </form>
          )}
          {inspections.length === 0 ? (
            <div className="card p-6 text-center text-xs text-slate-500">No Video FAT-to-Escrow verification records yet.</div>
          ) : (
            inspections.map((ins) => (
              <div key={ins.id} className="card p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs space-y-0.5">
                  <div className="font-bold text-sm">Order #{ins.orderId.slice(-8).toUpperCase()} — {ins.status}</div>
                  {ins.videoWalkthroughUrl && <div className="text-blue-600 truncate max-w-md">{ins.videoWalkthroughUrl}</div>}
                </div>
                {(isBuyer || isStaff) && ins.status === "PROOF_SUBMITTED" && (
                  <button type="button" onClick={() => handleApproveFat(ins.id)} className="btn-primary text-xs inline-flex items-center gap-1">
                    <CheckCircle2 size={13} /> Sign Off & Release Escrow + Commissioning
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === "whatsapp" && (
        <div className="grid md:grid-cols-2 gap-4">
          <div className="card p-4 space-y-3">
            <h4 className="font-bold text-sm">WhatsApp Vernacular Commerce Bot</h4>
            <form onSubmit={handleWhatsappSim} className="flex gap-2">
              <input value={waMsg} onChange={(e) => setWaMsg(e.target.value)} className="input-glass flex-1 text-xs" placeholder="Try: STATUS, REORDER, or Hindi/English RFQ" />
              <button type="submit" className="btn-primary text-xs">Simulate</button>
            </form>
            {waReply && (
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 p-3 text-xs space-y-1">
                <div className="font-bold text-emerald-700 dark:text-emerald-300">Intent: {waReply.intent} ({waReply.mode})</div>
                <p className="text-slate-700 dark:text-slate-200 whitespace-pre-line">{waReply.reply}</p>
              </div>
            )}
            <div className="text-[11px] text-slate-400">Logged sessions: {waSessions.length}</div>
          </div>

          <div className="card p-4 space-y-3">
            <h4 className="font-bold text-sm">NIC E-Way Bill JSON & GSTR-1 / Tally XML Exports</h4>
            <div className="flex gap-2">
              <input value={gstOrderId} onChange={(e) => setGstOrderId(e.target.value)} placeholder="Order ID for E-Way Bill JSON" className="input-glass flex-1 text-xs" />
              <button type="button" onClick={handleEwayLookup} className="btn-secondary text-xs">Preview E-Way JSON</button>
            </div>
            {(isSeller || isStaff) && (
              <a href="/api/edge/gst/gstr1-export" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-blue hover:underline">
                <Download size={13} /> Download GSTR-1 CSV Summary
              </a>
            )}
            {ewayPreview && (
              <pre className="text-[10px] bg-slate-900 text-slate-100 rounded-lg p-2.5 overflow-x-auto max-h-40">
                {JSON.stringify(ewayPreview, null, 2)}
              </pre>
            )}
          </div>
        </div>
      )}

      {tab === "tco" && (
        <div className="card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm">AI Total Cost of Ownership (TCO) Quote Comparator</h4>
            <button type="button" onClick={handleRunTco} className="btn-primary text-xs">Compare Net TCO (ITC + Freight + Warranty)</button>
          </div>
          <textarea value={tcoJson} onChange={(e) => setTcoJson(e.target.value)} rows={5} className="input-glass w-full text-xs font-mono" />
          {tcoResults.length > 0 && (
            <div className="space-y-2">
              {tcoResults.map((r: any, idx: number) => (
                <div key={r.id || idx} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 flex flex-wrap justify-between items-center gap-2 text-xs">
                  <div>
                    <span className="font-bold text-sm">#{idx + 1} {r.sellerName}</span>
                    <span className="ml-2 px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">{r.recommendationTag}</span>
                    <p className="text-slate-500 mt-0.5">{r.rationale}</p>
                  </div>
                  <div className="text-right">
                    <div className="font-black text-emerald-600 text-sm">Net ₹{Number(r.netEffectiveCostInr).toLocaleString("en-IN")}</div>
                    <div className="text-[10px] text-slate-400">Score {r.tcoScore}/100</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
