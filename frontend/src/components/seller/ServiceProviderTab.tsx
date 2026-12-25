import { useEffect, useState } from "react";
import { Wrench, Plus, Users, CalendarCheck2, FileText, Sparkles, CheckCircle2, AlertCircle } from "lucide-react";
import { api } from "../../api/client";

export default function ServiceProviderTab() {
  const [provider, setProvider] = useState<any>(null);
  const [categories, setCategories] = useState<any[]>([]);
  const [listings, setListings] = useState<any[]>([]);
  const [technicians, setTechnicians] = useState<any[]>([]);
  const [bookings, setBookings] = useState<any[]>([]);
  const [sellerPos, setSellerPos] = useState<any[]>([]);
  const [amcs, setAmcs] = useState<any[]>([]);
  const [selectedTechByWo, setSelectedTechByWo] = useState<Record<string, string>>({});
  const [quotingBookingId, setQuotingBookingId] = useState<string | null>(null);
  const [quoteDraft, setQuoteDraft] = useState({ labour: "2500", material: "0", travel: "0", inspection: "0", deliverables: "On-site servicing & test validation" });
  const [completingWoId, setCompletingWoId] = useState<string | null>(null);
  const [completionNote, setCompletionNote] = useState("");
  const [afterPhotoUrl, setAfterPhotoUrl] = useState("");
  const [msg, setMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const [loading, setLoading] = useState(true);

  // Provider onboarding fields
  const [businessName, setBusinessName] = useState("");
  const [city, setCity] = useState("Coimbatore");
  const [state, setState] = useState("Tamil Nadu");
  const [experienceYears, setExperienceYears] = useState("5");

  // New service listing fields
  const [svcTitle, setSvcTitle] = useState("");
  const [svcCatId, setSvcCatId] = useState("");
  const [svcPrice, setSvcPrice] = useState("2500");
  const [svcModel, setSvcModel] = useState("FIXED");
  const [svcScope, setSvcScope] = useState("Complete installation, alignment, safety verification & test run");

  // Technician form
  const [techName, setTechName] = useState("");
  const [techPhone, setTechPhone] = useState("");
  const [techSkills, setTechSkills] = useState("PLC, Mechanical, Hydraulics");

  async function loadAll() {
    setLoading(true);
    try {
      const [catRes, provRes, listRes, techRes, bookRes, poRes, amcRes] = await Promise.all([
        api.get("/services/categories").catch(() => ({ data: [] })),
        api.get("/services/providers/me").catch(() => ({ data: null })),
        api.get("/services/listings/mine").catch(() => ({ data: [] })),
        api.get("/services/technicians").catch(() => ({ data: [] })),
        api.get("/services/provider/bookings").catch(() => ({ data: [] })),
        api.get("/commerce/b2b/purchase-orders/seller").catch(() => ({ data: [] })),
        api.get("/services/amc-contracts/mine").catch(() => ({ data: [] })),
      ]);
      const cats = Array.isArray(catRes.data) ? catRes.data : [];
      setCategories(cats);
      if (!svcCatId && cats[0]?.id) setSvcCatId(cats[0].id);
      if (provRes.data) {
        setProvider(provRes.data);
        setBusinessName(provRes.data.businessName || "");
        setCity(provRes.data.city || "");
        setState(provRes.data.state || "");
        setExperienceYears(String(provRes.data.experienceYears ?? 5));
      }
      setListings(Array.isArray(listRes.data) ? listRes.data : []);
      setTechnicians(Array.isArray(techRes.data) ? techRes.data : []);
      setBookings(Array.isArray(bookRes.data) ? bookRes.data : []);
      setSellerPos(Array.isArray(poRes.data) ? poRes.data : []);
      setAmcs(Array.isArray(amcRes.data) ? amcRes.data : []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSaveProvider(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      const res = await api.put("/services/providers/me", {
        businessName,
        city,
        state,
        experienceYears: Number(experienceYears) || 0,
        serviceAreas: [city, state, "All India"].filter(Boolean),
      });
      setProvider(res.data);
      setMsg({ text: "Service provider profile saved & unified with your seller account." });
      loadAll();
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.error || "Failed to save provider profile.", isError: true });
    }
  }

  async function handleCreateListing(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await api.post("/services/listings", {
        categoryId: svcCatId,
        title: svcTitle,
        description: svcScope,
        scopeOfWork: svcScope,
        pricingModel: svcModel,
        basePrice: Number(svcPrice) || 0,
        serviceAreas: [city || "All India"],
      });
      setSvcTitle("");
      setMsg({ text: "Service listing created." });
      loadAll();
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.error || "Could not create service listing.", isError: true });
    }
  }

  async function handleAddTechnician(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await api.post("/services/technicians", {
        name: techName,
        phone: techPhone,
        skills: techSkills.split(",").map((s) => s.trim()).filter(Boolean),
        serviceAreas: [city || "All India"],
      });
      setTechName("");
      setTechPhone("");
      setMsg({ text: "Technician added cleanly." });
      loadAll();
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.error || "Could not add technician.", isError: true });
    }
  }

  async function handleTransitionWorkOrder(
    workOrderId: string,
    status: string,
    extra?: { technicianId?: string; completionReport?: string; afterPhotos?: string[]; workNotes?: string }
  ) {
    setMsg(null);
    try {
      await api.patch(`/services/work-orders/${workOrderId}/status`, {
        status,
        ...(extra?.technicianId ? { technicianId: extra.technicianId } : {}),
        ...(extra?.completionReport ? { completionReport: extra.completionReport } : {}),
        ...(extra?.afterPhotos?.length ? { afterPhotos: extra.afterPhotos } : {}),
        ...(extra?.workNotes ? { workNotes: extra.workNotes } : {}),
      });
      setMsg({ text: `Work order updated to ${status}.` });
      setCompletingWoId(null);
      setCompletionNote("");
      setAfterPhotoUrl("");
      loadAll();
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.error || "Work order update failed.", isError: true });
    }
  }

  async function handleSendServiceQuote(bookingId: string) {
    setMsg(null);
    try {
      await api.post(`/services/bookings/${bookingId}/quotations`, {
        labourCost: Number(quoteDraft.labour) || 0,
        materialCost: Number(quoteDraft.material) || 0,
        travelCost: Number(quoteDraft.travel) || 0,
        inspectionCost: Number(quoteDraft.inspection) || 0,
        deliverables: quoteDraft.deliverables || "On-site servicing & test validation",
        paymentTerms: "ON_COMPLETION",
      });
      setMsg({ text: "Itemized service quotation sent to customer." });
      setQuotingBookingId(null);
      loadAll();
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.error || "Failed to send quote.", isError: true });
    }
  }

  async function handleRespondPo(poId: string, action: "ACCEPT" | "REQUEST_REVISION") {
    try {
      await api.post(`/commerce/b2b/purchase-orders/${poId}/supplier-respond`, { action });
      setMsg({ text: `Purchase Order ${action} recorded.` });
      loadAll();
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.error || "PO update failed.", isError: true });
    }
  }

  if (loading) return <div className="p-6 text-xs text-gray-400">Loading unified services & PO hub…</div>;

  return (
    <div className="space-y-6">
      {msg && (
        <div className={`p-3 rounded-xl text-xs flex items-center gap-2 ${msg.isError ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>
          {msg.isError ? <AlertCircle size={14} /> : <CheckCircle2 size={14} />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* 1. Unified Seller + Service Provider Profile */}
      <div className="card p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="font-bold text-sm flex items-center gap-2">
            <Wrench size={15} className="text-brand-blue" /> Service Provider Profile (Unified with Seller Account)
          </h3>
          {provider && (
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 font-semibold">
              {provider.verificationStatus} · ★ {provider.avgRating?.toFixed(1) || "0.0"}
            </span>
          )}
        </div>
        <form onSubmit={handleSaveProvider} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <input placeholder="Service Business Name" value={businessName} onChange={(e) => setBusinessName(e.target.value)} className="input-glass" required />
          <input placeholder="Primary City" value={city} onChange={(e) => setCity(e.target.value)} className="input-glass" />
          <input placeholder="State" value={state} onChange={(e) => setState(e.target.value)} className="input-glass" />
          <div className="flex gap-2">
            <input type="number" placeholder="Years Exp" value={experienceYears} onChange={(e) => setExperienceYears(e.target.value)} className="input-glass w-24" />
            <button type="submit" className="btn-primary flex-1">
              {provider ? "Update Provider" : "Enable Services"}
            </button>
          </div>
        </form>
      </div>

      {/* 2. Service Listings + Sponsor Boost */}
      {provider && (
        <div className="card p-5 space-y-4">
          <h3 className="font-bold text-sm flex items-center gap-2">
            <Plus size={15} className="text-brand-blue" /> Service Catalogue ({listings.length})
          </h3>
          <form onSubmit={handleCreateListing} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs">
            <input placeholder="Service Title (e.g. VFFS Installation)" value={svcTitle} onChange={(e) => setSvcTitle(e.target.value)} className="input-glass sm:col-span-2" required />
            <select value={svcCatId} onChange={(e) => setSvcCatId(e.target.value)} className="input-glass" required>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={svcModel} onChange={(e) => setSvcModel(e.target.value)} className="input-glass">
              <option value="FIXED">FIXED</option>
              <option value="HOURLY">HOURLY</option>
              <option value="PER_VISIT">PER_VISIT</option>
              <option value="INSPECTION_FEE">INSPECTION_FEE</option>
              <option value="MILESTONE">MILESTONE</option>
              <option value="RECURRING">RECURRING</option>
              <option value="CUSTOM_QUOTE">CUSTOM_QUOTE</option>
            </select>
            <div className="flex gap-2">
              <input type="number" placeholder="Base ₹" value={svcPrice} onChange={(e) => setSvcPrice(e.target.value)} className="input-glass w-24" required />
              <button type="submit" className="btn-primary flex-1">Add Service</button>
            </div>
            <input placeholder="Scope of Work" value={svcScope} onChange={(e) => setSvcScope(e.target.value)} className="input-glass sm:col-span-5" required />
          </form>

          <div className="space-y-2 text-xs">
            {listings.map((l) => (
              <div key={l.id} className="p-3 rounded-xl border border-gray-200 dark:border-slate-700 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <span className="font-bold">{l.title}</span>
                  <span className="text-gray-400 ml-2">({l.category?.name} · {l.pricingModel} ₹{l.basePrice.toLocaleString("en-IN")} · {l.status})</span>
                </div>
                {!l.isSponsored && (
                  <button
                    type="button"
                    onClick={async () => {
                      await api.post("/commerce/monetisation/sponsored-services", { serviceListingId: l.id, days: 7 });
                      setMsg({ text: "Sponsored service boost activated (labeled with mandatory disclosure)." });
                      loadAll();
                    }}
                    className="btn-secondary text-xs inline-flex items-center gap-1"
                  >
                    <Sparkles size={12} /> Sponsor (7d)
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. Technician Roster */}
      {provider && (
        <div className="card p-5 space-y-3">
          <h3 className="font-bold text-sm flex items-center gap-2"><Users size={15} /> Technicians ({technicians.length})</h3>
          <form onSubmit={handleAddTechnician} className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
            <input placeholder="Technician Name" value={techName} onChange={(e) => setTechName(e.target.value)} className="input-glass" required />
            <input placeholder="Mobile" value={techPhone} onChange={(e) => setTechPhone(e.target.value)} className="input-glass" required />
            <input placeholder="Skills (comma separated)" value={techSkills} onChange={(e) => setTechSkills(e.target.value)} className="input-glass" />
            <button type="submit" className="btn-primary">Add Technician</button>
          </form>
          <div className="flex flex-wrap gap-2 text-xs">
            {technicians.map((t) => (
              <div key={t.id} className="px-3 py-1.5 rounded-lg bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700">
                <strong>{t.name}</strong> · {t.phone} · Active: {t.activeJobsCount}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Service Bookings & Work Orders */}
      {provider && (
        <div className="card p-5 space-y-3">
          <h3 className="font-bold text-sm flex items-center gap-2"><CalendarCheck2 size={15} /> Service Bookings & Work Orders ({bookings.length})</h3>
          {bookings.length === 0 ? (
            <p className="text-xs text-gray-400">No service bookings received yet.</p>
          ) : (
            <div className="space-y-3 text-xs">
              {bookings.map((b) => {
                const wo = b.workOrder;
                return (
                  <div key={b.id} className="p-3.5 rounded-xl border border-gray-200 dark:border-slate-700 space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div>
                        <span className="font-bold">{b.serviceListing?.title}</span>
                        <span className="text-gray-400 ml-2">#{b.bookingNumber} · Customer: {b.buyer?.name}</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue font-bold">
                        WO {wo?.workOrderNumber}: {wo?.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {wo?.status === "REQUESTED" && (
                        <button
                          type="button"
                          onClick={() => {
                            setQuotingBookingId(quotingBookingId === b.id ? null : b.id);
                            setQuoteDraft({
                              labour: String(b.quotedTotal || 2500),
                              material: "0",
                              travel: "0",
                              inspection: "0",
                              deliverables: b.serviceListing?.scopeOfWork || "On-site servicing & test validation",
                            });
                          }}
                          className="btn-secondary text-xs"
                        >
                          {quotingBookingId === b.id ? "Close Quote Form" : "Send Itemized Quote"}
                        </button>
                      )}
                      {["REQUESTED", "ACCEPTED"].includes(wo?.status) && (
                        <button type="button" onClick={() => handleTransitionWorkOrder(wo.id, "SCHEDULED")} className="btn-secondary text-xs">
                          Schedule
                        </button>
                      )}
                      {["ACCEPTED", "SCHEDULED"].includes(wo?.status) && technicians.length > 0 && (
                        <div className="inline-flex items-center gap-1.5">
                          <select
                            value={selectedTechByWo[wo.id] || technicians[0]?.id || ""}
                            onChange={(e) => setSelectedTechByWo((prev) => ({ ...prev, [wo.id]: e.target.value }))}
                            className="input-glass !py-1 text-xs"
                          >
                            {technicians.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name} ({t.activeJobsCount} active)
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              handleTransitionWorkOrder(wo.id, "ASSIGNED", {
                                technicianId: selectedTechByWo[wo.id] || technicians[0]?.id,
                              })
                            }
                            className="btn-secondary text-xs"
                          >
                            Assign Technician
                          </button>
                        </div>
                      )}
                      {["SCHEDULED", "ASSIGNED", "ON_HOLD"].includes(wo?.status) && (
                        <button type="button" onClick={() => handleTransitionWorkOrder(wo.id, "IN_PROGRESS")} className="btn-secondary text-xs">
                          Start Work
                        </button>
                      )}
                      {wo?.status === "IN_PROGRESS" && (
                        <>
                          <button type="button" onClick={() => handleTransitionWorkOrder(wo.id, "ON_HOLD", { workNotes: "Awaiting customer clearance / spares" })} className="btn-secondary text-xs">
                            Put On Hold
                          </button>
                          <button
                            type="button"
                            onClick={() => setCompletingWoId(completingWoId === wo.id ? null : wo.id)}
                            className="btn-primary text-xs"
                          >
                            Complete Job
                          </button>
                        </>
                      )}
                      {wo?.status === "CUSTOMER_APPROVED" && (
                        <button type="button" onClick={() => handleTransitionWorkOrder(wo.id, "SETTLED")} className="btn-primary text-xs">
                          Settle Work Order &amp; Invoice
                        </button>
                      )}
                    </div>

                    {quotingBookingId === b.id && (
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                        <p className="font-semibold">Itemized Service Quote (₹)</p>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <input type="number" placeholder="Labour ₹" value={quoteDraft.labour} onChange={(e) => setQuoteDraft({ ...quoteDraft, labour: e.target.value })} className="input-glass text-xs" />
                          <input type="number" placeholder="Material ₹" value={quoteDraft.material} onChange={(e) => setQuoteDraft({ ...quoteDraft, material: e.target.value })} className="input-glass text-xs" />
                          <input type="number" placeholder="Travel ₹" value={quoteDraft.travel} onChange={(e) => setQuoteDraft({ ...quoteDraft, travel: e.target.value })} className="input-glass text-xs" />
                          <input type="number" placeholder="Inspection ₹" value={quoteDraft.inspection} onChange={(e) => setQuoteDraft({ ...quoteDraft, inspection: e.target.value })} className="input-glass text-xs" />
                        </div>
                        <input placeholder="Deliverables & scope summary" value={quoteDraft.deliverables} onChange={(e) => setQuoteDraft({ ...quoteDraft, deliverables: e.target.value })} className="input-glass w-full text-xs" />
                        <button type="button" onClick={() => handleSendServiceQuote(b.id)} className="btn-primary text-xs">
                          Send Quote (Est. ₹{(Number(quoteDraft.labour || 0) + Number(quoteDraft.material || 0) + Number(quoteDraft.travel || 0) + Number(quoteDraft.inspection || 0)).toLocaleString("en-IN")} + GST)
                        </button>
                      </div>
                    )}

                    {completingWoId === wo?.id && (
                      <div className="p-3 rounded-lg bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 space-y-2">
                        <input
                          placeholder="Completion report / tests performed..."
                          value={completionNote}
                          onChange={(e) => setCompletionNote(e.target.value)}
                          className="input-glass w-full text-xs"
                        />
                        <input
                          placeholder="After-work photo URL (optional https://...)"
                          value={afterPhotoUrl}
                          onChange={(e) => setAfterPhotoUrl(e.target.value)}
                          className="input-glass w-full text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            handleTransitionWorkOrder(wo.id, "COMPLETED", {
                              completionReport: completionNote.trim() || "Work completed and operational checks passed.",
                              afterPhotos: afterPhotoUrl.trim() ? [afterPhotoUrl.trim()] : [],
                            })
                          }
                          className="btn-primary text-xs"
                        >
                          Confirm Work Completed
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 4B. AMC Recurring Contracts */}
      {provider && amcs.length > 0 && (
        <div className="card p-5 space-y-3 text-xs">
          <h3 className="font-bold text-sm">AMC Contracts ({amcs.length})</h3>
          {amcs.map((a) => (
            <div key={a.id} className="p-3 rounded-xl border border-gray-200 dark:border-slate-700 flex items-center justify-between flex-wrap gap-2">
              <span>
                <strong>{a.contractNumber}</strong> · {a.frequency} · Next Service: {new Date(a.nextServiceDate).toLocaleDateString("en-IN")} · <strong>{a.status}</strong>
              </span>
              {a.status === "ACTIVE" && (
                <button
                  type="button"
                  onClick={async () => {
                    await api.patch(`/services/amc-contracts/${a.id}`, { action: "LOG_VISIT", note: "Preventive visit logged by provider" });
                    setMsg({ text: `Visit logged for ${a.contractNumber}.` });
                    loadAll();
                  }}
                  className="btn-secondary text-xs"
                >
                  Log Preventive Visit
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 5. Incoming B2B Enterprise Purchase Orders */}
      <div className="card p-5 space-y-3">
        <h3 className="font-bold text-sm flex items-center gap-2"><FileText size={15} /> Incoming B2B Buyer Purchase Orders ({sellerPos.length})</h3>
        {sellerPos.length === 0 ? (
          <p className="text-xs text-gray-400">No enterprise B2B Purchase Orders assigned yet.</p>
        ) : (
          <div className="space-y-2 text-xs">
            {sellerPos.map((po) => (
              <div key={po.id} className="p-3 rounded-xl border border-gray-200 dark:border-slate-700 flex items-center justify-between flex-wrap gap-2">
                <div>
                  <span className="font-bold">{po.poNumber}</span> · {po.buyerProfile?.businessName} · ₹{po.totalAmountInr.toLocaleString("en-IN")}
                  <span className="text-gray-400 ml-2">({po.status} / Supplier: {po.supplierStatus})</span>
                </div>
                {po.supplierStatus === "PENDING_SUPPLIER" && (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => handleRespondPo(po.id, "ACCEPT")} className="btn-primary text-xs">Accept PO</button>
                    <button type="button" onClick={() => handleRespondPo(po.id, "REQUEST_REVISION")} className="btn-secondary text-xs">Request Revision</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
