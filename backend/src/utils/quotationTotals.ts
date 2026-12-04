import { z } from "zod";
import { fromPaise, multiplyPaise, percentOfPaise, toPaise } from "./money";

export const quotationLineItemSchema = z.object({
  productId: z.string().min(1).optional(),
  itemName: z.string().trim().min(1).max(200),
  sku: z.string().trim().max(80).optional(),
  quantity: z.number().int().positive(),
  unitPrice: z.number().positive(),
  taxRatePercent: z.number().min(0).max(28).default(18),
  discountAmount: z.number().min(0).default(0),
});

export type QuotationLineItemInput = z.infer<typeof quotationLineItemSchema>;

export const quotationExtendedFieldsSchema = {
  taxRatePercent: z.number().min(0).max(28).optional(),
  shippingCost: z.number().min(0).optional(),
  discountAmount: z.number().min(0).optional(),
  warrantyMonths: z.number().int().min(0).max(120).optional(),
  paymentTerms: z.string().trim().max(500).optional(),
  deliveryTerms: z.string().trim().max(500).optional(),
  technicalSpecs: z.record(z.any()).optional(),
  items: z.array(quotationLineItemSchema).max(50).optional(),
};

export interface ComputedQuotationSummary {
  effectiveUnitPrice: number;
  effectiveMoq: number;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  shippingCost: number;
  grandTotal: number;
  items: Array<
    QuotationLineItemInput & {
      lineTotal: number;
    }
  >;
}

/**
 * Authoritative server-side quotation arithmetic using exact paise minor units.
 * Never trusts precomputed client totals.
 */
export function computeQuotationSummary(params: {
  unitPrice: number;
  moq: number;
  taxRatePercent?: number;
  shippingCost?: number;
  discountAmount?: number;
  items?: QuotationLineItemInput[];
}): ComputedQuotationSummary {
  const quoteTaxRate = params.taxRatePercent ?? 18;
  const shippingPaise = Math.max(0, toPaise(params.shippingCost ?? 0));
  const quoteDiscountPaise = Math.max(0, toPaise(params.discountAmount ?? 0));

  if (params.items && params.items.length > 0) {
    let grossPaise = 0;
    let lineDiscPaise = 0;
    let taxPaise = 0;
    let totalQty = 0;

    const computedItems = params.items.map((item) => {
      const itemGrossPaise = multiplyPaise(item.unitPrice, item.quantity);
      const itemDiscPaise = Math.min(itemGrossPaise, Math.max(0, toPaise(item.discountAmount ?? 0)));
      const itemNetPaise = Math.max(0, itemGrossPaise - itemDiscPaise);
      const itemTaxPaise = percentOfPaise(itemNetPaise, item.taxRatePercent ?? quoteTaxRate);
      grossPaise += itemGrossPaise;
      lineDiscPaise += itemDiscPaise;
      taxPaise += itemTaxPaise;
      totalQty += item.quantity;
      return {
        ...item,
        discountAmount: fromPaise(itemDiscPaise),
        lineTotal: fromPaise(itemNetPaise + itemTaxPaise),
      };
    });

    const netBeforeQuoteDisc = Math.max(0, grossPaise - lineDiscPaise);
    const boundedQuoteDisc = Math.min(netBeforeQuoteDisc, quoteDiscountPaise);
    if (boundedQuoteDisc > 0 && netBeforeQuoteDisc > 0) {
      taxPaise = Math.round((taxPaise * (netBeforeQuoteDisc - boundedQuoteDisc)) / netBeforeQuoteDisc);
    }

    const totalDiscPaise = lineDiscPaise + boundedQuoteDisc;
    const grandPaise = Math.max(0, netBeforeQuoteDisc - boundedQuoteDisc + taxPaise + shippingPaise);
    const effectiveMoq = Math.max(1, params.moq || totalQty);
    const effectiveUnitPrice = fromPaise(Math.max(100, Math.round(grandPaise / Math.max(1, totalQty))));

    return {
      effectiveUnitPrice,
      effectiveMoq,
      subtotal: fromPaise(grossPaise),
      discountTotal: fromPaise(totalDiscPaise),
      taxTotal: fromPaise(taxPaise),
      shippingCost: fromPaise(shippingPaise),
      grandTotal: fromPaise(grandPaise),
      items: computedItems,
    };
  }

  const moq = Math.max(1, params.moq);
  const grossPaise = multiplyPaise(params.unitPrice, moq);
  const boundedDisc = Math.min(grossPaise, quoteDiscountPaise);
  const taxablePaise = Math.max(0, grossPaise - boundedDisc);
  const taxPaise = percentOfPaise(taxablePaise, quoteTaxRate);
  const grandPaise = taxablePaise + taxPaise + shippingPaise;

  return {
    effectiveUnitPrice: fromPaise(toPaise(params.unitPrice)),
    effectiveMoq: moq,
    subtotal: fromPaise(grossPaise),
    discountTotal: fromPaise(boundedDisc),
    taxTotal: fromPaise(taxPaise),
    shippingCost: fromPaise(shippingPaise),
    grandTotal: fromPaise(grandPaise),
    items: [],
  };
}
