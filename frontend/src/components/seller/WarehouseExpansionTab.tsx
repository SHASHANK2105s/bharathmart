import { FormEvent, useEffect, useState } from "react";
import { Boxes, ArrowRightLeft, ClipboardList, Truck, FileCheck2, ShieldAlert, Tag } from "lucide-react";
import { api } from "../../api/client";
import { Product } from "../../types";

type Sub = "transfers" | "batches" | "pos" | "adjustments" | "authenticity" | "contracts";

export default function WarehouseExpansionTab({ products }: { products: Product[] }) {
  const [sub, setSub] = useState<Sub>("transfers");
  const [data, setData] = useState<any>(null);
  const [authDocs, setAuthDocs] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const [sellerCoupons, setSellerCoupons] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const [trf, setTrf] = useState({ fromWarehouseId: "", toWarehouseId: "", productId: "", quantity: "5", note: "" });
  const [batchForm, setBatchForm] = useState({ warehouseId: "", productId: "", batchNumber: "", expiryDate: "", unitCostInr: "100", qtyReceived: "25" });
  const [poForm, setPoForm] = useState({ warehouseId: "", supplierName: "", productId: "", orderedQty: "50", unitCostInr: "120" });
  const [adjForm, setAdjForm] = useState({ warehouseId: "", productId: "", deltaQty: "-5", reason: "" });
  const [authForm, setAuthForm] = useState({ productId: "", declarationType: "BRAND_AUTHORIZATION", certificateNumber: "", issuingAuthority: "", documentUrl: "" });
  const [couponForm, setCouponForm] = useState({ code: "", discountType: "PERCENT", discountValue: "10", minOrderAmount: "500" });

  async function loadAll() {
    try {
      const [wRes, aRes, cRes, scRes] = await Promise.all([
        api.get("/warehouse/overview"),
        api.get("/trust/seller/authenticity-declarations"),
        api.get("/procurement/contract-prices"),
        api.get("/marketing/seller/coupons"),
      ]);
      setData(wRes.data);
      setAuthDocs(aRes.data || []);
      setContracts(cRes.data || []);
      setSellerCoupons(scRes.data || []);
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Failed to load warehouse expansion data.");
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const warehouses: any[] = data?.warehouses || [];

  async function submitTransfer(e: FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      await api.post("/warehouse/transfers", { ...trf, quantity: Number(trf.quantity) });
      setMsg("Inter-warehouse stock transfer completed.");
      setTrf({ fromWarehouseId: "", toWarehouseId: "", productId: "", quantity: "5", note: "" });
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Transfer failed.");
    }
  }

  async function submitBatch(e: FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      await api.post("/warehouse/batches", {
        ...batchForm,
        unitCostInr: Number(batchForm.unitCostInr),
        qtyReceived: Number(batchForm.qtyReceived),
        expiryDate: batchForm.expiryDate ? new Date(batchForm.expiryDate).toISOString() : undefined,
      });
      setMsg("Batch stock recorded.");
      setBatchForm({ warehouseId: "", productId: "", batchNumber: "", expiryDate: "", unitCostInr: "100", qtyReceived: "25" });
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Batch intake failed.");
    }
  }

  async function submitPo(e: FormEvent) {
    e.preventDefault();
    setErr("");
    const prod = products.find((p) => p.id === poForm.productId);
    try {
      await api.post("/warehouse/supplier-pos", {
        warehouseId: poForm.warehouseId,
        supplierName: poForm.supplierName,
        items: [{ productId: poForm.productId, productName: prod?.name || "SKU", orderedQty: Number(poForm.orderedQty), unitCostInr: Number(poForm.unitCostInr) }],
      });
      setMsg("Supplier PO created.");
      setPoForm({ warehouseId: "", supplierName: "", productId: "", orderedQty: "50", unitCostInr: "120" });
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Supplier PO failed.");
    }
  }

  async function receiveGrn(po: any) {
    const items = Array.isArray(po.itemsJson) ? po.itemsJson : [];
    try {
      await api.post(`/warehouse/supplier-pos/${po.id}/grn`, {
        receivedItems: items.map((i: any) => ({ productId: i.productId, receivedQty: i.orderedQty, unitCostInr: i.unitCostInr || 0 })),
      });
      setMsg(`GRN received against ${po.poNumber}`);
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "GRN receipt failed.");
    }
  }

  async function submitAdj(e: FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      const res = await api.post("/warehouse/adjustments", { ...adjForm, deltaQty: Number(adjForm.deltaQty) });
      setMsg(res.data.status === "PENDING_APPROVAL" ? "Large adjustment queued for Admin approval." : "Adjustment applied.");
      setAdjForm({ warehouseId: "", productId: "", deltaQty: "-5", reason: "" });
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Adjustment failed.");
    }
  }

  async function submitAuthDecl(e: FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      await api.post("/trust/seller/authenticity-declarations", authForm);
      setMsg("Authenticity declaration submitted for admin review.");
      setAuthForm({ productId: "", declarationType: "BRAND_AUTHORIZATION", certificateNumber: "", issuingAuthority: "", documentUrl: "" });
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Submission failed.");
    }
  }

  async function submitCoupon(e: FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      await api.post("/marketing/seller/coupons", {
        code: couponForm.code,
        discountType: couponForm.discountType,
        discountValue: Number(couponForm.discountValue),
        minOrderAmount: Number(couponForm.minOrderAmount),
      });
      setMsg("Seller coupon created.");
      setCouponForm({ code: "", discountType: "PERCENT", discountValue: "10", minOrderAmount: "500" });
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Coupon creation failed.");
    }
  }

  return (
    <div className="space-y-4">
      {/* Valuation KPI Bar */}
      {data?.valuationReport && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="card p-3.5"><p className="text-[11px] text-gray-500 font-bold">Warehouses</p><p className="text-xl font-black">{warehouses.length}</p></div>
          <div className="card p-3.5"><p className="text-[11px] text-gray-500 font-bold">Available Stock</p><p className="text-xl font-black">{data.valuationReport.totalAvailableUnits} units</p></div>
          <div className="card p-3.5"><p className="text-[11px] text-gray-500 font-bold">Valuation (Catalog/Cost)</p><p className="text-xl font-black text-brand-blue">₹{Number(data.valuationReport.totalCatalogValuationInr).toLocaleString("en-IN")}</p></div>
          <div className="card p-3.5"><p className="text-[11px] text-gray-500 font-bold">Expiring Batches (30d)</p><p className="text-xl font-black text-amber-600">{data.expiringBatches?.length || 0}</p></div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {[
          { id: "transfers", label: "Warehouse Transfers", icon: ArrowRightLeft },
          { id: "batches", label: "Batches & Expiry", icon: Boxes },
          { id: "pos", label: "Supplier PO & GRN", icon: Truck },
          { id: "adjustments", label: "Adjustments & Approval", icon: ShieldAlert },
          { id: "authenticity", label: "Product Authenticity Docs", icon: FileCheck2 },
          { id: "contracts", label: "Store Coupons & Contracts", icon: Tag },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.id} type="button" onClick={() => setSub(t.id as Sub)} className={sub === t.id ? "tab-glass-active text-xs inline-flex items-center gap-1" : "tab-glass text-xs inline-flex items-center gap-1"}>
              <Icon size={13} /> {t.label}
            </button>
          );
        })}
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 text-xs">{msg}</div>}
      {err && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-700 text-xs">{err}</div>}

      {sub === "transfers" && (
        <div className="space-y-4">
          <form onSubmit={submitTransfer} className="card p-4 grid sm:grid-cols-5 gap-2 text-xs">
            <select required value={trf.fromWarehouseId} onChange={(e) => setTrf({ ...trf, fromWarehouseId: e.target.value })} className="input-glass">
              <option value="">From Warehouse…</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.code})</option>)}
            </select>
            <select required value={trf.toWarehouseId} onChange={(e) => setTrf({ ...trf, toWarehouseId: e.target.value })} className="input-glass">
              <option value="">To Warehouse…</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.code})</option>)}
            </select>
            <select required value={trf.productId} onChange={(e) => setTrf({ ...trf, productId: e.target.value })} className="input-glass">
              <option value="">Product…</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input required type="number" min={1} value={trf.quantity} onChange={(e) => setTrf({ ...trf, quantity: e.target.value })} className="input-glass" placeholder="Qty" />
            <button type="submit" className="btn-primary text-xs">Transfer Stock</button>
          </form>
          <div className="card p-4 space-y-2 text-xs">
            <h4 className="font-bold">Recent Transfers</h4>
            {(data?.transfers || []).map((t: any) => (
              <div key={t.id} className="flex justify-between p-2 rounded bg-black/5 dark:bg-white/5">
                <span>{t.referenceCode} · {t.product?.name} ({t.fromWarehouse?.code} → {t.toWarehouse?.code})</span>
                <strong>{t.quantity} units ({t.status})</strong>
              </div>
            ))}
          </div>
        </div>
      )}

      {sub === "batches" && (
        <div className="space-y-4">
          <form onSubmit={submitBatch} className="card p-4 grid sm:grid-cols-6 gap-2 text-xs">
            <select required value={batchForm.warehouseId} onChange={(e) => setBatchForm({ ...batchForm, warehouseId: e.target.value })} className="input-glass">
              <option value="">Warehouse…</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code}</option>)}
            </select>
            <select required value={batchForm.productId} onChange={(e) => setBatchForm({ ...batchForm, productId: e.target.value })} className="input-glass">
              <option value="">Product…</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input required placeholder="Batch / Lot #" value={batchForm.batchNumber} onChange={(e) => setBatchForm({ ...batchForm, batchNumber: e.target.value })} className="input-glass" />
            <input type="date" value={batchForm.expiryDate} onChange={(e) => setBatchForm({ ...batchForm, expiryDate: e.target.value })} className="input-glass" />
            <input required type="number" min={1} placeholder="Qty" value={batchForm.qtyReceived} onChange={(e) => setBatchForm({ ...batchForm, qtyReceived: e.target.value })} className="input-glass" />
            <button type="submit" className="btn-primary text-xs">Record Batch</button>
          </form>
          <div className="card p-4 space-y-2 text-xs">
            {(data?.batches || []).map((b: any) => (
              <div key={b.id} className="flex justify-between p-2 rounded bg-black/5 dark:bg-white/5">
                <span><strong>{b.batchNumber}</strong> · {b.product?.name} ({b.warehouse?.code})</span>
                <span>Rem: {b.qtyRemaining}/{b.qtyReceived} {b.expiryDate ? `· Exp ${new Date(b.expiryDate).toLocaleDateString("en-IN")}` : ""}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {sub === "pos" && (
        <div className="space-y-4">
          <form onSubmit={submitPo} className="card p-4 grid sm:grid-cols-5 gap-2 text-xs">
            <select required value={poForm.warehouseId} onChange={(e) => setPoForm({ ...poForm, warehouseId: e.target.value })} className="input-glass">
              <option value="">Target Warehouse…</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code}</option>)}
            </select>
            <input required placeholder="Supplier Name" value={poForm.supplierName} onChange={(e) => setPoForm({ ...poForm, supplierName: e.target.value })} className="input-glass" />
            <select required value={poForm.productId} onChange={(e) => setPoForm({ ...poForm, productId: e.target.value })} className="input-glass">
              <option value="">SKU…</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input required type="number" min={1} placeholder="Qty" value={poForm.orderedQty} onChange={(e) => setPoForm({ ...poForm, orderedQty: e.target.value })} className="input-glass" />
            <button type="submit" className="btn-primary text-xs">Create Supplier PO</button>
          </form>
          {(data?.supplierPos || []).map((po: any) => (
            <div key={po.id} className="card p-4 text-xs flex justify-between items-center">
              <span><strong>{po.poNumber}</strong> · {po.supplierName} → {po.warehouse?.code} · ₹{po.totalCostInr} ({po.status})</span>
              {po.status !== "RECEIVED" && <button type="button" onClick={() => receiveGrn(po)} className="btn-primary text-xs">Receive GRN</button>}
            </div>
          ))}
        </div>
      )}

      {sub === "adjustments" && (
        <div className="space-y-4">
          <form onSubmit={submitAdj} className="card p-4 grid sm:grid-cols-5 gap-2 text-xs">
            <select required value={adjForm.warehouseId} onChange={(e) => setAdjForm({ ...adjForm, warehouseId: e.target.value })} className="input-glass">
              <option value="">Warehouse…</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code}</option>)}
            </select>
            <select required value={adjForm.productId} onChange={(e) => setAdjForm({ ...adjForm, productId: e.target.value })} className="input-glass">
              <option value="">Product…</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input required type="number" value={adjForm.deltaQty} onChange={(e) => setAdjForm({ ...adjForm, deltaQty: e.target.value })} className="input-glass" placeholder="Delta (+/-)" />
            <input required minLength={5} value={adjForm.reason} onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })} className="input-glass" placeholder="Audit Reason" />
            <button type="submit" className="btn-primary text-xs">Submit Adjustment</button>
          </form>
          {(data?.adjustmentRequests || []).map((a: any) => (
            <div key={a.id} className="card p-3 text-xs flex justify-between">
              <span>{a.product?.name} ({a.warehouse?.code}) · Delta: {a.deltaQty} · "{a.reason}"</span>
              <strong>{a.status}</strong>
            </div>
          ))}
        </div>
      )}

      {sub === "authenticity" && (
        <div className="space-y-4">
          <form onSubmit={submitAuthDecl} className="card p-4 grid sm:grid-cols-5 gap-2 text-xs">
            <select required value={authForm.productId} onChange={(e) => setAuthForm({ ...authForm, productId: e.target.value })} className="input-glass">
              <option value="">Product…</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select value={authForm.declarationType} onChange={(e) => setAuthForm({ ...authForm, declarationType: e.target.value })} className="input-glass">
              <option value="BRAND_AUTHORIZATION">Brand Authorization</option>
              <option value="OEM_CERTIFICATE">OEM Certificate</option>
              <option value="BATCH_TEST_REPORT">Batch Test Report</option>
              <option value="BIS_ISI">BIS / ISI</option>
              <option value="CE_ISO">CE / ISO</option>
            </select>
            <input placeholder="Certificate #" value={authForm.certificateNumber} onChange={(e) => setAuthForm({ ...authForm, certificateNumber: e.target.value })} className="input-glass" />
            <input required type="url" placeholder="https://... Document URL" value={authForm.documentUrl} onChange={(e) => setAuthForm({ ...authForm, documentUrl: e.target.value })} className="input-glass" />
            <button type="submit" className="btn-primary text-xs">Submit Declaration</button>
          </form>
          {authDocs.map((d) => (
            <div key={d.id} className="card p-3 text-xs flex justify-between">
              <span>{d.product?.name} — {d.declarationType} {d.certificateNumber ? `(${d.certificateNumber})` : ""}</span>
              <strong>{d.status}</strong>
            </div>
          ))}
        </div>
      )}

      {sub === "contracts" && (
        <div className="grid lg:grid-cols-2 gap-4 text-xs">
          <div className="card p-4 space-y-3">
            <h4 className="font-bold text-sm">Seller-Scoped Store Coupons</h4>
            <form onSubmit={submitCoupon} className="grid grid-cols-2 gap-2">
              <input required placeholder="Code (e.g. SAVE10)" value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value })} className="input-glass" />
              <input required type="number" placeholder="Value (% or Flat)" value={couponForm.discountValue} onChange={(e) => setCouponForm({ ...couponForm, discountValue: e.target.value })} className="input-glass" />
              <button type="submit" className="btn-primary col-span-2 text-xs">Create Store Coupon</button>
            </form>
            {sellerCoupons.map((c) => <div key={c.id} className="p-2 rounded bg-black/5 dark:bg-white/5 flex justify-between"><span>{c.code}</span><span>{c.discountType} {c.discountValue}</span></div>)}
          </div>
          <div className="card p-4 space-y-2">
            <h4 className="font-bold text-sm">Buyer Negotiated Contract Prices</h4>
            {contracts.map((c) => <div key={c.id} className="p-2 rounded bg-black/5 dark:bg-white/5 flex justify-between"><span>{c.buyerProfile?.businessName} — {c.product?.name}</span><strong>₹{c.unitPriceInr}</strong></div>)}
            {contracts.length === 0 && <p className="text-gray-400">No active B2B contract price overrides created yet.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
