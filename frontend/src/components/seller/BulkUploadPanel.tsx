import { useState } from "react";
import { Download, UploadCloud } from "lucide-react";
import { api } from "../../api/client";

type BulkResult = {
  totalRows: number;
  successCount: number;
  errorCount: number;
  errors: { row: number; message: string }[];
};

export default function BulkUploadPanel({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [error, setError] = useState("");

  async function handleFile(file: File) {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await api.post<BulkResult>("/bulk-upload/products", body);
      setResult(res.data);
      onDone();
    } catch {
      setError("Bulk upload failed. Make sure the file is .csv, .xlsx, or .xls and follows the template columns.");
    } finally {
      setBusy(false);
    }
  }

  async function downloadTemplate() {
    const res = await api.get("/bulk-upload/template", { responseType: "blob" });
    const url = URL.createObjectURL(new Blob([res.data]));
    const a = document.createElement("a");
    a.href = url;
    a.download = "bharathmart_catalog_template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="card p-5 space-y-3">
      <h3 className="font-semibold text-sm">Bulk Upload Products (CSV / Excel)</h3>
      <p className="text-xs text-gray-500 dark:text-dark-textMuted">
        Upload many products at once from a spreadsheet. Each row becomes a product in the moderation queue,
        same as adding one manually. The <span className="font-medium">category</span> column is optional — leave
        it blank or type any new category name (e.g. "Packing Machines") and it'll be created automatically.
      </p>

      <button onClick={downloadTemplate} type="button" className="btn-secondary text-xs inline-flex items-center gap-1.5">
        <Download size={14} /> Download template
      </button>

      <label className="btn-primary text-sm cursor-pointer inline-flex items-center gap-1.5 w-fit">
        <UploadCloud size={15} />
        {busy ? "Uploading…" : "Upload spreadsheet"}
        <input
          type="file"
          accept=".csv,.xlsx,.xls"
          className="hidden"
          disabled={busy}
          onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
        />
      </label>

      {error && <p className="text-brand-red text-xs">{error}</p>}

      {result && (
        <div className="text-xs bg-white/50 backdrop-blur-sm border border-white/40 rounded-xl p-3 space-y-1">
          <p>
            <span className="font-semibold">{result.successCount}</span> of {result.totalRows} rows added
            {result.errorCount > 0 && (
              <span className="text-brand-red"> — {result.errorCount} row(s) failed</span>
            )}
          </p>
          {result.errors.length > 0 && (
            <ul className="list-disc pl-4 max-h-32 overflow-y-auto text-gray-500 dark:text-dark-textMuted">
              {result.errors.map((e) => (
                <li key={e.row}>
                  Row {e.row}: {e.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
