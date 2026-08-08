import { Link } from "react-router-dom";
import { GitCompare, X } from "lucide-react";
import { useCompareStore } from "../store/compareStore";

export default function Compare() {
  const { items, remove, clear } = useCompareStore();

  const specKeys = Array.from(
    new Set(items.flatMap((p) => (p.specs ? Object.keys(p.specs) : [])))
  );

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="font-display font-bold text-2xl flex items-center gap-2">
          <GitCompare className="text-brand-blue" size={22} /> Compare Products
        </h1>
        {items.length > 0 && (
          <button onClick={clear} className="text-sm text-gray-400 hover:text-brand-red">
            Clear all
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="text-center text-gray-400 py-16">
          No products selected — tap the compare icon on any product card to add up to 4 here.
        </div>
      ) : (
        <div className="card p-4 overflow-x-auto">
          <table className="w-full border-collapse text-sm min-w-[600px]">
            <thead>
              <tr>
                <th className="w-32"></th>
                {items.map((p) => (
                  <th key={p.id} className="p-3 text-left align-top">
                    <div className="bg-white/60 backdrop-blur-sm border border-white/50 rounded-xl p-3 relative">
                      <button
                        onClick={() => remove(p.id)}
                        className="absolute top-2 right-2 text-gray-300 hover:text-brand-red"
                      >
                        <X size={16} />
                      </button>
                      <Link to={`/products/${p.id}`} className="font-semibold hover:text-brand-blue block pr-5">
                        {p.name}
                      </Link>
                      {p.seller && <p className="text-xs text-gray-500 mt-1">{p.seller.companyName}</p>}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-white/40">
                <td className="p-3 font-medium text-gray-500">Price</td>
                {items.map((p) => (
                  <td key={p.id} className="p-3 text-brand-blue font-bold">
                    {p.priceMin && p.priceMax ? `₹${p.priceMin} – ₹${p.priceMax}` : "On request"}
                  </td>
                ))}
              </tr>
              <tr className="border-t border-white/40 bg-white/40 backdrop-blur-sm">
                <td className="p-3 font-medium text-gray-500">MOQ</td>
                {items.map((p) => (
                  <td key={p.id} className="p-3">
                    {p.moq ? `${p.moq} units` : "—"}
                  </td>
                ))}
              </tr>
              <tr className="border-t border-white/40">
                <td className="p-3 font-medium text-gray-500">Category</td>
                {items.map((p) => (
                  <td key={p.id} className="p-3">
                    {p.category?.name ?? "—"}
                  </td>
                ))}
              </tr>
              {specKeys.map((key, i) => (
                <tr key={key} className={`border-t border-white/40 ${i % 2 === 0 ? "bg-white/40 backdrop-blur-sm" : ""}`}>
                  <td className="p-3 font-medium text-gray-500 capitalize">{key}</td>
                  {items.map((p) => (
                    <td key={p.id} className="p-3">
                      {p.specs?.[key] ?? "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
