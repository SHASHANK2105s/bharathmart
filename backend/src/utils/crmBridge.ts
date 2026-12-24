import crypto from "crypto";
import { prisma } from "../lib/prisma";

const OPERATING_STATES = [
  "Telangana",
  "Andhra Pradesh",
  "Karnataka",
  "Kerala",
  "Tamil Nadu",
] as const;

const CITY_STATE_HINTS: Record<string, (typeof OPERATING_STATES)[number]> = {
  coimbatore: "Tamil Nadu",
  chennai: "Tamil Nadu",
  madurai: "Tamil Nadu",
  salem: "Tamil Nadu",
  tiruchirappalli: "Tamil Nadu",
  trichy: "Tamil Nadu",
  erode: "Tamil Nadu",
  tiruppur: "Tamil Nadu",
  hosur: "Tamil Nadu",
  hyderabad: "Telangana",
  secunderabad: "Telangana",
  warangal: "Telangana",
  nizamabad: "Telangana",
  bengaluru: "Karnataka",
  bangalore: "Karnataka",
  mysuru: "Karnataka",
  mysore: "Karnataka",
  mangalore: "Karnataka",
  mangaluru: "Karnataka",
  hubli: "Karnataka",
  hubballi: "Karnataka",
  kochi: "Kerala",
  ernakulam: "Kerala",
  thiruvananthapuram: "Kerala",
  trivandrum: "Kerala",
  kozhikode: "Kerala",
  thrissur: "Kerala",
  vijayawada: "Andhra Pradesh",
  visakhapatnam: "Andhra Pradesh",
  vizag: "Andhra Pradesh",
  tirupati: "Andhra Pradesh",
  guntur: "Andhra Pradesh",
  nellore: "Andhra Pradesh",
};

export interface CrmPanelDescriptor {
  slug: string;
  label: string;
  department: "Executive & Admin" | "Sales & Territory" | "Service & AMC" | "Operations & Finance" | "Growth & Channel";
  tiers: string[];
  description: string;
}

export const CRM_PANELS_CATALOG: CrmPanelDescriptor[] = [
  { slug: "superadmin", label: "Super Admin Control Centre", department: "Executive & Admin", tiers: ["super_admin"], description: "Enterprise SLA, branch governance, commercial exceptions & audit controls" },
  { slug: "management", label: "Management Executive View", department: "Executive & Admin", tiers: ["sales_head", "sales_director", "management_viewer"], description: "Executive conversion funnels, branch scorecards & pipeline analytics" },
  { slug: "itadmin", label: "IT Administrator Console", department: "Executive & Admin", tiers: ["crm_admin"], description: "User provisioning, webhooks, connectors, IMAP & telephony settings" },
  { slug: "hradmin", label: "HR & Attendance Workspace", department: "Executive & Admin", tiers: ["hr_admin"], description: "Staff attendance check-ins, geofencing, leave & payroll incentives" },
  { slug: "statehead", label: "State Head Console", department: "Sales & Territory", tiers: ["state_head"], description: "State-wide enquiry distribution, supervision, lists & targets" },
  { slug: "branchhead", label: "Branch Head Console", department: "Sales & Territory", tiers: ["branch_head"], description: "Branch escalations, sales team tracking & local pipeline control" },
  { slug: "salesmanager", label: "Sales Manager Panel", department: "Sales & Territory", tiers: ["sales_manager"], description: "Territory lead assignment, quotation revisions & team coaching" },
  { slug: "salesengineer", label: "Sales Engineer Workboard", department: "Sales & Territory", tiers: ["sales_engineer", "sales_executive"], description: "Daily call queue, field visits, quotations, handovers & design requests" },
  { slug: "insidesales", label: "Inside Sales Desk", department: "Sales & Territory", tiers: ["inside_sales"], description: "Live presence queue, first-contact SLA desk & callback triage" },
  { slug: "salesopportunity", label: "Sales Opportunity Panel", department: "Sales & Territory", tiers: ["sales_opportunity", "super_admin"], description: "HOT lead qualification & pre-sales technical handoffs" },
  { slug: "servicemanager", label: "Service Manager Panel", department: "Service & AMC", tiers: ["service_manager"], description: "Breakdown escalations, engineer allocation & service report review" },
  { slug: "support", label: "Service Coordinator Desk", department: "Service & AMC", tiers: ["support"], description: "Customer complaint intake, visit confirmation & closure follow-up" },
  { slug: "serviceengineer", label: "Service Engineer App", department: "Service & AMC", tiers: ["service_engineer"], description: "Assigned job sheets, repair estimates, spares & completion photos" },
  { slug: "amccoordinator", label: "AMC Coordinator Desk", department: "Service & AMC", tiers: ["amc_coordinator"], description: "AMC renewals, preventive maintenance schedules & proposals" },
  { slug: "production", label: "Production & QC Panel", department: "Operations & Finance", tiers: ["production"], description: "Manufacturing job cards, stages, QC gates, FAT & completion" },
  { slug: "purchase", label: "Purchase & Stores Panel", department: "Operations & Finance", tiers: ["purchase_stores"], description: "Material Requests (MR), purchase orders, GRN & spares stock" },
  { slug: "accounts", label: "Accounts & Finance Panel", department: "Operations & Finance", tiers: ["accounts"], description: "Proforma invoices, advance receipts, Tally XML export & GST checks" },
  { slug: "marketing", label: "Digital Marketing Hub", department: "Growth & Channel", tiers: ["marketing_manager", "sub_marketer"], description: "Campaign workplans, Meta/Google Ads lead sync & team reports" },
  { slug: "dealer", label: "Dealer / Distributor Portal", department: "Growth & Channel", tiers: ["dealer", "dealer_partner"], description: "Protected partner portal for dealer enquiries, quotes & orders" },
];

export function isCrmSyncEnabled(): boolean {
  const flag = String(process.env.CRM_SYNC_ENABLED ?? "").trim().toLowerCase();
  if (flag === "false" || flag === "0" || flag === "off") return false;
  if (process.env.NODE_ENV === "test") return flag === "true" || flag === "1";
  return Boolean(getCrmBaseUrl());
}

function normalizeCrmOrigin(raw: string): string {
  const cleaned = raw.trim().replace(/\/+$/, "");
  if (!cleaned) return "";
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  if (/^(localhost|127\.0\.0\.1|crm)(:\d+)?$/i.test(cleaned)) return `http://${cleaned}`;
  if (process.env.RENDER === "true" && !cleaned.includes(".") && !cleaned.includes(":")) {
    return `https://${cleaned}.onrender.com`;
  }
  return `https://${cleaned}`;
}

export function getCrmBaseUrl(): string {
  return normalizeCrmOrigin(process.env.CRM_BASE_URL || "http://127.0.0.1:5000");
}

export function getCrmPublicUrl(): string {
  return normalizeCrmOrigin(process.env.CRM_PUBLIC_URL || process.env.CRM_BASE_URL || "http://localhost:5000");
}

export function getCrmWebhookSecret(): string {
  const envSecret = String(process.env.CRM_WEBHOOK_SECRET || process.env.LEAD_WEBHOOK_SECRET || "").trim();
  if (envSecret) return envSecret;
  if (process.env.NODE_ENV === "production") return "";
  return "technopac-webhook-dev-secret-change-me";
}

export function getCrmWebhookSecrets(): string[] {
  const current = getCrmWebhookSecret();
  const previous = String(process.env.CRM_WEBHOOK_PREVIOUS_SECRET || process.env.LEAD_WEBHOOK_PREVIOUS_SECRET || "").trim();
  return [current, previous].filter((s, i, arr) => Boolean(s) && arr.indexOf(s) === i);
}

export function matchesAnyCrmWebhookSecret(provided: string): boolean {
  const p = String(provided || "").trim();
  if (!p) return false;
  const pBuf = Buffer.from(p);
  return getCrmWebhookSecrets().some((candidate) => {
    const cBuf = Buffer.from(candidate);
    return pBuf.length === cBuf.length && crypto.timingSafeEqual(pBuf, cBuf);
  });
}

export function getBharatMartAllowedSellerIds(): string[] {
  return String(process.env.CRM_BHARAT_MART_SELLER_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function getBharatMartAllowedSellerEmails(): string[] {
  return String(process.env.CRM_BHARAT_MART_SELLER_EMAILS || process.env.CRM_BHARAT_MART_SELLER_EMAIL || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isSellerEligibleForCrmDelivery(params: {
  sellerId?: string | null;
  sellerEmail?: string | null;
}): boolean {
  const allowedIds = getBharatMartAllowedSellerIds();
  const allowedEmails = getBharatMartAllowedSellerEmails();
  if (allowedIds.length === 0 && allowedEmails.length === 0) return true;
  if (params.sellerId && allowedIds.includes(params.sellerId.trim())) return true;
  if (params.sellerEmail && allowedEmails.includes(params.sellerEmail.trim().toLowerCase())) return true;
  return false;
}

export function computeBharatMartWebhookSignature(rawBody: string, secret: string, timestamp: string): string {
  return `sha256=${crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`;
}

export function resolveCrmOperatingState(rawState?: string | null, rawCity?: string | null, rawLocationText?: string | null): string | undefined {
  const candidates = [rawState, rawCity, rawLocationText].filter(Boolean).map((s) => String(s).trim().toLowerCase());
  for (const cand of candidates) {
    const exact = OPERATING_STATES.find((st) => st.toLowerCase() === cand || cand.includes(st.toLowerCase()));
    if (exact) return exact;
    for (const [cityKey, mappedState] of Object.entries(CITY_STATE_HINTS)) {
      if (cand.includes(cityKey)) return mappedState;
    }
  }
  return undefined;
}

export function extractPincode(text?: string | null): string | undefined {
  if (!text) return undefined;
  const m = String(text).match(/\b([1-9][0-9]{5})\b/);
  return m ? m[1] : undefined;
}

export interface CrmDeliveryResult {
  ok: boolean;
  skipped?: boolean;
  statusCode?: number;
  crmEntityId?: string;
  error?: string;
}

async function logCrmWebhookAttempt(params: {
  idempotencyKey: string;
  eventId: string;
  eventType: string;
  status: "PROCESSED" | "FAILED" | "REJECTED" | "DEAD_LETTER";
  errorMessage?: string | null;
  payload: Record<string, unknown>;
}) {
  const payloadHash = crypto.createHash("sha256").update(JSON.stringify(params.payload)).digest("hex");
  try {
    await prisma.webhookEventLog.upsert({
      where: { idempotencyKey: params.idempotencyKey },
      create: {
        provider: "TECHNOPAC_CRM",
        eventId: params.eventId,
        eventType: params.eventType,
        signatureValid: true,
        idempotencyKey: params.idempotencyKey,
        payloadHash,
        status: params.status,
        errorMessage: params.errorMessage ?? null,
        payload: params.payload as any,
      },
      update: {
        status: params.status,
        errorMessage: params.errorMessage ?? null,
        payload: params.payload as any,
      },
    });
  } catch {
    // Telemetry logging should never crash callers or fail isolated unit tests without DB.
  }
}

async function postToCrmWebhook(params: {
  path: "/api/leads/webhook" | "/api/service-complaints/webhook";
  idempotencyKey: string;
  eventId: string;
  eventType: string;
  body: Record<string, unknown>;
  priorRetryCount?: number;
}): Promise<CrmDeliveryResult> {
  if (!isCrmSyncEnabled()) {
    return { ok: false, skipped: true, error: "CRM sync disabled or unconfigured" };
  }
  const secret = getCrmWebhookSecret();
  if (!secret) {
    await logCrmWebhookAttempt({
      idempotencyKey: params.idempotencyKey,
      eventId: params.eventId,
      eventType: params.eventType,
      status: "REJECTED",
      errorMessage: "CRM_WEBHOOK_SECRET is missing in production",
      payload: params.body,
    });
    return { ok: false, error: "CRM webhook secret missing" };
  }

  const url = `${getCrmBaseUrl()}${params.path}`;
  if (process.env.NODE_ENV === "production" && !/^https:\/\//i.test(url)) {
    const msg = "CRM webhook URL must use HTTPS in production";
    console.error(`[CRM-ALERT] ${msg} for event ${params.eventId}`);
    await logCrmWebhookAttempt({
      idempotencyKey: params.idempotencyKey,
      eventId: params.eventId,
      eventType: params.eventType,
      status: "REJECTED",
      errorMessage: msg,
      payload: { enquiryId: params.eventId, eventType: params.eventType, result: "REJECTED_INSECURE_TRANSPORT" },
    });
    return { ok: false, error: msg };
  }

  const rawBody = JSON.stringify(params.body);
  const maxAttempts = Math.max(1, Math.min(5, Number(process.env.CRM_SYNC_MAX_ATTEMPTS) || 3));
  const baseBackoffMs = Math.max(10, Number(process.env.CRM_SYNC_RETRY_BASE_MS) || 250);
  const timeoutMs = Number(process.env.CRM_SYNC_TIMEOUT_MS) || 5000;

  let lastStatusCode: number | undefined;
  let lastError = "CRM delivery failed";

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = computeBharatMartWebhookSignature(rawBody, secret, timestamp);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Webhook-Secret": secret,
          "X-BharatMart-Timestamp": timestamp,
          "X-BharatMart-Signature": signature,
        },
        body: rawBody,
        signal: controller.signal,
      });
      const text = await response.text();
      let parsed: any = {};
      try {
        parsed = text ? JSON.parse(text) : {};
      } catch {
        parsed = { raw: text };
      }

      if (response.ok) {
        const crmEntityId = String(parsed?.lead_id || parsed?.id || "");
        await logCrmWebhookAttempt({
          idempotencyKey: params.idempotencyKey,
          eventId: params.eventId,
          eventType: params.eventType,
          status: "PROCESSED",
          errorMessage: null,
          payload: {
            enquiryId: params.eventId,
            eventType: params.eventType,
            crmEntityId,
            result: "PROCESSED",
            attempts: attempt,
          },
        });
        return { ok: true, statusCode: response.status, crmEntityId };
      }

      lastStatusCode = response.status;
      lastError = parsed?.error || `CRM HTTP ${response.status}`;

      // Stop retries for permanent 4xx except 408 Request Timeout and 429 Too Many Requests
      if (response.status === 401 || response.status === 403) {
        const isAuth = response.status === 401;
        console.error(
          `[CRM-${isAuth ? "ALERT" : "FLAG"}] CRM webhook ${isAuth ? "authentication rejected (401)" : "seller allowlist rejected (403)"} for event ${params.eventId}`
        );
        await logCrmWebhookAttempt({
          idempotencyKey: params.idempotencyKey,
          eventId: params.eventId,
          eventType: params.eventType,
          status: "REJECTED",
          errorMessage: lastError,
          payload: {
            enquiryId: params.eventId,
            eventType: params.eventType,
            httpStatus: response.status,
            flag: isAuth ? "AUTH_REJECTED" : "SELLER_NOT_ALLOWLISTED",
            result: isAuth ? "AUTH_REJECTED_ALERT" : "ALLOWLIST_FLAGGED",
            attempts: attempt,
          },
        });
        return { ok: false, statusCode: response.status, error: lastError };
      }

      const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      const nextRetryCount = (params.priorRetryCount || 0) + attempt;
      if (!retryable || attempt === maxAttempts) {
        const finalStatus = !retryable || nextRetryCount >= 5 ? "DEAD_LETTER" : "FAILED";
        await logCrmWebhookAttempt({
          idempotencyKey: params.idempotencyKey,
          eventId: params.eventId,
          eventType: params.eventType,
          status: finalStatus,
          errorMessage: lastError,
          payload: {
            webhookPath: params.path,
            ...(retryable ? { request: params.body } : {}),
            enquiryId: params.eventId,
            retryCount: nextRetryCount,
            attempts: attempt,
            httpStatus: response.status,
            result: finalStatus,
          },
        });
        return { ok: false, statusCode: response.status, error: lastError };
      }
    } catch (err: any) {
      lastError = err?.name === "AbortError" ? `CRM sync timed out after ${timeoutMs}ms` : err?.message || "CRM unreachable";
      const nextRetryCount = (params.priorRetryCount || 0) + attempt;
      if (attempt === maxAttempts) {
        await logCrmWebhookAttempt({
          idempotencyKey: params.idempotencyKey,
          eventId: params.eventId,
          eventType: params.eventType,
          status: nextRetryCount >= 5 ? "DEAD_LETTER" : "FAILED",
          errorMessage: lastError,
          payload: {
            webhookPath: params.path,
            request: params.body,
            retryCount: nextRetryCount,
            attempts: attempt,
          },
        });
        return { ok: false, statusCode: lastStatusCode, error: lastError };
      }
    } finally {
      clearTimeout(timer);
    }

    const jitter = Math.floor(Math.random() * Math.max(5, Math.floor(baseBackoffMs / 2)));
    await new Promise((r) => setTimeout(r, baseBackoffMs * 2 ** (attempt - 1) + jitter));
  }

  return { ok: false, statusCode: lastStatusCode, error: lastError };
}

export async function replayFailedCrmDeliveries(options?: {
  limit?: number;
  maxDeadLetterRetries?: number;
  includeDeadLetter?: boolean;
}): Promise<{
  scanned: number;
  replayed: number;
  deadLettered: number;
  stillFailing: number;
}> {
  if (!isCrmSyncEnabled()) {
    return { scanned: 0, replayed: 0, deadLettered: 0, stillFailing: 0 };
  }
  const limit = Math.max(1, Math.min(50, options?.limit ?? 20));
  const maxDeadLetterRetries = Math.max(1, Math.min(10, options?.maxDeadLetterRetries ?? 5));
  const statuses = options?.includeDeadLetter ? ["FAILED", "DEAD_LETTER"] : ["FAILED"];

  let rows: any[] = [];
  try {
    rows = await prisma.webhookEventLog.findMany({
      where: { provider: "TECHNOPAC_CRM", status: { in: statuses } },
      orderBy: { createdAt: "asc" },
      take: limit,
    });
  } catch {
    return { scanned: 0, replayed: 0, deadLettered: 0, stillFailing: 0 };
  }

  let replayed = 0;
  let deadLettered = 0;
  let stillFailing = 0;

  for (const row of rows) {
    const stored = (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, any>;
    const body = (stored.request && typeof stored.request === "object" ? stored.request : stored) as Record<string, unknown>;
    const path =
      stored.webhookPath === "/api/service-complaints/webhook" || row.eventType.startsWith("SERVICE_")
        ? "/api/service-complaints/webhook"
        : "/api/leads/webhook";
    const priorRetryCount = Number(stored.retryCount || 0);

    if (!options?.includeDeadLetter && priorRetryCount >= maxDeadLetterRetries) {
      await logCrmWebhookAttempt({
        idempotencyKey: row.idempotencyKey,
        eventId: row.eventId,
        eventType: row.eventType,
        status: "DEAD_LETTER",
        errorMessage: row.errorMessage || "Exceeded max bounded CRM retry window",
        payload: { ...stored, webhookPath: path, request: body, retryCount: priorRetryCount },
      });
      deadLettered++;
      continue;
    }

    const res = await postToCrmWebhook({
      path,
      idempotencyKey: row.idempotencyKey,
      eventId: row.eventId,
      eventType: row.eventType,
      body,
      priorRetryCount,
    });
    if (res.ok) replayed++;
    else stillFailing++;
  }

  return { scanned: rows.length, replayed, deadLettered, stillFailing };
}

export async function probeCrmHealth(): Promise<{
  reachable: boolean;
  baseUrl: string;
  publicUrl: string;
  statusCode?: number;
  details?: Record<string, unknown>;
  error?: string;
}> {
  const baseUrl = getCrmBaseUrl();
  const publicUrl = getCrmPublicUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${baseUrl}/api/health`, { signal: controller.signal });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return {
      reachable: res.ok && Boolean(data?.ok),
      baseUrl,
      publicUrl,
      statusCode: res.status,
      details: data,
    };
  } catch (err: any) {
    return {
      reachable: false,
      baseUrl,
      publicUrl,
      error: err?.name === "AbortError" ? "CRM health probe timed out" : err?.message || "Unreachable",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function syncInquiryToCrm(inquiry: {
  id: string;
  sellerId?: string | null;
  sellerUserEmail?: string | null;
  name: string;
  phone: string;
  message: string;
  productId?: string | null;
  productName?: string | null;
  sellerCompany?: string | null;
  buyerCompany?: string | null;
  buyerEmail?: string | null;
  buyerCity?: string | null;
  buyerState?: string | null;
  buyerPincode?: string | null;
  createdAt?: Date | string | null;
  isTest?: boolean;
  eventType?: "NEW" | "UPDATED" | "CANCELLED";
  statusUpdate?: string | null;
}): Promise<CrmDeliveryResult> {
  if (!isSellerEligibleForCrmDelivery({ sellerId: inquiry.sellerId, sellerEmail: inquiry.sellerUserEmail })) {
    return { ok: false, skipped: true, error: "Seller excluded by CRM_BHARAT_MART_SELLER filter" };
  }

  const state = resolveCrmOperatingState(inquiry.buyerState, inquiry.buyerCity, inquiry.message);
  const pincode = inquiry.buyerPincode || extractPincode(inquiry.message);
  const canonicalSellerId = inquiry.sellerId || undefined;
  const enquiryTimestamp = inquiry.createdAt
    ? new Date(inquiry.createdAt).toISOString()
    : new Date().toISOString();
  const eventType = inquiry.eventType || "NEW";
  const idempotencyKey =
    eventType === "NEW"
      ? `crm:inq:${inquiry.id}`
      : `crm:inq:${inquiry.id}:${eventType.toLowerCase()}:${inquiry.statusUpdate || "status"}`;

  const isSyntheticTest = Boolean(
    inquiry.isTest ||
      /\[TEST(?:_ENQUIRY)?\]/i.test(inquiry.message || "") ||
      /\[TEST\]/i.test(inquiry.name || "")
  );

  return postToCrmWebhook({
    path: "/api/leads/webhook",
    idempotencyKey,
    eventId: inquiry.id,
    eventType: eventType === "NEW" ? "LEAD_INQUIRY" : `LEAD_INQUIRY_${eventType}`,
    body: {
      source: "Bharat Mart",
      event_type: eventType,
      ...(inquiry.statusUpdate ? { status_update: inquiry.statusUpdate } : {}),
      seller_id: canonicalSellerId,
      seller_email: inquiry.sellerUserEmail || undefined,
      enquiry_id: inquiry.id,
      name: inquiry.name,
      phone: inquiry.phone,
      email: inquiry.buyerEmail || undefined,
      company: inquiry.buyerCompany || undefined,
      city: inquiry.buyerCity || undefined,
      state,
      pincode,
      product: inquiry.productName || "General Product Enquiry",
      product_id: inquiry.productId || undefined,
      campaign: "bharathmart_direct_inquiry",
      requirement: inquiry.message,
      enquiry_timestamp: enquiryTimestamp,
      ...(isSyntheticTest ? { is_test: true } : {}),
      notes: [
        inquiry.sellerCompany ? `Target Seller: ${inquiry.sellerCompany}` : null,
        canonicalSellerId ? `Seller ID: ${canonicalSellerId}` : null,
        inquiry.statusUpdate ? `Inquiry Status Update: ${inquiry.statusUpdate}` : null,
        inquiry.buyerCity && !state ? `Location: ${inquiry.buyerCity}` : null,
      ]
        .filter(Boolean)
        .join(" | "),
    },
  });
}

export async function syncBuyRequirementToCrm(reqRow: {
  id: string;
  description: string;
  quantity?: string | null;
  budget?: string | null;
  deliveryCity?: string | null;
  deliveryState?: string | null;
  deliveryTimeline?: string | null;
  endUseApplication?: string | null;
  categoryName?: string | null;
  buyerName?: string | null;
  buyerEmail?: string | null;
  buyerPhone?: string | null;
  companyName?: string | null;
}): Promise<CrmDeliveryResult> {
  if (!reqRow.buyerPhone && !reqRow.buyerEmail) {
    return { ok: false, skipped: true, error: "Buyer phone and email both missing" };
  }
  const state = resolveCrmOperatingState(reqRow.deliveryState, reqRow.deliveryCity, reqRow.description);
  const pincode = extractPincode(`${reqRow.deliveryCity || ""} ${reqRow.description}`);
  return postToCrmWebhook({
    path: "/api/leads/webhook",
    idempotencyKey: `crm:rfq:${reqRow.id}`,
    eventId: reqRow.id,
    eventType: "LEAD_RFQ",
    body: {
      external_lead_id: `bm_rfq_${reqRow.id}`,
      name: reqRow.buyerName || reqRow.companyName || "BharathMart B2B Buyer",
      phone: reqRow.buyerPhone || undefined,
      email: reqRow.buyerEmail || undefined,
      company: reqRow.companyName || undefined,
      city: reqRow.deliveryCity || undefined,
      state,
      pincode,
      category: reqRow.categoryName || undefined,
      product: reqRow.endUseApplication || reqRow.categoryName || "B2B Bulk RFQ",
      source: "BharathMart B2B RFQ",
      campaign: "bharathmart_rfq",
      requirement: reqRow.description,
      notes: [
        reqRow.quantity ? `Quantity: ${reqRow.quantity}` : null,
        reqRow.budget ? `Budget: ${reqRow.budget}` : null,
        reqRow.deliveryTimeline ? `Timeline: ${reqRow.deliveryTimeline}` : null,
        reqRow.deliveryState && !state ? `Buyer Region: ${reqRow.deliveryState}` : null,
      ]
        .filter(Boolean)
        .join(" | "),
    },
  });
}

export async function syncOrderToCrm(order: {
  id: string;
  totalAmount: number;
  shippingAddress: string;
  buyerName?: string | null;
  buyerEmail?: string | null;
  buyerPhone?: string | null;
  buyerGst?: string | null;
  sellerCompany?: string | null;
  itemNames: string[];
  paymentMethod?: string;
}): Promise<CrmDeliveryResult> {
  if (!order.buyerPhone && !order.buyerEmail) {
    return { ok: false, skipped: true, error: "Order buyer phone/email unavailable" };
  }
  const state = resolveCrmOperatingState(undefined, undefined, order.shippingAddress);
  const pincode = extractPincode(order.shippingAddress);
  const productSummary = order.itemNames.slice(0, 3).join(", ") || `BharathMart Order #${order.id.slice(-8)}`;
  return postToCrmWebhook({
    path: "/api/leads/webhook",
    idempotencyKey: `crm:ord:${order.id}`,
    eventId: order.id,
    eventType: "LEAD_ORDER",
    body: {
      external_lead_id: `bm_ord_${order.id}`,
      name: order.buyerName || "BharathMart Customer",
      phone: order.buyerPhone || undefined,
      email: order.buyerEmail || undefined,
      state,
      pincode,
      product: productSummary.slice(0, 190),
      source: "BharathMart Order",
      campaign: order.buyerGst ? "bharathmart_b2b_order" : "bharathmart_order",
      requirement: `Marketplace Order #${order.id} (₹${order.totalAmount.toLocaleString("en-IN")}) via ${order.paymentMethod || "ONLINE"}`,
      notes: [
        order.sellerCompany ? `Seller: ${order.sellerCompany}` : null,
        order.buyerGst ? `GSTIN: ${order.buyerGst}` : null,
        `Ship To: ${order.shippingAddress}`,
      ]
        .filter(Boolean)
        .join(" | "),
    },
  });
}

export async function syncServiceTicketToCrm(ticket: {
  id: string;
  ticketNumber: string;
  title: string;
  issueDescription: string;
  plantLocation: string;
  contactPerson: string;
  contactPhone: string;
  priority: string;
  ticketType: string;
  clientEmail?: string | null;
}): Promise<CrmDeliveryResult> {
  const state = resolveCrmOperatingState(undefined, undefined, ticket.plantLocation);
  const mappedPriority =
    ticket.priority === "CRITICAL" ? "Critical" : ticket.priority === "HIGH" ? "High" : "Medium";
  return postToCrmWebhook({
    path: "/api/service-complaints/webhook",
    idempotencyKey: `crm:tkt:${ticket.id}`,
    eventId: ticket.id,
    eventType: "SERVICE_COMPLAINT",
    body: {
      idempotency_key: `bm_tkt_${ticket.id}`,
      name: ticket.contactPerson,
      phone: ticket.contactPhone,
      email: ticket.clientEmail || undefined,
      source: "BharathMart Service Desk",
      product: ticket.title,
      state,
      city: ticket.plantLocation,
      priority: mappedPriority,
      complaint: `[${ticket.ticketNumber} · ${ticket.ticketType}] ${ticket.issueDescription} (Location: ${ticket.plantLocation})`,
    },
  });
}

export async function syncServiceBookingToCrm(booking: {
  id: string;
  bookingNumber: string;
  serviceTitle: string;
  bookingType: string;
  siteDetails?: string | null;
  serviceAddress?: { city?: string; state?: string; street?: string; pincode?: string } | null;
  buyerName?: string | null;
  buyerPhone?: string | null;
  buyerEmail?: string | null;
}): Promise<CrmDeliveryResult> {
  if (!booking.buyerPhone && !booking.buyerEmail) {
    return { ok: false, skipped: true, error: "Service booking buyer phone/email unavailable" };
  }
  const city = booking.serviceAddress?.city || "India";
  const state = resolveCrmOperatingState(booking.serviceAddress?.state, city, booking.siteDetails);
  return postToCrmWebhook({
    path: "/api/service-complaints/webhook",
    idempotencyKey: `crm:sbk:${booking.id}`,
    eventId: booking.id,
    eventType: "SERVICE_BOOKING",
    body: {
      idempotency_key: `bm_sbk_${booking.id}`,
      name: booking.buyerName || "BharathMart Service Customer",
      phone: booking.buyerPhone || undefined,
      email: booking.buyerEmail || undefined,
      source: "BharathMart Services Marketplace",
      product: booking.serviceTitle,
      state,
      city,
      priority: "Medium",
      complaint: `[${booking.bookingNumber} · ${booking.bookingType}] ${booking.serviceTitle}. Site: ${[
        booking.serviceAddress?.street,
        booking.serviceAddress?.city,
        booking.serviceAddress?.state,
        booking.serviceAddress?.pincode,
      ]
        .filter(Boolean)
        .join(", ")}${booking.siteDetails ? ` — ${booking.siteDetails}` : ""}`,
    },
  });
}
