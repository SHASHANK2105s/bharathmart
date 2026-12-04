import React, { useRef, useState } from "react";
import { api } from "../../api/client";
import { AccountType, PriceSlab } from "../../types";

export type AutoFilledFields = {
  name?: string;
  description?: string;
  priceFixed?: number;
  priceMin?: number;
  priceMax?: number;
  moq?: number;
  stock?: number;
  hsnCode?: string;
  gstRatePercent?: number;
  priceSlabs?: PriceSlab[];
};

type ExtractResponse = {
  sourceType: "pdf" | "docx" | "pptx" | "xlsx" | "csv" | "txt" | "rtf" | "image";
  fields: AutoFilledFields;
  matchedCount: number;
  rawTextPreview: string;
  warning?: string;
};

type Props = {
  storeType: AccountType;
  onApply: (fields: AutoFilledFields) => void;
};

const SOURCE_LABEL: Record<ExtractResponse["sourceType"], string> = {
  pdf: "PDF",
  docx: "Word document",
  pptx: "PowerPoint",
  xlsx: "spreadsheet",
  csv: "CSV",
  txt: "text file",
  rtf: "RTF document",
  image: "image (via OCR)",
};

const FIELD_LABEL: Record<keyof AutoFilledFields, string> = {
  name: "Product name",
  description: "Description",
  priceFixed: "Price",
  priceMin: "Min price",
  priceMax: "Max price",
  moq: "MOQ",
  stock: "Stock quantity",
  hsnCode: "HSN/SAC code",
  gstRatePercent: "GST rate",
  priceSlabs: "Bulk price breaks",
};

// AI Auto-Fill: lets the seller upload a spec sheet / vendor quote /
// catalog page (PDF, Word, Excel/CSV, plain text, or a photo of a printed
// spec sheet) and have the "Add New Product" form pre-filled from it,
// instead of retyping everything by hand. Mirrors BulkUploadPanel.tsx's
// upload UX, but fills the single-product form in place rather than
// creating rows directly — the seller still reviews and submits normally.
export default function AIAutoFillProduct({ storeType, onApply }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExtractResponse | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setError(null);
    setResult(null);
    setLoading(true);
    try {
      const body = new FormData();
      // Multiple files supported — e.g. a photo per page of a multi-page
      // vendor quote/catalog. The backend merges their text before
      // extracting fields.
      Array.from(files).forEach((file) => body.append("document", file));
      const res = await api.post<ExtractResponse>("/ai-autofill/extract", body);
      setResult(res.data);
      if (res.data.matchedCount > 0) {
        onApply(res.data.fields);
      }
    } catch (err: any) {
      const status = err?.response?.status;
      const serverMessage = err?.response?.data?.error;
      if (serverMessage) {
        setError(serverMessage);
      } else if (!err?.response) {
        // No `response` object at all means the request never got back an
        // HTTP response — server down, wrong API URL, CORS block, etc.
        setError("Couldn't reach the server. Make sure the backend is running, then try again.");
      } else if (status === 404) {
        // The route exists in code but a 404 means the running backend
        // process hasn't picked it up yet (needs a restart / npm install).
        setError("AI Auto-Fill endpoint not found (404) — the backend server may need to be restarted.");
      } else {
        setError(`Couldn't read that file (server returned ${status}) — try a different one.`);
      }
    } finally {
      setLoading(false);
      e.target.value = "";
    }
  }

  const filledFieldEntries = result
    ? (Object.entries(result.fields) as [keyof AutoFilledFields, unknown][]).filter(
        ([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0)
      )
    : [];

  return (
    <div className="rounded-2xl border border-dashed border-brand-blue/30 bg-brand-blue/5 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-brand-text dark:text-dark-text">✨ AI Auto-Fill</p>
          <p className="text-[11px] text-brand-text/60">
            Upload a spec sheet, vendor quote, or catalog page (PDF, Word, PowerPoint, Excel/CSV, RTF, or a photo —
            multiple photos OK for a multi-page quote, up to 100MB per file) and we'll fill in
            {storeType === "B2B" ? " price, MOQ, HSN/GST" : " price, stock, HSN/GST"} below automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={loading}
          className="btn-secondary text-xs shrink-0 whitespace-nowrap"
        >
          {loading ? "Reading…" : "Upload file"}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.docx,.pptx,.xlsx,.xls,.csv,.txt,.rtf,image/jpeg,image/png,image/webp,image/gif"
          multiple
          className="hidden"
          onChange={handleFile}
        />
      </div>

      {error && <p className="text-brand-red text-xs">{error}</p>}

      {result && !error && (
        <div className="text-xs bg-white/60 rounded-xl p-2.5 space-y-1.5">
          {result.matchedCount > 0 ? (
            <>
              <p className="text-brand-text/80">
                Filled <span className="font-semibold">{result.matchedCount}</span> field
                {result.matchedCount === 1 ? "" : "s"} from your {SOURCE_LABEL[result.sourceType]} — please review
                before submitting.
              </p>
              {/* BUG FIX: `warning` used to only render in the matchedCount===0
                  branch below. With multi-file upload, the backend can now
                  report a *partial* failure here too (e.g. 2 of 3 uploaded
                  photos read fine, 1 didn't) — that message was silently
                  dropped, leaving the seller unaware one of their files was
                  skipped. */}
              {result.warning && <p className="text-amber-600 text-[11px]">{result.warning}</p>}
              <div className="flex flex-wrap gap-1.5">
                {filledFieldEntries.map(([key]) => (
                  <span
                    key={key}
                    className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue"
                  >
                    {FIELD_LABEL[key]}
                  </span>
                ))}
              </div>
            </>
          ) : (
            <p className="text-brand-text/60">{result.warning ?? "Couldn't detect any product details in that file."}</p>
          )}
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className="text-brand-blue underline text-[11px]"
          >
            {showPreview ? "Hide" : "Show"} extracted text
          </button>
          {showPreview && (
            <pre className="whitespace-pre-wrap text-[10px] text-brand-text/60 bg-white/70 rounded-lg p-2 max-h-40 overflow-y-auto">
              {result.rawTextPreview}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
