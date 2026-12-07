import { useEffect, useState } from "react";
import { Coins, DatabaseBackup, Download, ShieldAlert } from "lucide-react";
import { api } from "../../api/client";
import { Pill, StatusBadge, TextAction } from "./shared";

export default function BackupsExportsCostTab() {
  const [subTab, setSubTab] = useState<"backups" | "exports" | "cost" | "security">("backups");
  const [backups, setBackups] = useState<any[]>([]);
  const [exportsList, setExportsList] = useState<any[]>([]);
  const [costData, setCostData] = useState<any>(null);
  const [securityEvents, setSecurityEvents] = useState<any[]>([]);
  const [qualityIssues, setQualityIssues] = useState<any[]>([]);
  const [exportEntity, setExportEntity] = useState("ORDERS");
  const [exportFormat, setExportFormat] = useState("CSV");
  const [busy, setBusy] = useState(false);

  async function load() {
    const [bRes, eRes, cRes, sRes, qRes] = await Promise.all([
      api.get("/admin/v3/backups").catch(() => ({ data: [] })),
      api.get("/exports").catch(() => ({ data: [] })),
      api.get("/admin/v3/cost-ops").catch(() => ({ data: null })),
      api.get("/admin/v3/security-events").catch(() => ({ data: [] })),
      api.get("/admin/v3/data-quality").catch(() => ({ data: [] })),
    ]);
    setBackups(bRes.data || []);
    setExportsList(eRes.data || []);
    setCostData(cRes.data);
    setSecurityEvents(sRes.data || []);
    setQualityIssues(qRes.data || []);
  }

  useEffect(() => {
    load();
  }, []);

  async function runBackup(backupType: "FULL_DB" | "CONFIG_SNAPSHOT" | "UPLOADS_ARCHIVE") {
    setBusy(true);
    try {
      await api.post("/admin/v3/backups", { backupType, retentionDays: 14 });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function pruneBackups() {
    setBusy(true);
    try {
      await api.post("/admin/v3/backups/prune");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function testRestore(id: string) {
    setBusy(true);
    try {
      await api.post(`/admin/v3/backups/${id}/test-restore`);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function generateExport() {
    setBusy(true);
    try {
      await api.post("/exports", { entityType: exportEntity, format: exportFormat });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function downloadExport(id: string, fileName: string) {
    const res = await api.get(`/exports/${id}/download`, { responseType: "blob" });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName || "export";
    a.click();
    window.URL.revokeObjectURL(url);
  }

  async function runQualityScan() {
    setBusy(true);
    try {
      await api.post("/admin/v3/data-quality/scan");
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setSubTab("backups")} className={subTab === "backups" ? "tab-glass-active" : "tab-glass"}>Backups &amp; DR</button>
        <button onClick={() => setSubTab("exports")} className={subTab === "exports" ? "tab-glass-active" : "tab-glass"}>Data Exports</button>
        <button onClick={() => setSubTab("cost")} className={subTab === "cost" ? "tab-glass-active" : "tab-glass"}>Cost &amp; Resources</button>
        <button onClick={() => setSubTab("security")} className={subTab === "security" ? "tab-glass-active" : "tab-glass"}>Security &amp; Data Quality</button>
      </div>

      {subTab === "backups" && (
        <div className="space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <h3 className="font-semibold text-sm flex items-center gap-2"><DatabaseBackup size={16} /> Disaster Recovery &amp; Restore Verification</h3>
            <div className="flex flex-wrap gap-2">
              <Pill variant="outline" disabled={busy} onClick={() => runBackup("CONFIG_SNAPSHOT")}>Backup Config</Pill>
              <Pill variant="outline" disabled={busy} onClick={() => runBackup("UPLOADS_ARCHIVE")}>Backup Uploads Manifest</Pill>
              <Pill variant="primary" disabled={busy} onClick={() => runBackup("FULL_DB")}>Backup Full Database</Pill>
              <Pill variant="outline" disabled={busy} onClick={pruneBackups}>Prune Expired</Pill>
            </div>
          </div>
          {backups.map((b) => (
            <div key={b.id} className="card p-3 flex flex-wrap justify-between items-center gap-2 text-xs">
              <div>
                <span className="font-mono font-semibold">{b.backupType}</span> · {(b.sizeBytes / 1024).toFixed(1)} KB · SHA-256: <span className="font-mono">{b.sha256?.slice(0, 12)}...</span>
                {b.encrypted && <span className="ml-2 text-emerald-600 font-semibold">AES-256-GCM</span>}
                {b.offsiteTarget && <span className="ml-2 text-gray-400">Offsite: {b.offsiteTarget}</span>}
                {b.restoreTestDetails && <p className="text-gray-500 mt-0.5">{b.restoreTestDetails}</p>}
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge label={b.restoreTestStatus || b.status} className={b.status === "VERIFIED" ? "bg-green-100 text-green-700" : b.status === "FAILED" ? "bg-red-100 text-red-700" : "bg-blue-100 text-blue-700"} />
                {b.status !== "FAILED" && <TextAction variant="outline" onClick={() => testRestore(b.id)}>Test Restore</TextAction>}
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === "exports" && (
        <div className="space-y-4">
          <div className="card p-4 flex flex-wrap gap-2 items-center">
            <select value={exportEntity} onChange={(e) => setExportEntity(e.target.value)} className="input-glass text-xs">
              {["PRODUCTS", "SELLERS", "BUYERS", "ORDERS", "PAYMENTS", "SETTLEMENTS", "RFQS", "QUOTATIONS", "INVENTORY", "REVIEWS", "SUPPORT_TICKETS", "ANALYTICS", "FINANCIAL_LEDGER", "CREDIT_NOTES", "RETURNS", "DISPUTES"].map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <select value={exportFormat} onChange={(e) => setExportFormat(e.target.value)} className="input-glass text-xs">
              <option value="CSV">CSV</option>
              <option value="XLSX">XLSX</option>
              <option value="PDF">PDF</option>
            </select>
            <Pill variant="primary" disabled={busy} onClick={generateExport}>Generate Authorized Export</Pill>
          </div>
          {exportsList.map((ex) => (
            <div key={ex.id} className="card p-3 flex justify-between items-center text-xs">
              <span><strong>{ex.entityType}</strong> ({ex.format}) · {ex.rowCount} rows · Expires {ex.expiresAt ? new Date(ex.expiresAt).toLocaleString() : "N/A"}</span>
              <div className="flex items-center gap-2">
                <StatusBadge label={ex.status} className={ex.status === "READY" ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-600"} />
                {ex.status === "READY" && (
                  <TextAction variant="outline" onClick={() => downloadExport(ex.id, ex.fileName)}>
                    <Download size={12} className="inline mr-1" /> Download
                  </TextAction>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === "cost" && costData && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="card p-3"><p className="text-xs text-gray-500">Database Size</p><p className="text-lg font-bold">{costData.infrastructure.databaseSizeMb} MB</p></div>
            <div className="card p-3"><p className="text-xs text-gray-500">Uploads Storage</p><p className="text-lg font-bold">{costData.infrastructure.storageUploadsMb} MB</p></div>
            <div className="card p-3"><p className="text-xs text-gray-500">AI Tokens (30d est)</p><p className="text-lg font-bold">{costData.volumes30d.estimatedAiTokens.toLocaleString()}</p></div>
            <div className="card p-3"><p className="text-xs text-gray-500 flex items-center gap-1"><Coins size={12} /> Est. Cost / Op</p><p className="text-lg font-bold text-emerald-600">₹{costData.costEconomics.costPerBusinessOperationInr}</p></div>
          </div>
          <p className="text-xs text-gray-500">{costData.costEconomics.note}</p>
        </div>
      )}

      {subTab === "security" && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="font-semibold text-sm flex items-center gap-2"><ShieldAlert size={16} /> Security Events ({securityEvents.length}) &amp; Data Quality ({qualityIssues.length})</h3>
            <Pill variant="primary" disabled={busy} onClick={runQualityScan}>Run Data Quality Scan</Pill>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="card p-4 space-y-2">
              <h4 className="font-semibold text-xs">Recent Security Events</h4>
              {securityEvents.slice(0, 15).map((ev) => (
                <div key={ev.id} className="text-xs border-b border-gray-100 pb-1.5 flex justify-between">
                  <span><strong>{ev.eventType}</strong>: {ev.description}</span>
                  <StatusBadge label={ev.severity} className="bg-amber-100 text-amber-800" />
                </div>
              ))}
              {securityEvents.length === 0 && <p className="text-xs text-gray-400">No security events logged.</p>}
            </div>
            <div className="card p-4 space-y-2">
              <h4 className="font-semibold text-xs">Flagged Data Quality Issues (Human Review)</h4>
              {qualityIssues.slice(0, 15).map((qi) => (
                <div key={qi.id} className="text-xs border-b border-gray-100 pb-1.5 flex justify-between">
                  <span><strong>{qi.issueType}</strong>: {qi.title}</span>
                  <StatusBadge label={qi.status} className="bg-blue-100 text-blue-800" />
                </div>
              ))}
              {qualityIssues.length === 0 && <p className="text-xs text-gray-400">No data quality issues detected.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
