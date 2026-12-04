import { useState } from "react";
import { Flag } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

export default function ReportButton({
  targetType,
  targetId,
}: {
  targetType: "PRODUCT" | "SELLER";
  targetId: string;
}) {
  const { user } = useAuthStore();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "done">("idle");

  if (!user) return null;

  async function submit() {
    if (reason.trim().length < 5) return;
    setStatus("saving");
    await api.post("/reports", { targetType, targetId, reason: reason.trim() });
    setStatus("done");
  }

  if (status === "done") {
    return <p className="text-xs text-gray-400">Thanks — this has been reported to our team.</p>;
  }

  return (
    <div className="text-xs">
      {open ? (
        <div className="flex flex-col gap-2 max-w-sm">
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="What's wrong with this listing/seller?"
            className="input-glass text-xs"
            rows={2}
          />
          <div className="flex gap-2">
            <button onClick={submit} disabled={status === "saving"} className="btn-blue text-xs py-1.5 px-3">
              {status === "saving" ? "Sending..." : "Submit report"}
            </button>
            <button onClick={() => setOpen(false)} className="text-gray-400">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button onClick={() => setOpen(true)} className="flex items-center gap-1 text-gray-400 hover:text-brand-red">
          <Flag size={13} /> Report
        </button>
      )}
    </div>
  );
}
