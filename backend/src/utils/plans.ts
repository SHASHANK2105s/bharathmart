export type MembershipTier = "FREE" | "SILVER" | "GOLD" | "PLATINUM";

export const PLAN_ORDER: MembershipTier[] = ["FREE", "SILVER", "GOLD", "PLATINUM"];

export const PLANS: Record<MembershipTier, { name: string; priceInr: number; leadLimit: number | null; listingLimit: number | null }> = {
  FREE: { name: "Free", priceInr: 0, leadLimit: 5, listingLimit: 10 },
  SILVER: { name: "Silver", priceInr: 4999, leadLimit: 50, listingLimit: 50 },
  GOLD: { name: "Gold", priceInr: 14999, leadLimit: null, listingLimit: null },
  PLATINUM: { name: "Platinum", priceInr: 29999, leadLimit: null, listingLimit: null },
};
