import { Link } from "react-router-dom";
import { GitCompare } from "lucide-react";
import { useCompareStore } from "../store/compareStore";

export default function CompareBar() {
  const { items, clear } = useCompareStore();
  if (items.length === 0) return null;

  return (
    <div className="fixed bottom-20 md:bottom-4 left-1/2 -translate-x-1/2 bg-brand-text/75 backdrop-blur-lg text-white rounded-full ring-1 ring-white/20 shadow-glass-lg px-5 py-3 flex items-center gap-4 z-40 max-w-[90vw]">
      <GitCompare size={18} className="text-brand-yellow" />
      <span className="text-sm font-medium">{items.length} selected to compare</span>
      <Link
        to="/compare"
        className="bg-hero-gradient text-white text-xs font-semibold px-3 py-1.5 rounded-full ring-1 ring-white/30 hover:brightness-110 hover:-translate-y-0.5 transition-all duration-200"
      >
        Compare
      </Link>
      <button onClick={clear} className="text-gray-300 hover:text-white text-xs">
        Clear
      </button>
    </div>
  );
}
