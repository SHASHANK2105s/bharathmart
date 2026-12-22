import React, { useEffect, useState } from "react";
import { BharathAssureMark } from "./TrustBadges";
import {
  Award,
  Store,
  Truck,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  PlusCircle,
  ChevronDown,
  ChevronUp,
  Zap,
  ShoppingCart,
  Tag,
} from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { useCartStore } from "../store/cartStore";
import { Product } from "../types";

export interface BuyBoxCandidate {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerRating: number;
  isVerifiedSeller: boolean;
  trustBadgeTier: string;
  price: number;
  compareAtPrice?: number | null;
  stock: number;
  condition: "NEW" | "REFURBISHED" | "OPEN_BOX";
  deliverySpeed: "STANDARD" | "EXPRESS" | "SAME_DAY";
  shippingFee: number;
  warranty?: string | null;
  isListingCreator: boolean;
  landedCost: number;
  buyBoxScore?: number;
  savingsVsHighest?: number;
  priceDifference?: number;
}

export interface BuyBoxData {
  winner: BuyBoxCandidate;
  otherOffers: BuyBoxCandidate[];
  totalSellers: number;
  lowestPrice: number;
  highestPrice: number;
}

interface BuyBoxProps {
  product: Product;
  onAddToCart?: (candidate: BuyBoxCandidate) => void;
  onWinnerLoaded?: (winner: BuyBoxCandidate) => void;
}

export default function BuyBoxMultiSeller({ product, onAddToCart, onWinnerLoaded }: BuyBoxProps) {
  const { user } = useAuthStore();
  const { add: addToCartStore } = useCartStore();

  const [buyBox, setBuyBox] = useState<BuyBoxData | null>(null);
  const [loading, setLoading] = useState(true);
  const [showOtherOffers, setShowOtherOffers] = useState(false);

  // "Sell yours on BharathMart" state
  const [showSellForm, setShowSellForm] = useState(false);
  const [submittingOffer, setSubmittingOffer] = useState(false);
  const [offerError, setOfferError] = useState<string | null>(null);
  const [offerSuccess, setOfferSuccess] = useState<string | null>(null);
  const [offerForm, setOfferForm] = useState({
    price: "",
    compareAtPrice: "",
    stock: "10",
    minOrderQty: "1",
    condition: "NEW" as "NEW" | "REFURBISHED" | "OPEN_BOX",
    deliverySpeed: "STANDARD" as "STANDARD" | "EXPRESS" | "SAME_DAY",
    shippingFee: "0",
    warranty: "1 Year Manufacturer Warranty",
  });

  const [loadError, setLoadError] = useState(false);

  function loadBuyBox() {
    setLoadError(false);
    api
      .get(`/products/${product.id}/buy-box`)
      .then((res) => {
        setBuyBox(res.data);
        if (res.data?.winner && onWinnerLoaded) {
          onWinnerLoaded(res.data.winner);
        }
      })
      .catch(() => {
        setLoadError(true);
      })
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadBuyBox();
  }, [product.id]);

  async function handleCreateOffer(e: React.FormEvent) {
    e.preventDefault();
    setOfferError(null);
    setOfferSuccess(null);
    setSubmittingOffer(true);

    try {
      const payload = {
        price: Number(offerForm.price),
        compareAtPrice: offerForm.compareAtPrice ? Number(offerForm.compareAtPrice) : undefined,
        stock: Number(offerForm.stock),
        minOrderQty: Number(offerForm.minOrderQty),
        condition: offerForm.condition,
        deliverySpeed: offerForm.deliverySpeed,
        shippingFee: Number(offerForm.shippingFee) || 0,
        warranty: offerForm.warranty.trim() || undefined,
      };

      const res = await api.post(`/products/${product.id}/offers`, payload);
      setOfferSuccess("Your offer has been submitted! Buy Box rankings updated.");
      setBuyBox(res.data.buyBox);
      setShowSellForm(false);
    } catch (err: any) {
      if (err?.response?.status === 422 || err?.response?.data?.code === "UNREALISTIC_PRICE_REJECTED") {
        setOfferError(
          `AI Price Realism Alert: ${err.response.data?.error || "Price is unrealistic for this category."}`
        );
      } else {
        setOfferError(err?.response?.data?.error || "Failed to submit your seller offer.");
      }
    } finally {
      setSubmittingOffer(false);
    }
  }

  function handleAddCandidateToCart(cand: BuyBoxCandidate) {
    if (onAddToCart) {
      onAddToCart(cand);
    } else {
      addToCartStore(
        product,
        1,
        undefined,
        cand.isListingCreator
          ? undefined
          : {
              id: cand.id,
              price: cand.price,
              sellerId: cand.sellerId,
              stock: cand.stock,
              deliverySpeed: cand.deliverySpeed,
              shippingFee: cand.shippingFee,
            }
      );
    }
  }

  if (loading || !buyBox) return null;

  const winner = buyBox.winner;
  const isWinnerSeller = user?.role === "SELLER" && winner.sellerId === (user as any).sellerProfile?.id;

  return (
    <div className="space-y-4 my-6">
      {/* ================= Master Buy Box Winner Card ================= */}
      <div className="card p-5 border-2 border-emerald-500/30 bg-gradient-to-br from-white via-emerald-50/20 to-teal-50/30 dark:from-slate-900 dark:via-emerald-950/20 dark:to-slate-900 rounded-2xl shadow-glass-sm relative overflow-hidden">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2 flex-wrap mb-1.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-600 text-white shadow-xs">
                <Award size={13} className="fill-white" />
                <span>Buy Box Best Offer</span>
              </span>
              {buyBox.totalSellers > 1 && (
                <span className="text-[11px] font-semibold text-gray-500 bg-white border border-gray-200 px-2 py-0.5 rounded-full">
                  {buyBox.totalSellers} Verified Sellers Competing
                </span>
              )}
            </div>

            <div className="flex items-baseline gap-2">
              <span className="font-display font-bold text-2xl text-brand-blue">
                ₹{winner.price.toLocaleString("en-IN")}
              </span>
              {winner.shippingFee > 0 ? (
                <span className="text-xs text-gray-500">+ ₹{winner.shippingFee} delivery</span>
              ) : (
                <span className="text-xs font-bold text-emerald-700 bg-emerald-100/70 px-2 py-0.5 rounded-md">
                  FREE Delivery
                </span>
              )}
              {winner.savingsVsHighest != null && winner.savingsVsHighest > 0 && (
                <span className="text-xs font-semibold text-emerald-700">
                  (Save ₹{winner.savingsVsHighest.toLocaleString("en-IN")} vs competitors)
                </span>
              )}
            </div>

            <div className="mt-2.5 flex items-center gap-3 text-xs text-gray-700 flex-wrap">
              <span className="flex items-center gap-1 font-semibold text-gray-900">
                <Store size={14} className="text-brand-blue" />
                <span>Sold by: {winner.sellerName}</span>
              </span>
              <span className="text-emerald-700 font-bold flex items-center gap-1">
                <ShieldCheck size={14} />
                <span>★ {winner.sellerRating || 4.5}</span>
                {winner.trustBadgeTier === "TRUSTSEAL" && <BharathAssureMark size="xs" />}
              </span>
              <span className="flex items-center gap-1 text-gray-600 font-medium">
                <Truck size={14} className="text-gray-500" />
                <span>
                  {winner.deliverySpeed === "SAME_DAY"
                    ? "⚡ Guaranteed Same-Day Delivery"
                    : winner.deliverySpeed === "EXPRESS"
                    ? "🚀 Express 1-2 Day Dispatch"
                    : "Standard 3-5 Day Delivery"}
                </span>
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:items-end gap-2 w-full sm:w-auto">
            <span className="text-[11px] text-gray-500 font-medium">
              {winner.stock > 0 ? `In Stock (${winner.stock} available)` : "Backorder Available"}
            </span>
            <button
              onClick={() => handleAddCandidateToCart(winner)}
              className="btn-primary text-xs py-2 px-5 font-bold shadow-md flex items-center justify-center gap-1.5 bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-500 hover:to-teal-600 text-white border-0 cursor-pointer"
            >
              <ShoppingCart size={14} />
              <span>Buy from Best Seller (₹{winner.price.toLocaleString("en-IN")})</span>
            </button>
          </div>
        </div>

        {/* Competitor count pill */}
        {buyBox.otherOffers.length > 0 && (
          <div className="mt-4 pt-3 border-t border-emerald-500/20 flex items-center justify-between text-xs">
            <span className="text-gray-600 font-medium">
              Other sellers offering this item from <strong>₹{buyBox.lowestPrice.toLocaleString("en-IN")}</strong>
            </span>
            <button
              type="button"
              onClick={() => setShowOtherOffers(!showOtherOffers)}
              className="text-brand-blue hover:underline font-bold flex items-center gap-1 cursor-pointer"
            >
              <span>{showOtherOffers ? "Hide Other Sellers" : `View Other Sellers (${buyBox.otherOffers.length})`}</span>
              {showOtherOffers ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          </div>
        )}
      </div>

      {/* ================= Other Sellers Comparison Table ================= */}
      {showOtherOffers && buyBox.otherOffers.length > 0 && (
        <div className="card p-4 border border-gray-200 bg-white rounded-xl space-y-3 animate-in fade-in">
          <h4 className="font-bold text-xs uppercase tracking-wider text-gray-500">
            Compare Offers From Other Verified Sellers
          </h4>
          <div className="divide-y divide-gray-100">
            {buyBox.otherOffers.map((off) => (
              <div key={off.id} className="py-3 flex items-center justify-between gap-3 flex-wrap text-xs">
                <div>
                  <p className="font-bold text-gray-900 text-sm">
                    ₹{off.price.toLocaleString("en-IN")}
                    <span className="text-gray-400 font-normal text-xs ml-2">
                      (+₹{off.priceDifference} difference)
                    </span>
                  </p>
                  <p className="text-gray-600 mt-0.5">
                    Sold by <strong>{off.sellerName}</strong> &bull; ★ {off.sellerRating || 4.2} &bull;{" "}
                    {off.deliverySpeed} delivery
                  </p>
                  {off.warranty && <p className="text-[11px] text-gray-400 mt-0.5">{off.warranty}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-gray-500 font-medium">{off.stock} in stock</span>
                  <button
                    onClick={() => handleAddCandidateToCart(off)}
                    className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1 cursor-pointer"
                  >
                    <ShoppingCart size={13} />
                    <span>Add to Cart</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================= "Have one to sell? Sell yours on TechnoMart" ================= */}
      {user?.role === "SELLER" && (
        <div className="card p-4 border border-indigo-100 bg-indigo-50/40 rounded-xl flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h4 className="font-bold text-xs text-indigo-950 flex items-center gap-1.5">
              <Tag size={14} className="text-indigo-600" />
              <span>Have this product in stock? Sell yours on BharathMart</span>
            </h4>
            <p className="text-xs text-indigo-700/80 mt-0.5">
              List your offer against this canonical catalog listing without creating a duplicate product page.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowSellForm(!showSellForm)}
            className="btn-primary text-xs py-2 px-4 bg-indigo-600 hover:bg-indigo-700 text-white border-0 font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <PlusCircle size={14} />
            <span>{showSellForm ? "Close Form" : "List Your Offer"}</span>
          </button>
        </div>
      )}

      {/* Offer Submission Form Modal / Drawer */}
      {showSellForm && (
        <form onSubmit={handleCreateOffer} className="card p-5 border border-indigo-200 bg-white rounded-2xl shadow-lg space-y-3 animate-in fade-in">
          <div className="flex items-center justify-between pb-2 border-b border-gray-100">
            <h3 className="font-bold text-sm text-gray-900">
              List Your Competitive Offer on: "{product.name}"
            </h3>
            <button
              type="button"
              onClick={() => setShowSellForm(false)}
              className="text-gray-400 hover:text-gray-600 font-bold text-sm"
            >
              ✕
            </button>
          </div>

          {offerError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0 text-rose-600" />
              <span>{offerError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Your Selling Price (₹) *
              </label>
              <input
                type="number"
                required
                min="1"
                step="any"
                placeholder="e.g. 1499"
                value={offerForm.price}
                onChange={(e) => setOfferForm({ ...offerForm, price: e.target.value })}
                className="input-glass w-full text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                MRP / Compare Price (₹)
              </label>
              <input
                type="number"
                min="1"
                step="any"
                placeholder="e.g. 1999"
                value={offerForm.compareAtPrice}
                onChange={(e) => setOfferForm({ ...offerForm, compareAtPrice: e.target.value })}
                className="input-glass w-full text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Available Stock Count *</label>
              <input
                type="number"
                required
                min="0"
                placeholder="e.g. 25"
                value={offerForm.stock}
                onChange={(e) => setOfferForm({ ...offerForm, stock: e.target.value })}
                className="input-glass w-full text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Shipping Fee (₹)</label>
              <input
                type="number"
                min="0"
                placeholder="0 for Free Delivery"
                value={offerForm.shippingFee}
                onChange={(e) => setOfferForm({ ...offerForm, shippingFee: e.target.value })}
                className="input-glass w-full text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Delivery Speed Guarantee</label>
              <select
                value={offerForm.deliverySpeed}
                onChange={(e) => setOfferForm({ ...offerForm, deliverySpeed: e.target.value as any })}
                className="input-glass w-full text-sm"
              >
                <option value="STANDARD">Standard 3-5 Days</option>
                <option value="EXPRESS">Express 1-2 Days (+16 pts in Buy Box)</option>
                <option value="SAME_DAY">Same-Day Dispatch (+20 pts in Buy Box)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Condition</label>
              <select
                value={offerForm.condition}
                onChange={(e) => setOfferForm({ ...offerForm, condition: e.target.value as any })}
                className="input-glass w-full text-sm"
              >
                <option value="NEW">Brand New / Factory Sealed</option>
                <option value="REFURBISHED">Certified Refurbished</option>
                <option value="OPEN_BOX">Open Box</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Warranty Details</label>
            <input
              placeholder="e.g. 1 Year Manufacturer Warranty + 7 Days Replacement"
              value={offerForm.warranty}
              onChange={(e) => setOfferForm({ ...offerForm, warranty: e.target.value })}
              className="input-glass w-full text-sm"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowSellForm(false)}
              className="btn-secondary text-xs px-4 py-2"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingOffer}
              className="btn-primary text-xs px-5 py-2 font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
            >
              {submittingOffer ? "Auditing with AI..." : "Publish Offer to Buy Box"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

