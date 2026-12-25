import { FormEvent, useEffect, useState } from "react";
import { X } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

interface Props {
  sellerId: string;
  productId?: string;
  productName?: string;
  onClose: () => void;
}

export default function InquiryModal({ sellerId, productId, productName, onClose }: Props) {
  const { user } = useAuthStore();
  const [name, setName] = useState(user?.name || "");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState(
    productName ? `I'm interested in "${productName}". Please share your best price and MOQ.` : ""
  );
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setStatus("sending");
    try {
      await api.post("/inquiries", { sellerId, productId, name, phone, message });
      setStatus("sent");
    } catch {
      setStatus("error");
    }
  }

  return (
    <div className="glass-modal-backdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Get Best Price Inquiry"
        onClick={(e) => e.stopPropagation()}
        className="glass-modal max-w-md w-full p-6"
      >
        <button type="button" aria-label="Close inquiry modal" onClick={onClose} className="icon-btn-glass absolute top-4 right-4 text-gray-400 hover:text-brand-red">
          <X size={16} />
        </button>
        <h3 className="font-display font-bold text-lg mb-1">Get Best Price</h3>
        <p className="text-sm text-gray-500 dark:text-dark-textMuted mb-4">Send your requirement directly to the seller.</p>

        {status === "sent" ? (
          <p className="text-brand-blue font-medium py-6 text-center">
            Your inquiry has been sent. The seller will contact you soon.
          </p>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              className="input-glass w-full"
            />
            <input
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Mobile number"
              className="input-glass w-full"
            />
            <textarea
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={4}
              placeholder="Describe your requirement"
              className="input-glass w-full"
            />
            {status === "error" && (
              <p className="text-brand-red text-xs">
                Couldn't send your inquiry — please make sure you're logged in as a buyer.
              </p>
            )}
            <button type="submit" disabled={status === "sending"} className="btn-primary w-full">
              {status === "sending" ? "Sending..." : "Send Inquiry"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
