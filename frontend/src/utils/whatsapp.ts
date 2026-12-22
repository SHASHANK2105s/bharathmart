import { api } from "../api/client";

// Builds a wa.me deep link pre-filled with a message, IndiaMART-style.
// whatsappNumber is always a bare 10-digit Indian mobile number (validated
// server-side against the same PHONE_REGEX used for User.phone), so the
// country code is hardcoded here rather than parsed from the number.
export function buildWhatsappLink(whatsappNumber: string, message: string): string {
  return `https://wa.me/91${whatsappNumber}?text=${encodeURIComponent(message)}`;
}

export function productWhatsappMessage(productName: string, productUrl: string): string {
  return `Hi, I'm interested in ${productName} on BharathMart (link: ${productUrl})`;
}

// Fire-and-forget lead tracking so WhatsApp clicks show up in the seller's
// analytics alongside inquiries/profile views. Failures here shouldn't
// block the wa.me link from opening.
export function logWhatsappClick(sellerId: string, productId?: string) {
  api.post("/analytics/whatsapp-click", { sellerId, productId }).catch(() => undefined);
}
