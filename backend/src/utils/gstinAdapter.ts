// GSTIN (GST Identification Number) verification adapter — mock (default)
// or a real public GSTIN-lookup API, selected by GSTIN_VERIFICATION_PROVIDER,
// same one-file/env-var-switch pattern as paymentAdapter.ts / emailAdapter.ts
// / shippingAdapter.ts.
//
// Leave GSTIN_VERIFICATION_PROVIDER unset (default "mock") to get a
// deterministic, no-network check: format/checksum-shaped validation plus a
// synthetic legal name/state derived from the GSTIN itself — good enough for
// local dev/demo, and lets the auto-upgrade behaviour below actually be
// exercised without a real account. Set to "appyflow" with a real
// GSTIN_API_KEY (a free key from https://appyflow.in/api/verifyGST works for
// light usage) to call a real public GSTIN verification API and get back the
// business's actual registered legal name / trade name / registration state
// from the GSTN database.
//
// NOTE ON VERIFICATION: same as paymentAdapter.ts's Razorpay path and
// shippingAdapter.ts's Shiprocket path, the "appyflow" branch below was
// written against that provider's public API docs but has NOT been
// exercised against a live key in this environment (no network access here
// — see README's Docker "Known gap" note for the same limitation elsewhere
// in this project). Point it at a real key and report back the exact error
// if anything doesn't match.

import axios from "axios";
import { prisma } from "../lib/prisma";

const provider = process.env.GSTIN_VERIFICATION_PROVIDER || "mock";

// 2-digit state code (the first two digits of any GSTIN) -> state/UT name,
// per the CBIC-assigned list. Used by both providers: the mock provider to
// synthesize a plausible registered state, and as a friendly fallback name
// if a real provider's response doesn't include one.
const STATE_CODES: Record<string, string> = {
  "01": "Jammu and Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra",
  "28": "Andhra Pradesh (Old)",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman and Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
};

// Standard 15-character GSTIN shape: 2-digit state code, 10-char PAN
// (5 letters, 4 digits, 1 letter), 1-digit entity/registration number,
// literal "Z", 1 alphanumeric checksum character.
const GSTIN_FORMAT = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export interface GstinVerificationResult {
  valid: boolean;
  // Human-readable reason when valid is false — shown back to the seller.
  reason?: string;
  legalName?: string;
  tradeName?: string;
  registeredState?: string;
  // GSTN's own registration status for the number, e.g. "Active" /
  // "Cancelled" — only meaningful (and only ever populated) for a real
  // provider; the mock provider always reports "Active" when the format
  // checks out, since it has no real registry to consult.
  gstnStatus?: string;
}

function validateFormat(gstin: string): { ok: boolean; stateName?: string } {
  if (!GSTIN_FORMAT.test(gstin)) return { ok: false };
  const stateCode = gstin.slice(0, 2);
  const stateName = STATE_CODES[stateCode];
  // A syntactically valid GSTIN with a state code that isn't in the
  // CBIC-assigned list is still treated as invalid — this is the one cheap
  // "does this look real" check the mock provider can do without a network
  // call.
  if (!stateName) return { ok: false };
  return { ok: true, stateName };
}

// --- mock provider ---

function verifyMock(gstin: string, companyName?: string): GstinVerificationResult {
  const { ok, stateName } = validateFormat(gstin);
  if (!ok) {
    return { valid: false, reason: "GSTIN format looks invalid — double-check the 15-character number." };
  }
  // No real registry to consult, so the "legal name" is just the seller's
  // own company name, upper-cased the way GSTN records typically render —
  // good enough to make the auto-filled fields feel real in a demo without
  // implying a fabricated business identity that isn't the seller's own.
  const legalName = (companyName || "Registered Business").trim().toUpperCase();
  return {
    valid: true,
    legalName,
    tradeName: companyName?.trim() || undefined,
    registeredState: stateName,
    gstnStatus: "Active",
  };
}

// --- appyflow provider ---
// https://appyflow.in/api/verifyGST — public GSTIN verification API, free
// tier available with a signed-up key_secret.

async function verifyAppyflow(gstin: string): Promise<GstinVerificationResult> {
  const { ok } = validateFormat(gstin);
  if (!ok) {
    return { valid: false, reason: "GSTIN format looks invalid — double-check the 15-character number." };
  }
  const apiKey = process.env.GSTIN_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GSTIN_VERIFICATION_PROVIDER=appyflow but GSTIN_API_KEY is not set — add it to .env (a free key from https://appyflow.in/api/verifyGST works for light usage)."
    );
  }
  const res = await axios.get("https://appyflow.in/api/verifyGST", {
    params: { gstNo: gstin, key_secret: apiKey },
  });
  const data = res.data?.taxpayerInfo;
  if (!data || res.data?.error) {
    return { valid: false, reason: res.data?.message || "GSTIN could not be verified against the GST registry." };
  }
  const gstnStatus: string | undefined = data.sts;
  return {
    // Only actively-registered numbers count as a valid, trust-worthy
    // GSTIN for the auto-upgrade below — a syntactically fine but
    // cancelled/suspended registration shouldn't unlock the Verified
    // Supplier badge.
    valid: gstnStatus === "Active",
    reason: gstnStatus && gstnStatus !== "Active" ? `GSTIN registration status is "${gstnStatus}", not Active.` : undefined,
    legalName: data.lgnm,
    tradeName: data.tradeNam,
    registeredState: STATE_CODES[gstin.slice(0, 2)],
    gstnStatus,
  };
}

// --- public API ---

export async function verifyGstin(gstin: string, companyName?: string): Promise<GstinVerificationResult> {
  const normalized = gstin.trim().toUpperCase();
  if (provider === "appyflow") return verifyAppyflow(normalized);
  return verifyMock(normalized, companyName);
}

export function getGstinProvider(): string {
  return provider;
}

// Runs verifyGstin and persists the result onto SellerProfile, including
// the trust-badge auto-upgrade: a VERIFIED (Active) GSTIN is treated as
// strong enough proof of business identity to skip the manual admin
// doc-review queue and set verificationStatus straight to VERIFIED —
// which in turn is what unlocks the storefront's "Verified Supplier"
// badge and clears the gate on requesting the paid TRUSTSEAL tier (see
// seller.routes.ts's requestTrustBadgeSchema handler). Deliberately never
// downgrades an existing VERIFIED (e.g. already admin-approved) profile,
// and never overrides an admin's explicit REJECTED decision — an invalid/
// unreachable GSTIN lookup just leaves verificationStatus as it already
// was and only updates the gstin* fields themselves.
//
// Called from two places: seller onboarding (auth.routes.ts, right after
// SellerProfile is created with an optional gstNo) and Company Profile
// edits (seller.routes.ts, whenever gstNo is set or changed). Both call
// sites treat a thrown error here as non-fatal — same "best effort,
// never blocks the primary action" pattern as shippingAdapter.ts's
// createShipment in order.routes.ts.
export async function checkAndPersistGstin(sellerProfileId: string, gstNo: string, companyName?: string) {
  const result = await verifyGstin(gstNo, companyName);
  // Read the current verificationStatus first — Prisma's update API can't
  // express "set X only if some other column currently has value Y" in a
  // single call, and the auto-upgrade below must not override an admin's
  // explicit REJECTED decision.
  const current = await prisma.sellerProfile.findUnique({
    where: { id: sellerProfileId },
    select: { verificationStatus: true },
  });
  const isRealProvider = provider === "appyflow";
  // Only promote verificationStatus automatically when a real registry API verified it.
  // Format-only/mock checks are strictly flagged SELF_DECLARED pending KYC doc/admin review.
  const shouldAutoUpgrade = isRealProvider && result.valid && current?.verificationStatus !== "REJECTED";
  await prisma.sellerProfile.update({
    where: { id: sellerProfileId },
    data: {
      gstinStatus: result.valid ? "VERIFIED" : "INVALID",
      gstVerificationSource: isRealProvider && result.valid ? "PROVIDER_API" : "SELF_DECLARED",
      gstinLegalName: result.legalName,
      gstinTradeName: result.tradeName,
      gstinRegisteredState: result.registeredState,
      gstinCheckedAt: new Date(),
      ...(shouldAutoUpgrade ? { verificationStatus: "VERIFIED" } : {}),
    },
  });
  return result;
}
