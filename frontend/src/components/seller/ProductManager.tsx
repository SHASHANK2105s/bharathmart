import React, { FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Package, PlusCircle, Search, Trash2, Edit, ExternalLink, Sparkles, AlertCircle, CheckCircle2 } from "lucide-react";
import { api } from "../../api/client";
import { useAuthStore } from "../../store/authStore";
import { AccountType, Category, PriceSlab, Product } from "../../types";
import { Pill, TextAction, StatusBadge } from "../shared/ListRow";
import BulkUploadPanel from "./BulkUploadPanel";
import AIAutoFillProduct, { AutoFilledFields } from "./AIAutoFillProduct";
import AICatalogQualityAuto from "./AICatalogQualityAuto";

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

export default function ProductManager({ onProductBoost }: { onProductBoost?: (productId: string) => void }) {
  const { user, login } = useAuthStore();
  const [storeType, setStoreType] = useState<AccountType>("B2B");
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [topCategoryId, setTopCategoryId] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "error" | "success">("idle");
  const [successMessage, setSuccessMessage] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [catalogUploading, setCatalogUploading] = useState(false);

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
    hsnCode: "",
    gstRatePercent: "18",
    brand: "",
    sku: "",
    manufacturer: "",
    countryOfOrigin: "India",
    unitOfMeasurement: "pcs",
    packagingDetails: "",
    warrantyMonths: "",
    leadTimeDays: "",
    isReturnEligible: true,
    isDeal: false,
    dealExpiresAt: "",
  });

  const [slabs, setSlabs] = useState<PriceSlab[]>([]);
  const [slabQty, setSlabQty] = useState("");
  const [slabPrice, setSlabPrice] = useState("");

  const [variantAttrNames, setVariantAttrNames] = useState<string[]>([]);
  const [newAttrName, setNewAttrName] = useState("");
  const [variantRows, setVariantRows] = useState<VariantFormRow[]>([]);
  const [variantImageUploading, setVariantImageUploading] = useState<number | null>(null);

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
      hsnCode: "",
      gstRatePercent: "18",
      brand: "",
      sku: "",
      manufacturer: "",
      countryOfOrigin: "India",
      unitOfMeasurement: "pcs",
      packagingDetails: "",
      warrantyMonths: "",
      leadTimeDays: "",
      isReturnEligible: true,
      isDeal: false,
      dealExpiresAt: "",
    });
    setSlabs([]);
    setTopCategoryId("");
    setEditingProductId(null);
    setSaveStatus("idle");
    setVariantAttrNames([]);
    setNewAttrName("");
    setVariantRows([]);
  }

  function refreshProducts() {
    api
      .get("/products/mine")
      .then((res) => setProducts(res.data))
      .catch(() => {});
  }

  useEffect(() => {
    api
      .get("/categories")
      .then((res) => setCategories(res.data))
      .catch(() => {});
    api
      .get("/sellers/me/profile")
      .then((res) => {
        if (res.data?.accountType) setStoreType(res.data.accountType);
      })
      .catch(() => {});
    refreshProducts();
  }, [user]);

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

  function buildVariantsPayload() {
    if (storeType !== "B2C") return undefined;
    if (variantAttrNames.length === 0 && variantRows.length === 0) return undefined;
    return variantRows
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
  }

  async function handleImageSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    setUploadError(null);
    setUploading(true);
    try {
      for (const file of files) {
        const body = new FormData();
        body.append("image", file);
        const res = await api.post("/uploads/image", body);
        setForm((prev) => ({ ...prev, images: [...prev.images, res.data.url] }));
      }
    } catch {
      setUploadError("Image upload failed — max 5MB per image.");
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
      setUploadError("Catalog upload failed — PDF only, max 50MB.");
    } finally {
      setCatalogUploading(false);
      e.target.value = "";
    }
  }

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

  function startEditProduct(p: Product) {
    const cat = categories.find((c) => c.id === p.categoryId || c.children?.some((sub) => sub.id === p.categoryId));
    if (cat?.children?.some((sub) => sub.id === p.categoryId)) {
      setTopCategoryId(cat.id);
    } else {
      setTopCategoryId(p.categoryId || "");
    }
    setForm({
      name: p.name,
      description: p.description,
      categoryId: p.categoryId || "",
      priceMin: p.priceMin != null ? String(p.priceMin) : "",
      priceMax: p.priceMax != null ? String(p.priceMax) : "",
      moq: p.moq != null ? String(p.moq) : "",
      priceFixed: p.priceFixed != null ? String(p.priceFixed) : "",
      compareAtPrice: p.compareAtPrice != null ? String(p.compareAtPrice) : "",
      stock: p.stock != null ? String(p.stock) : "",
      images: p.images ?? [],
      catalogPdfUrl: p.catalogPdfUrl ?? "",
      hsnCode: p.hsnCode ?? "",
      gstRatePercent: p.gstRatePercent != null ? String(p.gstRatePercent) : "18",
      brand: p.brand ?? "",
      sku: p.sku ?? "",
      manufacturer: p.manufacturer ?? "",
      countryOfOrigin: p.countryOfOrigin ?? "India",
      unitOfMeasurement: p.unitOfMeasurement ?? "pcs",
      packagingDetails: p.packagingDetails ?? "",
      warrantyMonths: p.warrantyMonths != null ? String(p.warrantyMonths) : "",
      leadTimeDays: p.leadTimeDays != null ? String(p.leadTimeDays) : "",
      isReturnEligible: p.isReturnEligible ?? true,
      isDeal: p.isDeal ?? false,
      dealExpiresAt: p.dealExpiresAt ? p.dealExpiresAt.slice(0, 16) : "",
    });
    setSlabs(p.priceSlabs ?? []);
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
    if (!window.confirm("Delete this product listing? This cannot be undone.")) return;
    setDeletingProductId(id);
    try {
      await api.delete(`/products/${id}`);
      setProducts((prev) => prev.filter((p) => p.id !== id));
      if (editingProductId === id) resetProductForm();
    } catch {
      window.alert("Could not delete product listing — please try again.");
    } finally {
      setDeletingProductId(null);
    }
  }

  async function addProduct(e: FormEvent) {
    e.preventDefault();
    if (!form.categoryId) {
      setSaveStatus("error");
      return;
    }
    setSaveStatus("saving");

    try {
      // Auto-elevate to SELLER if currently in BUYER mode
      if (user?.role !== "SELLER") {
        const switchRes = await api.post("/auth/switch-role", {
          role: "SELLER",
          companyName: user?.name ? `${user.name}'s Store` : "My Business",
          accountType: storeType,
        });
        login(switchRes.data.user, switchRes.data.token, switchRes.data.refreshToken);
      }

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
              isDeal: form.isDeal,
              dealExpiresAt: form.isDeal && form.dealExpiresAt ? new Date(form.dealExpiresAt).toISOString() : null,
            }),
        images: form.images,
        catalogPdfUrl: form.catalogPdfUrl || undefined,
        hsnCode: form.hsnCode.trim() || undefined,
        gstRatePercent: form.gstRatePercent ? Number(form.gstRatePercent) : undefined,
        brand: form.brand.trim() || undefined,
        sku: form.sku.trim() || undefined,
        manufacturer: form.manufacturer.trim() || undefined,
        countryOfOrigin: form.countryOfOrigin.trim() || undefined,
        unitOfMeasurement: form.unitOfMeasurement.trim() || undefined,
        packagingDetails: form.packagingDetails.trim() || undefined,
        warrantyMonths: form.warrantyMonths ? Number(form.warrantyMonths) : undefined,
        leadTimeDays: form.leadTimeDays ? Number(form.leadTimeDays) : undefined,
        isReturnEligible: form.isReturnEligible,
        variants: buildVariantsPayload(),
      };

      const res = editingProductId
        ? await api.put(`/products/${editingProductId}`, payload)
        : await api.post("/products", payload);

      if (editingProductId) {
        setProducts((prev) => prev.map((p) => (p.id === editingProductId ? res.data : p)));
        setSuccessMessage("Product listing updated successfully!");
      } else {
        setProducts((prev) => [res.data, ...prev]);
        setSuccessMessage("Product published successfully to marketplace!");
      }
      setSaveStatus("success");
      setTimeout(() => {
        resetProductForm();
        setSuccessMessage("");
      }, 2500);
    } catch (err: any) {
      console.error("Product save error:", err);
      setSaveStatus("error");
    }
  }

  const filteredProducts = products.filter((p) =>
    p.name.toLowerCase().includes(productSearch.trim().toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="bg-gradient-to-r from-emerald-600 via-teal-700 to-cyan-800 text-white rounded-2xl p-5 shadow-md flex items-center justify-between flex-wrap gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Package size={24} className="text-emerald-300" />
            <h2 className="text-xl font-bold">Product Manager & Catalog Hub</h2>
          </div>
          <p className="text-xs sm:text-sm text-emerald-100 mt-1 max-w-xl">
            Upload single products, configure wholesale price slabs, upload PDF catalogs, or import in bulk via CSV.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="bg-white/20 text-white border border-white/40 font-semibold px-3 py-1.5 rounded-xl text-xs">
            Profile Model: <span className="font-extrabold">{storeType === "B2B" ? "Wholesale (B2B)" : "Retail (B2C)"}</span>
          </span>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* ADD / EDIT PRODUCT FORM */}
        <form onSubmit={addProduct} className="card p-5 space-y-3.5 h-fit border-2 border-emerald-500/25 shadow-lg bg-white dark:bg-dark-surface">
          <div className="flex items-center justify-between border-b border-gray-100 dark:border-dark-border pb-3">
            <div>
              <h3 className="font-bold text-base text-gray-900 dark:text-dark-text flex items-center gap-2">
                <span className="text-emerald-600">📦</span>
                {editingProductId ? "Edit Product Listing" : "Upload & List New Product"}
              </h3>
              <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-0.5">
                Fill details below to publish live to the BharathMart catalog.
              </p>
            </div>
            <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 uppercase tracking-wide">
              {storeType === "B2B" ? "Wholesale (B2B)" : "Retail (B2C)"}
            </span>
          </div>

          <AIAutoFillProduct storeType={storeType} onApply={applyAutoFilledFields} />

          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Product Title *</label>
            <input
              required
              placeholder="e.g. Semi-Automatic Liquid Filling Machine 500ml"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="input-glass w-full"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Description *</label>
            <textarea
              required
              placeholder="Technical specs, dimensions, material, warranty, and application details..."
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="input-glass w-full text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Brand (Optional)</label>
              <input
                placeholder="e.g. Godrej, Havells"
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
                className="input-glass w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">HSN / SAC Code</label>
              <input
                placeholder="e.g. 84223000"
                value={form.hsnCode}
                onChange={(e) => setForm({ ...form, hsnCode: e.target.value })}
                className="input-glass w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">SKU</label>
              <input
                placeholder="e.g. BM-VFFS-01"
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                className="input-glass w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Manufacturer</label>
              <input
                placeholder="Manufacturer name"
                value={form.manufacturer}
                onChange={(e) => setForm({ ...form, manufacturer: e.target.value })}
                className="input-glass w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Country of Origin</label>
              <input
                placeholder="India"
                value={form.countryOfOrigin}
                onChange={(e) => setForm({ ...form, countryOfOrigin: e.target.value })}
                className="input-glass w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">UOM (Unit)</label>
              <input
                placeholder="pcs / set / kg"
                value={form.unitOfMeasurement}
                onChange={(e) => setForm({ ...form, unitOfMeasurement: e.target.value })}
                className="input-glass w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Warranty (Months)</label>
              <input
                type="number"
                min={0}
                placeholder="12"
                value={form.warrantyMonths}
                onChange={(e) => setForm({ ...form, warrantyMonths: e.target.value })}
                className="input-glass w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Lead Time (Days)</label>
              <input
                type="number"
                min={0}
                placeholder="3"
                value={form.leadTimeDays}
                onChange={(e) => setForm({ ...form, leadTimeDays: e.target.value })}
                className="input-glass w-full"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Packaging Details</label>
              <input
                placeholder="e.g. Corrugated box / wooden crate export pack"
                value={form.packagingDetails}
                onChange={(e) => setForm({ ...form, packagingDetails: e.target.value })}
                className="input-glass w-full"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Category & Subcategory *</label>
            <div className="grid grid-cols-2 gap-2">
              <select
                required
                value={topCategoryId}
                onChange={(e) => {
                  const val = e.target.value;
                  const cat = categories.find((c) => c.id === val);
                  const hasChildren = (cat?.children?.length ?? 0) > 0;
                  setTopCategoryId(val);
                  setForm({ ...form, categoryId: hasChildren ? "" : val });
                }}
                className="input-glass w-full text-xs"
              >
                <option value="">Select Category…</option>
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
                    className="input-glass w-full text-xs"
                  >
                    <option value="">Select Subcategory…</option>
                    {topCategory.children.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                );
              })()}
            </div>
          </div>

          <AICatalogQualityAuto name={form.name} description={form.description} />

          {storeType === "B2B" ? (
            <div className="space-y-3 p-3 bg-emerald-50/40 dark:bg-emerald-950/20 rounded-xl border border-emerald-500/20">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 mb-1">Min Price (₹)</label>
                  <input
                    placeholder="1000"
                    value={form.priceMin}
                    onChange={(e) => setForm({ ...form, priceMin: e.target.value })}
                    className="input-glass w-full text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 mb-1">Max Price (₹)</label>
                  <input
                    placeholder="1500"
                    value={form.priceMax}
                    onChange={(e) => setForm({ ...form, priceMax: e.target.value })}
                    className="input-glass w-full text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 mb-1">MOQ (Units)</label>
                  <input
                    placeholder="10"
                    value={form.moq}
                    onChange={(e) => setForm({ ...form, moq: e.target.value })}
                    className="input-glass w-full text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Wholesale Bulk Price Slabs (Optional)</label>
                <div className="flex gap-2 mb-2">
                  <input
                    placeholder="Min qty (e.g. 50)"
                    value={slabQty}
                    onChange={(e) => setSlabQty(e.target.value)}
                    className="input-glass flex-1 text-xs"
                  />
                  <input
                    placeholder="₹ / unit (e.g. 850)"
                    value={slabPrice}
                    onChange={(e) => setSlabPrice(e.target.value)}
                    className="input-glass flex-1 text-xs"
                  />
                  <button type="button" onClick={addSlab} className="btn-secondary text-xs shrink-0 py-1.5 px-3">
                    Add Slab
                  </button>
                </div>
                {slabs.length > 0 && (
                  <ul className="space-y-1">
                    {slabs.map((s) => (
                      <li key={s.minQty} className="flex items-center justify-between text-xs bg-white dark:bg-dark-surface rounded-lg px-2.5 py-1.5 border border-emerald-500/20">
                        <span>{s.minQty}+ units — ₹{s.price}/unit</span>
                        <button type="button" onClick={() => removeSlab(s.minQty)} className="text-gray-400 hover:text-brand-red">×</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 mb-1">Selling Price (₹)</label>
                <input
                  placeholder="₹ 999"
                  value={form.priceFixed}
                  onChange={(e) => setForm({ ...form, priceFixed: e.target.value })}
                  className="input-glass w-full text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 mb-1">MRP ₹ (Optional)</label>
                <input
                  placeholder="₹ 1499"
                  value={form.compareAtPrice}
                  onChange={(e) => setForm({ ...form, compareAtPrice: e.target.value })}
                  className="input-glass w-full text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 mb-1">Units In Stock</label>
                <input
                  placeholder="50"
                  value={form.stock}
                  onChange={(e) => setForm({ ...form, stock: e.target.value })}
                  className="input-glass w-full text-xs"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">GST Tax Rate</label>
              <select
                value={form.gstRatePercent}
                onChange={(e) => setForm({ ...form, gstRatePercent: e.target.value })}
                className="input-glass w-full text-xs"
              >
                <option value="0">0% GST</option>
                <option value="5">5% GST</option>
                <option value="12">12% GST</option>
                <option value="18">18% GST (Standard)</option>
                <option value="28">28% GST</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Catalog PDF (Optional)</label>
              <input
                type="file"
                accept="application/pdf"
                disabled={catalogUploading}
                onChange={handleCatalogSelect}
                className="input-glass w-full text-xs"
              />
              {catalogUploading && <p className="text-[11px] text-gray-400">Uploading PDF…</p>}
              {form.catalogPdfUrl && <p className="text-[11px] text-emerald-600 font-semibold">✓ PDF Attached</p>}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Product Images</label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              multiple
              disabled={uploading}
              onChange={handleImageSelect}
              className="input-glass w-full text-xs"
            />
            {uploading && <p className="text-[11px] text-gray-400">Uploading images…</p>}
            {uploadError && <p className="text-[11px] text-brand-red">{uploadError}</p>}
            {form.images.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-2">
                {form.images.map((url) => (
                  <div key={url} className="relative">
                    <img src={url} alt="Product" className="w-14 h-14 object-cover rounded-xl border border-gray-200 dark:border-dark-border" />
                    <button
                      type="button"
                      onClick={() => removeImage(url)}
                      className="absolute -top-1.5 -right-1.5 bg-brand-red text-white rounded-full w-4 h-4 text-xs leading-none flex items-center justify-center"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {saveStatus === "error" && (
            <div className="p-3 bg-red-50 text-red-700 text-xs rounded-xl flex items-center gap-2">
              <AlertCircle size={15} />
              <span>Failed to save listing. Please check required fields and category.</span>
            </div>
          )}

          {successMessage && (
            <div className="p-3 bg-emerald-50 text-emerald-800 text-xs rounded-xl flex items-center gap-2 font-semibold">
              <CheckCircle2 size={16} className="text-emerald-600" />
              <span>{successMessage}</span>
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <button
              type="submit"
              disabled={uploading || catalogUploading || saveStatus === "saving"}
              className="btn-primary bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex-1 py-2.5 text-sm rounded-xl shadow-md cursor-pointer flex items-center justify-center gap-2"
            >
              <span>{saveStatus === "saving" ? "Saving Listing…" : editingProductId ? "Save Listing Changes" : "🚀 Publish Product Listing"}</span>
            </button>
            {editingProductId && (
              <button
                type="button"
                onClick={resetProductForm}
                className="btn-secondary text-xs px-4 py-2.5"
              >
                Cancel
              </button>
            )}
          </div>
        </form>

        {/* CATALOG / PRODUCTS TABLE */}
        <div className="space-y-4">
          <div className="card p-4 bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-base text-gray-900 dark:text-dark-text flex items-center gap-2">
                <span>📋</span> Your Catalog ({products.length})
              </h3>
              <button
                type="button"
                onClick={refreshProducts}
                className="text-xs text-brand-blue hover:underline font-semibold"
              >
                Refresh List
              </button>
            </div>

            <div className="relative mb-3">
              <input
                placeholder="Search products in your catalog…"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                className="input-glass w-full text-xs pl-8"
              />
              <Search size={14} className="absolute left-2.5 top-2.5 text-gray-400" />
            </div>

            <div className="space-y-2.5 max-h-[580px] overflow-y-auto pr-1">
              {filteredProducts.map((p) => (
                <div key={p.id} className="p-3.5 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50/50 dark:bg-dark-surface2 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-lg bg-white dark:bg-dark-surface border border-gray-200 overflow-hidden shrink-0 flex items-center justify-center">
                      {p.images?.[0] ? (
                        <img src={p.images[0]} alt={p.name} className="w-full h-full object-cover" />
                      ) : (
                        <Package size={20} className="text-gray-300" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-gray-900 dark:text-dark-text truncate">{p.name}</p>
                      <p className="text-xs text-gray-500 dark:text-dark-textMuted">
                        {p.priceFixed != null
                          ? `₹${p.priceFixed.toLocaleString("en-IN")}`
                          : p.priceMin != null
                          ? `₹${p.priceMin.toLocaleString("en-IN")} - ₹${p.priceMax?.toLocaleString("en-IN") || ""}`
                          : "Custom Quote"}
                        {p.moq ? ` · MOQ: ${p.moq}` : p.stock != null ? ` · Stock: ${p.stock}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 uppercase">
                      {p.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => startEditProduct(p)}
                      className="p-1.5 text-gray-600 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition"
                      title="Edit Product"
                    >
                      <Edit size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteProduct(p.id)}
                      disabled={deletingProductId === p.id}
                      className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition"
                      title="Delete Product"
                    >
                      <Trash2 size={15} />
                    </button>
                    <Link
                      to={`/products/${p.id}`}
                      target="_blank"
                      className="p-1.5 text-gray-400 hover:text-brand-blue hover:bg-blue-50 rounded-lg transition"
                      title="View live on marketplace"
                    >
                      <ExternalLink size={15} />
                    </Link>
                  </div>
                </div>
              ))}

              {products.length === 0 && (
                <div className="text-center py-10 text-gray-400">
                  <Package size={32} className="mx-auto mb-2 opacity-50" />
                  <p className="text-sm font-semibold">No products listed yet.</p>
                  <p className="text-xs mt-1">Use the form on the left to add your first product listing.</p>
                </div>
              )}
            </div>
          </div>

          <BulkUploadPanel onDone={refreshProducts} />
        </div>
      </div>
    </div>
  );
}

