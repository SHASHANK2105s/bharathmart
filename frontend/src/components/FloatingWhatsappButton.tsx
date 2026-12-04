import { useState } from "react";
import { MessageCircle, Phone, FileText, X, Sparkles, CheckCircle2 } from "lucide-react";
import { Link } from "react-router-dom";

// Official WhatsApp inquiry hotline (+91 98432 62378) and Direct Phone (+91 98432 36055)
const DEFAULT_SUPPORT_NUMBER = "9843262378";
const DIRECT_CALL_NUMBER = "+919843262378";

const SUPPORT_NUMBER = (import.meta.env.VITE_SUPPORT_WHATSAPP_NUMBER as string | undefined) || DEFAULT_SUPPORT_NUMBER;

const SUPPORT_MESSAGE = "Hi BharathMart / Technopac, I am inquiring about machinery pricing, availability, and technical specifications.";

export default function FloatingWhatsappButton() {
  const [panelOpen, setPanelOpen] = useState(false);

  if (!SUPPORT_NUMBER) return null;

  const whatsappHref = `https://wa.me/91${SUPPORT_NUMBER}?text=${encodeURIComponent(SUPPORT_MESSAGE)}`;

  return (
    <div className="fixed bottom-20 sm:bottom-6 right-4 sm:right-6 z-40 flex flex-col items-end">
      {/* Expandable Concierge Panel */}
      {panelOpen && (
        <div className="mb-3 w-72 sm:w-80 bg-slate-950/95 backdrop-blur-2xl border border-emerald-500/30 rounded-2xl shadow-[0_12px_40px_rgba(0,0,0,0.8)] overflow-hidden text-slate-100 animate-fade-in-up">
          {/* Header */}
          <div className="bg-gradient-to-r from-emerald-600 to-teal-700 p-3.5 flex items-center justify-between text-white">
            <div className="flex items-center gap-2">
              <div className="relative">
                <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center">
                  <MessageCircle size={18} fill="white" />
                </div>
                <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-300 border-2 border-emerald-700 rounded-full animate-pulse" />
              </div>
              <div>
                <div className="font-bold text-xs sm:text-sm leading-tight">Direct Sourcing Concierge</div>
                <div className="text-[10px] text-emerald-100 flex items-center gap-1">
                  <span>🟢 Engineers Live</span> • <span>Fast Response</span>
                </div>
              </div>
            </div>
            <button
              onClick={() => setPanelOpen(false)}
              className="w-6 h-6 rounded-lg bg-black/20 hover:bg-black/40 flex items-center justify-center transition"
              aria-label="Close"
            >
              <X size={14} />
            </button>
          </div>

          {/* Quick Actions for Non-Technical Users */}
          <div className="p-3.5 space-y-2.5 text-xs">
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Need quick guidance or bulk machinery quotation? Speak directly with our engineering team:
            </p>

            {/* WhatsApp Button */}
            <a
              href={whatsappHref}
              target="_blank"
              rel="noreferrer"
              onClick={() => setPanelOpen(false)}
              className="flex items-center gap-2.5 w-full py-2.5 px-3 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-white font-bold transition shadow-md shadow-[#25D366]/20 active:scale-95"
            >
              <MessageCircle size={16} fill="white" />
              <span className="flex-1 text-left">Chat on WhatsApp</span>
              <span className="text-[10px] bg-black/20 px-1.5 py-0.5 rounded font-mono">Instant</span>
            </a>

            {/* Direct Call Button */}
            <a
              href={`tel:${DIRECT_CALL_NUMBER}`}
              className="flex items-center gap-2.5 w-full py-2.5 px-3 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 font-bold transition active:scale-95"
            >
              <Phone size={15} />
              <span className="flex-1 text-left">Direct Phone Call</span>
              <span className="text-[10px] text-blue-400 font-mono">+91 98432 62378</span>
            </a>

            {/* Post RFQ Button */}
            <Link
              to="/post-requirement"
              onClick={() => setPanelOpen(false)}
              className="flex items-center gap-2.5 w-full py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-slate-200 font-semibold transition"
            >
              <FileText size={15} className="text-amber-400" />
              <span className="flex-1 text-left">Request Formal Quotation</span>
              <span className="text-[10px] text-amber-400 font-bold">1-Click</span>
            </Link>

            {/* Vernacular Language Reassurance */}
            <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[10px] text-slate-400">
              <span className="flex items-center gap-1 text-emerald-400">
                <CheckCircle2 size={11} /> 100% Free Consultation
              </span>
              <span>தமிழ் • हिन्दी • English</span>
            </div>
          </div>
        </div>
      )}

      {/* Main Floating Trigger Button */}
      <button
        onClick={() => setPanelOpen((o) => !o)}
        aria-label="Toggle WhatsApp & Direct Support Menu"
        title="Quick Help & WhatsApp (+91 98432 62378)"
        className="group relative flex items-center justify-center w-14 h-14 rounded-full bg-[#25D366] text-white shadow-[0_6px_25px_rgba(37,211,102,0.5)] ring-2 ring-white/30 hover:scale-105 active:scale-95 transition-all duration-200"
      >
        <span className="absolute -top-1 -right-1 flex h-4 w-4">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-4 w-4 bg-emerald-500 border border-white text-[8px] font-bold text-white items-center justify-center">
            1
          </span>
        </span>
        <MessageCircle size={26} fill="white" className="text-[#25D366]" />
      </button>
    </div>
  );
}
