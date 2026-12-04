import React, { useState } from "react";
import { Factory, ShoppingBag, ShieldCheck, HelpCircle, CheckCircle2, ArrowRight, UserCheck, Truck, Scale, FileText } from "lucide-react";

export type CategorySelection = "WHOLESALE_SELLER" | "RETAIL_SELLER" | "WHOLESALE_BUYER" | "RETAIL_BUYER" | "SERVICE_AGENT";

interface AccountRulesGuideProps {
  onSelectCategory?: (category: CategorySelection) => void;
  defaultOpen?: boolean;
  compact?: boolean;
}

export default function AccountRulesGuide({
  onSelectCategory,
  defaultOpen = false,
  compact = false,
}: AccountRulesGuideProps) {
  const [activeTab, setActiveTab] = useState<"seller" | "buyer">("seller");
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <div className="w-full my-4 select-none">
      {/* Collapsible toggle bar */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-gradient-to-r from-blue-50 via-indigo-50 to-teal-50 border border-blue-200/80 shadow-xs hover:border-blue-300 transition-all text-left"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Scale size={16} />
          </div>
          <div>
            <div className="text-xs sm:text-sm font-bold text-gray-900 flex items-center gap-1.5">
              <span>Category Rules: Wholesaler vs. Retailer</span>
              <span className="text-[10px] font-semibold text-blue-700 bg-blue-100/80 px-2 py-0.5 rounded-full">
                Must Read
              </span>
            </div>
            <div className="text-[11px] text-gray-500">
              Find out which seller or buyer category you belong to before signing in or registering.
            </div>
          </div>
        </div>
        <span className="text-xs font-bold text-blue-700 hover:text-blue-900 flex items-center gap-1">
          {isOpen ? "Hide Rules ▲" : "View Rules ▼"}
        </span>
      </button>

      {/* Expanded Rules Section */}
      {isOpen && (
        <div className="mt-3 bg-white rounded-2xl border border-gray-200 shadow-md p-4 sm:p-6 animate-in fade-in duration-200 space-y-5">
          {/* Top Switcher: Seller Rules vs Buyer Rules */}
          <div className="flex rounded-xl bg-gray-100 p-1 max-w-sm mx-auto">
            <button
              type="button"
              onClick={() => setActiveTab("seller")}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                activeTab === "seller"
                  ? "bg-white text-gray-900 shadow-xs"
                  : "text-gray-500 hover:text-gray-800"
              }`}
            >
              🏭 Seller Rules (Wholesale vs Retail)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("buyer")}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                activeTab === "buyer"
                  ? "bg-white text-gray-900 shadow-xs"
                  : "text-gray-500 hover:text-gray-800"
              }`}
            >
              🛒 Buyer Rules (Business vs Individual)
            </button>
          </div>

          {/* ================= SELLER RULES COMPARISON ================= */}
          {activeTab === "seller" && (
            <div className="space-y-4">
              <div className="text-center max-w-md mx-auto">
                <h4 className="text-sm font-extrabold text-gray-900">
                  Are you a Wholesaler or a Retailer?
                </h4>
                <p className="text-xs text-gray-500 mt-0.5">
                  Choose the correct seller category so your catalog is configured with the right pricing model.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 1. Wholesale Seller (B2B) */}
                <div className="rounded-2xl border-2 border-amber-300 bg-gradient-to-b from-amber-50/40 via-white to-white p-4 sm:p-5 flex flex-col justify-between shadow-xs">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-900 bg-amber-100 border border-amber-300 px-2.5 py-1 rounded-full">
                        <Factory size={13} className="text-amber-700" />
                        <span>Wholesale Seller (B2B)</span>
                      </span>
                      <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                        Factory / Bulk
                      </span>
                    </div>

                    <p className="text-xs font-semibold text-gray-800 mb-2">
                      For Manufacturers, Factory Owners, Importers & Bulk Distributors.
                    </p>

                    <div className="space-y-2 text-xs text-gray-600">
                      <div className="flex items-start gap-2">
                        <CheckCircle2 size={14} className="text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <strong>Minimum Order Quantity (MOQ):</strong> You specify minimum order quantities (e.g., 5, 20, 100+ units).
                        </div>
                      </div>

                      <div className="flex items-start gap-2">
                        <CheckCircle2 size={14} className="text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <strong>Tiered Wholesale Price Slabs:</strong> Offer volume discounts (e.g. ₹500 for 10 units, ₹450 for 50 units).
                        </div>
                      </div>

                      <div className="flex items-start gap-2">
                        <CheckCircle2 size={14} className="text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <strong>GSTIN & B2B Tax Invoicing:</strong> Mandatory GSTIN validation to issue legal tax invoices with Input Tax Credit (ITC).
                        </div>
                      </div>

                      <div className="flex items-start gap-2">
                        <CheckCircle2 size={14} className="text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <strong>IndiaMART-Style Lead Matching:</strong> Receive direct buyer quotation requests (RFQs) and instant callback leads.
                        </div>
                      </div>
                    </div>
                  </div>

                  {onSelectCategory && (
                    <button
                      type="button"
                      onClick={() => onSelectCategory("WHOLESALE_SELLER")}
                      className="mt-4 w-full bg-amber-600 hover:bg-amber-700 text-white font-bold py-2 rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5"
                    >
                      <span>Choose Wholesale Seller (B2B)</span>
                      <ArrowRight size={13} />
                    </button>
                  )}
                </div>

                {/* 2. Retail Seller (B2C) */}
                <div className="rounded-2xl border-2 border-teal-300 bg-gradient-to-b from-teal-50/40 via-white to-white p-4 sm:p-5 flex flex-col justify-between shadow-xs">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-teal-900 bg-teal-100 border border-teal-300 px-2.5 py-1 rounded-full">
                        <ShoppingBag size={13} className="text-teal-700" />
                        <span>Retail Seller (B2C)</span>
                      </span>
                      <span className="text-[10px] font-bold text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                        Shop / Direct
                      </span>
                    </div>

                    <p className="text-xs font-semibold text-gray-800 mb-2">
                      For Retail Shopkeepers, Traders, D2C Brands & Single-Item Sellers.
                    </p>

                    <div className="space-y-2 text-xs text-gray-600">
                      <div className="flex items-start gap-2">
                        <CheckCircle2 size={14} className="text-teal-600 shrink-0 mt-0.5" />
                        <div>
                          <strong>Single Unit Selling (MOQ = 1):</strong> Customers can buy 1 piece directly without inquiry negotiation.
                        </div>
                      </div>

                      <div className="flex items-start gap-2">
                        <CheckCircle2 size={14} className="text-teal-600 shrink-0 mt-0.5" />
                        <div>
                          <strong>Fixed Instant Price:</strong> Transparent pricing with instant Amazon-style "Add to Cart" and "Buy Now".
                        </div>
                      </div>

                      <div className="flex items-start gap-2">
                        <CheckCircle2 size={14} className="text-teal-600 shrink-0 mt-0.5" />
                        <div>
                          <strong>Integrated Courier Shipping:</strong> Automated Pan-India shipping labels, pickup scheduling, and doorstep tracking.
                        </div>
                      </div>

                      <div className="flex items-start gap-2">
                        <CheckCircle2 size={14} className="text-teal-600 shrink-0 mt-0.5" />
                        <div>
                          <strong>Consumer Protection:</strong> 7-day replacement guarantee and verified customer ratings & reviews.
                        </div>
                      </div>
                    </div>
                  </div>

                  {onSelectCategory && (
                    <button
                      type="button"
                      onClick={() => onSelectCategory("RETAIL_SELLER")}
                      className="mt-4 w-full bg-teal-700 hover:bg-teal-800 text-white font-bold py-2 rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5"
                    >
                      <span>Choose Retail Seller (B2C)</span>
                      <ArrowRight size={13} />
                    </button>
                  )}
                </div>
              </div>

              {/* Zero-Confusion Quick Rule Summary */}
              <div className="p-3 bg-blue-50/80 rounded-xl border border-blue-200 text-[11px] text-blue-900 flex items-start gap-2">
                <HelpCircle size={15} className="text-blue-600 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <strong>Quick Rule of Thumb:</strong> If your products sell in cartons, cases, or tons with order minimums, select <strong>Wholesale (B2B)</strong>. If anyone can order a single piece to their home, select <strong>Retail (B2C)</strong>. You can also list products under both models from your dashboard.
                </div>
              </div>
            </div>
          )}

          {/* ================= BUYER RULES ================= */}
          {activeTab === "buyer" && (
            <div className="space-y-4">
              <div className="text-center max-w-md mx-auto">
                <h4 className="text-sm font-extrabold text-gray-900">
                  How Are You Purchasing?
                </h4>
                <p className="text-xs text-gray-500 mt-0.5">
                  Select your buying preference to get relevant pricing and GST invoices.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 1. Wholesale Business Buyer */}
                <div className="rounded-2xl border border-indigo-200 bg-indigo-50/30 p-4 flex flex-col justify-between">
                  <div>
                    <h5 className="font-bold text-xs text-indigo-950 mb-1 flex items-center gap-1.5">
                      <FileText size={14} className="text-indigo-600" />
                      <span>Business / Bulk Buyer (B2B)</span>
                    </h5>
                    <p className="text-xs text-gray-600 leading-relaxed mb-3">
                      Best for companies, traders, and contractors purchasing raw materials, commercial equipment, or store stock.
                    </p>
                    <ul className="text-xs text-gray-600 space-y-1.5">
                      <li className="flex items-center gap-1.5">
                        <CheckCircle2 size={12} className="text-indigo-600" />
                        <span>GST Input Tax Credit (ITC) invoices</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <CheckCircle2 size={12} className="text-indigo-600" />
                        <span>Wholesale volume price discounts</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <CheckCircle2 size={12} className="text-indigo-600" />
                        <span>Post custom Buy Requirements (RFQs)</span>
                      </li>
                    </ul>
                  </div>

                  {onSelectCategory && (
                    <button
                      type="button"
                      onClick={() => onSelectCategory("WHOLESALE_BUYER")}
                      className="mt-4 w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-2 rounded-xl text-xs transition-colors"
                    >
                      Select Business Buyer (B2B)
                    </button>
                  )}
                </div>

                {/* 2. Individual Retail Shopper */}
                <div className="rounded-2xl border border-gray-200 bg-gray-50/50 p-4 flex flex-col justify-between">
                  <div>
                    <h5 className="font-bold text-xs text-gray-900 mb-1 flex items-center gap-1.5">
                      <ShoppingBag size={14} className="text-gray-600" />
                      <span>Individual Shopper (Retail)</span>
                    </h5>
                    <p className="text-xs text-gray-600 leading-relaxed mb-3">
                      Best for personal purchasing, single-item orders, and retail deliveries.
                    </p>
                    <ul className="text-xs text-gray-600 space-y-1.5">
                      <li className="flex items-center gap-1.5">
                        <CheckCircle2 size={12} className="text-gray-600" />
                        <span>No minimum order quantity (buy 1 unit)</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <CheckCircle2 size={12} className="text-gray-600" />
                        <span>Instant online payment via Razorpay</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <CheckCircle2 size={12} className="text-gray-600" />
                        <span>Doorstep courier delivery with live tracking</span>
                      </li>
                    </ul>
                  </div>

                  {onSelectCategory && (
                    <button
                      type="button"
                      onClick={() => onSelectCategory("RETAIL_BUYER")}
                      className="mt-4 w-full bg-gray-900 hover:bg-black text-white font-bold py-2 rounded-xl text-xs transition-colors"
                    >
                      Select Individual Shopper
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

