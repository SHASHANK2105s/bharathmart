import { FormEvent, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Mic, MicOff, Sparkles, CheckCircle2, Phone, ShieldCheck, Factory, Send, Plus, Trash2, Save, Upload } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { Category } from "../types";
import AIRequirementRFQ from "../components/AIRequirementRFQ";
import AIPurchasingCopilot from "../components/AIPurchasingCopilot";
import { CommerceBackground, IndustrialBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { useSeo } from "../utils/useSeo";

const RFQ_AUTOSAVE_KEY = "bharathmart_rfq_autosave_v2";

export default function PostBuyRequirement() {
  useSeo({
    title: "Post B2B Buy Requirement (RFQ)",
    description: "Submit custom specifications, target quantities, and drawings to receive competitive quotations from GST-verified Indian suppliers.",
    canonical: "/post-requirement",
  });
  const [searchParams] = useSearchParams();
  const { user, login } = useAuthStore();
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [description, setDescription] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unitOfMeasurement, setUnitOfMeasurement] = useState("Units");
  const [budget, setBudget] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [qualityRequirements, setQualityRequirements] = useState("");
  const [deliveryCity, setDeliveryCity] = useState("");
  const [deliveryState, setDeliveryState] = useState("");
  const [deliveryTimeline, setDeliveryTimeline] = useState("Within 15 days");
  const [isRecurring, setIsRecurring] = useState(false);
  const [endUseApplication, setEndUseApplication] = useState("");
  const [preferredSupplierLocation, setPreferredSupplierLocation] = useState("Pan-India");
  const [specRows, setSpecRows] = useState<Array<{ key: string; value: string }>>([{ key: "", value: "" }]);
  const [attachments, setAttachments] = useState<string[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [submitMode, setSubmitMode] = useState<"OPEN" | "DRAFT">("OPEN");
  const [autosaveStatus, setAutosaveStatus] = useState("");

  const [contactPhone, setContactPhone] = useState("");
  const [contactName, setContactName] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpDelivered, setOtpDelivered] = useState(false);
  const [otpDevCode, setOtpDevCode] = useState<string | null>(null);
  const [modalError, setModalError] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isListening, setIsListening] = useState(false);
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "draft_saved" | "error">("idle");
  const [inlineError, setInlineError] = useState("");
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [rfqMode, setRfqMode] = useState<"manual" | "ai">("manual");

  // Restore localStorage autosave on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(RFQ_AUTOSAVE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.categoryId) setCategoryId(parsed.categoryId);
        if (parsed.description) setDescription(parsed.description);
        if (parsed.quantity) setQuantity(parsed.quantity);
        if (parsed.unitOfMeasurement) setUnitOfMeasurement(parsed.unitOfMeasurement);
        if (parsed.budget) setBudget(parsed.budget);
        if (parsed.targetPrice) setTargetPrice(parsed.targetPrice);
        if (parsed.qualityRequirements) setQualityRequirements(parsed.qualityRequirements);
        if (parsed.deliveryCity) setDeliveryCity(parsed.deliveryCity);
        if (parsed.deliveryState) setDeliveryState(parsed.deliveryState);
        if (parsed.deliveryTimeline) setDeliveryTimeline(parsed.deliveryTimeline);
        if (typeof parsed.isRecurring === "boolean") setIsRecurring(parsed.isRecurring);
        if (parsed.endUseApplication) setEndUseApplication(parsed.endUseApplication);
        if (parsed.preferredSupplierLocation) setPreferredSupplierLocation(parsed.preferredSupplierLocation);
        if (Array.isArray(parsed.specRows) && parsed.specRows.length) setSpecRows(parsed.specRows);
        if (Array.isArray(parsed.attachments)) setAttachments(parsed.attachments);
        setAutosaveStatus("Restored unfinished RFQ draft");
      }
      const qpProduct = searchParams.get("product");
      const qpDesc = searchParams.get("description");
      if (qpDesc || qpProduct) {
        setDescription((prev) => prev || qpDesc || `Requirement for ${qpProduct}`);
      }
    } catch {
      // Ignore storage failures
    }
  }, []);

  // Persist localStorage autosave smoothly
  useEffect(() => {
    if (!description && !quantity && !deliveryCity) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(
          RFQ_AUTOSAVE_KEY,
          JSON.stringify({
            categoryId,
            description,
            quantity,
            unitOfMeasurement,
            budget,
            targetPrice,
            qualityRequirements,
            deliveryCity,
            deliveryState,
            deliveryTimeline,
            isRecurring,
            endUseApplication,
            preferredSupplierLocation,
            specRows,
            attachments,
          })
        );
        setAutosaveStatus("Draft autosaved locally");
      } catch {
        // Ignore quota errors
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [
    categoryId,
    description,
    quantity,
    unitOfMeasurement,
    budget,
    targetPrice,
    qualityRequirements,
    deliveryCity,
    deliveryState,
    deliveryTimeline,
    isRecurring,
    endUseApplication,
    preferredSupplierLocation,
    specRows,
    attachments,
  ]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    api.get("/categories").then((res) => setCategories(res.data)).catch(() => {});
  }, []);

  // Voice Input Speech-To-Text for Non-Technical Users
  function toggleVoiceInput() {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setInlineError("Voice input is not supported in this browser. Please type or use mobile keyboard dictation.");
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = "en-IN";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => setIsListening(true);
      recognition.onend = () => setIsListening(false);
      recognition.onerror = () => setIsListening(false);

      recognition.onresult = async (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript;
        if (transcript) {
          try {
            const parsed = await api.post("/edge/ai/parse-vernacular", { text: transcript });
            const d = parsed.data;
            const norm = d?.normalizedQuery || transcript;
            setDescription((prev) => (prev ? `${prev} ${norm}` : norm));
            if (d?.extractedQuantity && !quantity) setQuantity(String(d.extractedQuantity));
            if (d?.extractedUnit && !unitOfMeasurement) setUnitOfMeasurement(d.extractedUnit);
            if (d?.extractedCity && !deliveryCity) setDeliveryCity(d.extractedCity);
          } catch {
            setDescription((prev) => (prev ? `${prev} ${transcript}` : transcript));
          }
        }
      };

      recognition.start();
    } catch {
      setIsListening(false);
    }
  }

  function buildPayload(mode: "OPEN" | "DRAFT") {
    const technicalSpecs: Record<string, string> = {};
    for (const row of specRows) {
      if (row.key.trim() && row.value.trim()) {
        technicalSpecs[row.key.trim()] = row.value.trim();
      }
    }
    return {
      categoryId,
      description,
      quantity: quantity.trim() || undefined,
      unitOfMeasurement: unitOfMeasurement.trim() || undefined,
      budget: budget.trim() || undefined,
      targetPrice: targetPrice.trim() ? Number(targetPrice) : undefined,
      qualityRequirements: qualityRequirements.trim() || undefined,
      deliveryCity: deliveryCity.trim() || undefined,
      deliveryState: deliveryState.trim() || undefined,
      deliveryTimeline: deliveryTimeline.trim() || undefined,
      isRecurring,
      endUseApplication: endUseApplication.trim() || undefined,
      preferredSupplierLocation: preferredSupplierLocation.trim() || undefined,
      technicalSpecs: Object.keys(technicalSpecs).length ? technicalSpecs : undefined,
      attachments,
      status: mode,
    };
  }

  async function handleAttachmentUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await api.post("/uploads/requirement-doc", fd);
      if (res.data?.url) {
        setAttachments((prev) => [...prev, res.data.url]);
      }
    } catch {
      setInlineError("Please upload a valid PDF or image under 10MB (sign in first).");
    } finally {
      setUploadingFile(false);
    }
  }

  function clearAutosave() {
    localStorage.removeItem(RFQ_AUTOSAVE_KEY);
    setAutosaveStatus("");
  }

  // Quick preset loader for non-technical users
  function applyPreset(presetDesc: string, presetQty: string, presetBudget: string) {
    setDescription(presetDesc);
    setQuantity(presetQty);
    setBudget(presetBudget);
  }

  async function submitRequirement(mode: "OPEN" | "DRAFT") {
    setInlineError("");
    if (!categoryId || description.trim().length < 5) {
      setInlineError("Please select a product category and enter at least 5 characters describing your requirement.");
      setStatus("error");
      return;
    }
    setSubmitMode(mode);
    if (!user) {
      setShowAuthModal(true);
      return;
    }

    setStatus("sending");
    try {
      await api.post("/inquiries/buy-requirements", buildPayload(mode));
      clearAutosave();
      setStatus(mode === "DRAFT" ? "draft_saved" : "sent");
    } catch (err: any) {
      setInlineError(err?.response?.data?.error || "An error occurred while submitting your requirement. Please check required fields and retry.");
      setStatus("error");
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    await submitRequirement("OPEN");
  }

  async function handleSendOtp(e?: FormEvent) {
    if (e) e.preventDefault();
    setModalError("");
    const trimmed = contactPhone.trim();
    if (!trimmed) {
      setModalError("Please provide your mobile number or email.");
      return;
    }
    try {
      const res = await api.post("/auth/otp/request", {
        identifier: trimmed,
        channel: trimmed.includes("@") ? "email" : "sms",
      });
      const delivered = Boolean(res.data?.delivered);
      const nextDevCode = res.data?.devCode || null;
      if (!delivered && !nextDevCode) {
        setOtpDelivered(false);
        setOtpDevCode(null);
        setOtpSent(false);
        setModalError(
          res.data?.error || "Verification code could not be delivered (no email or SMS gateway active)."
        );
        return;
      }
      setOtpDelivered(delivered);
      setOtpDevCode(nextDevCode);
      setOtpSent(true);
      setResendCooldown(30);
    } catch (err: any) {
      setModalError(err?.response?.data?.error || "Could not send verification code. Please check your contact detail.");
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setModalError("");
    const cleanOtp = otpCode.replace(/\D/g, "").slice(0, 6);
    if (cleanOtp.length !== 6) {
      setModalError("Please enter the complete 6-digit verification code.");
      return;
    }
    setStatus("sending");
    try {
      const res = await api.post("/auth/otp/verify", {
        identifier: contactPhone.trim(),
        code: cleanOtp,
        name: contactName.trim() || "Machinery Buyer",
        role: "BUYER",
        agreedToTerms: true,
      });
      if (res.data?.user && res.data?.token) {
        login(res.data.user, res.data.token, res.data.refreshToken);
        setShowAuthModal(false);
        await api.post("/inquiries/buy-requirements", buildPayload(submitMode));
        clearAutosave();
        setStatus(submitMode === "DRAFT" ? "draft_saved" : "sent");
      }
    } catch (err: any) {
      setStatus("error");
      setModalError(err?.response?.data?.error || "Verification failed. Please check the OTP code.");
    }
  }

  return (
    <CommerceBackground className="py-8 sm:py-10">
      <div className="max-w-3xl mx-auto px-4 space-y-6">
        {/* Authoritative Deep Navy B2B Procurement Header Banner */}
        <div className="relative rounded-3xl overflow-hidden bg-[#0B1528] text-white p-6 sm:p-8 shadow-md border border-slate-200/20">
          <IndustrialBackground className="absolute inset-0 w-full h-full" />
          <div className="relative z-10 text-center">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F97316]/20 border border-[#F97316]/40 text-orange-300 text-xs font-bold uppercase tracking-wider mb-2.5">
              <Factory size={13} /> BharathMart Direct Manufacturer Sourcing
            </span>
            <h1 className="font-display font-bold text-2xl sm:text-3xl text-white mb-2">
              Post Your Sourcing Requirement
            </h1>
            <p className="text-sm text-slate-200 max-w-lg mx-auto">
              Tell us what machinery, raw materials, or industrial products you need. Verified Indian OEMs &amp; suppliers will submit competing quotations within hours.
            </p>
          </div>
        </div>

      {user?.role === "SELLER" && (
        <div className="mb-6 p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs sm:text-sm shadow-sm flex items-center justify-between flex-wrap gap-2">
          <div>
            <p className="font-bold flex items-center gap-1.5">
              <span>⚠️</span> Logged in with a Seller Merchant Account
            </p>
            <p className="text-xs text-amber-300/80 mt-0.5">
              To upload products or manage your machinery catalog, visit your Seller Hub.
            </p>
          </div>
          <Link
            to="/dashboard/seller?tab=products"
            className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs py-1.5 px-3 rounded-lg transition"
          >
            Seller Hub
          </Link>
        </div>
      )}

      {/* Mode Switcher between Structured RFQ Form vs AI Assisted Sourcing */}
      <div className="flex items-center gap-2 mb-5">
        <button
          type="button"
          onClick={() => setRfqMode("manual")}
          className={rfqMode === "manual" ? "tab-glass-active text-xs sm:text-sm" : "tab-glass text-xs sm:text-sm"}
        >
          Structured RFQ Form
        </button>
        <button
          type="button"
          onClick={() => setRfqMode("ai")}
          className={rfqMode === "ai" ? "tab-glass-active text-xs sm:text-sm inline-flex items-center gap-1.5" : "tab-glass text-xs sm:text-sm inline-flex items-center gap-1.5"}
        >
          <Sparkles size={14} className="text-[#F97316]" /> AI Procurement Copilot &amp; Matcher
        </button>
      </div>

      {rfqMode === "ai" && (
        <div className="space-y-6 mb-6">
          <AIPurchasingCopilot />
          <AIRequirementRFQ />
        </div>
      )}

      {status === "sent" || status === "draft_saved" ? (
        <div className="card p-8 sm:p-10 text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30 flex items-center justify-center mx-auto text-3xl">
            ✓
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            {status === "draft_saved" ? "RFQ Saved as Private Draft" : "Your Requirement is Broadcasted!"}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
            {status === "draft_saved"
              ? "Your draft RFQ is stored securely in your Buyer Dashboard and can be edited or published anytime."
              : "Matching manufacturers and verified suppliers can now inspect your technical specifications and send structured quotations."}
          </p>
          <div className="pt-4 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/dashboard/buyer?tab=requirements"
              className="px-6 py-2.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-xs transition"
            >
              Open RFQ Dashboard
            </Link>
            <button
              onClick={() => {
                setStatus("idle");
                setDescription("");
                setQuantity("");
                setBudget("");
                setTargetPrice("");
              }}
              className="px-6 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white font-bold text-xs transition"
            >
              Post Another Requirement
            </button>
          </div>
        </div>
      ) : (
        <div className="card p-6 sm:p-8 space-y-5">
          {/* Non-Technical Quick Presets */}
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-2 flex items-center gap-1.5">
              <Sparkles size={13} className="text-[#F97316]" />
              <span>Tap a Quick Machine Preset (Optional):</span>
            </label>
            <div className="flex flex-wrap gap-2">
              {[
                {
                  label: "📦 Continuous VFFS Pouch Packer",
                  desc: "Continuous motion high-speed VFFS multihead weigher pouch packing system for snacks and dry fruits, 80-120 pouches per minute.",
                  qty: "1 Complete Line",
                  budget: "₹18,50,000",
                },
                {
                  label: "🌾 Powder & Spice Auger Filler",
                  desc: "Servo-driven cleanroom auger powder filling machine for spices, flour, and chemical powders with dust extraction hood.",
                  qty: "1 Line",
                  budget: "₹14,50,000",
                },
                {
                  label: "🥫 Liquid & Oil Bottling Monoblock",
                  desc: "Rotary ghee, edible oil, and beverage bottling monoblock system with automatic capping and induction sealing.",
                  qty: "1 Line (60 BPM)",
                  budget: "₹24,50,000",
                },
                {
                  label: "⚙️ Ribbon Blender 500 Kg",
                  desc: "Heavy duty SS316 food grade ribbon blender mixer with helical ribbon agitator and pneumatic discharge valve.",
                  qty: "1 Machine",
                  budget: "₹6,50,000",
                },
              ].map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => applyPreset(p.desc, p.qty, p.budget)}
                  className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-brand-blue border border-slate-200 hover:border-brand-blue/40 dark:bg-white/5 dark:text-slate-300 dark:border-white/10 transition text-left active:scale-95"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={submit} className="space-y-4">
            {/* Category Dropdown */}
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                Machinery Division / Category <span className="text-red-500">*</span>
              </label>
              <select
                required
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full input-glass py-2.5 text-xs"
              >
                <option value="">Select machinery division...</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Description with Voice Input Button */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  What machine or packaging line do you need? <span className="text-red-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  title="Speak your requirement (Tamil, Hindi, English)"
                  className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg border transition ${
                    isListening
                      ? "bg-red-500/20 border-red-500/40 text-red-300 animate-pulse"
                      : "bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20"
                  }`}
                >
                  {isListening ? <MicOff size={13} /> : <Mic size={13} />}
                  <span>{isListening ? "Listening..." : "Speak to Type"}</span>
                </button>
              </div>
              <textarea
                required
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="E.g. We require an automatic 10-head combination weigher packaging machine for 50g-250g namkeen pouches at 70 bags/minute with nitrogen flushing."
                className="w-full input-glass p-3.5 text-xs leading-relaxed"
              />
            </div>

            {/* Quantity, UOM, Target Price & Budget Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">Required Quantity *</label>
                <input
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder="E.g. 250"
                  className="w-full input-glass py-2.5 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">Unit of Measure</label>
                <select
                  value={unitOfMeasurement}
                  onChange={(e) => setUnitOfMeasurement(e.target.value)}
                  className="w-full input-glass py-2.5 text-xs"
                >
                  {["Units", "Pieces", "Sets", "Kg", "Metric Tons", "Litres", "Meters", "Boxes", "Complete Line"].map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">Target Price (₹/Unit)</label>
                <input
                  type="number"
                  min="0"
                  value={targetPrice}
                  onChange={(e) => setTargetPrice(e.target.value)}
                  placeholder="Optional ceiling"
                  className="w-full input-glass py-2.5 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">Total Budget (₹)</label>
                <input
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="E.g. ₹15,00,000"
                  className="w-full input-glass py-2.5 text-xs"
                />
              </div>
            </div>

            {/* Delivery Logistics & Frequency */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">Delivery City</label>
                <input
                  value={deliveryCity}
                  onChange={(e) => setDeliveryCity(e.target.value)}
                  placeholder="E.g. Coimbatore"
                  className="w-full input-glass py-2.5 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">Delivery State</label>
                <input
                  value={deliveryState}
                  onChange={(e) => setDeliveryState(e.target.value)}
                  placeholder="E.g. Tamil Nadu"
                  className="w-full input-glass py-2.5 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">Delivery Timeline</label>
                <select
                  value={deliveryTimeline}
                  onChange={(e) => setDeliveryTimeline(e.target.value)}
                  className="w-full input-glass py-2.5 text-xs"
                >
                  <option value="Immediate (Within 7 days)">Immediate (Within 7 days)</option>
                  <option value="Within 15 days">Within 15 days</option>
                  <option value="Within 30 days">Within 30 days</option>
                  <option value="45-60 days (Custom Machinery)">45-60 days (Custom Machinery)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">Preferred Supplier Location</label>
                <input
                  value={preferredSupplierLocation}
                  onChange={(e) => setPreferredSupplierLocation(e.target.value)}
                  placeholder="Pan-India / Gujarat / Tamil Nadu"
                  className="w-full input-glass py-2.5 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">End-Use Application</label>
                <input
                  value={endUseApplication}
                  onChange={(e) => setEndUseApplication(e.target.value)}
                  placeholder="E.g. Food Packaging Plant / Textile Unit"
                  className="w-full input-glass py-2.5 text-xs"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-dark-surface2 border border-slate-200 dark:border-dark-border rounded-xl px-3.5 py-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  className="accent-[#F97316]"
                />
                <span>Recurring / Repeat Requirement</span>
              </label>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">Quality & Compliance Standards</label>
              <input
                value={qualityRequirements}
                onChange={(e) => setQualityRequirements(e.target.value)}
                placeholder="E.g. ISO 9001, SS304 Food Grade MTC, CE Marking, 12-Month Warranty"
                className="w-full input-glass py-2.5 text-xs"
              />
            </div>

            {/* Technical Specifications Builder */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Technical Specifications (Optional Key / Value)</label>
                <button
                  type="button"
                  onClick={() => setSpecRows((prev) => [...prev, { key: "", value: "" }])}
                  className="text-[11px] text-brand-blue dark:text-blue-400 hover:underline inline-flex items-center gap-1 font-semibold"
                >
                  <Plus size={12} /> Add Spec Field
                </button>
              </div>
              {specRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-11 gap-2 items-center">
                  <input
                    placeholder="Parameter (e.g. Power / Material)"
                    value={row.key}
                    onChange={(e) =>
                      setSpecRows((prev) => prev.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r)))
                    }
                    className="col-span-5 input-glass py-2 text-xs"
                  />
                  <input
                    placeholder="Value (e.g. 5 HP / SS316)"
                    value={row.value}
                    onChange={(e) =>
                      setSpecRows((prev) => prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)))
                    }
                    className="col-span-5 input-glass py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setSpecRows((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 text-rose-400 hover:text-rose-300 flex justify-center"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>

            {/* Spec Sheet Attachments */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 dark:bg-white/5 dark:hover:bg-white/10 dark:border-white/15 dark:text-slate-200 cursor-pointer">
                <Upload size={13} />
                <span>{uploadingFile ? "Uploading…" : "Attach CAD / BoM / Spec PDF"}</span>
                <input type="file" accept=".pdf,image/*" className="hidden" onChange={handleAttachmentUpload} />
              </label>
              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                {attachments.length > 0 && <span className="text-emerald-400">{attachments.length} file(s) attached</span>}
                {autosaveStatus && <span>• {autosaveStatus}</span>}
              </div>
            </div>

            {(status === "error" || inlineError) && (
              <p className="text-red-400 text-xs font-semibold">
                {inlineError || "An error occurred while submitting your requirement. Please check required fields and retry."}
              </p>
            )}

            {/* Submit / Save Draft Buttons */}
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                disabled={status === "sending"}
                onClick={() => submitRequirement("DRAFT")}
                className="sm:w-44 py-3.5 rounded-xl font-bold bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/15 dark:border-white/15 dark:text-slate-200 text-xs flex items-center justify-center gap-1.5"
              >
                <Save size={14} />
                <span>Save as Draft</span>
              </button>
              <button
                type="submit"
                disabled={status === "sending"}
                className="flex-1 py-3.5 rounded-xl font-bold bg-[#F97316] hover:bg-[#EA580C] text-white text-sm shadow-sm transition-all flex items-center justify-center gap-2 active:scale-95"
              >
                <Send size={15} />
                <span>{status === "sending" ? "Submitting RFQ..." : "Publish RFQ & Get Competing Quotes"}</span>
              </button>
            </div>
          </form>

          {/* Trust Guarantees */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
              <CheckCircle2 size={13} /> 100% Free Sourcing
            </span>
            <span className="flex items-center gap-1.5 text-brand-blue dark:text-blue-400 font-medium">
              <ShieldCheck size={13} /> ISO &amp; CE Certified OEMs
            </span>
            <span className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-medium">
              <Phone size={13} /> Direct Engineer Callback
            </span>
          </div>
        </div>
      )}

      {/* Frictionless Quick Auth Modal for Non-Logged-In Users */}
      {showAuthModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl max-w-md w-full p-6 text-slate-200 shadow-2xl animate-fade-in-up">
            <div className="text-center mb-4">
              <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto mb-2 text-xl font-bold">
                📱
              </div>
              <h3 className="font-bold text-lg text-white">Where Should We Send Your Quotes?</h3>
              <p className="text-xs text-slate-400 mt-1">
                Enter your mobile number or email so verified equipment manufacturers can deliver quotations & specs directly to your WhatsApp or inbox.
              </p>
            </div>

            {modalError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-rose-400 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            {!otpSent ? (
              <form onSubmit={handleSendOtp} className="space-y-3">
                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1">Your Full Name</label>
                  <input
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="E.g. Ramesh Kumar (Coimbatore Textiles)"
                    className="w-full bg-slate-950 border border-white/15 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1">
                    Mobile Number / WhatsApp or Email
                  </label>
                  <input
                    required
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="E.g. 9843236055 or buyer@company.com"
                    className="w-full bg-slate-950 border border-white/15 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  />
                </div>
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAuthModal(false);
                      setModalError("");
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 text-xs font-bold transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition"
                  >
                    Send Verification Code
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-300">
                      Enter 6-Digit Code sent to {contactPhone}
                    </label>
                    <button
                      type="button"
                      disabled={resendCooldown > 0}
                      onClick={() => handleSendOtp()}
                      className={`text-[11px] font-semibold transition ${
                        resendCooldown > 0 ? "text-slate-500 cursor-not-allowed" : "text-emerald-400 hover:underline"
                      }`}
                    >
                      {resendCooldown > 0 ? `Resend (${resendCooldown}s)` : "Resend Code"}
                    </button>
                  </div>
                  <input
                    required
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="• • • • • •"
                    className="w-full bg-slate-950 border border-white/15 focus:border-emerald-500 rounded-xl px-3 py-2.5 text-center text-xl font-mono text-white outline-none tracking-widest shadow-inner"
                  />
                  <p className="text-[10px] text-slate-400 mt-1 text-center">
                    {otpDelivered
                      ? "Enter the 6-digit verification code sent to your mobile or email."
                      : "External delivery is offline in dev mode."}
                  </p>
                  {otpDevCode && (
                    <p className="text-[11px] font-mono text-emerald-300 text-center mt-1">
                      Dev Sandbox Code: <strong>{otpDevCode}</strong>
                    </p>
                  )}
                </div>
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setModalError("");
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 text-xs font-bold transition"
                  >
                    Change Contact
                  </button>
                  <button
                    type="submit"
                    disabled={status === "sending" || otpCode.replace(/\D/g, "").length !== 6}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition disabled:opacity-50"
                  >
                    {status === "sending" ? "Verifying..." : "Verify & Post Requirement"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
      </div>
    </CommerceBackground>
  );
}
