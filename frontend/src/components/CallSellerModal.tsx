import React, { useState } from "react";
import { Phone, Copy, Check, MessageCircle, X, ShieldCheck, MapPin, Building2, Clock } from "lucide-react";

export interface CallSellerModalProps {
  isOpen: boolean;
  onClose: () => void;
  sellerName?: string;
  sellerCity?: string;
  sellerState?: string;
  phoneNumber: string;
  whatsappNumber?: string | null;
  productName?: string;
  productImage?: string;
}

export default function CallSellerModal({
  isOpen,
  onClose,
  sellerName = "Verified Supplier",
  sellerCity,
  sellerState,
  phoneNumber,
  whatsappNumber,
  productName,
  productImage,
}: CallSellerModalProps) {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const locationText = [sellerCity, sellerState].filter(Boolean).join(", ") || "India";
  const cleanPhone = phoneNumber.replace(/[^\d+]/g, "");

  function handleCopy() {
    navigator.clipboard.writeText(phoneNumber).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  }

  const whatsappUrl = whatsappNumber
    ? `https://wa.me/${whatsappNumber.replace(/[^0-9]/g, "")}?text=${encodeURIComponent(
        productName
          ? `Hello ${sellerName}, I am interested in ${productName} on BharathMart. Please share details.`
          : `Hello ${sellerName}, I found your profile on BharathMart and would like to connect.`
      )}`
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/65 backdrop-blur-xs transition-opacity animate-in fade-in duration-200">
      <div className="relative max-w-md w-full bg-white rounded-2xl shadow-2xl border border-gray-100 overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Top Header */}
        <div className="p-4 sm:p-5 bg-gradient-to-r from-teal-700 via-teal-800 to-emerald-900 text-white relative">
          <button
            onClick={onClose}
            className="absolute top-3.5 right-3.5 text-white/80 hover:text-white hover:bg-white/10 p-1.5 rounded-full transition-colors cursor-pointer"
            title="Close"
          >
            <X size={20} strokeWidth={2.5} />
          </button>

          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-white/15 backdrop-blur-xs flex items-center justify-center text-white shrink-0 shadow-inner">
              <Phone size={24} className="animate-pulse" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-teal-200">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                Verified Supplier Contact
              </div>
              <h2 className="text-lg sm:text-xl font-extrabold leading-tight">
                Call Supplier Directly
              </h2>
            </div>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-5 sm:p-6 space-y-4">
          {/* Supplier Name and Location */}
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-gray-100">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-gray-500 mb-0.5">
                <Building2 size={13} className="text-gray-400 shrink-0" />
                <span>Supplier Business</span>
              </div>
              <h3 className="font-bold text-gray-900 text-base sm:text-lg truncate">
                {sellerName}
              </h3>
              <div className="flex items-center gap-1.5 text-xs text-gray-500 mt-1">
                <MapPin size={13} className="text-teal-600 shrink-0" />
                <span className="truncate">{locationText}</span>
                <span className="text-gray-300">•</span>
                <span className="text-emerald-700 font-semibold">100% Response Rate</span>
              </div>
            </div>

            {productImage && (
              <div className="w-14 h-14 bg-gray-50 rounded-xl overflow-hidden border border-gray-100 shrink-0 p-1 flex items-center justify-center">
                <img src={productImage} alt={productName || "Product"} className="w-full h-full object-contain" />
              </div>
            )}
          </div>

          {/* Large Prominent Phone Number Card (IndiaMART Desktop Style) */}
          <div className="bg-gradient-to-br from-teal-50 via-emerald-50/50 to-teal-50/20 border-2 border-teal-600/40 rounded-2xl p-4 sm:p-5 text-center shadow-xs">
            <div className="text-xs font-bold text-teal-800 uppercase tracking-wider mb-1.5">
              Dial from your mobile phone:
            </div>

            <div className="text-2xl sm:text-3xl font-black text-gray-900 tracking-wider font-mono my-2 select-all">
              {phoneNumber}
            </div>

            {/* Action Buttons: Copy Number + Call on Mobile */}
            <div className="flex items-center justify-center gap-2.5 mt-3 pt-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 bg-teal-800 hover:bg-teal-900 active:scale-95 text-white font-bold text-xs sm:text-sm py-2 px-4 rounded-xl transition-all shadow-sm cursor-pointer"
              >
                {copied ? <Check size={16} strokeWidth={3} className="text-emerald-300" /> : <Copy size={16} />}
                <span>{copied ? "Copied to Clipboard!" : "Copy Number"}</span>
              </button>

              <a
                href={`tel:${cleanPhone}`}
                className="inline-flex items-center gap-1.5 bg-white hover:bg-gray-50 active:scale-95 text-teal-900 border border-teal-300 font-bold text-xs sm:text-sm py-2 px-3.5 rounded-xl transition-all shadow-2xs"
                title="Direct click to call on mobile or VoIP"
              >
                <Phone size={15} />
                <span>Call Now</span>
              </a>
            </div>
          </div>

          {/* Desktop Instruction Banner */}
          <div className="p-3 bg-gray-50 rounded-xl border border-gray-200/80 text-xs text-gray-600 leading-relaxed space-y-1">
            <div className="flex items-start gap-2">
              <span className="text-base leading-none">📱</span>
              <div>
                <strong>Desktop Tip:</strong> Pick up your mobile phone and dial the number shown above to connect directly with <strong>{sellerName}</strong>.
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-gray-500 pt-1 pl-6">
              <Clock size={12} className="text-gray-400" />
              <span>Recommended Calling Hours: <strong>Mon – Sat, 9:00 AM – 8:00 PM IST</strong></span>
            </div>
          </div>

          {/* WhatsApp Direct Option if Available */}
          {whatsappUrl && (
            <div className="pt-1">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 bg-[#25D366] hover:bg-[#20ba59] text-white font-bold py-2.5 px-4 rounded-xl text-sm transition-all shadow-xs cursor-pointer"
              >
                <MessageCircle size={17} />
                <span>Or Chat with Seller on WhatsApp</span>
              </a>
            </div>
          )}

          {/* Zero Fraud Trust Note */}
          <div className="flex items-center gap-2 text-[11px] text-gray-500 justify-center pt-1 border-t border-gray-100">
            <ShieldCheck size={14} className="text-emerald-600 shrink-0" />
            <span>BharathMart 100% Escrow Protection covers all transactions</span>
          </div>

          {/* Done Button */}
          <button
            type="button"
            onClick={onClose}
            className="w-full bg-gray-900 hover:bg-black text-white font-bold py-2.5 rounded-xl text-xs sm:text-sm transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
