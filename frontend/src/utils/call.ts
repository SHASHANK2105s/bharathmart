import { api } from "../api/client";

// Click-to-call with number masking: unlike WhatsApp (where the number is
// baked into a wa.me link client-side), the seller's real phone is never
// sent to the browser here — this calls the backend, which returns a
// masked/virtual number instead (see callMaskingAdapter.ts on the server).
export async function requestMaskedCallNumber(sellerId: string, productId?: string): Promise<string> {
  const res = await api.post("/analytics/call-click", { sellerId, productId });
  return res.data.maskedNumber as string;
}

// tel: links ignore formatting like dashes/spaces, so this is safe to pass
// the masked number straight through as displayed.
export function buildTelLink(maskedNumber: string): string {
  return `tel:${maskedNumber.replace(/[^\d+]/g, "")}`;
}
