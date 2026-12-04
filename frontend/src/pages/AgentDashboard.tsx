import { useEffect, useState } from "react";
import { Clock, CheckCircle2, XCircle } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

interface AgentProfile {
  id: string;
  serviceArea?: string | null;
  city?: string | null;
  state?: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED";
  createdAt: string;
}

const statusMeta: Record<AgentProfile["status"], { icon: typeof Clock; label: string; className: string }> = {
  PENDING: { icon: Clock, label: "Under review", className: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30" },
  APPROVED: { icon: CheckCircle2, label: "Approved", className: "bg-green-100 text-green-700 border-green-200" },
  REJECTED: { icon: XCircle, label: "Rejected", className: "bg-brand-red/10 text-brand-red border-brand-red/20" },
  SUSPENDED: { icon: XCircle, label: "Suspended", className: "bg-gray-100 dark:bg-dark-surface text-gray-500 dark:text-dark-textMuted border-gray-200 dark:border-dark-border" },
};

export default function AgentDashboard() {
  const { user } = useAuthStore();
  const [profile, setProfile] = useState<AgentProfile | null>(null);

  useEffect(() => {
    if (user?.role !== "AGENT") return;
    api.get("/agents/me/profile").then((res) => setProfile(res.data));
  }, [user]);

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
    <div className="max-w-2xl mx-auto px-4 py-8">
      <h1 className="font-display font-bold text-2xl mb-1">Agent Dashboard</h1>
      <p className="text-sm text-gray-500 dark:text-dark-textMuted mb-6">Welcome back, {user.name}</p>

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
            You're approved! Leads and further agent tools will appear here as they're rolled out.
          </p>
        )}
        {profile?.status === "REJECTED" && (
          <p className="text-sm text-gray-500 dark:text-dark-textMuted mt-4">
            Your application wasn't approved this time. Contact support if you'd like to know more.
          </p>
        )}
      </div>
    </div>
  );
}
