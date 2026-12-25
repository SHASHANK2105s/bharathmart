import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { X, UploadCloud, Camera, Clock, Bookmark, Loader2, Heart } from "lucide-react";
import { api } from "../api/client";
import { Product } from "../types";
import {
  addVisualSearchHistory,
  getVisualSearchHistory,
  getSavedVisualProducts,
  toggleSavedVisualProduct,
  VisualSearchHistoryEntry,
  SavedVisualProduct,
} from "../utils/visualSearch";

type Tab = "search" | "history" | "saved";

function fileToThumbnail(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function VisualSearchModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("search");
  const [dragOver, setDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [results, setResults] = useState<Product[]>([]);
  const [keywords, setKeywords] = useState<string[]>([]);
  const [history, setHistory] = useState<VisualSearchHistoryEntry[]>([]);
  const [saved, setSaved] = useState<SavedVisualProduct[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  // Both are now async (backend-backed once logged in — see
  // utils/visualSearch.ts) so they're loaded here rather than read
  // synchronously at useState-init time.
  useEffect(() => {
    getVisualSearchHistory().then(setHistory);
    getSavedVisualProducts().then(setSaved);
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function runSearch(file: File) {
    setLoading(true);
    setError("");
    try {
      const thumbnail = await fileToThumbnail(file);
      setPreview(thumbnail);

      const formData = new FormData();
      formData.append("image", file);
      // Don't set Content-Type manually here — axios needs to generate its
      // own multipart boundary from the FormData instance. A hardcoded
      // "multipart/form-data" header has no boundary parameter, which
      // breaks server-side multipart parsing (multer/busboy can't find the
      // part separator and the upload fails).
      const res = await api.post("/search/visual", formData);
      setResults(res.data.products ?? []);
      setKeywords(res.data.matchedKeywords ?? []);
      const entry = await addVisualSearchHistory({ filename: file.name, keywords: res.data.matchedKeywords ?? [], thumbnail });
      setHistory([entry, ...history]);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Couldn't process that image. Try another one.");
    } finally {
      setLoading(false);
    }
  }

  function handleFiles(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please upload an image file.");
      return;
    }
    runSearch(file);
  }

  async function toggleSave(p: Product) {
    const currentlySaved = saved.some((s) => s.id === p.id);
    const nowSaved = await toggleSavedVisualProduct(p, currentlySaved);
    setSaved((prev) =>
      nowSaved
        ? [{ id: p.id, name: p.name, imageUrl: p.images?.[0], savedAt: new Date().toISOString() }, ...prev]
        : prev.filter((s) => s.id !== p.id)
    );
  }

  function viewAllResults() {
    navigate(`/search?q=${encodeURIComponent(keywords.join(" "))}`);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start md:items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="BharathMart Lens Visual Search"
        className="bg-white dark:bg-dark-surface2 rounded-3xl w-full max-w-2xl max-h-[85vh] overflow-hidden shadow-glass-lg flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <Camera size={18} className="text-brand-blue" />
            <h3 className="font-semibold text-sm">BharathMart Lens — Visual Search</h3>
          </div>
          <button type="button" aria-label="Close visual search" onClick={onClose} className="icon-btn-glass text-gray-400 hover:text-brand-red">
            <X size={16} />
          </button>
        </div>

        <div className="flex gap-2 px-5 pt-4">
          {([
            ["search", "Search", Camera],
            ["history", "Search History", Clock],
            ["saved", "Saved Products", Bookmark],
          ] as const).map(([key, label, Icon]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`flex items-center gap-1.5 ${tab === key ? "tab-glass-active" : "tab-glass"}`}
            >
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tab === "search" && (
            <div>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  handleFiles(e.dataTransfer.files);
                }}
                onClick={() => inputRef.current?.click()}
                className={`rounded-2xl border-2 border-dashed p-8 text-center cursor-pointer transition-colors ${
                  dragOver ? "border-brand-blue bg-brand-blue/5" : "border-gray-200 dark:border-dark-border hover:border-brand-blue/50"
                }`}
              >
                <input
                  ref={inputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => handleFiles(e.target.files)}
                />
                {preview ? (
                  <img src={preview} alt="Uploaded" className="max-h-40 mx-auto rounded-xl object-contain" />
                ) : (
                  <>
                    <UploadCloud size={28} className="mx-auto text-gray-300 mb-2" />
                    <p className="text-sm text-gray-500 dark:text-dark-textMuted">Drag & drop an image here, or click to upload</p>
                    <p className="text-xs text-gray-400 mt-1">JPEG, PNG, WEBP or GIF — up to 10MB</p>
                  </>
                )}
              </div>

              {error && <p className="text-brand-red text-xs mt-3">{error}</p>}

              {loading && (
                <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-dark-textMuted mt-4">
                  <Loader2 size={16} className="animate-spin" /> Finding matching products…
                </div>
              )}

              {!loading && results.length > 0 && (
                <div className="mt-5">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-xs text-gray-500 dark:text-dark-textMuted">{results.length} matching products found</p>
                    <button onClick={viewAllResults} className="text-xs font-semibold text-brand-blue hover:underline">
                      View all in Search Results
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {results.slice(0, 9).map((p) => (
                      <div key={p.id} className="card p-2 relative">
                        <button
                          onClick={() => toggleSave(p)}
                          className="absolute top-1.5 right-1.5 icon-btn-glass w-6 h-6 flex items-center justify-center"
                        >
                          <Heart size={12} fill={saved.some((s) => s.id === p.id) ? "#E5484D" : "none"} color="#E5484D" />
                        </button>
                        <div className="aspect-square rounded-xl overflow-hidden bg-gray-50 dark:bg-dark-surface mb-1.5">
                          {p.images?.[0] && <img src={p.images[0]} alt={p.name} className="w-full h-full object-cover" />}
                        </div>
                        <p className="text-[11px] font-medium line-clamp-2">{p.name}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "history" && (
            <div className="space-y-2">
              {history.length === 0 && <p className="text-sm text-gray-400">No visual searches yet.</p>}
              {history.map((h) => (
                <div key={h.id} className="flex items-center gap-3 card p-2.5">
                  {h.thumbnail && <img src={h.thumbnail} alt="" className="w-10 h-10 rounded-lg object-cover shrink-0" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium truncate">{h.filename}</p>
                    <p className="text-[11px] text-gray-400">{new Date(h.timestamp).toLocaleString()}</p>
                  </div>
                  {h.keywords.length > 0 && (
                    <button
                      onClick={() => {
                        navigate(`/search?q=${encodeURIComponent(h.keywords.join(" "))}`);
                        onClose();
                      }}
                      className="text-xs font-semibold text-brand-blue hover:underline shrink-0"
                    >
                      Search again
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === "saved" && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {saved.length === 0 && <p className="text-sm text-gray-400 col-span-full">No saved products yet.</p>}
              {saved.map((p) => (
                <div key={p.id} className="card p-2">
                  <div className="aspect-square rounded-xl overflow-hidden bg-gray-50 dark:bg-dark-surface mb-1.5">
                    {p.imageUrl && <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover" />}
                  </div>
                  <p className="text-[11px] font-medium line-clamp-2">{p.name}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
