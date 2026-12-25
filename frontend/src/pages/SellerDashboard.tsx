import React, { FormEvent, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { LayoutDashboard, Inbox, ShoppingBag, Undo2, Rocket, Package, CreditCard, Star, Building2, Landmark, BellRing, KeyRound, Phone, Check, Factory, FlaskConical, Sparkles, Calculator, Boxes, Store, Receipt, ClipboardList, Wrench, ShieldCheck, Plus, Gift, Users, Award, Globe2, Tag, BookOpenCheck } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { AccountType, BuyRequirementLead, Category, InquiryLead, LeadUsageSummary, Order, PriceSlab, Product } from "../types";
import { useTranslation } from "react-i18next";
import SellerLayout, { SellerNavGroup } from "../components/seller/SellerLayout";
import { Pill, TextAction, StatusBadge } from "../components/shared/ListRow";
import { AlertBanner, Drawer, EmptyState, FinancialCard, KpiCard, SurfaceCard } from "../components/ui";
import AnalyticsTab from "../components/seller/AnalyticsTab";
import SubscriptionTab from "../components/seller/SubscriptionTab";
import ReviewsTab from "../components/seller/ReviewsTab";
import ReturnsTab from "../components/seller/ReturnsTab";
import AdsManagerTab from "../components/seller/AdsManagerTab";
import BrandStoreTab from "../components/seller/BrandStoreTab";
import FinancialStatementsTab from "../components/seller/FinancialStatementsTab";
import CompanyProfileTab from "../components/seller/CompanyProfileTab";
import PayoutAccountTab from "../components/seller/PayoutAccountTab";
import NotificationPreferences from "../components/NotificationPreferences";
import ApiKeysTab from "../components/seller/ApiKeysTab";
import FacilityAndCertifications from "../components/seller/FacilityAndCertifications";
import SellerSamplesTab from "../components/seller/SellerSamplesTab";
import LeadManagerCrmTab from "../components/seller/LeadManagerCrmTab";
import ListingIqTab from "../components/seller/ListingIqTab";
import PricingIntelligenceTab from "../components/seller/PricingIntelligenceTab";
import InventoryIntelligenceTab from "../components/seller/InventoryIntelligenceTab";
import InventoryExceptionsPanel from "../components/seller/InventoryExceptionsPanel";
import WarehouseExpansionTab from "../components/seller/WarehouseExpansionTab";
import AccountSecurityTab from "../components/buyer/AccountSecurityTab";
import SellerTasksTab from "../components/seller/SellerTasksTab";
import EscrowMilestoneTracker from "../components/EscrowMilestoneTracker";
import DisputeThread from "../components/DisputeThread";
import BulkUploadPanel from "../components/seller/BulkUploadPanel";
import AIAutoFillProduct, { AutoFilledFields } from "../components/seller/AIAutoFillProduct";
import { useSeo } from "../utils/useSeo";
import AITrustBadgeAuto from "../components/seller/AITrustBadgeAuto";
import AICatalogQualityAuto from "../components/seller/AICatalogQualityAuto";
import ServiceProviderTab from "../components/seller/ServiceProviderTab";
import SellerEcosystemTab from "../components/seller/SellerEcosystemTab";
import SellerCouponsTab from "../components/seller/SellerCouponsTab";
import AccountHealthTab from "../components/seller/AccountHealthTab";
import TradeKhataTab from "../components/seller/TradeKhataTab";
import UnifiedCrmHub from "../components/crm/UnifiedCrmHub";
import CompetitiveEdgeWorkspace from "../components/CompetitiveEdgeWorkspace";
import FutureCapabilitiesWorkspace from "../components/FutureCapabilitiesWorkspace";
import { openInvoicePdf } from "../utils/invoice";

type Tab = "tasks" | "analytics" | "leads" | "edgeHub" | "futureLab" | "orders" | "returns" | "samples" | "products" | "listingIq" | "pricing" | "inventory" | "warehouseOps" | "services" | "brandRegistry" | "exporterDesk" | "teamPermissions" | "boost" | "coupons" | "brandStore" | "financials" | "tradeKhata" | "subscription" | "reviews" | "profile" | "facility" | "payoutAccount" | "notifications" | "security" | "accountHealth" | "apiKeys";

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
  OUT_FOR_DELIVERY: "bg-brand-purple/25 text-brand-purple border-brand-purple/35",
  DELIVERED: "bg-green-100/60 text-green-700 border-green-200/60",
  CANCELLED: "bg-brand-red/15 text-brand-red border-brand-red/25",
  RETURN_REQUESTED: "bg-brand-yellow/25 text-brand-text border-brand-yellow/30",
  RETURNED: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  REFUNDED: "bg-gray-100/60 text-gray-500 border-gray-200/60",
};
// Mirrors FORWARD_TRANSITIONS in backend/src/routes/order.routes.ts — the
// backend is the source of truth and re-validates this, but keeping the
// buttons in sync here avoids offering a move the API will just reject.
const orderNextSteps: Record<string, { status: "CONFIRMED" | "SHIPPED" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED"; label: string }[]> = {
  PLACED: [
    { status: "CONFIRMED", label: "Confirm" },
    { status: "CANCELLED", label: "Cancel" },
  ],
  CONFIRMED: [
    { status: "SHIPPED", label: "Mark Shipped" },
    { status: "CANCELLED", label: "Cancel" },
  ],
  SHIPPED: [
    { status: "OUT_FOR_DELIVERY", label: "Mark Out for Delivery" },
    { status: "DELIVERED", label: "Mark Delivered" },
    { status: "CANCELLED", label: "Cancel" },
  ],
  OUT_FOR_DELIVERY: [
    { status: "DELIVERED", label: "Mark Delivered" },
    { status: "CANCELLED", label: "Cancel" },
  ],
  DELIVERED: [],
  CANCELLED: [],
};

export default function SellerDashboard() {
  useSeo({
    title: "Seller Hub Dashboard",
    robots: "noindex,nofollow",
  });
  const { user } = useAuthStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTabParam = searchParams.get("tab") as Tab | null;
  const VALID_TABS: Tab[] = [
    "tasks", "analytics", "leads", "orders", "returns", "samples", "products", "listingIq", "pricing",
    "inventory", "warehouseOps", "services", "brandRegistry", "exporterDesk", "teamPermissions", "boost", "coupons", "brandStore", "financials", "tradeKhata", "subscription", "reviews",
    "profile", "facility", "payoutAccount", "notifications", "security", "accountHealth", "apiKeys", "edgeHub", "futureLab",
  ];
  const [tab, setTab] = useState<Tab>(
    initialTabParam && VALID_TABS.includes(initialTabParam) ? initialTabParam : "analytics",
  );
  function selectSellerTab(next: Tab) {
    if (next === "boost") setBoostProductId(null);
    setTab(next);
    setSearchParams({ tab: next }, { replace: true });
  }
  useEffect(() => {
    const param = searchParams.get("tab") as Tab | null;
    if (param && VALID_TABS.includes(param)) setTab(param);
  }, [searchParams]);
  const [productFormOpen, setProductFormOpen] = useState(false);
  const [inventorySubTab, setInventorySubTab] = useState<"stock" | "warehouses">(
    initialTabParam === "warehouseOps" ? "warehouses" : "stock",
  );
  const [actionFeedback, setActionFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [rtoOrderId, setRtoOrderId] = useState<string | null>(null);
  const [rtoReasonInput, setRtoReasonInput] = useState("");
  // Preselects a product in the Boost tab when set via each product row's
  // "Boost" button in the Products tab below — cleared once actually
  // switched away from, so a bare click on the Boost nav button starts blank.
  const [boostProductId, setBoostProductId] = useState<string | null>(null);
  const [inquiryLeads, setInquiryLeads] = useState<InquiryLead[]>([]);
  const [buyRequirementLeads, setBuyRequirementLeads] = useState<BuyRequirementLead[]>([]);
  const [leadUsage, setLeadUsage] = useState<LeadUsageSummary | null>(null);
  const [leadQuotaError, setLeadQuotaError] = useState("");
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderStatusFilter, setOrderStatusFilter] = useState<Order["status"] | "ALL">("ALL");
  const [products, setProducts] = useState<Product[]>([]);
  // The store's own segment — fixes whether the "Add New Product" form below
  // asks for MOQ/bulk slabs (B2B) or a single fixed price + stock (B2C).
  const [storeType, setStoreType] = useState<AccountType>("B2C");
  const [form, setForm] = useState({
    name: "",
    description: "",
    categoryId: "",
    priceMin: "",
    priceMax: "",
    moq: "",
    priceFixed: "",
    compareAtPrice: "",
    stock: "",
    images: [] as string[],
    catalogPdfUrl: "",
    videoUrl: "",
    weightKg: "",
    lengthCm: "",
    widthCm: "",
    heightCm: "",
    hsnCode: "",
    gstRatePercent: "18",
    // Amazon-parity Phase 3: search & discovery.
    brand: "",
    isDeal: false,
    dealExpiresAt: "",
  });
  const [slabs, setSlabs] = useState<PriceSlab[]>([]);
  const [slabQty, setSlabQty] = useState("");
  const [slabPrice, setSlabPrice] = useState("");
  const [locationPrices, setLocationPrices] = useState<{ region: string; price: string }[]>([]);
  const [locRegionInput, setLocRegionInput] = useState("");
  const [locPriceInput, setLocPriceInput] = useState("");
  const [orderActionError, setOrderActionError] = useState("");
  // Category picker for the Add/Edit Product form — every listing must be
  // filed under a real category rather than silently defaulting (see
  // productSchema.categoryId on the backend, now required). `topCategoryId`
  // is UI-only state to drive the two-level top-category -> subcategory
  // selects; the actual value that gets submitted is form.categoryId,
  // which is always a specific (leaf-or-top, whichever has no children)
  // category id.
  const [categories, setCategories] = useState<Category[]>([]);
  const [topCategoryId, setTopCategoryId] = useState("");
  // Non-null while editing an existing product (PUT instead of POST) — the
  // form above is reused for both add and edit, same as the pattern
  // AddressBook.tsx already uses for its own add/edit form.
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);
  const [productSearch, setProductSearch] = useState("");
  // Inline "mark shipped" form state — replaces two window.prompt() calls.
  const [shippingOrderId, setShippingOrderId] = useState<string | null>(null);
  const [shippingForm, setShippingForm] = useState({ trackingNumber: "", carrier: "" });
  const { t } = useTranslation();

  function addSlab() {
    const minQty = Number(slabQty);
    const price = Number(slabPrice);
    if (!minQty || !price) return;
    setSlabs((prev) => [...prev, { minQty, price }].sort((a, b) => a.minQty - b.minQty));
    setSlabQty("");
    setSlabPrice("");
  }

  function removeSlab(minQty: number) {
    setSlabs((prev) => prev.filter((s) => s.minQty !== minQty));
  }

  // --- Variant editor state (B2C only) ---
  // `attrNames` are the attribute columns shared by every variant row
  // below (e.g. ["Size", "Color"]) — changing them reshapes every row's
  // `values` map. Each row mirrors ProductVariant: an optional `id` (set
  // only when editing an existing variant, mirroring editingProductId's
  // own pattern), the attribute combo, and its own price/stock/sku/images.
  interface VariantFormRow {
    id?: string;
    values: Record<string, string>;
    priceFixed: string;
    compareAtPrice: string;
    stock: string;
    sku: string;
    images: string[];
    isDefault: boolean;
  }
  const [variantAttrNames, setVariantAttrNames] = useState<string[]>([]);
  const [newAttrName, setNewAttrName] = useState("");
  const [variantRows, setVariantRows] = useState<VariantFormRow[]>([]);
  const [variantImageUploading, setVariantImageUploading] = useState<number | null>(null);

  function addVariantAttrName() {
    const name = newAttrName.trim();
    if (!name || variantAttrNames.includes(name)) return;
    setVariantAttrNames((prev) => [...prev, name]);
    setVariantRows((prev) => prev.map((row) => ({ ...row, values: { ...row.values, [name]: "" } })));
    setNewAttrName("");
  }

  function removeVariantAttrName(name: string) {
    setVariantAttrNames((prev) => prev.filter((n) => n !== name));
    setVariantRows((prev) =>
      prev.map((row) => {
        const { [name]: _drop, ...rest } = row.values;
        return { ...row, values: rest };
      })
    );
  }

  function addVariantRow() {
    const values = Object.fromEntries(variantAttrNames.map((n) => [n, ""]));
    setVariantRows((prev) => [
      ...prev,
      { values, priceFixed: "", compareAtPrice: "", stock: "", sku: "", images: [], isDefault: prev.length === 0 },
    ]);
  }

  function removeVariantRow(index: number) {
    setVariantRows((prev) => prev.filter((_, i) => i !== index));
  }

  function updateVariantValue(index: number, name: string, value: string) {
    setVariantRows((prev) => prev.map((row, i) => (i === index ? { ...row, values: { ...row.values, [name]: value } } : row)));
  }

  function updateVariantField(index: number, field: "priceFixed" | "compareAtPrice" | "stock" | "sku", value: string) {
    setVariantRows((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
  }

  function setVariantDefault(index: number) {
    setVariantRows((prev) => prev.map((row, i) => ({ ...row, isDefault: i === index })));
  }

  async function uploadVariantImage(index: number, file: File) {
    setVariantImageUploading(index);
    setUploadError(null);
    try {
      const formData = new FormData();
      formData.append("image", file);
      const res = await api.post("/uploads/image", formData, { headers: { "Content-Type": "multipart/form-data" } });
      setVariantRows((prev) => prev.map((row, i) => (i === index ? { ...row, images: [...row.images, res.data.url] } : row)));
    } catch {
      setUploadError("Image upload failed — check your connection and try again.");
    } finally {
      setVariantImageUploading(null);
    }
  }

  function removeVariantImage(index: number, url: string) {
    setVariantRows((prev) => prev.map((row, i) => (i === index ? { ...row, images: row.images.filter((u) => u !== url) } : row)));
  }

  function resetVariantEditor() {
    setVariantAttrNames([]);
    setNewAttrName("");
    setVariantRows([]);
  }

  // Builds the payload sent to POST/PUT /products. Only rows with a price
  // and at least one non-empty attribute value count as real variants —
  // an in-progress empty row just gets silently dropped rather than
  // blocking save. Returns undefined (not just []) when the seller hasn't
  // touched variants at all in this session, so an edit that doesn't open
  // the variant editor never wipes existing variants (see syncVariants on
  // the backend: undefined = leave alone, [] = clear).
  function buildVariantsPayload() {
    if (storeType !== "B2C") return undefined;
    // Neither an attribute column nor a variant row has ever been touched
    // in this form session — leave existing variants alone (undefined),
    // same "don't touch" semantics as every other omitted field. Once the
    // seller has added anything (even if they later remove it all again),
    // fall through so an explicit [] can clear existing variants below.
    if (variantAttrNames.length === 0 && variantRows.length === 0) return undefined;
    const rows = variantRows
      .filter((row) => row.priceFixed && Object.values(row.values).some((v) => v.trim()))
      .map((row) => ({
        id: row.id,
        attributes: Object.fromEntries(Object.entries(row.values).filter(([, v]) => v.trim())),
        sku: row.sku.trim() || undefined,
        priceFixed: Number(row.priceFixed),
        compareAtPrice: row.compareAtPrice ? Number(row.compareAtPrice) : undefined,
        stock: Number(row.stock) || 0,
        images: row.images,
        isDefault: row.isDefault,
      }));
    return rows;
  }
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "error">("idle");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [catalogUploading, setCatalogUploading] = useState(false);

  function refreshLeads() {
    return api
      .get("/inquiries/leads")
      .then((res) => {
        setInquiryLeads(Array.isArray(res.data?.inquiries) ? res.data.inquiries : []);
        setBuyRequirementLeads(Array.isArray(res.data?.buyRequirements) ? res.data.buyRequirements : []);
        setLeadUsage(res.data?.leadUsage ?? null);
      })
      .catch(() => undefined);
  }

  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sellerPhoneLoaded, setSellerPhoneLoaded] = useState(false);
  const [sellerContactPhone, setSellerContactPhone] = useState<string | null>(null);
  const [sellerCompanyName, setSellerCompanyName] = useState("My Seller Store");
  const [quickPhoneInput, setQuickPhoneInput] = useState("");
  const [quickPhoneSaving, setQuickPhoneSaving] = useState(false);
  const [quickPhoneSaved, setQuickPhoneSaved] = useState(false);
  const [quickPhoneError, setQuickPhoneError] = useState("");

  function loadSellerProfileSummary() {
    return api
      .get("/sellers/me/profile")
      .then((res) => {
        setStoreType(res.data?.accountType ?? "B2C");
        if (res.data?.companyName) setSellerCompanyName(res.data.companyName);
        const existingPhone = res.data?.contactPhone ?? res.data?.whatsappNumber ?? null;
        setSellerContactPhone(existingPhone);
        if (existingPhone) setQuickPhoneInput(existingPhone);
        setSellerPhoneLoaded(true);
      })
      .catch(() => undefined);
  }

  async function saveQuickContactPhone(e: FormEvent) {
    e.preventDefault();
    setQuickPhoneSaving(true);
    setQuickPhoneError("");
    setQuickPhoneSaved(false);
    try {
      const res = await api.put("/sellers/me/profile", {
        contactPhone: quickPhoneInput.trim(),
        whatsappNumber: quickPhoneInput.trim(),
      });
      const updatedPhone = res.data.contactPhone ?? res.data.whatsappNumber ?? null;
      setSellerContactPhone(updatedPhone);
      setQuickPhoneSaved(true);
      setTimeout(() => setQuickPhoneSaved(false), 3000);
    } catch (err: any) {
      const msg =
        err?.response?.data?.details?.[0]?.message ||
        err?.response?.data?.error ||
        "Enter a valid 10-digit Indian mobile number starting with 6–9.";
      setQuickPhoneError(msg);
    } finally {
      setQuickPhoneSaving(false);
    }
  }

  async function refreshAll() {
    setRefreshing(true);
    try {
      await Promise.all([
        refreshLeads(),
        api.get("/products/mine").then((res) => setProducts(Array.isArray(res.data) ? res.data : [])).catch(() => undefined),
        api.get("/orders/seller/me").then((res) => setOrders(Array.isArray(res.data) ? res.data : [])).catch(() => undefined),
        loadSellerProfileSummary(),
      ]);
      setLastUpdated(new Date());
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (user?.role !== "SELLER") return;
    refreshLeads();
    api.get("/products/mine").then((res) => setProducts(Array.isArray(res.data) ? res.data : [])).catch(() => undefined);
    api.get("/categories").then((res) => setCategories(Array.isArray(res.data) ? res.data : [])).catch(() => undefined);
    api.get("/orders/seller/me").then((res) => setOrders(Array.isArray(res.data) ? res.data : [])).catch(() => undefined);
    loadSellerProfileSummary();
    setLastUpdated(new Date());
  }, [user]);

  async function updateOrderStatus(
    id: string,
    status: "CONFIRMED" | "SHIPPED" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED",
    extra?: { trackingNumber?: string; carrier?: string }
  ) {
    setOrderActionError("");
    try {
      await api.patch(`/orders/${id}/status`, { status, ...extra });
      const res = await api.get("/orders/seller/me");
      setOrders(Array.isArray(res.data) ? res.data : []);
    } catch (err: any) {
      setOrderActionError(err?.response?.data?.error || `Failed to update order status to ${status}.`);
    }
  }

  function openShippingForm(orderId: string) {
    setShippingForm({ trackingNumber: "", carrier: "" });
    setShippingOrderId(orderId);
  }

  async function confirmShipped(orderId: string) {
    await updateOrderStatus(orderId, "SHIPPED", {
      trackingNumber: shippingForm.trackingNumber.trim() || undefined,
      carrier: shippingForm.carrier.trim() || undefined,
    });
    setShippingOrderId(null);
  }

  const [shippingActionLoading, setShippingActionLoading] = useState<string | null>(null);
  const [activeTracking, setActiveTracking] = useState<{ orderId: string; activities: any[] } | null>(null);

  async function bookShiprocket(orderId: string) {
    setShippingActionLoading(orderId);
    setActionFeedback(null);
    try {
      const res = await api.post(`/shipping/orders/${orderId}/book`);
      setActionFeedback({
        tone: "success",
        text: `Shipment booked (${res.data.courierName || "Assigned Courier"} · AWB: ${res.data.awbCode || res.data.shipmentId})`,
      });
      api.get("/orders/seller/me").then((r) => setOrders(r.data));
    } catch (err: any) {
      setActionFeedback({
        tone: "error",
        text: err?.response?.data?.error || "Failed to book shipment with Shiprocket.",
      });
    } finally {
      setShippingActionLoading(null);
    }
  }

  async function schedulePickup(orderId: string) {
    setShippingActionLoading(orderId);
    setActionFeedback(null);
    try {
      const res = await api.post(`/shipping/orders/${orderId}/schedule-pickup`);
      setActionFeedback({
        tone: "success",
        text: `Courier pickup scheduled cleanly (Token: ${res.data.pickupToken || res.data.pickupTokenNumber || "Confirmed"})`,
      });
      api.get("/orders/seller/me").then((r) => setOrders(r.data));
    } catch (err: any) {
      setActionFeedback({
        tone: "error",
        text: err?.response?.data?.error || "Failed to schedule pickup.",
      });
    } finally {
      setShippingActionLoading(null);
    }
  }

  async function verifyUpiPayment(orderId: string, approve = true) {
    const promptMsg = approve
      ? "Confirm that you have received this payment in your UPI app / bank account?"
      : "Reject this UPI payment proof and ask the buyer to submit a valid UTR?";
    if (!confirm(promptMsg)) return;
    try {
      await api.post(`/orders/${orderId}/verify-upi`, { approve });
      api.get("/orders/seller/me").then((res) => setOrders(res.data));
    } catch (err: any) {
      setUploadError(err?.response?.data?.error || "Could not verify payment.");
    }
  }

  async function printShippingLabel(orderId: string) {
    try {
      const res = await api.get(`/shipping/orders/${orderId}/label`, { responseType: "blob" });
      const contentType = String(res.headers?.["content-type"] || "");
      if (contentType.includes("application/json")) {
        const text = await (res.data as Blob).text();
        const parsed = JSON.parse(text);
        if (parsed?.labelUrl) {
          window.open(parsed.labelUrl, "_blank");
          return;
        }
      }
      const pdfBlob = new Blob([res.data], { type: "application/pdf" });
      const blobUrl = window.URL.createObjectURL(pdfBlob);
      window.open(blobUrl, "_blank");
    } catch (err: any) {
      setUploadError(err?.response?.data?.error || "Could not retrieve shipping label.");
    }
  }

  async function viewLiveTracking(orderId: string, trackingNumber: string) {
    setShippingActionLoading(orderId);
    try {
      const res = await api.get(`/shipping/track/${trackingNumber}`);
      setActiveTracking({ orderId, activities: res.data?.scans || res.data?.activities || [] });
    } catch (err: any) {
      setUploadError(err?.response?.data?.error || "Live tracking unavailable at this moment.");
    } finally {
      setShippingActionLoading(null);
    }
  }

  async function updateInquiryLeadStatus(id: string, status: "NEW" | "RESPONDED" | "CLOSED") {
    setLeadQuotaError("");
    try {
      await api.patch(`/inquiries/${id}/status`, { status });
      refreshLeads();
    } catch (err: any) {
      setLeadQuotaError(
        err?.response?.data?.error ??
          (err?.response?.status === 402
            ? "You've used all the leads included in your plan this month."
            : "Could not update inquiry lead status. Please try again.")
      );
    }
  }

  async function updateBuyRequirementLeadStatus(id: string, status: "NEW" | "CONTACTED" | "CONVERTED") {
    setLeadQuotaError("");
    try {
      await api.patch(`/inquiries/buy-requirements/${id}/lead-status`, { status });
      refreshLeads();
    } catch (err: any) {
      setLeadQuotaError(
        err?.response?.data?.error ??
          (err?.response?.status === 402
            ? "You've used all the leads included in your plan this month."
            : "Could not update RFQ lead status. Please try again.")
      );
    }
  }

  function resetProductForm() {
    setForm({
      name: "",
      description: "",
      categoryId: "",
      priceMin: "",
      priceMax: "",
      moq: "",
      priceFixed: "",
      compareAtPrice: "",
      stock: "",
      images: [],
      catalogPdfUrl: "",
      videoUrl: "",
      weightKg: "",
      lengthCm: "",
      widthCm: "",
      heightCm: "",
      hsnCode: "",
      gstRatePercent: "18",
      brand: "",
      isDeal: false,
      dealExpiresAt: "",
    });
    setSlabs([]);
    setLocationPrices([]);
    setLocRegionInput("");
    setLocPriceInput("");
    resetVariantEditor();
    setEditingProductId(null);
    setTopCategoryId("");
  }

  function startEditProduct(p: Product) {
    // A product's category may itself be a subcategory (has a parentId) —
    // resolve which top-level category to preselect so the subcategory
    // dropdown below shows the right options.
    const currentCategoryId = p.categoryId ?? p.category?.id ?? "";
    const topId = p.category?.parentId ?? currentCategoryId;
    setTopCategoryId(topId);
    setForm({
      name: p.name,
      description: p.description,
      categoryId: currentCategoryId,
      priceMin: p.priceMin != null ? String(p.priceMin) : "",
      priceMax: p.priceMax != null ? String(p.priceMax) : "",
      moq: p.moq != null ? String(p.moq) : "",
      priceFixed: p.priceFixed != null ? String(p.priceFixed) : "",
      compareAtPrice: p.compareAtPrice != null ? String(p.compareAtPrice) : "",
      stock: p.stock != null ? String(p.stock) : "",
      images: p.images ?? [],
      catalogPdfUrl: p.catalogPdfUrl ?? "",
      videoUrl: p.videoUrl ?? "",
      weightKg: p.weightKg != null ? String(p.weightKg) : "",
      lengthCm: p.lengthCm != null ? String(p.lengthCm) : "",
      widthCm: p.widthCm != null ? String(p.widthCm) : "",
      heightCm: p.heightCm != null ? String(p.heightCm) : "",
      hsnCode: p.hsnCode ?? "",
      gstRatePercent: p.gstRatePercent != null ? String(p.gstRatePercent) : "18",
      brand: p.brand ?? "",
      isDeal: p.isDeal ?? false,
      // <input type="datetime-local"> wants "YYYY-MM-DDTHH:mm" in local
      // time — slice off seconds/timezone from the ISO string rather than
      // pulling in a date library for this one field.
      dealExpiresAt: p.dealExpiresAt ? p.dealExpiresAt.slice(0, 16) : "",
    });
    setSlabs(p.priceSlabs ?? []);
    setLocationPrices(
      p.locationPrices
        ? Object.entries(p.locationPrices).map(([region, price]) => ({ region, price: String(price) }))
        : []
    );
    // Reconstruct the variant editor's attribute columns as the union of
    // every existing variant's attribute keys (preserving first-seen
    // order), then one row per variant.
    const attrNames: string[] = [];
    for (const v of p.variants ?? []) {
      for (const key of Object.keys(v.attributes ?? {})) {
        if (!attrNames.includes(key)) attrNames.push(key);
      }
    }
    setVariantAttrNames(attrNames);
    setNewAttrName("");
    setVariantRows(
      (p.variants ?? []).map((v) => ({
        id: v.id,
        values: Object.fromEntries(attrNames.map((name) => [name, v.attributes[name] ?? ""])),
        priceFixed: String(v.priceFixed),
        compareAtPrice: v.compareAtPrice != null ? String(v.compareAtPrice) : "",
        stock: String(v.stock),
        sku: v.sku ?? "",
        images: v.images ?? [],
        isDefault: v.isDefault,
      }))
    );
    setEditingProductId(p.id);
    setSaveStatus("idle");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function deleteProduct(id: string) {
    if (!window.confirm("Delete this product? This can't be undone.")) return;
    setDeletingProductId(id);
    try {
      await api.delete(`/products/${id}`);
      setProducts((prev) => prev.filter((p) => p.id !== id));
      if (editingProductId === id) resetProductForm();
    } catch {
      setUploadError("Couldn't delete this product — try again.");
    } finally {
      setDeletingProductId(null);
    }
  }

  async function addProduct(e: FormEvent): Promise<boolean> {
    e.preventDefault();
    if (!form.categoryId) {
      setSaveStatus("error");
      return false;
    }
    setSaveStatus("saving");
    try {
      const payload = {
        name: form.name,
        description: form.description,
        categoryId: form.categoryId,
        ...(storeType === "B2B"
          ? {
              priceMin: form.priceMin ? Number(form.priceMin) : undefined,
              priceMax: form.priceMax ? Number(form.priceMax) : undefined,
              moq: form.moq ? Number(form.moq) : undefined,
              priceSlabs: slabs.length > 0 ? slabs : undefined,
            }
          : {
              priceFixed: form.priceFixed ? Number(form.priceFixed) : undefined,
              compareAtPrice: form.compareAtPrice ? Number(form.compareAtPrice) : undefined,
              stock: form.stock ? Number(form.stock) : undefined,
              // Amazon-parity Phase 3 (B2C only — see shapeForAccountType
              // on the backend, which strips these for B2B regardless).
              isDeal: form.isDeal,
              dealExpiresAt: form.isDeal && form.dealExpiresAt ? new Date(form.dealExpiresAt).toISOString() : null,
            }),
        images: form.images,
        catalogPdfUrl: form.catalogPdfUrl || undefined,
        videoUrl: form.videoUrl.trim() || undefined,
        weightKg: form.weightKg ? Number(form.weightKg) : undefined,
        lengthCm: form.lengthCm ? Number(form.lengthCm) : undefined,
        widthCm: form.widthCm ? Number(form.widthCm) : undefined,
        heightCm: form.heightCm ? Number(form.heightCm) : undefined,
        hsnCode: form.hsnCode.trim() || undefined,
        gstRatePercent: form.gstRatePercent ? Number(form.gstRatePercent) : undefined,
        brand: form.brand.trim() || undefined,
        locationPrices:
          locationPrices.length > 0
            ? Object.fromEntries(
                locationPrices
                  .filter((lp) => lp.region.trim() && Number(lp.price) > 0)
                  .map((lp) => [lp.region.trim(), Number(lp.price)])
              )
            : undefined,
        variants: buildVariantsPayload(),
      };
      const res = editingProductId
        ? await api.put(`/products/${editingProductId}`, payload)
        : await api.post("/products", payload);
      if (editingProductId) {
        // Edits re-enter moderation (status goes back to PENDING on the
        // backend) — reflect that in the row we just replaced rather than
        // waiting on a full refetch.
        setProducts((prev) => prev.map((p) => (p.id === editingProductId ? res.data : p)));
      } else {
        setProducts((prev) => [res.data, ...prev]);
      }
      resetProductForm();
      setSaveStatus("idle");
      return true;
    } catch {
      setSaveStatus("error");
      return false;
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
      setUploadError("Upload failed — check file type (JPEG/PNG/WEBP/GIF, max 50MB) and try again.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  function removeImage(url: string) {
    setForm((prev) => ({ ...prev, images: prev.images.filter((i) => i !== url) }));
  }

  // Applies whatever fields AIAutoFillProduct managed to pull out of an
  // uploaded spec sheet/catalog file onto the form the seller is already
  // looking at. Only overwrites fields the extractor actually found —
  // anything the seller already typed (or that wasn't detected) is left
  // alone, since this is a starting point for review, not a silent replace.
  function applyAutoFilledFields(fields: AutoFilledFields) {
    setForm((prev) => ({
      ...prev,
      ...(fields.name !== undefined ? { name: fields.name } : {}),
      ...(fields.description !== undefined ? { description: fields.description } : {}),
      ...(fields.priceFixed !== undefined ? { priceFixed: String(fields.priceFixed) } : {}),
      ...(fields.priceMin !== undefined ? { priceMin: String(fields.priceMin) } : {}),
      ...(fields.priceMax !== undefined ? { priceMax: String(fields.priceMax) } : {}),
      ...(fields.moq !== undefined ? { moq: String(fields.moq) } : {}),
      ...(fields.stock !== undefined ? { stock: String(fields.stock) } : {}),
      ...(fields.hsnCode !== undefined ? { hsnCode: fields.hsnCode } : {}),
      ...(fields.gstRatePercent !== undefined ? { gstRatePercent: String(fields.gstRatePercent) } : {}),
    }));
    if (fields.priceSlabs && fields.priceSlabs.length > 0) {
      setSlabs(fields.priceSlabs);
    }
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
      setUploadError("Catalog upload failed — PDF only, max 50MB.");
    } finally {
      setCatalogUploading(false);
      e.target.value = "";
    }
  }

  function refreshProducts() {
    api.get("/products/mine").then((res) => setProducts(res.data)).catch(() => {});
  }

  const filteredProducts = products.filter((p) => p.name.toLowerCase().includes(productSearch.trim().toLowerCase()));
  const filteredOrders = orderStatusFilter === "ALL" ? orders : orders.filter((o) => o.status === orderStatusFilter);
  const orderStatusFilterOptions: { value: Order["status"] | "ALL"; label: string }[] = [
    { value: "ALL", label: "All" },
    { value: "PLACED", label: "Placed" },
    { value: "CONFIRMED", label: "Confirmed" },
    { value: "SHIPPED", label: "Shipped" },
    { value: "DELIVERED", label: "Delivered" },
    { value: "CANCELLED", label: "Cancelled" },
    { value: "RETURN_REQUESTED", label: "Return Requested" },
  ];

  // Simple paid-out-vs-pending payout summary computed from orders already
  // on hand — "settled" = delivered (nothing further can change the amount);
  // everything still in flight (placed/confirmed/shipped) is pending.
  // Cancelled/returned/refunded orders don't count toward payouts either way.
  const settledTotal = orders
    .filter((o) => o.status === "DELIVERED")
    .reduce((sum, o) => sum + o.totalAmount, 0);
  const pendingTotal = orders
    .filter((o) => o.status === "PLACED" || o.status === "CONFIRMED" || o.status === "SHIPPED")
    .reduce((sum, o) => sum + o.totalAmount, 0);

  if (!user) {
    return <div className="max-w-3xl mx-auto px-4 py-16 text-center text-gray-400">Please log in to access the Seller Dashboard.</div>;
  }

  if (user.role !== "SELLER" && !user.sellerTeamAccess) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-emerald-500/30 text-center">
        <div className="w-16 h-16 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4 text-3xl">
          📦
        </div>
        <h2 className="text-xl font-bold mb-2">Switch to Seller Mode</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
          You are currently logged in as {user.name} (Buyer). Open your Seller Hub to upload products and manage orders.
        </p>
        <button
          onClick={async () => {
            try {
              const res = await api.post("/auth/switch-role", {
                role: "SELLER",
                companyName: `${user.name}'s Store`,
              });
              useAuthStore.getState().login(res.data.user, res.data.token, res.data.refreshToken);
              window.location.reload();
            } catch {
              window.location.reload();
            }
          }}
          className="btn-primary w-full py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold rounded-xl shadow cursor-pointer"
        >
          Activate Seller Hub & Add Products
        </button>
      </div>
    );
  }

  const navItems = [
    { key: "analytics", label: t("dashboard.seller.analytics", "Analytics"), icon: LayoutDashboard },
    { key: "tasks", label: "Today's Tasks", icon: ClipboardList },
    { key: "products", label: t("dashboard.seller.product_manager", "Products"), icon: Package, badge: products?.length || 0 },
    { key: "listingIq", label: "Listing IQ", icon: Sparkles },
    { key: "pricing", label: "Pricing & Margin", icon: Calculator },
    { key: "samples", label: "Sample Requests", icon: FlaskConical },
    { key: "orders", label: t("dashboard.seller.orders", "Orders"), icon: ShoppingBag, badge: orders?.length || 0 },
    { key: "returns", label: t("dashboard.seller.returns", "Returns"), icon: Undo2 },
    { key: "leads", label: t("dashboard.seller.leads_inbox", "Leads & RFQ CRM"), icon: Inbox, badge: (inquiryLeads?.length || 0) + (buyRequirementLeads?.length || 0) },
    { key: "edgeHub", label: "Auctions, FAT & GST", icon: Sparkles },
    { key: "futureLab", label: "ONDC, ESG & Group-Buy", icon: Globe2 },
    { key: "exporterDesk", label: "Verified Exporter Desk", icon: Globe2 },
    { key: "services", label: "Services & Work Orders", icon: Wrench },
    { key: "inventory", label: "Inventory & Warehouses", icon: Boxes },
    { key: "boost", label: "Ads & Boosts", icon: Rocket },
    { key: "coupons", label: "Coupons & Promos", icon: Tag },
    { key: "brandStore", label: "Brand Storefront", icon: Store },
    { key: "brandRegistry", label: "Brand Registry & IP", icon: Award },
    { key: "financials", label: "Financials & GST", icon: Receipt },
    { key: "tradeKhata", label: "TradeKhata Ledger", icon: BookOpenCheck },
    { key: "payoutAccount", label: t("dashboard.seller.payout_account", "Bank / Payout Account"), icon: Landmark },
    { key: "subscription", label: t("dashboard.seller.subscription", "Subscription"), icon: CreditCard },
    { key: "reviews", label: t("dashboard.seller.reviews", "Reviews"), icon: Star },
    { key: "profile", label: t("dashboard.seller.company_profile", "Company Profile"), icon: Building2 },
    { key: "facility", label: "Facility & Certs", icon: Factory },
    { key: "teamPermissions", label: "Team & Sub-Users", icon: Users },
    { key: "notifications", label: t("dashboard.seller.notifications", "Notifications"), icon: BellRing },
    { key: "security", label: "Security & MFA", icon: ShieldCheck },
    { key: "accountHealth", label: "Account Health (AHR)", icon: ShieldCheck },
    { key: "apiKeys", label: t("dashboard.seller.api_keys", "API Keys"), icon: KeyRound },
  ];

  const navGroups: SellerNavGroup[] = [
    {
      group: "Business Overview",
      items: navItems.filter((n) => n.key === "analytics" || n.key === "tasks"),
    },
    {
      group: "Product Management",
      items: navItems.filter((n) => ["products", "listingIq", "pricing", "samples", "brandRegistry"].includes(n.key)),
    },
    {
      group: "Orders & Fulfilment",
      items: navItems.filter((n) => ["orders", "returns", "inventory"].includes(n.key)),
    },
    {
      group: "B2B & Services",
      items: navItems.filter((n) => ["leads", "edgeHub", "futureLab", "exporterDesk", "services"].includes(n.key)),
    },
    {
      group: "Growth & Finance",
      items: navItems.filter((n) => ["boost", "coupons", "brandStore", "financials", "tradeKhata", "payoutAccount", "subscription", "reviews"].includes(n.key)),
    },
    {
      group: "Company & Security",
      items: navItems.filter((n) => ["profile", "facility", "teamPermissions", "notifications", "security", "accountHealth", "apiKeys"].includes(n.key)),
    },
  ];

  const activeLabel = navItems.find((n) => n.key === tab)?.label ?? (tab === "warehouseOps" ? "Inventory & Warehouses" : "Dashboard");

  return (
    <SellerLayout
      navItems={navItems}
      navGroups={navGroups}
      activeKey={tab === "warehouseOps" ? "inventory" : tab}
      onSelect={(key) => {
        if (key === "inventory") setInventorySubTab("stock");
        selectSellerTab(key as Tab);
      }}
      title={tab === "analytics" ? `Hi, ${user.name.split(" ")[0]}` : activeLabel}
      subtitle={t("dashboard.seller.manage_subtitle", "Manage your listings, leads, orders & storefront")}
      storeTypeLabel={storeType === "B2B" ? t("dashboard.seller.b2b_store", "B2B Store") : t("dashboard.seller.b2c_store", "B2C Store")}
      lastUpdated={lastUpdated}
      onRefresh={refreshAll}
      refreshing={refreshing}
    >
      {actionFeedback && (
        <AlertBanner
          tone={actionFeedback.tone}
          message={actionFeedback.text}
          onDismiss={() => setActionFeedback(null)}
          className="mb-5"
        />
      )}
      {sellerPhoneLoaded && (!sellerContactPhone || quickPhoneSaved) && (
        <div className="card p-4 mb-6 border border-brand-blue/30 bg-blue-50/70 dark:bg-blue-950/30">
          <form onSubmit={saveQuickContactPhone} className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-brand-blue/10 text-brand-blue shrink-0 mt-0.5">
                <Phone size={18} />
              </div>
              <div>
                <h3 className="font-semibold text-sm text-slate-900 dark:text-white">
                  {quickPhoneSaved
                    ? "Contact number saved! Buyers can now Call & WhatsApp you."
                    : "Add your Contact Phone Number for 'Call Seller' & WhatsApp"}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Customers clicking <strong>Call Seller</strong> on your products will see this number so they can call or save your contact. You can also manage this anytime under <strong>Company Profile</strong>.
                </p>
                {quickPhoneError && <p className="text-xs text-red-600 mt-1">{quickPhoneError}</p>}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                type="tel"
                inputMode="numeric"
                placeholder="10-digit mobile number"
                value={quickPhoneInput}
                onChange={(e) => setQuickPhoneInput(e.target.value)}
                className="input-glass w-48 text-sm"
                required
              />
              <button type="submit" disabled={quickPhoneSaving} className="px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5">
                {quickPhoneSaved ? (
                  <>
                    <Check size={15} /> Saved
                  </>
                ) : quickPhoneSaving ? (
                  "Saving…"
                ) : (
                  "Save Number"
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {tab === "analytics" && (
        <AITrustBadgeAuto
          previousOrders={orders.length}
          fulfillmentRate={orders.length ? (orders.filter((o) => o.status === "DELIVERED").length / orders.length) * 100 : 0}
        />
      )}

      {tab === "analytics" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <FinancialCard
              label={t("dashboard.seller.settled_delivered", "Settled Revenue")}
              amount={`₹${settledTotal.toLocaleString("en-IN")}`}
              helper="Delivered orders total"
              tone="positive"
            />
            <FinancialCard
              label={t("dashboard.seller.pending_orders", "Pending Pipeline")}
              amount={`₹${pendingTotal.toLocaleString("en-IN")}`}
              helper="Placed, confirmed & shipped"
              tone="warning"
            />
            <KpiCard
              title="Active Catalog"
              value={products.length}
              subtitle={`${products.filter((p) => p.status === "ACTIVE").length} live listings`}
              icon={<Package size={16} />}
              tone="blue"
              onClick={() => selectSellerTab("products")}
            />
            <KpiCard
              title="Orders & Leads"
              value={orders.length}
              subtitle={`${(inquiryLeads?.length || 0) + (buyRequirementLeads?.length || 0)} open B2B leads`}
              icon={<ShoppingBag size={16} />}
              tone="orange"
              onClick={() => selectSellerTab("orders")}
            />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t("dashboard.seller.payouts_note", "This is a running total based on your order statuses, not a live settlement schedule — the real payout timing depends on your payment gateway's settlement cycle.")}
          </p>
          <AnalyticsTab />
        </div>
      )}
      {tab === "subscription" && <SubscriptionTab />}
      {tab === "reviews" && <ReviewsTab />}
      {tab === "returns" && <ReturnsTab />}
      {tab === "samples" && <SellerSamplesTab />}
      {tab === "tasks" && <SellerTasksTab onNavigateTab={(next) => selectSellerTab(next as Tab)} />}
      {tab === "listingIq" && <ListingIqTab />}
      {tab === "pricing" && <PricingIntelligenceTab />}
      {(tab === "inventory" || tab === "warehouseOps") && (
        <div className="space-y-5">
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <button
              type="button"
              onClick={() => setInventorySubTab("stock")}
              className={inventorySubTab === "stock" ? "tab-glass-active text-xs" : "tab-glass text-xs"}
            >
              Stock Intelligence &amp; Exceptions
            </button>
            <button
              type="button"
              onClick={() => setInventorySubTab("warehouses")}
              className={inventorySubTab === "warehouses" ? "tab-glass-active text-xs" : "tab-glass text-xs"}
            >
              Warehouses, GRN &amp; Batches
            </button>
          </div>
          {inventorySubTab === "stock" ? (
            <div className="space-y-6">
              <InventoryIntelligenceTab />
              <InventoryExceptionsPanel />
            </div>
          ) : (
            <WarehouseExpansionTab products={products} />
          )}
        </div>
      )}
      {tab === "services" && <ServiceProviderTab />}
      {tab === "edgeHub" && <CompetitiveEdgeWorkspace defaultTab="auctions" />}
      {tab === "futureLab" && <FutureCapabilitiesWorkspace defaultTab="esg" />}
      {tab === "teamPermissions" && <SellerEcosystemTab mode="team" />}
      {tab === "brandRegistry" && <SellerEcosystemTab mode="brands" />}
      {tab === "exporterDesk" && <SellerEcosystemTab mode="exporter" />}
      {tab === "security" && <AccountSecurityTab />}
      {tab === "boost" && <AdsManagerTab initialProductId={boostProductId} />}
      {tab === "coupons" && <SellerCouponsTab products={products} />}
      {tab === "brandStore" && <BrandStoreTab products={products} />}
      {tab === "financials" && <FinancialStatementsTab />}
      {tab === "tradeKhata" && <TradeKhataTab />}
      {tab === "profile" && <CompanyProfileTab onProfileSaved={loadSellerProfileSummary} />}
      {tab === "facility" && <FacilityAndCertifications />}
      {tab === "payoutAccount" && <PayoutAccountTab />}
      {tab === "notifications" && <NotificationPreferences />}
      {tab === "accountHealth" && <AccountHealthTab />}
      {tab === "apiKeys" && <ApiKeysTab />}

      {tab === "leads" && (
        <div className="space-y-4">
          <UnifiedCrmHub compact />
          <LeadManagerCrmTab
            products={products}
            sellerCompanyName={sellerCompanyName}
            onUpgradeTab={() => setTab("subscription")}
          />
        </div>
      )}

      {tab === "orders" && (
        <div className="space-y-3">
          {orderActionError && (
            <div className="card p-3 border-red-300 bg-red-50 text-red-700 text-xs">{orderActionError}</div>
          )}
          <div className="flex gap-2 flex-wrap">
            {orderStatusFilterOptions.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setOrderStatusFilter(opt.value)}
                className={orderStatusFilter === opt.value ? "tab-glass-active text-xs py-1.5 px-3" : "tab-glass text-xs py-1.5 px-3"}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {filteredOrders.map((order) => (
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
                  {order.address ? (
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                      Ship to: {order.address.line1}
                      {order.address.line2 ? `, ${order.address.line2}` : ""}, {order.address.city},{" "}
                      {order.address.state} - {order.address.pincode} · {order.address.phone}
                    </p>
                  ) : (
                    <p className="text-xs text-brand-red mt-1">No shipping address on file for this order.</p>
                  )}
                  {order.giftWrap && (
                    <p className="text-xs font-semibold text-brand-blue mt-1 flex items-center gap-1">
                      <Gift size={11} /> Gift wrap requested — do not include invoice/price tags in the package
                      {order.giftMessage ? `. Message: "${order.giftMessage}"` : ""}
                    </p>
                  )}
                  {order.trackingNumber && (
                    <p className="text-xs text-gray-400 mt-0.5">
                      Tracking: {order.trackingNumber}{order.carrier && ` (${order.carrier})`}
                    </p>
                  )}
                  {order.status !== "DELIVERED" && order.estimatedDeliveryAt && (
                    <p className="text-xs text-gray-400 mt-0.5">
                      Est. delivery: {new Date(order.estimatedDeliveryAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                    </p>
                  )}
                  {order.paymentMethod === "COD" && (
                    <p className="text-xs text-brand-yellow font-semibold mt-0.5">
                      COD {order.codCollected ? "— cash collected" : "— cash pending on delivery"}
                    </p>
                  )}
                  {(order.paymentMethod === "UPI_DIRECT" || order.paymentStatus?.startsWith("upi_")) && (() => {
                    const extractedUtr =
                      order.upiUtr ||
                      ((order as { razorpayPaymentId?: string | null }).razorpayPaymentId?.startsWith("upi_")
                        ? (order as { razorpayPaymentId?: string | null }).razorpayPaymentId!.slice(4)
                        : null);
                    const isVerified = order.paymentStatus?.startsWith("upi_verified");
                    return (
                      <div className="mt-1 flex items-center gap-2 flex-wrap">
                        <span className={`text-xs px-2 py-0.5 rounded-full font-semibold border ${
                          isVerified
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : extractedUtr
                            ? "bg-amber-50 text-amber-700 border-amber-200"
                            : "bg-gray-100 text-gray-600 border-gray-200"
                        }`}>
                          ⚡ Direct UPI: {isVerified ? (extractedUtr ? `Verified (${extractedUtr})` : "Verified & Paid") : extractedUtr ? `UTR: ${extractedUtr}` : "Payment Awaited"}
                        </span>
                        {!isVerified && (
                          <>
                            <button
                              onClick={() => verifyUpiPayment(order.id, true)}
                              className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-2 py-0.5 rounded shadow-sm"
                            >
                              Verify & Accept
                            </button>
                            <button
                              onClick={() => verifyUpiPayment(order.id, false)}
                              className="text-xs bg-rose-600 hover:bg-rose-700 text-white font-bold px-2 py-0.5 rounded shadow-sm"
                            >
                              Reject Proof
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })()}
                  {order.status === "RETURN_REQUESTED" && order.returnReason && (
                    <p className="text-xs text-brand-blue mt-0.5">Return reason: {order.returnReason}</p>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <div className="flex items-center gap-2">
                    <StatusBadge label={order.status} className={orderStatusColors[order.status]} />
                    <p className="font-bold text-brand-blue text-sm">₹{order.totalAmount.toLocaleString("en-IN")}</p>
                  </div>
                  <TextAction variant="primary" onClick={() => openInvoicePdf(api, order.id)}>
                    GST invoice
                  </TextAction>
                </div>
              </div>
              {orderNextSteps[order.status]?.length > 0 && (
                <div className="flex items-center gap-3 mt-3 flex-wrap">
                  {orderNextSteps[order.status].map((next, i) =>
                    next.status === "SHIPPED" ? (
                      <Pill key={next.status} variant="primary" onClick={() => openShippingForm(order.id)}>
                        {next.label}
                      </Pill>
                    ) : next.status === "CANCELLED" ? (
                      <TextAction key={next.status} variant="danger" onClick={() => updateOrderStatus(order.id, next.status)}>
                        {next.label}
                      </TextAction>
                    ) : i === 0 ? (
                      <Pill key={next.status} variant="primary" onClick={() => updateOrderStatus(order.id, next.status)}>
                        {next.label}
                      </Pill>
                    ) : (
                      <TextAction key={next.status} variant="outline" onClick={() => updateOrderStatus(order.id, next.status)}>
                        {next.label}
                      </TextAction>
                    )
                  )}
                </div>
              )}
              {shippingOrderId === order.id && (
                <div className="p-4 mt-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      Dispatch &amp; Self-Ship Delivery
                    </p>
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md font-medium border border-emerald-200 dark:border-emerald-800">
                      ₹0 Platform Fee
                    </span>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setShippingForm({ carrier: "Local Store Delivery", trackingNumber: "Store Fleet / Bike" })}
                      className="px-2.5 py-1 text-[11px] rounded-lg bg-blue-50 dark:bg-blue-950/60 text-brand-blue dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-medium transition"
                    >
                      Store Delivery Boy
                    </button>
                    <button
                      type="button"
                      onClick={() => setShippingForm({ carrier: "Local Tempo / Transport", trackingNumber: "Vehicle / Tempo" })}
                      className="px-2.5 py-1 text-[11px] rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-medium transition"
                    >
                      Local Tempo
                    </button>
                    <button
                      type="button"
                      onClick={() => setShippingForm({ carrier: "Direct Handover", trackingNumber: "Store Counter Pickup" })}
                      className="px-2.5 py-1 text-[11px] rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-medium transition"
                    >
                      Counter Pickup
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      placeholder="Carrier / Fleet (e.g. Local Delivery)"
                      value={shippingForm.carrier}
                      onChange={(e) => setShippingForm({ ...shippingForm, carrier: e.target.value })}
                      className="input-glass text-sm"
                    />
                    <input
                      placeholder="Driver Name / Mobile or Vehicle No."
                      value={shippingForm.trackingNumber}
                      onChange={(e) => setShippingForm({ ...shippingForm, trackingNumber: e.target.value })}
                      className="input-glass text-sm"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => confirmShipped(order.id)} className="px-3.5 py-1.5 rounded-lg bg-brand-blue text-white text-xs font-semibold">
                      Confirm Dispatch
                    </button>
                    <button onClick={() => setShippingOrderId(null)} className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold">
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {(order.status === "RETURN_REQUESTED" || order.status === "RETURNED") && (
                <p className="text-xs text-brand-blue mt-3">
                  A return is in progress on this order — see the Returns tab to approve, reject, or process it.
                </p>
              )}
              {/* Shiprocket Logistics Panel */}
              {order.status !== "CANCELLED" && (
                <div className="mt-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white flex items-center gap-1">
                        Shiprocket Logistics
                      </span>
                      {order.trackingNumber ? (
                        <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 text-brand-blue dark:text-blue-300 border border-slate-200 dark:border-slate-700 font-mono text-[11px]">
                          {order.carrier || "Courier"} · AWB: {order.trackingNumber}
                        </span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400 text-[11px]">No courier booked yet</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {!order.trackingNumber && (order.status === "PLACED" || order.status === "CONFIRMED") && (
                        <button
                          onClick={() => bookShiprocket(order.id)}
                          disabled={shippingActionLoading === order.id}
                          className="px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-brand-blue text-white font-semibold transition text-xs disabled:opacity-50"
                        >
                          {shippingActionLoading === order.id ? "Booking..." : "Ship with Shiprocket"}
                        </button>
                      )}
                      {order.trackingNumber && (
                        <>
                          <button
                            onClick={() => printShippingLabel(order.id)}
                            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 font-medium text-xs transition"
                          >
                            Print Label
                          </button>
                          <button
                            onClick={() => schedulePickup(order.id)}
                            disabled={shippingActionLoading === order.id}
                            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 font-medium text-xs transition disabled:opacity-50"
                          >
                            Schedule Pickup
                          </button>
                          <button
                            onClick={() => viewLiveTracking(order.id, order.trackingNumber!)}
                            disabled={shippingActionLoading === order.id}
                            className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-brand-blue dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-medium text-xs transition disabled:opacity-50"
                          >
                            Live Track
                          </button>
                          {(order.status === "SHIPPED" || order.status === "OUT_FOR_DELIVERY") && (
                            <button
                              type="button"
                              onClick={() => {
                                setRtoOrderId(rtoOrderId === order.id ? null : order.id);
                                setRtoReasonInput("");
                              }}
                              className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-medium text-xs transition"
                            >
                              Mark RTO Returned
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  {rtoOrderId === order.id && (
                    <div className="flex flex-wrap gap-2 items-center pt-2 border-t border-slate-200 dark:border-slate-700">
                      <input
                        value={rtoReasonInput}
                        onChange={(e) => setRtoReasonInput(e.target.value)}
                        placeholder="Enter RTO reason (e.g. Buyer refused / Undeliverable)"
                        className="input-glass flex-1 text-xs min-w-[200px]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await api.post(`/shipping/orders/${order.id}/mark-rto`, {
                              rtoStatus: "RTO_DELIVERED",
                              rtoReason: rtoReasonInput.trim() || "Undeliverable",
                            });
                            setRtoOrderId(null);
                            setActionFeedback({ tone: "success", text: "Order marked as RTO Returned." });
                            refreshAll();
                          } catch {
                            setActionFeedback({ tone: "error", text: "Could not mark order as RTO Returned." });
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold"
                      >
                        Confirm RTO
                      </button>
                      <button type="button" onClick={() => setRtoOrderId(null)} className="text-xs text-slate-500">
                        Cancel
                      </button>
                    </div>
                  )}
                  {activeTracking?.orderId === order.id && (
                    <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs space-y-2">
                      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-1">
                        <span className="font-semibold text-slate-800 dark:text-slate-100">Real-Time Checkpoints</span>
                        <button onClick={() => setActiveTracking(null)} className="text-slate-400 hover:text-slate-600 font-bold">✕</button>
                      </div>
                      {activeTracking.activities.length === 0 ? (
                        <p className="text-slate-500 text-[11px]">Awaiting initial courier scan. Shipment manifested.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {activeTracking.activities.map((act: any, idx: number) => (
                            <div key={idx} className="flex items-start gap-2 text-[11px]">
                              <span className="text-brand-blue font-bold">●</span>
                              <div className="flex-1">
                                <span className="font-semibold text-slate-800 dark:text-slate-100">{act.status}</span> — <span className="text-slate-600 dark:text-slate-300">{act.activity || act.description}</span>
                                <span className="block text-slate-400 text-[10px]">{act.date}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              {(order.quotationId || order.totalAmount >= 50000) && (
                <div className="mt-3">
                  <EscrowMilestoneTracker orderId={order.id} isSeller />
                </div>
              )}
              <DisputeThread orderId={order.id} viewerRole="SELLER" />
            </div>
          ))}
          {orders.length === 0 && <p className="text-sm text-gray-400">No orders yet.</p>}
          {orders.length > 0 && filteredOrders.length === 0 && (
            <p className="text-sm text-gray-400">No orders with this status.</p>
          )}
        </div>
      )}

      {tab === "products" && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex-1 max-w-md">
              <input
                placeholder="Search your products by name…"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                className="input-glass w-full text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                if (editingProductId) resetProductForm();
                setProductFormOpen((o) => !o);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold shadow-sm transition shrink-0"
            >
              <Plus size={15} />
              <span>{editingProductId ? "Editing Product" : t("dashboard.seller.add_product", "Add New Product")}</span>
            </button>
          </div>

          <Drawer
            open={productFormOpen || Boolean(editingProductId)}
            onClose={() => {
              resetProductForm();
              setProductFormOpen(false);
            }}
            title={editingProductId ? "Edit Product" : t("dashboard.seller.add_product", "Add New Product")}
            subtitle={storeType === "B2B" ? t("dashboard.seller.wholesale_store") : t("dashboard.seller.retail_store")}
            widthClass="max-w-2xl"
          >
            <form
              onSubmit={async (e) => {
                const ok = await addProduct(e);
                if (ok) setProductFormOpen(false);
              }}
              className="space-y-3.5"
            >
            <AIAutoFillProduct storeType={storeType} onApply={applyAutoFilledFields} />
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
            <input
              placeholder="Brand (optional, e.g. Samsung)"
              value={form.brand}
              onChange={(e) => setForm({ ...form, brand: e.target.value })}
              className="input-glass w-full"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                required
                value={topCategoryId}
                onChange={(e) => {
                  const val = e.target.value;
                  const cat = categories.find((c) => c.id === val);
                  const hasChildren = (cat?.children?.length ?? 0) > 0;
                  setTopCategoryId(val);
                  // A top-level category with subcategories isn't itself a
                  // valid leaf to file a product under — leave categoryId
                  // blank until a subcategory is picked below. One without
                  // children (e.g. "Machinery") is itself the leaf.
                  setForm({ ...form, categoryId: hasChildren ? "" : val });
                }}
                className="input-glass w-full"
              >
                <option value="">Select a category…</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {(() => {
                const topCategory = categories.find((c) => c.id === topCategoryId);
                if (!topCategory?.children || topCategory.children.length === 0) return null;
                return (
                  <select
                    required
                    value={form.categoryId}
                    onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                    className="input-glass w-full"
                  >
                    <option value="">Select a subcategory…</option>
                    {topCategory.children.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                );
              })()}
            </div>
            {!form.categoryId && (
              <p className="text-xs text-gray-400">Pick the category that best fits this product.</p>
            )}
            {/* AI Major v5 upgrade package: live listing-quality feedback as
                the seller fills in the name/description, ahead of publishing. */}
            <AICatalogQualityAuto name={form.name} description={form.description} />
            {storeType === "B2B" ? (
              <>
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
                  <label className="block text-xs font-semibold text-brand-text/70 mb-1">
                    Bulk price breaks (optional)
                  </label>
                  <div className="flex gap-2 mb-2">
                    <input
                      placeholder="Min qty"
                      value={slabQty}
                      onChange={(e) => setSlabQty(e.target.value)}
                      className="input-glass flex-1"
                    />
                    <input
                      placeholder="₹ / unit"
                      value={slabPrice}
                      onChange={(e) => setSlabPrice(e.target.value)}
                      className="input-glass flex-1"
                    />
                    <button type="button" onClick={addSlab} className="btn-secondary text-sm shrink-0">
                      Add
                    </button>
                  </div>
                  {slabs.length > 0 && (
                    <ul className="space-y-1">
                      {slabs.map((s) => (
                        <li key={s.minQty} className="flex items-center justify-between text-xs bg-white/50 rounded-lg px-2.5 py-1.5">
                          <span>{s.minQty}+ units — ₹{s.price}/unit</span>
                          <button type="button" onClick={() => removeSlab(s.minQty)} className="text-gray-400 hover:text-brand-red">
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-gray-500 mb-1">Selling Price (₹) *</label>
                  <input
                    placeholder="e.g. 999"
                    value={form.priceFixed}
                    onChange={(e) => setForm({ ...form, priceFixed: e.target.value })}
                    className="input-glass w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-500 mb-1">Stock Quantity *</label>
                  <input
                    placeholder="e.g. 50"
                    value={form.stock}
                    onChange={(e) => setForm({ ...form, stock: e.target.value })}
                    className="input-glass w-full"
                  />
                </div>

                <div className="col-span-2 p-3 bg-brand-blue/5 border border-brand-blue/15 rounded-xl">
                  <div className="flex items-center justify-between mb-1.5 flex-wrap gap-1">
                    <label className="text-xs font-semibold text-brand-blue">
                      Discount Option & Original MRP (₹)
                    </label>
                    <span className="text-[10px] text-gray-500">Quick discount presets:</span>
                  </div>
                  <div className="flex items-center gap-1.5 mb-2 flex-wrap">
                    {[10, 15, 20, 25, 30].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => {
                          const price = Number(form.priceFixed);
                          if (price > 0) {
                            const rawMrp = price / (1 - pct / 100);
                            const mrp = Math.round(rawMrp >= 1000 ? Math.ceil(rawMrp / 50) * 50 : Math.ceil(rawMrp / 10) * 10);
                            setForm((prev) => ({ ...prev, compareAtPrice: String(mrp) }));
                          }
                        }}
                        className="px-2 py-0.5 rounded text-[11px] font-bold bg-white/80 hover:bg-brand-blue hover:text-white border border-gray-200 transition-colors"
                      >
                        {pct}% OFF
                      </button>
                    ))}
                  </div>
                  <input
                    placeholder="Original MRP ₹ (e.g. 1299)"
                    value={form.compareAtPrice}
                    onChange={(e) => setForm({ ...form, compareAtPrice: e.target.value })}
                    className="input-glass w-full text-sm"
                  />
                  {form.priceFixed && form.compareAtPrice && Number(form.compareAtPrice) > Number(form.priceFixed) && (
                    <div className="mt-2 text-[11px] text-emerald-700 font-semibold flex items-center gap-1.5 flex-wrap">
                      <span className="px-1.5 py-0.5 bg-emerald-100 rounded text-emerald-800">
                        {Math.floor(((Number(form.compareAtPrice) - Number(form.priceFixed)) / Number(form.compareAtPrice)) * 100)}% OFF
                      </span>
                      <span>
                        Buyers see: Save ₹{(Number(form.compareAtPrice) - Number(form.priceFixed)).toLocaleString("en-IN")} with strikethrough MRP ₹{Number(form.compareAtPrice).toLocaleString("en-IN")}
                      </span>
                    </div>
                  )}
                </div>
                <label className="col-span-2 flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isDeal}
                    onChange={(e) => setForm({ ...form, isDeal: e.target.checked })}
                  />
                  Feature on the Deals page
                </label>
                {form.isDeal && (
                  <div className="col-span-2">
                    <label className="block text-xs font-semibold text-brand-text/70 mb-1">
                      Deal ends (optional — leave blank for no expiry)
                    </label>
                    <input
                      type="datetime-local"
                      value={form.dealExpiresAt}
                      onChange={(e) => setForm({ ...form, dealExpiresAt: e.target.value })}
                      className="input-glass w-full"
                    />
                  </div>
                )}
              </div>
            )}
            {storeType === "B2C" && (
              <div className="rounded-xl border border-white/50 bg-white/40 backdrop-blur-sm p-3">
                <label className="block text-xs font-semibold text-brand-text/70 mb-1">
                  Variants (optional) — e.g. Size, Color, each with its own price/stock/photos
                </label>
                <div className="flex gap-2 mb-2">
                  <input
                    placeholder="Attribute name, e.g. Size"
                    value={newAttrName}
                    onChange={(e) => setNewAttrName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addVariantAttrName();
                      }
                    }}
                    className="input-glass flex-1 text-sm"
                  />
                  <button type="button" onClick={addVariantAttrName} className="btn-secondary text-sm shrink-0">
                    Add attribute
                  </button>
                </div>
                {variantAttrNames.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {variantAttrNames.map((name) => (
                      <span
                        key={name}
                        className="inline-flex items-center gap-1 text-xs font-medium bg-brand-blue/10 text-brand-blue rounded-full px-2.5 py-1"
                      >
                        {name}
                        <button type="button" onClick={() => removeVariantAttrName(name)} className="hover:text-brand-red">
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {variantAttrNames.length > 0 && (
                  <>
                    <div className="space-y-2 mb-2">
                      {variantRows.map((row, index) => (
                        <div key={row.id ?? `new-${index}`} className="bg-white/60 rounded-lg p-2.5 space-y-2">
                          <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${variantAttrNames.length}, 1fr)` }}>
                            {variantAttrNames.map((name) => (
                              <input
                                key={name}
                                placeholder={name}
                                value={row.values[name] ?? ""}
                                onChange={(e) => updateVariantValue(index, name, e.target.value)}
                                className="input-glass text-xs !py-1.5"
                              />
                            ))}
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <input
                              placeholder="Price ₹"
                              value={row.priceFixed}
                              onChange={(e) => updateVariantField(index, "priceFixed", e.target.value)}
                              className="input-glass text-xs !py-1.5"
                            />
                            <input
                              placeholder="Stock"
                              value={row.stock}
                              onChange={(e) => updateVariantField(index, "stock", e.target.value)}
                              className="input-glass text-xs !py-1.5"
                            />
                            <input
                              placeholder="SKU (optional)"
                              value={row.sku}
                              onChange={(e) => updateVariantField(index, "sku", e.target.value)}
                              className="input-glass text-xs !py-1.5"
                            />
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            {row.images.map((url) => (
                              <div key={url} className="relative w-10 h-10 rounded-md overflow-hidden border border-white/60">
                                <img src={url} alt="" className="w-full h-full object-cover" />
                                <button
                                  type="button"
                                  onClick={() => removeVariantImage(index, url)}
                                  className="absolute inset-0 bg-black/40 text-white opacity-0 hover:opacity-100 flex items-center justify-center text-xs"
                                >
                                  ×
                                </button>
                              </div>
                            ))}
                            <label className="w-10 h-10 rounded-md border border-dashed border-gray-300 flex items-center justify-center text-gray-400 cursor-pointer hover:border-brand-blue text-lg">
                              {variantImageUploading === index ? "…" : "+"}
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) uploadVariantImage(index, file);
                                  e.target.value = "";
                                }}
                              />
                            </label>
                            <span className="text-[10px] text-gray-400">Falls back to the product's own photos if left empty</span>
                          </div>
                          <div className="flex items-center justify-between pt-1 border-t border-white/50">
                            <label className="text-[11px] inline-flex items-center gap-1.5 text-brand-text/70">
                              <input type="radio" name="defaultVariant" checked={row.isDefault} onChange={() => setVariantDefault(index)} />
                              Default option shown first
                            </label>
                            <button type="button" onClick={() => removeVariantRow(index)} className="text-xs text-brand-red hover:underline">
                              Remove variant
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <button type="button" onClick={addVariantRow} className="btn-secondary text-xs">
                      + Add variant
                    </button>
                  </>
                )}
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-brand-text/70 mb-1">
                Location-based pricing (optional city/state unit overrides)
              </label>
              <div className="flex gap-2 mb-2">
                <input
                  placeholder="City or state (e.g. Maharashtra)"
                  value={locRegionInput}
                  onChange={(e) => setLocRegionInput(e.target.value)}
                  className="input-glass flex-1 text-xs"
                />
                <input
                  type="number"
                  min="1"
                  placeholder="₹ / unit"
                  value={locPriceInput}
                  onChange={(e) => setLocPriceInput(e.target.value)}
                  className="input-glass w-28 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const region = locRegionInput.trim();
                    const priceNum = Number(locPriceInput);
                    if (!region || !priceNum || priceNum <= 0) return;
                    setLocationPrices((prev) => [
                      ...prev.filter((item) => item.region.toLowerCase() !== region.toLowerCase()),
                      { region, price: String(priceNum) },
                    ]);
                    setLocRegionInput("");
                    setLocPriceInput("");
                  }}
                  className="btn-secondary text-xs shrink-0"
                >
                  Add Region
                </button>
              </div>
              {locationPrices.length > 0 && (
                <ul className="space-y-1 mb-2">
                  {locationPrices.map((lp) => (
                    <li key={lp.region} className="flex items-center justify-between text-xs bg-white/50 rounded-lg px-2.5 py-1.5">
                      <span>{lp.region} — ₹{Number(lp.price).toLocaleString("en-IN")}/unit</span>
                      <button
                        type="button"
                        onClick={() => setLocationPrices((prev) => prev.filter((item) => item.region !== lp.region))}
                        className="text-gray-400 hover:text-brand-red"
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-brand-text/70 mb-1">GST details</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder="HSN/SAC code (optional)"
                  value={form.hsnCode}
                  onChange={(e) => setForm({ ...form, hsnCode: e.target.value })}
                  className="input-glass"
                />
                <select
                  value={form.gstRatePercent}
                  onChange={(e) => setForm({ ...form, gstRatePercent: e.target.value })}
                  className="input-glass"
                >
                  <option value="0">0% GST</option>
                  <option value="5">5% GST</option>
                  <option value="12">12% GST</option>
                  <option value="18">18% GST</option>
                  <option value="28">28% GST</option>
                </select>
              </div>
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
            <div>
              <label className="block text-xs font-semibold text-brand-text/70 mb-1">YouTube video link (optional)</label>
              <input
                type="url"
                placeholder="https://www.youtube.com/watch?v=..."
                value={form.videoUrl}
                onChange={(e) => setForm({ ...form, videoUrl: e.target.value })}
                className="input-glass w-full text-xs"
              />
              <p className="text-[11px] text-gray-400 mt-1">Shown as an embedded video on the product page.</p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-brand-text/70 mb-1">
                Shipping weight &amp; dimensions (per unit, optional)
              </label>
              <div className="grid grid-cols-4 gap-2">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Weight (kg)"
                  value={form.weightKg}
                  onChange={(e) => setForm({ ...form, weightKg: e.target.value })}
                  className="input-glass w-full text-xs"
                />
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  placeholder="Length (cm)"
                  value={form.lengthCm}
                  onChange={(e) => setForm({ ...form, lengthCm: e.target.value })}
                  className="input-glass w-full text-xs"
                />
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  placeholder="Width (cm)"
                  value={form.widthCm}
                  onChange={(e) => setForm({ ...form, widthCm: e.target.value })}
                  className="input-glass w-full text-xs"
                />
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  placeholder="Height (cm)"
                  value={form.heightCm}
                  onChange={(e) => setForm({ ...form, heightCm: e.target.value })}
                  className="input-glass w-full text-xs"
                />
              </div>
              <p className="text-[11px] text-gray-400 mt-1">
                Used to get accurate courier rates. Leave blank to use a generic default.
              </p>
            </div>
            {saveStatus === "error" && <p className="text-brand-red text-xs">Couldn't save product.</p>}
            {editingProductId && (
              <p className="text-xs text-gray-400">Saving changes sends this product back for approval.</p>
            )}
            <div className="flex gap-2">
              <button type="submit" className="btn-primary flex-1" disabled={uploading || catalogUploading}>
                {editingProductId ? "Save Changes" : "Submit for Approval"}
              </button>
              <button
                type="button"
                onClick={() => {
                  resetProductForm();
                  setProductFormOpen(false);
                }}
                className="btn-secondary shrink-0"
              >
                Cancel
              </button>
            </div>
          </form>
          </Drawer>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredProducts.map((p) => (
              <SurfaceCard key={p.id} className="p-4 flex flex-col justify-between">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-slate-900 dark:text-white">{p.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {storeType === "B2C"
                        ? `₹${p.priceFixed ?? "—"}${p.stock != null ? ` · ${p.stock} in stock` : ""}`
                        : `₹${p.priceMin ?? "—"} – ₹${p.priceMax ?? "—"}${p.moq ? ` · MOQ ${p.moq}` : ""}`}
                      {(p.variants?.length ?? 0) > 0 && ` · ${p.variants!.length} option${p.variants!.length > 1 ? "s" : ""}`}
                    </p>
                    {p.catalogPdfUrl && (
                      <a href={p.catalogPdfUrl} target="_blank" rel="noreferrer" className="text-xs text-brand-blue underline">
                        Catalog PDF
                      </a>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <StatusBadge
                      label={p.status}
                      className={
                        p.status === "ACTIVE"
                          ? "bg-blue-50 text-brand-blue border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800"
                          : p.status === "PENDING"
                          ? "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                          : "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800"
                      }
                    />
                    {storeType === "B2C" && p.stock === 0 && (
                      <StatusBadge label="Out of stock" className="bg-red-50 text-red-700 border-red-200" />
                    )}
                    {storeType === "B2C" && p.stock != null && p.stock > 0 && p.stock <= 5 && (
                      <StatusBadge label="Low stock" className="bg-amber-50 text-amber-800 border-amber-200" />
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-3 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <Pill variant="primary" onClick={() => { startEditProduct(p); setProductFormOpen(true); }}>
                    Edit
                  </Pill>
                  {p.status === "ACTIVE" && (
                    <TextAction
                      variant="outline"
                      onClick={() => {
                        setBoostProductId(p.id);
                        selectSellerTab("boost");
                      }}
                    >
                      Boost
                    </TextAction>
                  )}
                  <TextAction variant="danger" onClick={() => deleteProduct(p.id)} disabled={deletingProductId === p.id}>
                    {deletingProductId === p.id ? "Deleting…" : "Delete"}
                  </TextAction>
                </div>
              </SurfaceCard>
            ))}
            {products.length === 0 && (
              <div className="md:col-span-2">
                <EmptyState
                  icon={<Package size={22} />}
                  title="No products listed yet"
                  description="Add your first B2C or B2B product listing or import via bulk CSV."
                  action={
                    <button
                      type="button"
                      onClick={() => setProductFormOpen(true)}
                      className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-xs font-semibold"
                    >
                      + Add New Product
                    </button>
                  }
                />
              </div>
            )}
            {products.length > 0 && filteredProducts.length === 0 && (
              <p className="text-sm text-slate-400 md:col-span-2">No products match &ldquo;{productSearch}&rdquo;.</p>
            )}
          </div>

          <BulkUploadPanel onDone={refreshProducts} />
        </div>
      )}
    </SellerLayout>
  );
}
