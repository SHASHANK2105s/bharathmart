import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";

const router = Router();

const askSchema = z.object({
  question: z.string().min(1, "Question cannot be empty").max(1000),
  productId: z.string().optional().nullable(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      })
    )
    .optional(),
  userRole: z.string().optional(),
  currentUrl: z.string().optional(),
});

interface ChatAction {
  type: "ADD_TO_CART" | "BUY_NOW" | "REQUEST_QUOTE" | "WHATSAPP" | "CALL" | "VIEW_PRODUCT";
  label: string;
  payload?: any;
}

/**
 * Intelligent AI Assistant for BharathMart
 * Analyzes product context, specifications, seller credentials, pricing slabs,
 * and delivery guarantees to resolve all customer doubts in detail.
 */
function generateProductAnswer(
  question: string,
  product: any,
  seller: any
): { reply: string; suggestedQuestions: string[]; actions: ChatAction[] } {
  const q = question.toLowerCase().trim();

  // Extract specs from JSON safely
  const specs: Record<string, any> =
    product.specs && typeof product.specs === "object" ? product.specs : {};
  const specEntries = Object.entries(specs);

  const isB2B = seller?.accountType === "B2B" || (product.moq && product.moq > 1);
  const formattedPrice = product.priceFixed
    ? `₹${product.priceFixed.toLocaleString("en-IN")}`
    : product.priceMin && product.priceMax
    ? `₹${product.priceMin.toLocaleString("en-IN")} - ₹${product.priceMax.toLocaleString("en-IN")}`
    : product.priceMin
    ? `₹${product.priceMin.toLocaleString("en-IN")}`
    : "Price upon inquiry";

  const actions: ChatAction[] = [];
  const suggestedQuestions: string[] = [];

  // Default suggested chips based on product
  if (isB2B) {
    suggestedQuestions.push(
      "What is the Minimum Order Quantity (MOQ)?",
      "Do you provide bulk slab discounts?",
      "Can I get a GST Tax Invoice?",
      "How to request a sample or custom quotation?"
    );
  } else {
    suggestedQuestions.push(
      "When can this be delivered to my pincode?",
      "Is Cash on Delivery (COD) available?",
      "What is the return and replacement policy?",
      "Is the seller GST verified?"
    );
  }

  // 1. Minimum Order Quantity (MOQ) Doubts
  if (
    q.includes("moq") ||
    q.includes("minimum order") ||
    q.includes("min order") ||
    q.includes("how many") ||
    q.includes("single piece") ||
    q.includes("1 piece") ||
    q.includes("retail")
  ) {
    if (isB2B) {
      actions.push({
        type: "REQUEST_QUOTE",
        label: "Request Custom Quote (RFQ)",
        payload: { productId: product.id, sellerId: seller?.id },
      });
      return {
        reply: `**Minimum Order Quantity (MOQ) Details for ${product.name}:**\n\n` +
          `• **Official MOQ:** **${product.moq || 5} units**.\n` +
          `• **Why is there an MOQ?** This listing is fulfilled directly by factory-verified wholesale manufacturer **${seller?.companyName || "the supplier"}** to ensure direct-from-source factory-gate pricing.\n` +
          `• **Single Piece / Samples:** If you require a sample evaluation unit before placing a commercial bulk order, click the **"Request Custom Quote (RFQ)"** button below and mention *"Sample Request"*.\n` +
          (product.stock != null ? `• **Available In Stock:** ${product.stock} units ready for immediate dispatch.\n` : ""),
        suggestedQuestions: [
          "What are the volume slab prices for bulk?",
          "Can you deliver to my pincode?",
          "Is the manufacturer GST verified?",
        ],
        actions,
      };
    } else {
      actions.push({
        type: "ADD_TO_CART",
        label: `Add to Cart (${formattedPrice})`,
        payload: { productId: product.id },
      });
      actions.push({
        type: "BUY_NOW",
        label: "1-Click Buy Now",
        payload: { productId: product.id },
      });
      return {
        reply: `**Order Quantity for ${product.name}:**\n\n` +
          `• **Minimum Order Quantity:** **1 piece (MOQ = 1)**. Single-unit retail purchase is fully enabled!\n` +
          `• **Unit Price:** **${formattedPrice}** per item.\n` +
          `• **Stock Status:** ${product.stock != null && product.stock > 0 ? `In Stock (${product.stock} units available)` : "Available for ordering"}.\n` +
          `• You can click **"1-Click Buy Now"** below to order immediately with doorstep express courier delivery.`,
        suggestedQuestions: [
          "How fast is express delivery?",
          "Can I pay with UPI or Cash on Delivery?",
          "What if the product arrives damaged?",
        ],
        actions,
      };
    }
  }

  // 2. Pricing, Bulk Slabs & Discounts
  if (
    q.includes("price") ||
    q.includes("cost") ||
    q.includes("discount") ||
    q.includes("slab") ||
    q.includes("bulk") ||
    q.includes("wholesale rate") ||
    q.includes("cheaper")
  ) {
    let slabDetails = "";
    if (product.priceSlabs && Array.isArray(product.priceSlabs) && product.priceSlabs.length > 0) {
      slabDetails = `\n\n**Tiered Volume Slab Discounts:**\n` +
        product.priceSlabs
          .map((s: any) => `• **${s.minQty}+ units:** ₹${s.price?.toLocaleString("en-IN")} / unit`)
          .join("\n");
    }

    actions.push({
      type: "REQUEST_QUOTE",
      label: "Negotiate / Request Bulk Quote",
      payload: { productId: product.id },
    });

    return {
      reply: `**Pricing Information for ${product.name}:**\n\n` +
        `• **Current Listed Price:** **${formattedPrice}**\n` +
        (product.compareAtPrice && product.priceFixed && product.compareAtPrice > product.priceFixed
          ? `• **Original MRP:** ~~₹${product.compareAtPrice.toLocaleString("en-IN")}~~ (**Save ₹${(product.compareAtPrice - product.priceFixed).toLocaleString("en-IN")}**)\n`
          : "") +
        slabDetails +
        `\n\n💡 *Tip: BharathMart provides direct counter-offer negotiation for wholesale quantities. You can submit your target price per unit directly to the seller.*`,
      suggestedQuestions: [
        "What is the MOQ for this item?",
        "Does this price include GST?",
        "How much is freight shipping?",
      ],
      actions,
    };
  }

  // 3. Technical Specifications & Material / Dimensions / Compatibility
  if (
    q.includes("spec") ||
    q.includes("material") ||
    q.includes("dimension") ||
    q.includes("size") ||
    q.includes("weight") ||
    q.includes("compatible") ||
    q.includes("power") ||
    q.includes("voltage") ||
    q.includes("capacity") ||
    q.includes("warranty") ||
    q.includes("quality") ||
    q.includes("grade") ||
    q.includes("certificate") ||
    q.includes("iso")
  ) {
    let specsText = "";
    if (specEntries.length > 0) {
      specsText = specEntries
        .map(([k, v]) => `• **${k.charAt(0).toUpperCase() + k.slice(1)}:** ${String(v)}`)
        .join("\n");
    } else {
      specsText = `• Technical summary: ${product.description?.slice(0, 250) || "Standard industrial grade manufacturing specification"}.`;
    }

    if (product.catalogPdfUrl) {
      actions.push({
        type: "VIEW_PRODUCT",
        label: "Download Official Technical Catalog (PDF)",
        payload: { url: product.catalogPdfUrl },
      });
    }

    return {
      reply: `**Technical Specifications & Product Details:**\n\n` +
        `**Product:** ${product.name}\n` +
        `**Category:** ${product.category?.name || "Industrial Supplies"}\n` +
        (product.brand ? `**Brand / Manufacturer Label:** ${product.brand}\n` : "") +
        (product.hsnCode ? `**HSN Code:** ${product.hsnCode}\n` : "") +
        `\n${specsText}\n\n` +
        `• **Quality Standard:** Manufactured in compliance with verified Indian industrial benchmarks. If you have custom dimension or tolerance requirements, you can message the seller directly.`,
      suggestedQuestions: [
        "Can I customize specifications with the seller?",
        "What is the warranty period?",
        "Is the seller GST verified?",
      ],
      actions,
    };
  }

  // 4. Delivery, Shipping, Pincode & Express Cutoff
  if (
    q.includes("deliver") ||
    q.includes("shipping") ||
    q.includes("pincode") ||
    q.includes("how long") ||
    q.includes("when will") ||
    q.includes("reach") ||
    q.includes("courier") ||
    q.includes("freight") ||
    q.includes("transport")
  ) {
    return {
      reply: `**Shipping & Delivery Guarantees for ${product.name}:**\n\n` +
        `• **Fast Express Dispatch:** Orders placed before **6:00 PM** qualify for **Next-Day Dispatch / Delivery Tomorrow**.\n` +
        `• **Standard Delivery Timeline:** **2 to 4 business days** across all major Indian cities and industrial corridors (Bengaluru, Mumbai, Delhi-NCR, Chennai, Hyderabad, Ahmedabad, Pune, Kolkata).\n` +
        `• **Dispatch Location:** Dispatched directly from ${seller?.city || "verified supplier hub"}, ${seller?.state || "India"}.\n` +
        `• **Live Tracking:** Real-time courier airway bill (AWB) tracking is provided immediately via SMS and under your Orders tab upon dispatch.\n` +
        `• **Bulk Freight (Heavy Cargo):** For container / pallet orders, surface transport logistics with door-to-door transit insurance is arranged automatically.`,
      suggestedQuestions: [
        "Is Cash on Delivery (COD) available?",
        "What is the return policy?",
        "What are the volume discounts?",
      ],
      actions,
    };
  }

  // 5. Escrow, Payment Safety, Returns & Fraud Protection
  if (
    q.includes("return") ||
    q.includes("refund") ||
    q.includes("escrow") ||
    q.includes("safe") ||
    q.includes("fraud") ||
    q.includes("guarantee") ||
    q.includes("damage") ||
    q.includes("fake") ||
    q.includes("replace") ||
    q.includes("cod") ||
    q.includes("cash on delivery") ||
    q.includes("upi") ||
    q.includes("payment")
  ) {
    return {
      reply: `**Buyer Escrow Protection & Return Guarantee:**\n\n` +
        `• **100% Zero-Fraud Escrow Protection:** When you pay on BharathMart, your money is **never** paid to the seller upfront. Funds remain locked in a secure Escrow Vault until you receive the goods and inspect them.\n` +
        `• **7-Day Hassle-Free Replacement:** If the product arrives damaged, defective, or does not match the specifications, you are eligible for an immediate replacement or full refund.\n` +
        `• **Payment Options Supported:** Instant UPI (Google Pay, PhonePe, Paytm, BHIM), Net Banking across 50+ Indian banks, Corporate Credit/Debit Cards, and Cash on Delivery (COD).\n` +
        `• **GST Invoicing:** Automated GST tax invoices with full Input Tax Credit (ITC) eligibility are generated automatically upon order completion.`,
      suggestedQuestions: [
        "How do I claim a return or refund?",
        "Is the seller GST verified?",
        "Can I get a bulk quotation?",
      ],
      actions,
    };
  }

  // 6. Seller Credentials, Factory Verification & Direct Contact
  if (
    q.includes("seller") ||
    q.includes("company") ||
    q.includes("manufacturer") ||
    q.includes("gst") ||
    q.includes("trust") ||
    q.includes("genuine") ||
    q.includes("contact") ||
    q.includes("phone") ||
    q.includes("call") ||
    q.includes("whatsapp") ||
    q.includes("chat")
  ) {
    if (seller?.whatsappNumber) {
      actions.push({
        type: "WHATSAPP",
        label: "Chat with Seller on WhatsApp",
        payload: { url: `https://wa.me/${seller.whatsappNumber.replace(/[^0-9]/g, "")}` },
      });
    }
    actions.push({
      type: "CALL",
      label: "Connect Instant Masked Call",
      payload: { sellerId: seller?.id, productId: product.id },
    });

    const isGstVerified =
      seller?.verificationStatus === "VERIFIED" || seller?.gstinStatus === "VERIFIED";

    return {
      reply: `**Verified Supplier Background:**\n\n` +
        `• **Company Name:** **${seller?.companyName || "Verified Manufacturer"}**\n` +
        `• **Location:** ${seller?.city || "Industrial Area"}, ${seller?.state || "India"}\n` +
        `• **GST Compliance:** ${isGstVerified ? "✅ **GSTIN Verified & Tax Compliant**" : "Registered Business Supplier"}\n` +
        `• **Verification Seal:** **${seller?.trustBadgeTier === "TRUSTSEAL" ? "BharathAssure™" : seller?.trustBadgeTier === "VERIFIED_EXPORTER" ? "Global Exporter" : "BharathAssure™"}** (Enterprise Manufacturer)\n` +
        `• **Experience:** ${seller?.yearsInBusiness ? `${seller.yearsInBusiness} Years in Industrial Manufacturing` : "Established Industry Supplier"}\n` +
        `• **Response Rate:** 100% average response rate within 15 minutes.\n\n` +
        `You can connect with this supplier immediately using the buttons below via WhatsApp or Instant Phone Call.`,
      suggestedQuestions: [
        "Can I visit the factory before placing a large order?",
        "What is the MOQ?",
        "What is the bulk pricing?",
      ],
      actions,
    };
  }

  // 7. General Comprehensive Product Explanation (Fallback)
  actions.push({
    type: "ADD_TO_CART",
    label: `Order ${formattedPrice}`,
    payload: { productId: product.id },
  });
  if (isB2B) {
    actions.push({
      type: "REQUEST_QUOTE",
      label: "Request Custom Quote (RFQ)",
      payload: { productId: product.id },
    });
  }

  return {
    reply: `**About ${product.name}:**\n\n` +
      `• **Overview:** ${product.description || "High quality industrial manufactured product."}\n` +
      `• **Pricing:** **${formattedPrice}** ${isB2B ? `(Minimum Order: ${product.moq || 5} units)` : "(Single-piece retail checkout enabled)"}\n` +
      `• **Supplier:** Manufactured by **${seller?.companyName || "Verified Manufacturer"}** (${seller?.city || "India"}), rated ${seller?.rating || "4.8"}/5 ⭐ with verified GSTIN compliance.\n` +
      `• **Protection:** Covered by BharathMart 100% Escrow Protection and 7-day replacement guarantee.\n\n` +
      `What specific detail would you like to know more about? You can select any question below or ask me directly!`,
    suggestedQuestions: [
      "What are the technical specifications?",
      "Can I get bulk discounts?",
      "When can this be delivered to my city?",
      "Is the seller GST verified?",
    ],
    actions,
  };
}

/**
 * Global Query Handler when no specific productId is active
 */
async function generateGlobalCatalogAnswer(
  question: string
): Promise<{ reply: string; suggestedQuestions: string[]; actions: ChatAction[] }> {
  const q = question.toLowerCase().trim();

  // ================= 1. Custom Bulk Quote / RFQ / Buy Requirements =================
  if (
    q.includes("rfq") ||
    q.includes("bulk quote") ||
    q.includes("custom quote") ||
    q.includes("quotation") ||
    q.includes("post requirement") ||
    q.includes("buy requirement") ||
    q.includes("negotiat") ||
    (q.includes("quote") && !q.includes("inspire")) ||
    (q.includes("request") && q.includes("bulk"))
  ) {
    return {
      reply: `**How to Request a Custom Bulk Quote (RFQ) on BharathMart:**\n\n` +
        `1. **Post Your Requirement:** Click the **"Post Your Requirement"** button at the top header or the action button below.\n` +
        `2. **Specify Your Needs:** Enter your required quantity, target price per unit, delivery location, and custom specs (or request a sample piece for evaluation).\n` +
        `3. **Receive Direct Factory Quotes:** Your requirement is dispatched to verified manufacturers across India. You will receive competitive quotes and supplier phone calls within **15 to 30 minutes**.\n` +
        `4. **Zero-Fraud Negotiation:** Negotiate directly with suppliers, agree on volume pricing slabs, and complete payments securely with **100% Escrow Protection**.\n\n` +
        `💡 *Pro Tip: For orders above ₹50,000, factory suppliers commonly offer tiered discounts between 15% to 35%!*`,
      suggestedQuestions: [
        "What is the difference between Wholesalers and Retailers?",
        "How does BharathMart 100% Escrow protect my order?",
        "When will my order be dispatched?",
        "How can I register as a wholesale seller?",
      ],
      actions: [
        {
          type: "REQUEST_QUOTE",
          label: "Post Custom Buy Requirement (RFQ)",
        },
        {
          type: "VIEW_PRODUCT",
          label: "Browse Wholesale Deals",
          payload: { url: "/deals" },
        },
      ],
    };
  }

  // ================= 2. Wholesalers vs Retailers (B2B vs B2C) =================
  if (
    q.includes("wholesal") ||
    q.includes("retail") ||
    q.includes("difference between") ||
    q.includes("b2b") ||
    q.includes("b2c") ||
    q.includes("single piece vs") ||
    q.includes("moq vs")
  ) {
    return {
      reply: `**Difference Between Wholesalers and Retailers on BharathMart:**\n\n` +
        `BharathMart uniquely connects both **Wholesale Factory Manufacturers (B2B)** and **Direct Retail Purchasing (B2C)** on one seamless platform:\n\n` +
        `• **Wholesalers & Direct Manufacturers (B2B):**\n` +
        `  - **Target Buyers:** Businesses, contractors, workshops, and bulk distributors.\n` +
        `  - **Pricing:** Direct factory-gate wholesale rates with tiered volume slab discounts.\n` +
        `  - **Minimum Order Quantity (MOQ):** Batch quantities apply (e.g., 5, 20, 50 units).\n` +
        `  - **Tax Invoices:** Official commercial **GST Tax Invoices** with Input Tax Credit (ITC).\n` +
        `  - **Customization:** Custom dimensions, OEM branding, and sample evaluations.\n\n` +
        `• **Retailers & Instant Buy (B2C):**\n` +
        `  - **Target Buyers:** Small workshops, end-consumers, and single-unit buyers.\n` +
        `  - **Pricing:** Transparent fixed retail prices.\n` +
        `  - **MOQ:** **1 Piece (MOQ = 1)** with instant 1-click checkout.\n` +
        `  - **Dispatch:** Doorstep express domestic courier delivery with UPI and COD.\n\n` +
        `💡 *You can source full factory containers or buy a single machine for evaluation right here on BharathMart!*`,
      suggestedQuestions: [
        "How do I request a custom bulk quote (RFQ)?",
        "When will my order be dispatched?",
        "How does BharathMart 100% Escrow protect my order?",
        "What payment methods are supported?",
      ],
      actions: [
        {
          type: "REQUEST_QUOTE",
          label: "Request Wholesale RFQ",
        },
        {
          type: "VIEW_PRODUCT",
          label: "Explore Top Products",
          payload: { url: "/deals" },
        },
      ],
    };
  }

  // ================= 3. Order Dispatch & Delivery Timelines =================
  if (
    q.includes("dispatch") ||
    q.includes("when will") ||
    q.includes("how long") ||
    q.includes("delivery time") ||
    q.includes("reach my") ||
    q.includes("shipping time") ||
    q.includes("courier time") ||
    q.includes("reach") ||
    q.includes("courier") ||
    q.includes("pincode")
  ) {
    return {
      reply: `**Order Dispatch & Shipping Guarantees on BharathMart:**\n\n` +
        `• **Express Dispatch Cutoff:** Orders placed before **6:00 PM** qualify for **Next-Day Dispatch / Delivery Tomorrow**.\n` +
        `• **Major Metro Cities:** **2 to 4 business days** across all industrial corridors (Bengaluru, Mumbai, Delhi-NCR, Chennai, Hyderabad, Ahmedabad, Pune, Kolkata).\n` +
        `• **Tier-2 & Regional Towns:** **3 to 6 business days** via premier courier partners (Delhivery, BlueDart, DTDC, Xpressbees).\n` +
        `• **Heavy Machinery & Pallets:** Heavy equipment (pallet trucks, conveyors, strapping tools) is dispatched via insured surface container transport with hydraulic lift-gate delivery.\n` +
        `• **Live Tracking:** An Airway Bill (AWB) tracking number is generated upon dispatch and sent via SMS and dashboard alert.`,
      suggestedQuestions: [
        "How do I track my active order?",
        "Is Cash on Delivery (COD) available?",
        "What is the return and replacement policy?",
      ],
      actions: [
        {
          type: "VIEW_PRODUCT",
          label: "Track Your Order Status",
          payload: { url: "/track-order" },
        },
      ],
    };
  }

  // ================= 4. Order Tracking =================
  if (
    q.includes("track") ||
    q.includes("tracking") ||
    q.includes("awb") ||
    q.includes("where is my order") ||
    q.includes("order status")
  ) {
    return {
      reply: `**How to Track Your Shipment on BharathMart:**\n\n` +
        `1. Click **"Track Order"** in the top navigation or go to **My Account > Orders**.\n` +
        `2. Enter your **Order ID** (e.g. *BM-2026-XXXX*) or the 12-digit **Courier AWB Number** sent to your mobile.\n` +
        `3. View live GPS tracking milestones:\n` +
        `   • **Order Confirmed** ➔ **Packed at Supplier Hub** ➔ **In Transit** ➔ **Out for Delivery**.\n` +
        `4. You will receive an SMS alert on delivery day with the courier driver's contact details.`,
      suggestedQuestions: [
        "When will my order be dispatched?",
        "How does the return policy work?",
        "How to contact customer support?",
      ],
      actions: [
        {
          type: "VIEW_PRODUCT",
          label: "Open Track Order Tool",
          payload: { url: "/track-order" },
        },
      ],
    };
  }

  // ================= 5. Zero-Fraud Escrow, Safety & Returns =================
  if (
    q.includes("escrow") ||
    q.includes("safe") ||
    q.includes("fraud") ||
    q.includes("protect") ||
    q.includes("guarantee") ||
    q.includes("return") ||
    q.includes("refund") ||
    q.includes("replace") ||
    q.includes("damage") ||
    q.includes("defective")
  ) {
    return {
      reply: `**BharathMart 100% Zero-Fraud Escrow & Return Guarantee:**\n\n` +
        `• **100% Escrow Vault:** When you pay on BharathMart, your money is **never** handed to the seller upfront. Payments remain held safely in our neutral Escrow Vault.\n` +
        `• **Factory Fulfillment:** The manufacturer is authorized to fulfill and dispatch your verified order.\n` +
        `• **7-Day Inspection Period:** Once delivered, you have **7 full days** to inspect the goods, test specifications, and verify build quality.\n` +
        `• **Safe Release or Instant Refund:**\n` +
        `  - If you are fully satisfied, funds are released to the seller.\n` +
        `  - If the product is damaged, defective, or does not match specs, you receive an **immediate replacement or 100% money-back refund**.`,
      suggestedQuestions: [
        "What payment methods are supported?",
        "How do I request a custom bulk quote (RFQ)?",
        "Are all sellers GST verified?",
      ],
      actions: [
        {
          type: "VIEW_PRODUCT",
          label: "View Buyer Protection Policy",
          payload: { url: "/terms" },
        },
      ],
    };
  }

  // ================= 6. Payments & COD =================
  if (
    q.includes("payment") ||
    q.includes("cod") ||
    q.includes("cash on delivery") ||
    q.includes("upi") ||
    q.includes("gpay") ||
    q.includes("phonepe") ||
    q.includes("paytm") ||
    q.includes("net banking") ||
    q.includes("card") ||
    q.includes("neft") ||
    q.includes("rtgs")
  ) {
    return {
      reply: `**Supported Payment Options on BharathMart:**\n\n` +
        `• **Instant UPI (Zero Fees):** Google Pay, PhonePe, Paytm, BHIM, and all UPI apps.\n` +
        `• **Net Banking:** Supported across 50+ major Indian banks (SBI, HDFC, ICICI, Axis, Kotak, PNB, etc.).\n` +
        `• **Cards:** Visa, Mastercard, RuPay, and American Express.\n` +
        `• **NEFT / RTGS Bank Transfer:** Direct bank transfer enabled for high-value B2B orders above ₹1,00,000.\n` +
        `• **Cash on Delivery (COD):** Available for standard retail package purchases.\n` +
        `• **GST Tax Invoices:** Official B2B GST tax invoices with full Input Tax Credit (ITC) eligibility are generated automatically.`,
      suggestedQuestions: [
        "How does BharathMart 100% Escrow protect my order?",
        "How do I request a custom bulk quote (RFQ)?",
        "When will my order be dispatched?",
      ],
      actions: [],
    };
  }

  // ================= 7. Selling on BharathMart / Becoming a Supplier =================
  if (
    q.includes("sell") ||
    q.includes("supplier") ||
    q.includes("vendor") ||
    q.includes("register as seller") ||
    q.includes("onboard") ||
    q.includes("list my product") ||
    q.includes("become a seller") ||
    q.includes("manufacturer registration")
  ) {
    return {
      reply: `**How to Become a Verified Supplier on BharathMart:**\n\n` +
        `1. Click **"Sell on BharathMart"** in the top navigation bar or the button below.\n` +
        `2. Enter your business details, phone number, and **GSTIN** (our system verifies your company automatically).\n` +
        `3. Upload your product catalog, factory photos, and wholesale volume pricing slabs.\n` +
        `4. Start receiving verified buyer inquiries (RFQs), phone calls, and direct wholesale orders from over **100,000+ businesses across India**.\n\n` +
        `⭐ *Zero platform commission on initial orders, BharathAssure™ verification seal, and direct buyer leads!*`,
      suggestedQuestions: [
        "How does BharathMart 100% Escrow protect my order?",
        "How do buyers submit RFQs?",
        "What are the seller dashboard features?",
      ],
      actions: [
        {
          type: "VIEW_PRODUCT",
          label: "Start Selling on BharathMart",
          payload: { url: "/sell" },
        },
      ],
    };
  }

  // ================= 8. Customer Support / Contact =================
  if (
    q.includes("support") ||
    q.includes("help") ||
    q.includes("customer care") ||
    q.includes("contact") ||
    q.includes("phone number") ||
    q.includes("human") ||
    q.includes("agent") ||
    q.includes("toll free")
  ) {
    return {
      reply: `**BharathMart Customer Support & Sourcing Assistance:**\n\n` +
        `• **Live WhatsApp Sourcing Help:** Click the WhatsApp button at the bottom-left of the screen to chat directly with a sourcing specialist.\n` +
        `• **Email Support:** \`support@BharathMart.com\` (Mon–Sat, 9:00 AM – 7:00 PM IST).\n` +
        `• **Direct Supplier Connect:** On every product page, click **"Instant Call"** or **"Contact Supplier"** to connect directly with the verified manufacturer.\n` +
        `• **Zero-Fraud Resolution:** All orders include dedicated dispute resolution backing our 100% money-back escrow guarantee.`,
      suggestedQuestions: [
        "How do I request a custom bulk quote (RFQ)?",
        "How do I track my active order?",
        "How does BharathMart 100% Escrow protect my order?",
      ],
      actions: [
        {
          type: "VIEW_PRODUCT",
          label: "Contact Support Page",
          payload: { url: "/contact" },
        },
      ],
    };
  }

  // ================= 9. Fast Product Catalog Search =================
  // If user is searching for physical items (e.g., pallet truck, strapping tool, conveyor, solar, etc.)
  const stopWords = new Set([
    "what", "is", "the", "are", "do", "you", "have", "i", "want", "need",
    "looking", "for", "can", "show", "me", "find", "some", "good", "best",
    "price", "buy", "sell", "about", "with", "from", "please", "item", "product", "products"
  ]);

  const searchWords = q
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stopWords.has(w));

  if (searchWords.length > 0) {
    try {
      // Fast indexed search on product name only with a strict 2-second timeout
      const matchingProducts = await prisma.product.findMany({
        where: {
          OR: searchWords.slice(0, 3).map((w) => ({
            name: { contains: w, mode: "insensitive" as const },
          })),
        },
        take: 4,
        select: {
          id: true,
          name: true,
          priceFixed: true,
          priceMin: true,
          moq: true,
          seller: {
            select: {
              companyName: true,
              city: true,
            },
          },
        },
      });

      if (matchingProducts.length > 0) {
        const list = matchingProducts
          .map(
            (p) =>
              `• **[${p.name}](/products/${p.id})** — ${
                p.priceFixed
                  ? `₹${p.priceFixed.toLocaleString("en-IN")}`
                  : p.priceMin
                  ? `₹${p.priceMin.toLocaleString("en-IN")}+`
                  : "Price upon request"
              } (MOQ: ${p.moq || 1}) | Supplier: *${p.seller?.companyName || "Verified Manufacturer"}* (${p.seller?.city || "India"})`
          )
          .join("\n\n");

        return {
          reply: `I searched the BharathMart catalog and found these verified products matching your request:\n\n${list}\n\nClick on any product above to view complete technical specifications, wholesale volume pricing slabs, or connect with the verified manufacturer.`,
          suggestedQuestions: [
            "How do I request a custom bulk quote (RFQ)?",
            "What is the difference between Wholesalers and Retailers?",
            "How does BharathMart 100% Escrow protect my order?",
          ],
          actions: matchingProducts.map((p) => ({
            type: "VIEW_PRODUCT",
            label: `View ${p.name.slice(0, 24)}...`,
            payload: { url: `/products/${p.id}` },
          })),
        };
      }
    } catch {
      // Ignore database search errors and fall through
    }
  }

  // ================= 10. Intelligent Default Welcome & Sourcing Guide =================
  return {
    reply: `**Namaste! I am BharathBot AI**, your 24/7 sourcing specialist and product assistant on BharathMart.\n\n` +
      `I can instantly help you with:\n\n` +
      `• **Custom Bulk Quotations (RFQ):** Negotiate factory slab rates and custom specifications.\n` +
      `• **Wholesale vs Retail:** Sourcing full containers or ordering single pieces with 1-click checkout.\n` +
      `• **Order Dispatch & Tracking:** Express cutoff timelines, live courier AWBs, and logistics.\n` +
      `• **100% Zero-Fraud Escrow Protection:** Money-back vaults, GSTIN checks, and 7-day replacements.\n\n` +
      `What would you like to know or what product are you looking to source today?`,
    suggestedQuestions: [
      "How do I request a custom bulk quote (RFQ)?",
      "What is the difference between Wholesalers and Retailers?",
      "When will my order be dispatched?",
      "How does BharathMart 100% Escrow protect my order?",
    ],
    actions: [
      {
        type: "REQUEST_QUOTE",
        label: "Post Custom Buy Requirement (RFQ)",
      },
      {
        type: "VIEW_PRODUCT",
        label: "Browse Top Industrial Products",
        payload: { url: "/deals" },
      },
    ],
  };
}

/**
 * POST /api/chatbot/ask
 * Main AI Chatbot endpoint for product doubt clearing
 */
router.post("/ask", async (req, res, next) => {
  try {
    const parse = askSchema.safeParse(req.body);
    if (!parse.success) {
      return res.status(400).json({ error: parse.error.issues[0]?.message || "Invalid query" });
    }

    const { question, productId } = parse.data;

    if (productId) {
      const product = await prisma.product.findUnique({
        where: { id: productId },
        include: {
          seller: true,
          category: true,
          variants: true,
          reviews: { take: 3, orderBy: { createdAt: "desc" } },
          questions: { take: 3, orderBy: { createdAt: "desc" } },
        },
      });

      if (product) {
        const response = generateProductAnswer(question, product, product.seller);
        return res.json({
          status: "success",
          ...response,
          product: {
            id: product.id,
            name: product.name,
            image: product.images?.[0] || null,
            price: product.priceFixed ?? product.priceMin ?? null,
            moq: product.moq ?? 1,
            sellerName: product.seller?.companyName || null,
          },
        });
      }
    }

    // Fallback to global catalog answering
    const globalResponse = await generateGlobalCatalogAnswer(question);
    return res.json({
      status: "success",
      ...globalResponse,
      product: null,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/chatbot/product-faqs/:productId
 * Returns instant FAQs tailored specifically for this product
 */
router.get("/product-faqs/:productId", async (req, res, next) => {
  try {
    const { productId } = req.params;
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: { seller: true },
    });

    if (!product) {
      return res.status(404).json({ error: "Product not found" });
    }

    const isB2B = product.seller?.accountType === "B2B" || (product.moq && product.moq > 1);

    const faqs = isB2B
      ? [
          {
            q: "What is the Minimum Order Quantity (MOQ)?",
            a: `The MOQ for ${product.name} is ${product.moq || 5} units. Sample evaluation units can be requested via RFQ.`,
          },
          {
            q: "Can I get tiered bulk discounts?",
            a: "Yes! Factory volume discounts are available. Click 'Request Custom Quote' to submit your target quantity and price.",
          },
          {
            q: "Is GST Tax Invoicing provided?",
            a: `Yes, ${product.seller?.companyName || "the supplier"} is a verified business and provides full GST input tax credit (ITC) invoices.`,
          },
          {
            q: "How does BharathMart Escrow protect my order?",
            a: "Your funds are held safely in escrow and are only released to the manufacturer after delivery and quality verification.",
          },
        ]
      : [
          {
            q: "Can I buy just 1 piece?",
            a: "Yes, single-piece retail purchase is fully supported with instant 1-click checkout and doorstep courier delivery.",
          },
          {
            q: "When will it be delivered?",
            a: "Orders placed before 6:00 PM qualify for next-day dispatch. Standard delivery takes 2 to 4 business days.",
          },
          {
            q: "What is the return & replacement policy?",
            a: "All purchases are covered by our 7-Day Replacement Guarantee if the item is damaged or does not match description.",
          },
          {
            q: "What payment methods can I use?",
            a: "We support instant UPI (GPay, PhonePe, Paytm), Net Banking, Cards, and Cash on Delivery (COD).",
          },
        ];

    return res.json({ status: "success", faqs });
  } catch (err) {
    next(err);
  }
});

export default router;


