import React, { FormEvent, useEffect, useState } from "react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { BuyRequirementLead, Category, InquiryLead, Order, Product } from "../types";
import AnalyticsTab from "../components/seller/AnalyticsTab";
import SubscriptionTab from "../components/seller/SubscriptionTab";
import ReviewsTab from "../components/seller/ReviewsTab";
import CompanyProfileTab from "../components/seller/CompanyProfileTab";
import BulkUploadPanel from "../components/seller/BulkUploadPanel";

type Tab = "analytics" | "leads" | "orders" | "products" | "subscription" | "reviews" | "profile";

// The seller-facing label set from the spec (New/Contacted/Converted) maps onto
// InquiryStatus's existing NEW/RESPONDED/CLOSED values so we don't have to touch
// the buyer-facing status shown on BuyerDashboard.tsx.
const inquiryLeadLabel: Record<string, "New" | "Contacted" | "Converted"> = {
  NEW: "New",
  RESPONDED: "Contacted",
  CLOSED: "Converted",
};
const inquiryLeadStatusColors: Record<string, string> = {
  NEW: "bg-brand-yellow/25 text-brand-text border-brand-yellow/30",
  RESPONDED: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  CLOSED: "bg-gray-100/60 text-gray-500 border-gray-200/60",
};
const buyReqLeadStatusColors: Record<string, string> = {
  NEW: "bg-brand-yellow/25 text-brand-text border-brand-yellow/30",
  CONTACTED: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  CONVERTED: "bg-gray-100/60 text-gray-500 border-gray-200/60",
};
const orderStatusColors: Record<string, string> = {
  PLACED: "bg-brand-yellow/25 text-brand-text border-brand-yellow/30",
  CONFIRMED: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  SHIPPED: "bg-brand-purple/15 text-brand-purple border-brand-purple/25",
  DELIVERED: "bg-green-100/60 text-green-700 border-green-200/60",
  CANCELLED: "bg-brand-red/15 text-brand-red border-brand-red/25",
};
// Mirrors FORWARD_TRANSITIONS in backend/src/routes/order.routes.ts — the
// backend is the source of truth and re-validates this, but keeping the
// buttons in sync here avoids offering a move the API will just reject.
const orderNextSteps: Record<string, { status: "CONFIRMED" | "SHIPPED" | "DELIVERED" | "CANCELLED"; label: string }[]> = {
  PLACED: [
    { status: "CONFIRMED", label: "Confirm" },
    { status: "CANCELLED", label: "Cancel" },
  ],
  CONFIRMED: [
    { status: "SHIPPED", label: "Mark Shipped" },
    { status: "CANCELLED", label: "Cancel" },
  ],
  SHIPPED: [
    { status: "DELIVERED", label: "Mark Delivered" },
    { status: "CANCELLED", label: "Cancel" },
  ],
  DELIVERED: [],
  CANCELLED: [],
};

export default function SellerDashboard() {
  const { user } = useAuthStore();
  const [tab, setTab] = useState<Tab>("analytics");
  const [inquiryLeads, setInquiryLeads] = useState<InquiryLead[]>([]);
  const [buyRequirementLeads, setBuyRequirementLeads] = useState<BuyRequirementLead[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [form, setForm] = useState({
    name: "",
    description: "",
    categoryId: "",
    priceMin: "",
    priceMax: "",
    moq: "",
    images: [] as string[],
    catalogPdfUrl: "",
  });
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "error">("idle");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [catalogUploading, setCatalogUploading] = useState(false);

  function refreshLeads() {
    api.get("/inquiries/leads").then((res) => {
      setInquiryLeads(res.data.inquiries);
      setBuyRequirementLeads(res.data.buyRequirements);
    });
  }

  useEffect(() => {
    if (user?.role !== "SELLER") return;
    refreshLeads();
    api.get("/products/mine").then((res) => setProducts(res.data));
    api.get("/categories").then((res) => setCategories(res.data));
    api.get("/orders/seller/me").then((res) => setOrders(res.data));
  }, [user]);

  async function updateOrderStatus(id: string, status: "CONFIRMED" | "SHIPPED" | "DELIVERED" | "CANCELLED") {
    await api.patch(`/orders/${id}/status`, { status });
    api.get("/orders/seller/me").then((res) => setOrders(res.data));
  }

  async function updateInquiryLeadStatus(id: string, status: "NEW" | "RESPONDED" | "CLOSED") {
    await api.patch(`/inquiries/${id}/status`, { status });
    refreshLeads();
  }

  async function updateBuyRequirementLeadStatus(id: string, status: "NEW" | "CONTACTED" | "CONVERTED") {
    await api.patch(`/inquiries/buy-requirements/${id}/lead-status`, { status });
    refreshLeads();
  }

  async function addProduct(e: FormEvent) {
    e.preventDefault();
    setSaveStatus("saving");
    try {
      const res = await api.post("/products", {
        name: form.name,
        description: form.description,
        categoryId: form.categoryId,
        priceMin: form.priceMin ? Number(form.priceMin) : undefined,
        priceMax: form.priceMax ? Number(form.priceMax) : undefined,
        moq: form.moq ? Number(form.moq) : undefined,
        images: form.images,
        catalogPdfUrl: form.catalogPdfUrl || undefined,
      });
      setProducts((prev) => [res.data, ...prev]);
      setForm({ name: "", description: "", categoryId: "", priceMin: "", priceMax: "", moq: "", images: [], catalogPdfUrl: "" });
      setSaveStatus("idle");
    } catch {
      setSaveStatus("error");
    }
  }

  async function handleImageSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadError(null);
    setUploading(true);
    try {
      const uploaded: string[] = [];
      for (const file of Array.from(files)) {
        const body = new FormData();
        body.append("image", file);
        const res = await api.post("/uploads/image", body);
        uploaded.push(res.data.url);
      }
      setForm((prev) => ({ ...prev, images: [...prev.images, ...uploaded] }));
    } catch {
      setUploadError("Upload failed — check file type (JPEG/PNG/WEBP/GIF, max 10MB) and try again.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  function removeImage(url: string) {
    setForm((prev) => ({ ...prev, images: prev.images.filter((i) => i !== url) }));
  }

  async function handleCatalogSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setCatalogUploading(true);
    try {
      const body = new FormData();
      body.append("catalog", file);
      const res = await api.post("/uploads/catalog", body);
      setForm((prev) => ({ ...prev, catalogPdfUrl: res.data.url }));
    } catch {
      setUploadError("Catalog upload failed — PDF only, max 10MB.");
    } finally {
      setCatalogUploading(false);
      e.target.value = "";
    }
  }

  function refreshProducts() {
    api.get("/products/mine").then((res) => setProducts(res.data));
  }

  if (!user || user.role !== "SELLER") {
    return <div className="max-w-3xl mx-auto px-4 py-16 text-center text-gray-400">Please log in as a seller.</div>;
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
      <h1 className="font-display font-bold text-2xl mb-6">Seller Dashboard</h1>

      <div className="flex gap-2 mb-6 flex-wrap">
        <button onClick={() => setTab("analytics")} className={tab === "analytics" ? "tab-glass-active" : "tab-glass"}>
          Analytics
        </button>
        <button onClick={() => setTab("leads")} className={tab === "leads" ? "tab-glass-active" : "tab-glass"}>
          Leads Inbox ({inquiryLeads.length + buyRequirementLeads.length})
        </button>
        <button onClick={() => setTab("orders")} className={tab === "orders" ? "tab-glass-active" : "tab-glass"}>
          Orders ({orders.length})
        </button>
        <button onClick={() => setTab("products")} className={tab === "products" ? "tab-glass-active" : "tab-glass"}>
          Product Manager ({products.length})
        </button>
        <button onClick={() => setTab("subscription")} className={tab === "subscription" ? "tab-glass-active" : "tab-glass"}>
          Subscription
        </button>
        <button onClick={() => setTab("reviews")} className={tab === "reviews" ? "tab-glass-active" : "tab-glass"}>
          Reviews
        </button>
        <button onClick={() => setTab("profile")} className={tab === "profile" ? "tab-glass-active" : "tab-glass"}>
          Company Profile
        </button>
      </div>

      {tab === "analytics" && <AnalyticsTab />}
      {tab === "subscription" && <SubscriptionTab />}
      {tab === "reviews" && <ReviewsTab />}
      {tab === "profile" && <CompanyProfileTab />}

      {tab === "leads" && (
        <div className="space-y-3">
          {inquiryLeads.map((inq) => (
            <div key={`inq-${inq.id}`} className="card p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-sm">{inq.name}</p>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue">
                    Inquiry
                  </span>
                </div>
                <p className="text-xs text-gray-500">{inq.phone}</p>
                {inq.product && <p className="text-xs text-brand-blue mt-1">Re: {inq.product.name}</p>}
                <p className="text-sm text-brand-text/80 mt-1">{inq.message}</p>
              </div>
              <div className="flex flex-col items-end gap-2 shrink-0">
                <span
                  className={`text-xs font-semibold px-2 py-1 rounded-full backdrop-blur-sm border ${inquiryLeadStatusColors[inq.status]}`}
                >
                  {inquiryLeadLabel[inq.status]}
                </span>
                {inq.status !== "CLOSED" && (
                  <div className="flex gap-1">
                    {inq.status === "NEW" && (
                      <button
                        onClick={() => updateInquiryLeadStatus(inq.id, "RESPONDED")}
                        className="text-xs py-1 px-2 rounded-lg bg-white/50 border border-brand-blue/40 text-brand-blue font-semibold hover:bg-brand-blue hover:text-white transition-all"
                      >
                        Mark Contacted
                      </button>
                    )}
                    <button
                      onClick={() => updateInquiryLeadStatus(inq.id, "CLOSED")}
                      className="text-xs py-1 px-2 rounded-lg bg-white/50 border border-gray-300/60 text-gray-500 font-semibold hover:bg-white/80 transition-all"
                    >
                      Mark Converted
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}

          {buyRequirementLeads.map((req) => (
            <div key={`req-${req.id}`} className="card p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-sm">{req.buyer?.name ?? "Buyer"}</p>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-brand-purple/10 text-brand-purple">
                    Buy Requirement
                  </span>
                </div>
                {req.category && <p className="text-xs text-brand-blue mt-1">Category: {req.category.name}</p>}
                <p className="text-sm text-brand-text/80 mt-1">{req.description}</p>
                {(req.quantity || req.budget) && (
                  <p className="text-xs text-gray-500 mt-1">
                    {req.quantity ? `Qty: ${req.quantity}` : ""} {req.budget ? `· Budget: ${req.budget}` : ""}
                  </p>
                )}
              </div>
              <div className="flex flex-col items-end gap-2 shrink-0">
                <span
                  className={`text-xs font-semibold px-2 py-1 rounded-full backdrop-blur-sm border ${buyReqLeadStatusColors[req.leadStatus]}`}
                >
                  {req.leadStatus.charAt(0) + req.leadStatus.slice(1).toLowerCase()}
                </span>
                {req.leadStatus !== "CONVERTED" && (
                  <div className="flex gap-1">
                    {req.leadStatus === "NEW" && (
                      <button
                        onClick={() => updateBuyRequirementLeadStatus(req.id, "CONTACTED")}
                        className="text-xs py-1 px-2 rounded-lg bg-white/50 border border-brand-blue/40 text-brand-blue font-semibold hover:bg-brand-blue hover:text-white transition-all"
                      >
                        Mark Contacted
                      </button>
                    )}
                    <button
                      onClick={() => updateBuyRequirementLeadStatus(req.id, "CONVERTED")}
                      className="text-xs py-1 px-2 rounded-lg bg-white/50 border border-gray-300/60 text-gray-500 font-semibold hover:bg-white/80 transition-all"
                    >
                      Mark Converted
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}

          {inquiryLeads.length === 0 && buyRequirementLeads.length === 0 && (
            <p className="text-sm text-gray-400">
              No leads yet — direct inquiries and buy requirements matching your product categories will show up
              here.
            </p>
          )}
        </div>
      )}

      {tab === "orders" && (
        <div className="space-y-3">
          {orders.map((order) => (
            <div key={order.id} className="card p-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <p className="font-semibold text-sm">
                    Order #{order.id.slice(-8)} — {order.buyer?.name ?? "Buyer"}
                  </p>
                  <p className="text-xs text-gray-500">
                    {new Date(order.createdAt).toLocaleDateString("en-IN")} ·{" "}
                    {order.items.map((item) => `${item.product?.name ?? "Item"} x${item.quantity}`).join(", ")}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-xs font-semibold px-2 py-1 rounded-full backdrop-blur-sm border ${orderStatusColors[order.status]}`}
                  >
                    {order.status}
                  </span>
                  <p className="font-bold text-brand-blue text-sm">₹{order.totalAmount.toLocaleString("en-IN")}</p>
                </div>
              </div>
              {orderNextSteps[order.status]?.length > 0 && (
                <div className="flex gap-2 mt-3">
                  {orderNextSteps[order.status].map((next) => (
                    <button
                      key={next.status}
                      onClick={() => updateOrderStatus(order.id, next.status)}
                      className={
                        next.status === "CANCELLED"
                          ? "text-xs py-1.5 px-3 rounded-xl bg-white/50 border border-brand-red/50 text-brand-red font-semibold hover:bg-brand-red hover:text-white transition-all"
                          : "btn-blue text-xs py-1.5 px-3"
                      }
                    >
                      {next.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
          {orders.length === 0 && <p className="text-sm text-gray-400">No orders yet.</p>}
        </div>
      )}

      {tab === "products" && (
        <div className="grid md:grid-cols-2 gap-6">
          <form onSubmit={addProduct} className="card p-5 space-y-3 h-fit">
            <h3 className="font-semibold text-sm">Add New Product</h3>
            <input
              required
              placeholder="Product name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="input-glass w-full"
            />
            <textarea
              required
              placeholder="Description"
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="input-glass w-full"
            />
            <select
              required
              value={form.categoryId}
              onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
              className="input-glass w-full"
            >
              <option value="">Select category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-3 gap-2">
              <input
                placeholder="Min ₹"
                value={form.priceMin}
                onChange={(e) => setForm({ ...form, priceMin: e.target.value })}
                className="input-glass"
              />
              <input
                placeholder="Max ₹"
                value={form.priceMax}
                onChange={(e) => setForm({ ...form, priceMax: e.target.value })}
                className="input-glass"
              />
              <input
                placeholder="MOQ"
                value={form.moq}
                onChange={(e) => setForm({ ...form, moq: e.target.value })}
                className="input-glass"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-brand-text/70 mb-1">Product images</label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                disabled={uploading}
                onChange={handleImageSelect}
                className="input-glass w-full text-xs"
              />
              {uploading && <p className="text-xs text-gray-400 mt-1">Uploading…</p>}
              {uploadError && <p className="text-brand-red text-xs mt-1">{uploadError}</p>}
              {form.images.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {form.images.map((url) => (
                    <div key={url} className="relative">
                      <img src={url} alt="Product" className="w-16 h-16 object-cover rounded-xl border border-white/60 shadow-glass-sm" />
                      <button
                        type="button"
                        onClick={() => removeImage(url)}
                        className="absolute -top-2 -right-2 bg-brand-red text-white rounded-full w-5 h-5 text-xs leading-none"
                        aria-label="Remove image"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-brand-text/70 mb-1">Catalog PDF (optional)</label>
              <input
                type="file"
                accept="application/pdf"
                disabled={catalogUploading}
                onChange={handleCatalogSelect}
                className="input-glass w-full text-xs"
              />
              {catalogUploading && <p className="text-xs text-gray-400 mt-1">Uploading…</p>}
              {form.catalogPdfUrl && (
                <p className="text-xs text-brand-blue mt-1">Catalog attached ✓</p>
              )}
            </div>
            {saveStatus === "error" && <p className="text-brand-red text-xs">Couldn't save product.</p>}
            <button type="submit" className="btn-primary w-full" disabled={uploading || catalogUploading}>
              Submit for Approval
            </button>
          </form>

          <div className="space-y-3">
            {products.map((p) => (
              <div key={p.id} className="card p-4 flex items-center justify-between">
                <div>
                  <p className="font-semibold text-sm">{p.name}</p>
                  <p className="text-xs text-gray-500">
                    ₹{p.priceMin} – ₹{p.priceMax}
                  </p>
                  {p.catalogPdfUrl && (
                    <a href={p.catalogPdfUrl} target="_blank" rel="noreferrer" className="text-xs text-brand-blue underline">
                      Catalog PDF
                    </a>
                  )}
                </div>
                <span
                  className={`text-xs font-semibold px-2 py-1 rounded-full backdrop-blur-sm border ${
                    p.status === "ACTIVE"
                      ? "bg-brand-blue/15 text-brand-blue border-brand-blue/25"
                      : p.status === "PENDING"
                      ? "bg-brand-yellow/25 text-brand-text border-brand-yellow/30"
                      : "bg-brand-red/15 text-brand-red border-brand-red/25"
                  }`}
                >
                  {p.status}
                </span>
              </div>
            ))}
            {products.length === 0 && <p className="text-sm text-gray-400">No products yet — add your first one.</p>}

            <BulkUploadPanel onDone={refreshProducts} />
          </div>
        </div>
      )}
    </div>
  );
}
