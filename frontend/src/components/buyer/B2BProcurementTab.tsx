import { FormEvent, useEffect, useState } from "react";
import { Building2, Users, FileText, ClipboardCheck, Repeat, BarChart3, Download, Plus, CheckCircle2, XCircle } from "lucide-react";
import { api } from "../../api/client";

type SubView = "requisitions" | "purchaseOrders" | "lists" | "schedules" | "team" | "reports";

export default function B2BProcurementTab() {
  const [sub, setSub] = useState<SubView>("requisitions");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const [ctx, setCtx] = useState<any>(null);
  const [requisitions, setRequisitions] = useState<any[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<any[]>([]);
  const [lists, setLists] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [catalogProducts, setCatalogProducts] = useState<any[]>([]);

  // Forms
  const [deptForm, setDeptForm] = useState({ name: "", code: "", perOrderLimitInr: "250000", monthlyBudgetInr: "1000000" });
  const [memberForm, setMemberForm] = useState({ email: "", procurementRole: "REQUESTER", departmentId: "", approvalLimitInr: "" });
  const [reqForm, setReqForm] = useState({ title: "", productId: "", quantity: "10", departmentId: "", deliveryAddressSnapshot: "", submitImmediately: true });
  const [listForm, setListForm] = useState({ name: "", productId: "", defaultQty: "5" });
  const [schedForm, setSchedForm] = useState({ title: "", frequency: "MONTHLY", productId: "", quantity: "10", shippingAddress: "" });

  async function loadAll() {
    setLoading(true);
    setErr("");
    try {
      const [cRes, rRes, poRes, lRes, sRes, ctRes, repRes, pRes] = await Promise.all([
        api.get("/procurement/context"),
        api.get("/procurement/requisitions"),
        api.get("/procurement/purchase-orders"),
        api.get("/procurement/lists"),
        api.get("/procurement/schedules"),
        api.get("/procurement/contract-prices"),
        api.get("/procurement/expenditure-report"),
        api.get("/products?limit=40"),
      ]);
      setCtx(cRes.data);
      setRequisitions(rRes.data);
      setPurchaseOrders(poRes.data);
      setLists(lRes.data);
      setSchedules(sRes.data);
      setContracts(ctRes.data);
      setReport(repRes.data);
      setCatalogProducts(Array.isArray(pRes.data) ? pRes.data : pRes.data?.products || []);
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not load B2B Procurement Hub.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function createDept(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    setErr("");
    try {
      await api.post("/procurement/departments", {
        name: deptForm.name,
        code: deptForm.code,
        perOrderLimitInr: Number(deptForm.perOrderLimitInr),
        monthlyBudgetInr: Number(deptForm.monthlyBudgetInr),
      });
      setDeptForm({ name: "", code: "", perOrderLimitInr: "250000", monthlyBudgetInr: "1000000" });
      setMsg("Department created.");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not create department.");
    }
  }

  async function addMember(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    setErr("");
    try {
      await api.post("/procurement/members", {
        email: memberForm.email,
        procurementRole: memberForm.procurementRole,
        departmentId: memberForm.departmentId || undefined,
        approvalLimitInr: memberForm.approvalLimitInr ? Number(memberForm.approvalLimitInr) : null,
      });
      setMemberForm({ email: "", procurementRole: "REQUESTER", departmentId: "", approvalLimitInr: "" });
      setMsg("Employee permissions saved.");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not invite employee.");
    }
  }

  async function createRequisition(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    setErr("");
    try {
      await api.post("/procurement/requisitions", {
        title: reqForm.title,
        departmentId: reqForm.departmentId || undefined,
        deliveryAddressSnapshot: reqForm.deliveryAddressSnapshot || undefined,
        submitImmediately: reqForm.submitImmediately,
        items: [{ productId: reqForm.productId, quantity: Number(reqForm.quantity) }],
      });
      setReqForm({ title: "", productId: "", quantity: "10", departmentId: "", deliveryAddressSnapshot: "", submitImmediately: true });
      setMsg("Purchase requisition created.");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not create requisition.");
    }
  }

  async function decideReq(id: string, decision: "APPROVED" | "REJECTED") {
    setErr("");
    try {
      await api.post(`/procurement/requisitions/${id}/decide`, { decision });
      setMsg(`Requisition ${decision.toLowerCase()}.`);
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Failed to decide requisition.");
    }
  }

  async function convertReqToPo(id: string) {
    setErr("");
    try {
      await api.post(`/procurement/requisitions/${id}/convert-to-po`);
      setMsg("Converted requisition to Purchase Order.");
      setSub("purchaseOrders");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Failed to convert requisition.");
    }
  }

  async function decidePo(id: string, decision: "APPROVED" | "REJECTED") {
    try {
      await api.post(`/procurement/purchase-orders/${id}/decide`, { decision });
      setMsg(`Purchase order ${decision.toLowerCase()}.`);
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "PO decision failed.");
    }
  }

  async function issuePo(id: string) {
    try {
      await api.post(`/procurement/purchase-orders/${id}/issue`);
      setMsg("Purchase order issued to supplier & linked marketplace order created.");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not issue PO.");
    }
  }

  async function confirmPoGrn(poId: string, invoiceNumber?: string) {
    try {
      await api.post(`/commerce/b2b/purchase-orders/${poId}/reconcile-invoice`, {
        invoiceNumber: invoiceNumber || `GRN-${Date.now().toString(36).toUpperCase()}`,
      });
      setMsg("Goods Receipt (GRN) confirmed & invoice reconciled.");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not confirm GRN receipt.");
    }
  }

  async function downloadPoPdf(id: string, poNumber: string) {
    try {
      const res = await api.get(`/procurement/purchase-orders/${id}/pdf`, { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${poNumber}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not download PO PDF.");
    }
  }

  async function createList(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post("/procurement/lists", {
        name: listForm.name,
        items: listForm.productId ? [{ productId: listForm.productId, defaultQty: Number(listForm.defaultQty) }] : [],
      });
      setListForm({ name: "", productId: "", defaultQty: "5" });
      setMsg("Procurement list saved.");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not save list.");
    }
  }

  async function reorderFromList(listId: string) {
    try {
      await api.post("/procurement/bulk-reorder", { sourceType: "LIST", sourceId: listId });
      setMsg("Bulk reorder created draft requisition.");
      setSub("requisitions");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Bulk reorder failed.");
    }
  }

  async function createSchedule(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post("/procurement/schedules", {
        title: schedForm.title,
        frequency: schedForm.frequency,
        shippingAddress: schedForm.shippingAddress,
        items: [{ productId: schedForm.productId, quantity: Number(schedForm.quantity) }],
      });
      setSchedForm({ title: "", frequency: "MONTHLY", productId: "", quantity: "10", shippingAddress: "" });
      setMsg("Recurring procurement schedule created.");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not create schedule.");
    }
  }

  async function triggerSchedule(id: string) {
    try {
      await api.post(`/procurement/schedules/${id}/trigger`);
      setMsg("Recurring schedule triggered into pending Purchase Requisition.");
      setSub("requisitions");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not trigger schedule.");
    }
  }

  if (loading) return <div className="card p-6 text-sm text-gray-500">Loading Enterprise B2B Procurement Hub…</div>;

  return (
    <div className="space-y-4">
      <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display font-bold text-base flex items-center gap-2">
            <Building2 size={18} className="text-brand-blue" />
            {ctx?.company?.businessName || "Enterprise Procurement"}
          </h3>
          <p className="text-xs text-gray-500">
            Role: <strong>{ctx?.currentUserRole}</strong>
            {ctx?.company?.gstNo ? ` · GSTIN ${ctx.company.gstNo}` : ""}
            {" · "}No credit/BNPL extension enabled (prepaid/escrow &amp; standard PO workflows only)
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "requisitions", label: `Requisitions (${requisitions.length})`, icon: ClipboardCheck },
            { id: "purchaseOrders", label: `Purchase Orders (${purchaseOrders.length})`, icon: FileText },
            { id: "lists", label: `BOM / Lists (${lists.length})`, icon: Plus },
            { id: "schedules", label: `Recurring (${schedules.length})`, icon: Repeat },
            { id: "team", label: "Team & Departments", icon: Users },
            { id: "reports", label: "Spend & Contracts", icon: BarChart3 },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSub(item.id as SubView)}
                className={sub === item.id ? "tab-glass-active text-xs inline-flex items-center gap-1" : "tab-glass text-xs inline-flex items-center gap-1"}
              >
                <Icon size={13} /> {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 text-xs">{msg}</div>}
      {err && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-700 text-xs">{err}</div>}

      {sub === "requisitions" && (() => {
        const myRole = ctx?.currentUserRole || (ctx?.membership ? ctx.membership.procurementRole : "PROCUREMENT_ADMIN");
        const canCreateReq = myRole !== "VIEWER";
        const canApproveReq = myRole === "APPROVER" || myRole === "PROCUREMENT_ADMIN";
        return (
        <div className="space-y-4">
          {canCreateReq && (
          <form onSubmit={createRequisition} className="card p-4 space-y-3 text-xs">
            <h4 className="font-bold text-sm">New Purchase Requisition</h4>
            <div className="grid sm:grid-cols-4 gap-2">
              <input required placeholder="Requisition title (e.g. Q4 Plant Motors)" value={reqForm.title} onChange={(e) => setReqForm({ ...reqForm, title: e.target.value })} className="input-glass" />
              <select required value={reqForm.productId} onChange={(e) => setReqForm({ ...reqForm, productId: e.target.value })} className="input-glass">
                <option value="">Select Product…</option>
                {catalogProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (MOQ {p.moq || 1})
                  </option>
                ))}
              </select>
              <input required type="number" min={1} placeholder="Quantity" value={reqForm.quantity} onChange={(e) => setReqForm({ ...reqForm, quantity: e.target.value })} className="input-glass" />
              <select value={reqForm.departmentId} onChange={(e) => setReqForm({ ...reqForm, departmentId: e.target.value })} className="input-glass">
                <option value="">Default Department</option>
                {(ctx?.departments || []).map((d: any) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <input placeholder="Plant / Warehouse Shipping Address" value={reqForm.deliveryAddressSnapshot} onChange={(e) => setReqForm({ ...reqForm, deliveryAddressSnapshot: e.target.value })} className="input-glass flex-1 min-w-[200px]" />
              <label className="flex items-center gap-1.5 text-xs">
                <input type="checkbox" checked={reqForm.submitImmediately} onChange={(e) => setReqForm({ ...reqForm, submitImmediately: e.target.checked })} />
                Submit for approval immediately
              </label>
              <button type="submit" className="btn-primary text-xs">Create Requisition</button>
            </div>
          </form>
          )}

          <div className="space-y-3">
            {requisitions.map((r) => (
              <div key={r.id} className="card p-4 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-sm">{r.requisitionNumber} — {r.title}</p>
                  <p className="text-gray-500">
                    Status: <strong>{r.status}</strong> · Est. ₹{Number(r.estimatedTotalInr || 0).toLocaleString("en-IN")}
                    {r.department ? ` · Dept: ${r.department.name}` : ""}
                  </p>
                  {r.items?.length > 0 && (
                    <p className="text-gray-500 mt-1">
                      Items: {r.items.map((i: any) => `${i.product?.name} x ${i.quantity}`).join(", ")}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {canApproveReq && r.status === "PENDING_APPROVAL" && (
                    <>
                      <button type="button" onClick={() => decideReq(r.id, "APPROVED")} className="btn-primary text-xs inline-flex items-center gap-1"><CheckCircle2 size={13} /> Approve</button>
                      <button type="button" onClick={() => decideReq(r.id, "REJECTED")} className="btn-secondary text-xs text-red-600 inline-flex items-center gap-1"><XCircle size={13} /> Reject</button>
                    </>
                  )}
                  {canApproveReq && r.status === "APPROVED" && (
                    <button type="button" onClick={() => convertReqToPo(r.id)} className="btn-primary text-xs">Convert to PO</button>
                  )}
                </div>
              </div>
            ))}
            {requisitions.length === 0 && <p className="text-xs text-gray-400">No purchase requisitions created yet.</p>}
          </div>
        </div>
        );
      })()}

      {sub === "purchaseOrders" && (() => {
        const myRole = ctx?.currentUserRole || (ctx?.membership ? ctx.membership.procurementRole : "PROCUREMENT_ADMIN");
        const canApprovePo = myRole === "APPROVER" || myRole === "PROCUREMENT_ADMIN";
        return (
        <div className="space-y-3">
          {purchaseOrders.map((po) => (
            <div key={po.id} className="card p-4 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="font-bold text-sm">{po.poNumber} · {po.seller?.companyName}</p>
                <p className="text-gray-500">
                  Status: <strong>{po.status}</strong> · Supplier: <strong>{po.supplierStatus || "PENDING"}</strong> · Total: ₹{Number(po.totalAmountInr || 0).toLocaleString("en-IN")} (incl. GST ₹{Number(po.gstAmountInr || 0).toLocaleString("en-IN")})
                </p>
                {Array.isArray(po.approvalSteps) && po.approvalSteps.length > 0 && (
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Approval Chain: {po.approvalSteps.map((s: any) => `L${s.level} (${s.requiredRole}: ${s.status})`).join(" → ")}
                  </p>
                )}
                <p className="text-gray-400 mt-1">Deliver to: {po.shippingAddress}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => downloadPoPdf(po.id, po.poNumber)} className="btn-glass text-xs inline-flex items-center gap-1">
                  <Download size={13} /> PO PDF
                </button>
                {canApprovePo && po.status === "PENDING_APPROVAL" && (
                  <>
                    <button type="button" onClick={() => decidePo(po.id, "APPROVED")} className="btn-primary text-xs">Approve PO</button>
                    <button type="button" onClick={() => decidePo(po.id, "REJECTED")} className="btn-secondary text-xs text-red-600">Reject PO</button>
                  </>
                )}
                {canApprovePo && po.status === "APPROVED" && (
                  <button type="button" onClick={() => issuePo(po.id)} className="btn-primary text-xs">Issue to Supplier</button>
                )}
                {(po.status === "PARTIALLY_FULFILLED" || po.status === "ISSUED" || po.supplierStatus === "ACCEPTED") && !po.invoiceReconciled && (
                  <button type="button" onClick={() => confirmPoGrn(po.id, po.poNumber)} className="btn-secondary text-xs text-emerald-700">
                    Confirm GRN &amp; Reconcile Invoice
                  </button>
                )}
                {po.invoiceReconciled && (
                  <span className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold">✓ GRN &amp; Invoice Reconciled</span>
                )}
              </div>
            </div>
          ))}
          {purchaseOrders.length === 0 && <p className="text-xs text-gray-400">No purchase orders yet. Approve a requisition and convert it to a PO.</p>}
        </div>
        );
      })()}

      {sub === "lists" && (
        <div className="space-y-4">
          <form onSubmit={createList} className="card p-4 grid sm:grid-cols-4 gap-2 text-xs items-center">
            <input required placeholder="BOM / List Name" value={listForm.name} onChange={(e) => setListForm({ ...listForm, name: e.target.value })} className="input-glass" />
            <select value={listForm.productId} onChange={(e) => setListForm({ ...listForm, productId: e.target.value })} className="input-glass">
              <option value="">Initial SKU (optional)</option>
              {catalogProducts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input type="number" min={1} value={listForm.defaultQty} onChange={(e) => setListForm({ ...listForm, defaultQty: e.target.value })} className="input-glass" placeholder="Default qty" />
            <button type="submit" className="btn-primary text-xs">Save Procurement List</button>
          </form>
          {lists.map((l) => (
            <div key={l.id} className="card p-4 text-xs flex items-center justify-between gap-3">
              <div>
                <p className="font-bold text-sm">{l.name} ({l.listType})</p>
                <p className="text-gray-500">{l.items?.length || 0} saved SKUs</p>
              </div>
              <button type="button" onClick={() => reorderFromList(l.id)} className="btn-primary text-xs">Bulk Reorder as Requisition</button>
            </div>
          ))}
        </div>
      )}

      {sub === "schedules" && (
        <div className="space-y-4">
          <form onSubmit={createSchedule} className="card p-4 space-y-2 text-xs">
            <h4 className="font-bold text-sm">Create B2B Recurring Procurement Schedule</h4>
            <div className="grid sm:grid-cols-4 gap-2">
              <input required placeholder="Schedule title" value={schedForm.title} onChange={(e) => setSchedForm({ ...schedForm, title: e.target.value })} className="input-glass" />
              <select value={schedForm.frequency} onChange={(e) => setSchedForm({ ...schedForm, frequency: e.target.value })} className="input-glass">
                <option value="WEEKLY">Weekly</option>
                <option value="BIWEEKLY">Bi-Weekly</option>
                <option value="MONTHLY">Monthly</option>
                <option value="QUARTERLY">Quarterly</option>
              </select>
              <select required value={schedForm.productId} onChange={(e) => setSchedForm({ ...schedForm, productId: e.target.value })} className="input-glass">
                <option value="">Select Product…</option>
                {catalogProducts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <input required type="number" min={1} value={schedForm.quantity} onChange={(e) => setSchedForm({ ...schedForm, quantity: e.target.value })} className="input-glass" />
            </div>
            <div className="flex gap-2">
              <input required placeholder="Plant Shipping Address" value={schedForm.shippingAddress} onChange={(e) => setSchedForm({ ...schedForm, shippingAddress: e.target.value })} className="input-glass flex-1" />
              <button type="submit" className="btn-primary text-xs">Save Schedule</button>
            </div>
          </form>
          {schedules.map((s) => (
            <div key={s.id} className="card p-4 text-xs flex items-center justify-between">
              <div>
                <p className="font-bold text-sm">{s.title} ({s.frequency})</p>
                <p className="text-gray-500">Next run: {new Date(s.nextRunAt).toLocaleDateString("en-IN")} · {s.shippingAddress}</p>
              </div>
              <button type="button" onClick={() => triggerSchedule(s.id)} className="btn-glass text-xs">Generate Requisition Now</button>
            </div>
          ))}
        </div>
      )}

      {sub === "team" && (() => {
        const myRole = ctx?.currentUserRole || (ctx?.membership ? ctx.membership.procurementRole : "PROCUREMENT_ADMIN");
        const isProcAdmin = myRole === "PROCUREMENT_ADMIN";
        return (
        <div className="grid lg:grid-cols-2 gap-4 text-xs">
          <div className="card p-4 space-y-3">
            <h4 className="font-bold text-sm">Departments &amp; Spending Caps</h4>
            {isProcAdmin && (
            <form onSubmit={createDept} className="grid grid-cols-2 gap-2">
              <input required placeholder="Dept Name" value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} className="input-glass" />
              <input required placeholder="Code (e.g. MAINT)" value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} className="input-glass" />
              <input required type="number" placeholder="Per-Order Limit INR" value={deptForm.perOrderLimitInr} onChange={(e) => setDeptForm({ ...deptForm, perOrderLimitInr: e.target.value })} className="input-glass" />
              <input required type="number" placeholder="Monthly Budget INR" value={deptForm.monthlyBudgetInr} onChange={(e) => setDeptForm({ ...deptForm, monthlyBudgetInr: e.target.value })} className="input-glass" />
              <button type="submit" className="btn-primary col-span-2 text-xs">Add Department</button>
            </form>
            )}
            {(ctx?.departments || []).map((d: any) => (
              <div key={d.id} className="p-2.5 rounded-lg bg-black/5 dark:bg-white/5 flex justify-between">
                <span><strong>{d.name}</strong> ({d.code})</span>
                <span>Per-order ₹{d.perOrderLimitInr.toLocaleString("en-IN")} · Rem. ₹{d.remainingBudgetInr.toLocaleString("en-IN")}</span>
              </div>
            ))}
          </div>

          <div className="card p-4 space-y-3">
            <h4 className="font-bold text-sm">Company Employees &amp; Roles</h4>
            {isProcAdmin && (
            <form onSubmit={addMember} className="grid grid-cols-2 gap-2">
              <input required type="email" placeholder="Buyer User Email" value={memberForm.email} onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })} className="input-glass" />
              <select value={memberForm.procurementRole} onChange={(e) => setMemberForm({ ...memberForm, procurementRole: e.target.value })} className="input-glass">
                <option value="REQUESTER">REQUESTER</option>
                <option value="APPROVER">APPROVER</option>
                <option value="PROCUREMENT_ADMIN">PROCUREMENT_ADMIN</option>
                <option value="VIEWER">VIEWER</option>
              </select>
              <select value={memberForm.departmentId} onChange={(e) => setMemberForm({ ...memberForm, departmentId: e.target.value })} className="input-glass">
                <option value="">All Departments</option>
                {(ctx?.departments || []).map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <input type="number" placeholder="Approval Cap (INR)" value={memberForm.approvalLimitInr} onChange={(e) => setMemberForm({ ...memberForm, approvalLimitInr: e.target.value })} className="input-glass" />
              <button type="submit" className="btn-primary col-span-2 text-xs">Add / Update Employee</button>
            </form>
            )}
            {(ctx?.members || []).map((m: any) => (
              <div key={m.id} className="p-2.5 rounded-lg bg-black/5 dark:bg-white/5 flex justify-between">
                <span>{m.user?.name} ({m.user?.email})</span>
                <span className="font-semibold text-brand-blue">{m.procurementRole}</span>
              </div>
            ))}
          </div>
        </div>
        );
      })()}

      {sub === "reports" && (
        <div className="grid lg:grid-cols-2 gap-4 text-xs">
          <div className="card p-4 space-y-2">
            <h4 className="font-bold text-sm">Company Expenditure Report</h4>
            <p>Historical Direct Spend: <strong>₹{(report?.totalHistoricalOrderSpendInr || 0).toLocaleString("en-IN")}</strong> ({report?.orderCount || 0} orders)</p>
            <p>Committed PO Value: <strong>₹{(report?.totalPoCommittedInr || 0).toLocaleString("en-IN")}</strong> ({report?.poCount || 0} POs)</p>
            <div className="pt-2 space-y-1">
              <p className="font-semibold text-gray-500">Top Suppliers</p>
              {(report?.bySupplier || []).slice(0, 5).map((s: any, idx: number) => (
                <div key={idx} className="flex justify-between"><span>{s.sellerName}</span><span>₹{s.spendInr.toLocaleString("en-IN")}</span></div>
              ))}
            </div>
          </div>
          <div className="card p-4 space-y-2">
            <h4 className="font-bold text-sm">Negotiated Contract Rates</h4>
            {contracts.map((c: any) => (
              <div key={c.id} className="p-2 rounded bg-black/5 dark:bg-white/5 flex justify-between">
                <span>{c.product?.name} · {c.seller?.companyName} (MOQ {c.minQty})</span>
                <strong>₹{c.unitPriceInr.toLocaleString("en-IN")}/unit</strong>
              </div>
            ))}
            {contracts.length === 0 && <p className="text-gray-400">No active negotiated seller contract pricing configured yet.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
