import { z } from "zod";

// Deliberately Prisma-free. This used to live inline in order.routes.ts,
// which imports `prisma` from ../lib/prisma — and `new PrismaClient()`
// throws synchronously at construction time if `prisma generate` never
// ran (see RELEASE-PREP-NOTES.md's deployment-readiness notes on this
// sandbox's `binaries.prisma.sh` wall). That made checkoutSchema
// impossible to unit-test in isolation: importing it meant importing the
// whole route file, which meant constructing a PrismaClient, which
// crashed before a single assertion could run. Extracted here so the
// validation logic — the actual thing worth regression-testing, e.g. the
// COD-removal bug fixed earlier this week — can be tested with zero
// dependencies. order.routes.ts now imports both of these from here
// instead of defining/importing them itself.

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export const checkoutSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string(),
        quantity: z.number().int().positive(),
        // Which ProductVariant (size/color/etc.) this line is for — omitted
        // for a product with no variants. If the product *does* have
        // variants and this is left out, checkout falls back to its
        // default variant (see resolveVariant below) rather than failing,
        // so older/cached clients that predate variants still work.
        variantId: z.string().optional(),
        offerId: z.string().optional(),
      })
    )
    .min(1),
  couponCode: z.string().optional(),
  // Phase 4 (buyer loyalty): whole points to redeem toward this
  // checkout's discount, on top of any coupon. See loyalty.routes.ts for
  // the redemption rate constant.
  redeemPoints: z.number().int().nonnegative().optional(),
  // Which saved address (see address.routes.ts) to ship this order to.
  // Required for every new order — without it a seller has no idea where
  // to send the package. Nullable at the DB level only for backward
  // compatibility with orders placed before this field existed.
  addressId: z.string(),
  // Optional: buyers purchasing as a registered business supply their
  // GSTIN so the resulting invoice carries it (needed for them to claim
  // input tax credit). Left blank for a plain consumer purchase.
  buyerGstin: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || GSTIN_REGEX.test(v), { message: "Enter a valid 15-character GSTIN" }),
  // Payment methods: ONLINE (Razorpay/Cashfree Gateway), COD (Cash on Delivery), UPI_DIRECT (0% fee Direct UPI)
  paymentMethod: z.enum(["ONLINE", "COD", "UPI_DIRECT"]).optional().default("ONLINE"),
  creditLineId: z.string().trim().optional(),
  upiUtr: z.string().trim().optional(),
  upiApp: z.enum(["gpay", "phonepe", "paytm", "bhim", "amazonpay", "cred", "whatsapp", "other", "vpa"]).optional(),
  upiVpa: z.string().trim().max(320).optional(),
  upiFlow: z.enum(["intent", "qr", "collect"]).optional(),
  saveUpi: z.boolean().optional().default(false),
  // Amazon-parity Phase 4: gift wrapping / gift message. Applies to the
  // whole checkout (every seller's package gets wrapped, each charged
  // GIFT_WRAP_CHARGE separately — see the seller-grouping section below),
  // not selectable per line item.
  giftWrap: z.boolean().optional().default(false),
  giftMessage: z.string().trim().max(500).optional(),
  deliverySpeed: z.enum(["STANDARD", "EXPRESS", "SAME_DAY"]).optional().default("STANDARD"),
  requestInstallation: z.boolean().optional().default(false),
  installationDate: z.string().trim().optional(),
});
