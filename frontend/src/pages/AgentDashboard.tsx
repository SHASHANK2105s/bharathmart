import { FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Clock, CheckCircle2, XCircle, Wrench, ShieldCheck, Save } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { AgentProfile } from "../types";
import UnifiedCrmHub from "../components/crm/UnifiedCrmHub";
import { useSeo } from "../utils/useSeo";

interface AgentServiceTicket {
  id: string;
  ticketNumber: string;
  plantLocation: string;
  issueDescription: string;
  priority: string;
  status: string;
  assignedEngineer?: string | null;
  loggedAt: string;
  client?: { name?: string | null } | null;
}

interface AgentFatSession {
  id: string;
  sessionNumber: string;
  clientCompany: string;
  machineModel: string;
  status: string;
  scheduledDate: string;
}

const statusMeta: Record<AgentProfile["status"], { icon: typeof Clock; label: string; className: string }> = {
  PENDING: { icon: Clock, label: "Under review", className: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30" },
  APPROVED: { icon: CheckCircle2, label: "Approved", className: "bg-green-100 text-green-700 border-green-200" },
  REJECTED: { icon: XCircle, label: "Rejected", className: "bg-brand-red/10 text-brand-red border-brand-red/20" },
  SUSPENDED: { icon: XCircle, label: "Suspended", className: "bg-gray-100 dark:bg-dark-surface text-gray-500 dark:text-dark-textMuted border-gray-200 dark:border-dark-border" },
};

export default function AgentDashboard() {
  useSeo({ title: "Service Agent Dashboard", robots: "noindex,nofollow" });
  const { user } = useAuthStore();
  const [profile, setProfile] = useState<AgentProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");
  const [tickets, setTickets] = useState<AgentServiceTicket[]>([]);
  const [fatSessions, setFatSessions] = useState<AgentFatSession[]>([]);
  const [profileForm, setProfileForm] = useState({
    serviceArea: "",
    city: "",
    state: "",
    pincode: "",
    yearsExperience: "",
    bio: "",
  });

  useEffect(() => {
    if (user?.role !== "AGENT") return;
    setLoading(true);
    setError("");
    api
      .get("/agents/me/profile")
      .then((res) => {
        const p: AgentProfile = res.data;
        setProfile(p);
        setProfileForm({
          serviceArea: p.serviceArea || "",
          city: p.city || "",
          state: p.state || "",
          pincode: p.pincode || "",
          yearsExperience: p.yearsExperience != null ? String(p.yearsExperience) : "",
          bio: p.bio || "",
        });
        if (p.status === "APPROVED") {
          Promise.allSettled([api.get("/portal/service/tickets"), api.get("/portal/fat/sessions")]).then(([tRes, fRes]) => {
            if (tRes.status === "fulfilled") {
              setTickets(Array.isArray(tRes.value.data?.tickets) ? tRes.value.data.tickets : []);
            }
            if (fRes.status === "fulfilled") {
              setFatSessions(Array.isArray(fRes.value.data?.sessions) ? fRes.value.data.sessions : []);
            }
          });
        }
      })
      .catch((err: any) => setError(err?.response?.data?.error || "Failed to load agent profile."))
      .finally(() => setLoading(false));
  }, [user]);

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveMsg("");
    setError("");
    try {
      const res = await api.put("/agents/me/profile", {
        serviceArea: profileForm.serviceArea.trim() || undefined,
        city: profileForm.city.trim() || undefined,
        state: profileForm.state.trim() || undefined,
        pincode: profileForm.pincode.trim() || undefined,
        yearsExperience: profileForm.yearsExperience ? Number(profileForm.yearsExperience) : undefined,
        bio: profileForm.bio.trim() || undefined,
      });
      setProfile(res.data);
      setSaveMsg("Agent profile updated.");
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not update agent profile.");
    } finally {
      setSaving(false);
    }
  }

  async function updateTicket(ticketId: string, nextStatus: "DISPATCHED" | "RESOLVED") {
    setError("");
    try {
      await api.patch(`/portal/service/ticket/${ticketId}/status`, {
        status: nextStatus,
        assignedEngineer: user?.name || "Approved Service Agent",
        actionTaken: nextStatus === "DISPATCHED" ? "Service agent dispatched to plant." : "Issue resolved and verified on-site.",
      });
      setTickets((prev) => prev.map((t) => (t.id === ticketId ? { ...t, status: nextStatus } : t)));
    } catch (err: any) {
      setError(err?.response?.data?.error || "Failed to update service ticket.");
    }
  }

  if (!user || user.role !== "AGENT") {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center text-gray-400">
        Please log in as a Service Agent.
      </div>
    );
  }

  const meta = profile ? statusMeta[profile.status] : null;
  const Icon = meta?.icon ?? Clock;

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display font-bold text-2xl mb-1">Agent Dashboard</h1>
          <p className="text-sm text-gray-500 dark:text-dark-textMuted">Welcome back, {user.name}</p>
        </div>
        {profile?.status === "APPROVED" && (
          <div className="flex gap-2">
            <Link to="/dashboard/service" className="btn-secondary text-xs py-2 px-3 inline-flex items-center gap-1.5">
              <Wrench size={14} /> Field Service Desk
            </Link>
            <Link to="/fat-portal" className="btn-primary text-xs py-2 px-3 inline-flex items-center gap-1.5">
              <ShieldCheck size={14} /> FAT Inspection Desk
            </Link>
          </div>
        )}
      </div>

      {error && <div className="card p-3 border-red-300 bg-red-50 text-red-700 text-xs">{error}</div>}
      {saveMsg && <div className="card p-3 border-emerald-300 bg-emerald-50 text-emerald-700 text-xs">{saveMsg}</div>}
      {loading && <div className="card p-4 text-xs text-gray-400">Loading agent profile...</div>}

      <div className="card p-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <p className="font-semibold text-sm">Application status</p>
            <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-1">
              {profile?.serviceArea ?? "—"}
              {profile?.city ? ` · ${profile.city}, ${profile.state ?? ""}` : ""}
            </p>
          </div>
          {meta && (
            <span
              className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full border backdrop-blur-sm ${meta.className}`}
            >
              <Icon size={14} /> {meta.label}
            </span>
          )}
        </div>

        {profile?.status === "PENDING" && (
          <p className="text-sm text-gray-500 dark:text-dark-textMuted mt-4">
            Your agent application is being reviewed by our team. This usually takes 1–2 business days — we'll notify
            you by email once it's approved.
          </p>
        )}
        {profile?.status === "APPROVED" && (
          <p className="text-sm text-gray-500 dark:text-dark-textMuted mt-4">
            Your service agent credentials are approved. You can dispatch field tickets, update FAT inspection checklists, and keep your coverage details current below.
          </p>
        )}
        {(profile?.status === "REJECTED" || profile?.status === "SUSPENDED") && (
          <p className="text-sm text-gray-500 dark:text-dark-textMuted mt-4">
            Your agent account is currently {profile.status.toLowerCase()}. Contact support if you need a compliance review.
          </p>
        )}
      </div>

      {profile && (
        <form onSubmit={saveProfile} className="card p-6 space-y-4">
          <h2 className="font-semibold text-sm">Coverage &amp; Credentials</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              placeholder="Primary service area (e.g. Coimbatore / Chennai)"
              value={profileForm.serviceArea}
              onChange={(e) => setProfileForm((p) => ({ ...p, serviceArea: e.target.value }))}
              className="input-glass text-sm"
            />
            <input
              type="number"
              min="0"
              placeholder="Years of experience"
              value={profileForm.yearsExperience}
              onChange={(e) => setProfileForm((p) => ({ ...p, yearsExperience: e.target.value }))}
              className="input-glass text-sm"
            />
            <input
              placeholder="City"
              value={profileForm.city}
              onChange={(e) => setProfileForm((p) => ({ ...p, city: e.target.value }))}
              className="input-glass text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                placeholder="State"
                value={profileForm.state}
                onChange={(e) => setProfileForm((p) => ({ ...p, state: e.target.value }))}
                className="input-glass text-sm"
              />
              <input
                placeholder="Pincode"
                value={profileForm.pincode}
                onChange={(e) => setProfileForm((p) => ({ ...p, pincode: e.target.value }))}
                className="input-glass text-sm"
              />
            </div>
          </div>
          <textarea
            rows={2}
            placeholder="Certifications, OEM machinery expertise, and commissioning scope..."
            value={profileForm.bio}
            onChange={(e) => setProfileForm((p) => ({ ...p, bio: e.target.value }))}
            className="input-glass w-full text-sm"
          />
          <button type="submit" disabled={saving} className="btn-primary text-xs inline-flex items-center gap-1.5">
            <Save size={14} /> {saving ? "Saving..." : "Save Agent Profile"}
          </button>
        </form>
      )}

      {profile?.status === "APPROVED" && (
        <div className="space-y-4">
          <UnifiedCrmHub compact />
          <div className="grid md:grid-cols-2 gap-4">
          <div className="card p-5 space-y-3">
            <h2 className="font-semibold text-sm flex items-center gap-1.5">
              <Wrench size={15} className="text-brand-blue" /> Assigned Field Tickets ({tickets.length})
            </h2>
            {tickets.length === 0 ? (
              <p className="text-xs text-gray-400">No active field breakdown tickets in queue.</p>
            ) : (
              <div className="space-y-2.5">
                {tickets.slice(0, 6).map((t) => (
                  <div key={t.id} className="p-3 rounded-xl bg-white/50 dark:bg-dark-surface border border-white/40 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-brand-blue">{t.ticketNumber}</span>
                      <span className="px-2 py-0.5 rounded-full bg-gray-100 text-[10px] font-semibold">{t.status}</span>
                    </div>
                    <p className="text-xs font-medium">{t.client?.name || t.plantLocation}</p>
                    <p className="text-[11px] text-gray-500 line-clamp-2">{t.issueDescription}</p>
                    {t.status !== "RESOLVED" && t.status !== "CLOSED" && (
                      <div className="flex gap-2 pt-1">
                        {t.status === "LOGGED" && (
                          <button type="button" onClick={() => updateTicket(t.id, "DISPATCHED")} className="btn-secondary text-[11px] py-1 px-2.5">
                            Dispatch
                          </button>
                        )}
                        <button type="button" onClick={() => updateTicket(t.id, "RESOLVED")} className="btn-primary text-[11px] py-1 px-2.5">
                          Mark Resolved
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card p-5 space-y-3">
            <h2 className="font-semibold text-sm flex items-center gap-1.5">
              <ShieldCheck size={15} className="text-brand-blue" /> FAT Commissioning Sessions ({fatSessions.length})
            </h2>
            {fatSessions.length === 0 ? (
              <p className="text-xs text-gray-400">No FAT inspection runs scheduled.</p>
            ) : (
              <div className="space-y-2.5">
                {fatSessions.slice(0, 6).map((s) => (
                  <div key={s.id} className="p-3 rounded-xl bg-white/50 dark:bg-dark-surface border border-white/40 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-bold text-brand-blue">{s.sessionNumber}</span>
                      <span className="text-[10px] font-semibold">{s.status}</span>
                    </div>
                    <p className="text-xs font-medium">{s.clientCompany}</p>
                    <p className="text-[11px] text-gray-500">
                      {s.machineModel} · {new Date(s.scheduledDate).toLocaleDateString("en-IN")}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        </div>
      )}
    </div>
  );
}
