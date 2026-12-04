import { AxiosInstance } from "axios";

// GET /orders/:id/invoice requires a Bearer token, so a plain <a href>
// link won't carry auth — this fetches it as a blob through the
// authenticated axios instance instead, then opens it in a new tab.
export async function openInvoicePdf(api: AxiosInstance, orderId: string): Promise<void> {
  const res = await api.get(`/orders/${orderId}/invoice`, { responseType: "blob" });
  const url = URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
  window.open(url, "_blank", "noopener,noreferrer");
  // Revoke a little later rather than immediately — some browsers need the
  // blob URL to still be valid while the new tab finishes loading it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
