// Shared by seller.routes.ts and product.routes.ts so the "only show
// whatsappNumber to buyers once the seller is verified" rule lives in one
// place instead of being reimplemented per-route. Same gating principle
// already used for the "Verified Supplier" badge (verificationStatus
// VERIFIED), just applied to this field specifically rather than the
// whole profile.
export function withGatedWhatsapp<T extends { verificationStatus: string; whatsappNumber?: string | null }>(
  seller: T
): T {
  if (seller.verificationStatus === "VERIFIED") return seller;
  const { whatsappNumber, ...rest } = seller;
  return { ...rest, whatsappNumber: undefined } as T;
}
