import { prisma } from "../lib/prisma";
import { raiseOperationalAlert } from "./observability.service";
import { dispatchWorkflowEvent } from "./workflowEngine.service";

const CATEGORY_KEYWORDS: Array<{ category: string; keywords: string[]; priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT" }> = [
  { category: "PAYMENT", keywords: ["payment", "upi", "razorpay", "cashfree", "charged", "deducted", "utr", "transaction"], priority: "HIGH" },
  { category: "REFUND", keywords: ["refund", "money back", "reversal", "credit back"], priority: "HIGH" },
  { category: "RETURN", keywords: ["return", "pickup", "damaged", "defective", "wrong item"], priority: "MEDIUM" },
  { category: "SHIPPING", keywords: ["ship", "delivery", "courier", "awb", "tracking", "delayed", "late"], priority: "MEDIUM" },
  { category: "SELLER_COMPLAINT", keywords: ["seller", "vendor", "fraud", "scam", "unresponsive"], priority: "HIGH" },
  { category: "PRODUCT_COMPLAINT", keywords: ["product", "quality", "counterfeit", "broken", "fake"], priority: "MEDIUM" },
  { category: "RFQ_COMPLAINT", keywords: ["rfq", "quote", "quotation", "lead", "bulk"], priority: "MEDIUM" },
  { category: "ORDER", keywords: ["order", "cancel", "invoice", "gst"], priority: "MEDIUM" },
  { category: "ACCOUNT", keywords: ["login", "otp", "password", "kyc", "gstin", "banned", "suspended"], priority: "HIGH" },
  { category: "TECHNICAL", keywords: ["error", "bug", "crash", "500", "upload", "broken page"], priority: "MEDIUM" },
];

export async function analyzeSupportTicketWithAi(params: {
  subject: string;
  messages: Array<{ isAdmin: boolean; isInternal?: boolean; message: string; createdAt?: Date }>;
  currentCategory?: string;
}) {
  const combined = `${params.subject} ${params.messages.map((m) => m.message).join(" ")}`.toLowerCase();

  let suggestedCategory = params.currentCategory || "OTHER";
  let suggestedPriority: "LOW" | "MEDIUM" | "HIGH" | "URGENT" = "MEDIUM";
  let bestHits = 0;

  for (const rule of CATEGORY_KEYWORDS) {
    const hits = rule.keywords.filter((kw) => combined.includes(kw)).length;
    if (hits > bestHits) {
      bestHits = hits;
      suggestedCategory = rule.category;
      suggestedPriority = rule.priority;
    }
  }

  if (/\b(urgent(?:ly)?|immediate(?:ly)?|fraud|double charge|deducted twice|charged twice|stuck)\b/i.test(combined)) {
    suggestedPriority = "URGENT";
  }

  // Search matching KB articles
  const terms = combined
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4)
    .slice(0, 6);

  const kbArticles = await prisma.knowledgeBaseArticle
    .findMany({
      where: {
        isPublished: true,
        OR: [
          { category: suggestedCategory },
          ...terms.map((t) => ({ title: { contains: t, mode: "insensitive" as const } })),
          ...terms.map((t) => ({ content: { contains: t, mode: "insensitive" as const } })),
        ],
      },
      select: { id: true, slug: true, title: true, category: true, summary: true },
      take: 4,
    })
    .catch(() => []);

  const customerMsgs = params.messages.filter((m) => !m.isAdmin && !m.isInternal);
  const adminMsgs = params.messages.filter((m) => m.isAdmin && !m.isInternal);
  const latestMsg = customerMsgs[customerMsgs.length - 1]?.message || params.subject;

  const summary = `Ticket "${params.subject}" (${suggestedCategory}, ${suggestedPriority} priority): ${customerMsgs.length} customer message(s), ${adminMsgs.length} staff reply(ies). Latest request: "${latestMsg.slice(0, 180)}${latestMsg.length > 180 ? "..." : ""}"`;

  const nextSteps = buildNextSteps(suggestedCategory);
  const draftReply = buildDraftReply(suggestedCategory, params.subject, kbArticles[0]);

  return {
    suggestedCategory,
    suggestedPriority,
    summary,
    nextSteps,
    suggestedArticles: kbArticles,
    draftReply,
    aiPolicyNote: "AI copilot is advisory only; refunds, disputes, and financial adjustments require authorized staff action.",
  };
}

function buildNextSteps(category: string): string[] {
  switch (category) {
    case "PAYMENT":
      return [
        "Verify Payment record and gateway/UTR reference in Financial Reconciliation Center.",
        "Check WebhookEventLog for delayed or duplicate gateway callbacks.",
        "If double-charged, create an ApprovalRequest for Finance Admin review (do not auto-refund).",
      ];
    case "REFUND":
    case "RETURN":
      return [
        "Inspect ReturnRequest status and pickup confirmation timestamp.",
        "Verify original payment method (Razorpay/Cashfree/UPI/COD) before dispatching refund.",
        "Escalate to Finance Admin if gateway refund status is refund_failed.",
      ];
    case "SHIPPING":
      return [
        "Check Shiprocket / courier AWB live tracking scan timeline.",
        "Verify seller dispatch timestamp vs estimatedDeliveryAt.",
        "Notify buyer with updated courier tracking or initiate RTO/replacement check.",
      ];
    default:
      return [
        "Review user account profile and related order/RFQ records.",
        "Share relevant Knowledge Base article and respond clearly with SLA ETA.",
        "Escalate to department supervisor if unresolved within SLA.",
      ];
  }
}

function buildDraftReply(
  category: string,
  subject: string,
  topArticle?: { title: string; summary: string },
): string {
  const kbLine = topArticle
    ? `\n\nHelpful guide: "${topArticle.title}" — ${topArticle.summary}`
    : "";
  return `Hello,\n\nThank you for contacting BharathMart Support regarding "${subject}" (${category}). Our operations team has reviewed your request and is checking the underlying order/payment records right now.${kbLine}\n\nWe will follow up with a concrete update shortly.\n\nRegards,\nBharathMart Support Operations`;
}

export function computeSupportSlaDueAt(priority: string): Date {
  const hours =
    priority === "URGENT" ? 4 : priority === "HIGH" ? 12 : priority === "LOW" ? 48 : 24;
  return new Date(Date.now() + hours * 3600_000);
}

export async function checkOverdueSupportTickets(): Promise<number> {
  const now = new Date();
  const overdue = await prisma.supportTicket.findMany({
    where: {
      status: { in: ["OPEN", "IN_PROGRESS"] },
      slaDueAt: { lt: now },
      escalatedAt: null,
    },
    take: 50,
  });

  for (const t of overdue) {
    await prisma.supportTicket.update({
      where: { id: t.id },
      data: {
        escalatedAt: now,
        escalatedReason: `SLA deadline (${t.slaDueAt?.toISOString()}) breached`,
      },
    });
    await raiseOperationalAlert({
      alertKey: `SUP_SLA_${t.id}`,
      category: "DISPUTE",
      severity: t.priority === "URGENT" ? "CRITICAL" : "HIGH",
      title: `Support Ticket SLA Overdue: ${t.subject}`,
      description: `Ticket #${t.id.slice(-8)} (${t.category}, ${t.priority}) exceeded its SLA deadline.`,
      entityType: "SupportTicket",
      entityId: t.id,
      drillDownPath: "/admin?tab=supportTickets",
    });
    await dispatchWorkflowEvent({
      triggerEvent: "SUPPORT_TICKET_OVERDUE",
      entityType: "SupportTicket",
      entityId: t.id,
      payload: { ticketId: t.id, category: t.category, priority: t.priority, userId: t.userId },
      dedupSuffix: "sla_breach",
    }).catch(() => undefined);
  }
  return overdue.length;
}
