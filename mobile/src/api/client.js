// Points at the unified Phase 4 backend (Postgres/Prisma). Use your machine's
// LAN IP (not localhost) when testing on a physical device via Expo Go,
// e.g. http://192.168.1.5:4000
import AsyncStorage from '@react-native-async-storage/async-storage';
// IMPORTANT: 'expo-file-system' (bare import) exports deprecated stub
// functions in this installed version (57.x) that throw at runtime —
// cacheDirectory/downloadAsync/writeAsStringAsync all moved to the
// /legacy subpath. This was a real, silent bug: the GST invoice download
// below has been broken since whenever this dependency was last bumped,
// since Metro happily bundles the deprecated stub (it's still valid JS,
// just throws when actually called) with no build-time signal anything
// was wrong. Found while building the DPDP PrivacyScreen data-export
// feature, which hit the exact same stub.
import * as FileSystem from 'expo-file-system/legacy';

// Production / env-configurable BharathMart endpoints
export const API_BASE_URL =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'https://bharathmart.up.railway.app';
export const WEB_BASE_URL =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_WEB_URL) ||
  API_BASE_URL;

// Access tokens from /auth/otp/verify are short-lived (15m — see
// backend/src/utils/jwt.ts) and meant to be renewed silently via the
// refresh token that verify also returns. AuthContext previously discarded
// that refreshToken entirely, so every session just went dead after 15
// minutes with no way to recover short of logging in again — same bug the
// web app had. setOnTokenRefreshed lets AuthContext learn about a silent
// renewal (or a hard logout, if the refresh token itself is no longer
// valid) that happens here, below the level any screen normally calls.
let onTokenRefreshed = null;
export function setOnTokenRefreshed(fn) {
  onTokenRefreshed = fn;
}

let refreshPromise = null;

async function refreshAccessToken() {
  const storedRefreshToken = await AsyncStorage.getItem('refreshToken');
  if (!storedRefreshToken) return null;
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: storedRefreshToken }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Refresh failed');
    await AsyncStorage.setItem('token', data.token);
    await AsyncStorage.setItem('refreshToken', data.refreshToken);
    if (onTokenRefreshed) onTokenRefreshed(data.token, data.refreshToken);
    return data.token;
  } catch {
    // Refresh token invalid/expired/revoked — nothing left to do but sign
    // the user out cleanly instead of leaving stale tokens around.
    await AsyncStorage.multiRemove(['token', 'refreshToken', 'user']);
    if (onTokenRefreshed) onTokenRefreshed(null, null);
    return null;
  }
}

export async function rawRequest(path, { method = 'GET', token, body, headers: extraHeaders = {}, _retry = false } = {}) {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (networkErr) {
    const err = new Error('Network unreachable. Check your internet connection and retry.');
    err.isOffline = true;
    err.cause = networkErr;
    throw err;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // One silent retry after a renewed access token — never for the auth
    // endpoints themselves, which would otherwise recurse.
    if (res.status === 401 && token && !_retry && !path.startsWith('/api/auth/')) {
      if (!refreshPromise) {
        refreshPromise = refreshAccessToken().finally(() => {
          refreshPromise = null;
        });
      }
      const newToken = await refreshPromise;
      if (newToken) {
        return rawRequest(path, { method, token: newToken, body, headers: extraHeaders, _retry: true });
      }
    }
    throw new Error(data.error || `Request failed: ${res.status}`);
  }
  return data;
}

const request = rawRequest;

export const api = {
  identify: (identifier) => request('/api/auth/identify', { method: 'POST', body: { identifier } }),
  requestOtp: (email) => request('/api/auth/otp/request', { method: 'POST', body: { email } }),
  // Phase 4's backend expects the OTP field name "code", not "otp".
  verifyOtp: (email, otp, agreedToTerms = true) =>
    request('/api/auth/otp/verify', { method: 'POST', body: { email, code: otp, agreedToTerms } }),
  verifyMfaLogin: (mfaToken, code) =>
    request('/api/auth/mfa/challenge', { method: 'POST', body: { mfaToken, code } }),
  switchRole: (token, role, companyName) =>
    request('/api/auth/switch-role', { method: 'POST', token, body: { role, companyName } }),

  // Phase 4 exposes listing/search on GET /api/products (no /search suffix),
  // with a "q" keyword param — matches what HomeScreen already sends.
  searchProducts: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/products${qs ? `?${qs}` : ''}`);
  },
  getProduct: (id) => request(`/api/products/${id}`),

  // Phase 4's recommendation routes: GET /recommendations/related/:productId
  // and GET /recommendations/for-me (personalized, requires auth). There is
  // no separate "also viewed" endpoint, so ProductDetailScreen's second rail
  // is fed from for-me when logged in, and simply hidden otherwise.
  relatedProducts: (productId) => request(`/api/recommendations/related/${productId}`),
  forMeRecommendations: (token) => request('/api/recommendations/for-me', { token }),

  // Phase 4 has no persistent server-side cart — checkout takes the full
  // list of {productId, quantity} items in one call. The cart itself now
  // lives client-side in CartContext (see that file for details).
  // buyerGstin is optional — set only when the buyer is purchasing as a
  // registered business and wants a GST invoice they can claim input tax
  // credit against (see order.routes.ts / utils/invoice.ts on the backend).
  checkout: (token, items, buyerGstin) =>
    request('/api/orders/checkout', { method: 'POST', token, body: { items, buyerGstin: buyerGstin || undefined } }),
  myOrders: (token) => request('/api/orders/me', { token }),

  // Persistent server-side cart (mobile parity catch-up — this used to be
  // client-only/in-memory, lost on every app restart, while the web app
  // has had a real synced cart via these same endpoints all along; see
  // backend/src/routes/cart.routes.ts). Also the only way mobile can
  // support product variants at checkout, since variant selection has to
  // live somewhere persistent between "add to cart" and "checkout".
  getCart: (token) => request('/api/cart', { token }),
  addCartItem: (token, productId, quantity, variantId, offerId) =>
    request('/api/cart/items', { method: 'POST', token, body: { productId, quantity, variantId, offerId } }),
  updateCartItem: (token, productId, { quantity, variantId, offerId, savedForLater } = {}) =>
    request(`/api/cart/items/${productId}`, { method: 'PATCH', token, body: { quantity, variantId, offerId, savedForLater } }),
  removeCartItem: (token, productId, variantId, offerId) => {
    const qs = new URLSearchParams();
    if (variantId) qs.set('variantId', variantId);
    if (offerId) qs.set('offerId', offerId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/cart/items/${productId}${suffix}`, { method: 'DELETE', token });
  },
  clearCart: (token) => request('/api/cart', { method: 'DELETE', token }),

  // GST invoice PDF (gap-analysis item) — requires auth, so it's fetched
  // as a blob with the Bearer header rather than opened as a plain link.
  // Saved to the device's cache dir and handed to the OS share sheet
  // (expo-sharing), which lets the buyer save it to Files/Drive, print it,
  // or share it directly — there's no in-app PDF viewer here.
  downloadInvoice: async (token, orderId) => {
    const fileUri = `${FileSystem.cacheDirectory}invoice-${orderId.slice(-8)}.pdf`;
    const result = await FileSystem.downloadAsync(`${API_BASE_URL}/api/orders/${orderId}/invoice`, fileUri, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (result.status !== 200) {
      throw new Error(`Couldn't download the invoice (status ${result.status}).`);
    }
    return result.uri;
  },

  listConversations: (token) => request('/api/chat/conversations', { token }),
  startConversation: (token, sellerId, productId) =>
    request('/api/chat/conversations', { method: 'POST', token, body: { sellerId, productId } }),
  getMessages: (token, conversationId) => request(`/api/chat/conversations/${conversationId}/messages`, { token }),
  // Uploads a chat attachment (image or PDF) picked via expo-image-picker /
  // expo-document-picker. Unlike request() above, this sends multipart
  // form-data — Content-Type (with its boundary) is left for fetch to set
  // itself, so we don't reuse request() here, just its auth-header pattern.
  uploadChatAttachment: async (token, { uri, name, mimeType }, _retry = false) => {
    const form = new FormData();
    form.append('file', { uri, name: name || 'attachment', type: mimeType || 'application/octet-stream' });

    const res = await fetch(`${API_BASE_URL}/api/chat/attachments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && !_retry) {
        if (!refreshPromise) {
          refreshPromise = refreshAccessToken().finally(() => {
            refreshPromise = null;
          });
        }
        const newToken = await refreshPromise;
        if (newToken) return api.uploadChatAttachment(newToken, { uri, name, mimeType }, true);
      }
      throw new Error(data.error || `Request failed: ${res.status}`);
    }
    return data; // { url, type }
  },

  upgradeSubscription: (token, plan) => request('/api/subscriptions/upgrade', { method: 'POST', token, body: { plan } }),

  // Fire-and-forget lead tracking for the "Chat on WhatsApp" button, so it
  // shows up in the seller's analytics alongside inquiries/profile views.
  logWhatsappClick: (sellerId, productId) =>
    request('/api/analytics/whatsapp-click', { method: 'POST', body: { sellerId, productId } }),

  // Click-to-call with number masking (gap-analysis item) — returns a
  // masked/virtual number to dial instead of the seller's real phone; see
  // callMaskingAdapter.ts on the backend. Also logs a CallClick, same
  // analytics shape as the WhatsApp click above.
  getMaskedCallNumber: (sellerId, productId) =>
    request('/api/analytics/call-click', { method: 'POST', body: { sellerId, productId } }),

  // Push notifications (Phase 1 gap-analysis item) — see src/lib/push.js,
  // which calls these right after login/app-start once a device push
  // token has been obtained from Expo.
  registerPushToken: (token, pushToken, platform) =>
    request('/api/push/register', { method: 'POST', token, body: { token: pushToken, platform } }),
  unregisterPushToken: (token, pushToken) =>
    request('/api/push/unregister', { method: 'POST', token, body: { token: pushToken } }),

  // DPDP Act 2023 compliance (deployment-readiness gap-analysis item) —
  // same three endpoints the web app's Privacy & Data tab already uses
  // (see frontend/src/components/PrivacyDataTab.tsx). getMyData returns
  // the full export as JSON; the screen shares it via the OS share sheet
  // rather than trying to render it, same "hand it off, don't display
  // it" pattern downloadInvoice above already uses for the GST PDF.
  getMyData: (token) => request('/api/privacy/my-data', { token }),
  deleteAccount: (token, password) =>
    request('/api/privacy/delete-account', { method: 'POST', token, body: { password } }),
  getConsent: (token) => request('/api/privacy/consent', { token }),
  setConsent: (token, analyticsCookies, marketingCookies) =>
    request('/api/privacy/consent', { method: 'POST', token, body: { analyticsCookies, marketingCookies } }),

  // General customer support tickets (deployment-readiness gap-analysis
  // item) — mirrors frontend/src/components/SupportTab.tsx.
  createSupportTicket: (token, category, subject, message) =>
    request('/api/support', { method: 'POST', token, body: { category, subject, message } }),
  myTickets: (token) => request('/api/support/mine', { token }),
  getTicket: (token, id) => request(`/api/support/${id}`, { token }),
  replyToTicket: (token, id, message) =>
    request(`/api/support/${id}/reply`, { method: 'POST', token, body: { message } }),

  // B2B sample requests (deployment-readiness gap-analysis item) —
  // mirrors frontend/src/components/RequestSampleButton.tsx. Buyer-side
  // only for now — no seller-side sample management screen on mobile yet
  // (same "web has it, mobile doesn't yet" gap this whole phase is
  // working through, one slice at a time).
  requestSample: (token, inquiryId, sampleType, quantity, productId) =>
    request('/api/samples', { method: 'POST', token, body: { inquiryId, sampleType, quantity, productId } }),
  mySamples: (token) => request('/api/samples/mine', { token }),

  // B2B inquiries / RFQ + quotation negotiation (mobile parity catch-up).
  // Buyer-side only — mobile has no seller dashboard at all yet (only
  // SellerBulkUploadScreen.js exists on the seller side), so
  // /inquiries/received and the seller-authoring half of
  // quotation.routes.ts aren't wired up here.
  sendInquiry: (token, sellerId, name, phone, message, productId) =>
    request('/api/inquiries', { method: 'POST', token, body: { sellerId, productId, name, phone, message } }),
  myInquiries: (token) => request('/api/inquiries/sent', { token }),
  inquiryQuotations: (token, inquiryId) => request(`/api/inquiries/${inquiryId}/quotations`, { token }),
  quotationThread: (token, quotationId) => request(`/api/quotations/${quotationId}/thread`, { token }),
  acceptQuotation: (token, quotationId) => request(`/api/quotations/${quotationId}/accept`, { method: 'PATCH', token }),
  rejectQuotation: (token, quotationId) => request(`/api/quotations/${quotationId}/reject`, { method: 'PATCH', token }),
  counterQuotation: (token, quotationId, { unitPrice, moq, deliveryTimeDays, validUntil, terms }) =>
    request(`/api/quotations/${quotationId}/counter`, {
      method: 'POST',
      token,
      body: { unitPrice, moq, deliveryTimeDays, validUntil, terms },
    }),

  // Dispute resolution / buyer protection (mobile parity catch-up).
  // Evidence uploads reuse uploadChatAttachment/POST /api/chat/attachments
  // rather than a dispute-specific endpoint — same authenticated-any-role
  // upload, already wired up on mobile for chat. That endpoint's own file-
  // type verification only accepts image/PDF (no video), which is why
  // this only ever submits kind: 'image' — DisputeEvidence.kind accepts
  // 'video' too, but mobile has no way to produce that without a separate
  // upload pipeline this pass didn't build.
  openDispute: (token, orderId, reason) =>
    request('/api/disputes', { method: 'POST', token, body: { orderId, reason } }),
  myDisputes: (token) => request('/api/disputes/mine', { token }),
  disputesForOrder: (token, orderId) => request(`/api/disputes/order/${orderId}`, { token }),
  getDispute: (token, id) => request(`/api/disputes/${id}`, { token }),
  submitDisputeEvidence: (token, disputeId, url, note) =>
    request(`/api/disputes/${disputeId}/evidence`, { method: 'POST', token, body: { url, kind: 'image', note } }),

  // Product Q&A (mobile parity catch-up) — mobile had zero Q&A code at
  // all before this, not even the older single-answer version. This is
  // the newer community version directly: any signed-in buyer or seller
  // can add an answer (not just the product's own seller), and answers
  // are helpful-vote-sorted, Amazon-style.
  getQuestions: (productId) => request(`/api/questions/product/${productId}`),
  askQuestion: (token, productId, question) =>
    request(`/api/questions/product/${productId}`, { method: 'POST', token, body: { question } }),
  answerQuestion: (token, questionId, body) =>
    request(`/api/questions/${questionId}/answers`, { method: 'POST', token, body: { body } }),
  toggleAnswerHelpful: (token, answerId) =>
    request(`/api/questions/answers/${answerId}/helpful`, { method: 'POST', token }),

  // --- AI Chatbot & Doubt Solver (TechnoBot AI) ---
  askChatbot: (question, productId, context) =>
    request('/api/chatbot/ask', { method: 'POST', body: { question, productId, context } }),
  getProductFaqs: (productId) => request(`/api/chatbot/product-faqs/${productId}`),

  // --- Amazon-Style Buy Box & Multi-Seller Catalog ---
  getBuyBox: (productId) => request(`/api/products/${productId}/buy-box`),
  getProductOffers: (productId) => request(`/api/products/${productId}/offers`),
  listOffer: (token, productId, data) =>
    request(`/api/products/${productId}/offers`, { method: 'POST', token, body: data }),
  getMyOffers: (token) => request('/api/seller/offers/mine', { token }),

  // --- Escrow / Milestone Tracking ---
  getEscrowStatus: (token, orderId) => request(`/api/escrow/order/${orderId}`, { token }),

  // --- Extended E-Commerce & IndiaMART RFQ Parity ---
  getPaymentConfig: () => request('/api/orders/payment-config'),
  verifyUpiVpa: (token, vpa) =>
    request('/api/payments/upi/verify-vpa', { method: 'POST', token, body: { vpa } }),
  getSavedPaymentMethods: (token) => request('/api/payment-methods', { token }),
  saveUpiMethod: (token, vpa, isDefault = false) =>
    request('/api/payment-methods/upi', { method: 'POST', token, body: { vpa, isDefault } }),
  deleteSavedPaymentMethod: (token, id) =>
    request(`/api/payment-methods/${id}`, { method: 'DELETE', token }),
  getUpiOrderStatus: (token, orderId) =>
    request(`/api/orders/${orderId}/upi-status`, { token }),
  confirmUpiDemo: (token, orderId) =>
    request(`/api/orders/${orderId}/confirm-upi-demo`, { method: 'POST', token }),
  submitUpiUtr: (token, orderId, upiUtr) =>
    request(`/api/orders/${orderId}/submit-upi-utr`, { method: 'POST', token, body: { upiUtr } }),
  checkoutDetailed: (token, checkoutData) =>
    request('/api/orders/checkout', { method: 'POST', token, body: checkoutData }),
  createMobileRazorpaySession: (token, orderId) =>
    request(`/api/payments/mobile-session/${encodeURIComponent(orderId)}`, { method: 'POST', token, body: {} }),
  getOrderPaymentStatus: (token, orderId) =>
    request(`/api/payments/${encodeURIComponent(orderId)}/status`, { token }),
  getDeliveryOptions: (token, addressId) =>
    request(`/api/orders/delivery-options?addressId=${encodeURIComponent(addressId)}`, { token }),
  getOrderTracking: (token, orderId) => request(`/api/orders/${orderId}/tracking`, { token }),
  cancelOrder: (token, orderId, reason) =>
    request(`/api/orders/${orderId}/cancel`, { method: 'POST', token, body: { reason } }),
  getPromoBanners: () => request('/api/promo-banners'),
  getCategories: () => request('/api/categories'),
  getAddresses: (token) => request('/api/addresses', { token }),
  createAddress: (token, data) => request('/api/addresses', { method: 'POST', token, body: data }),
  validateCoupon: (code, token) => request(`/api/coupons/validate/${encodeURIComponent(code)}`, { token }),
  getLoyaltyAccount: (token) => request('/api/loyalty/me', { token }),
  getReferralInfo: (token) => request('/api/loyalty/referral', { token }),
  getPrimeMembership: (token) => request('/api/buyer-membership/me', { token }),
  upgradePrime: (token, tier = 'PRIME') => request('/api/buyer-membership/upgrade', { method: 'POST', token, body: { tier } }),
  createPrimeCheckout: (token) => request('/api/buyer-membership/checkout', { method: 'POST', token }),
  verifyPrimePayment: (token, payload) => request('/api/buyer-membership/verify-payment', { method: 'POST', token, body: payload }),
  createServiceTicket: (token, data) => request('/api/portal/service/ticket/create', { method: 'POST', token, body: data }),
  getServiceCategories: () => request('/api/services/categories'),
  getServiceListings: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/services/listings${qs ? `?${qs}` : ''}`);
  },
  createServiceBooking: (token, data) => request('/api/services/bookings', { method: 'POST', token, body: data }),
  getMyServiceBookings: (token) => request('/api/services/bookings/mine', { token }),
  getProviderServiceBookings: (token) => request('/api/services/provider/bookings', { token }),
  getTechnicianWorkOrders: (token) => request('/api/services/technician/work-orders', { token }),
  transitionWorkOrder: (token, id, data) => request(`/api/services/work-orders/${id}/status`, { method: 'PATCH', token, body: data }),
  getDeals: () => request('/api/products/deals'),
  getSellerOrders: (token) => request('/api/orders/seller/me', { token }),
  updateOrderStatus: (token, orderId, status) =>
    request(`/api/orders/${orderId}/status`, { method: 'PATCH', token, body: { status } }),
  updateOrderStatusDetailed: (token, orderId, { status, trackingNumber, carrier }) =>
    request(`/api/orders/${orderId}/status`, { method: 'PATCH', token, body: { status, trackingNumber, carrier } }),

  // --- Mobile Seller Portal / Merchant Hub Parity ---
  getSellerProfile: (token) => request('/api/sellers/me/profile', { token }),
  getSellerInquiries: (token) => request('/api/inquiries/received', { token }),
  submitQuotationForInquiry: (token, inquiryId, { unitPrice, moq, deliveryTimeDays, validUntil, terms }) =>
    request(`/api/inquiries/${inquiryId}/quotations`, {
      method: 'POST',
      token,
      body: { unitPrice, moq, deliveryTimeDays, validUntil, terms },
    }),
  updateOffer: (token, offerId, data) =>
    request(`/api/offers/${offerId}`, { method: 'PATCH', token, body: data }),
  deleteOffer: (token, offerId) =>
    request(`/api/offers/${offerId}`, { method: 'DELETE', token }),

  // --- Photo / Video Reviews ---
  getProductReviews: (productId) => request(`/api/reviews/product/${productId}`),
  submitReview: (token, data) => request('/api/reviews', { method: 'POST', token, body: data }),
  uploadReviewMedia: async (token, { uri, name, mimeType }) => {
    const form = new FormData();
    form.append('reviewMedia', { uri, name: name || 'review-media', type: mimeType || 'image/jpeg' });
    const res = await fetch(`${API_BASE_URL}/api/uploads/review-media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Upload failed: ${res.status}`);
    return data;
  },

  // --- Subscribe & Save & Stock Alerts ---
  getSubscriptions: (token) => request('/api/subscribe-and-save/mine', { token }),
  pauseSubscription: (token, id) => request(`/api/subscribe-and-save/${id}/pause`, { method: 'PATCH', token }),
  resumeSubscription: (token, id) => request(`/api/subscribe-and-save/${id}/resume`, { method: 'PATCH', token }),
  cancelSubscription: (token, id) => request(`/api/subscribe-and-save/${id}`, { method: 'DELETE', token }),
  getStockAlerts: (token) => request('/api/stock-alerts/mine', { token }),
  deleteStockAlert: (token, productId) => request(`/api/stock-alerts/${productId}`, { method: 'DELETE', token }),

  // --- Shipping & Courier Serviceability ---
  checkShippingServiceability: (pincode) => request(`/api/shipping/serviceability?deliveryPincode=${encodeURIComponent(pincode)}`),

  // --- V2 B2B Buyer Profile & KYC ---
  getBuyerProfile: (token) => request('/api/buyer-profile/me', { token }),
  updateBuyerProfile: (token, data) => request('/api/buyer-profile/me', { method: 'PUT', token, body: data }),
  verifyBuyerGst: (token, gstNo) => request('/api/buyer-profile/me/verify-gst', { method: 'POST', token, body: { gstNo } }),

  // --- V2 Structured Buy Requirements (RFQs) & Quotations ---
  createBuyRequirement: (token, data) => request('/api/inquiries/buy-requirements', { method: 'POST', token, body: data }),
  myBuyRequirements: (token) => request('/api/inquiries/buy-requirements/mine', { token }),
  updateBuyRequirement: (token, id, data) => request(`/api/inquiries/buy-requirements/${id}`, { method: 'PUT', token, body: data }),
  dispatchBuyRequirement: (token, id) => request(`/api/inquiries/buy-requirements/${id}/dispatch`, { method: 'POST', token }),
  getBuyReqQuotations: (token, id) => request(`/api/inquiries/buy-requirements/${id}/quotations`, { token }),
  submitQuotationForBuyReq: (token, buyReqId, data) =>
    request(`/api/inquiries/buy-requirements/${buyReqId}/quotations`, { method: 'POST', token, body: data }),
  acceptQuotationV2: (token, quoteId) => request(`/api/quotations/${quoteId}/accept`, { method: 'PATCH', token }),
  rejectQuotationV2: (token, quoteId) => request(`/api/quotations/${quoteId}/reject`, { method: 'PATCH', token }),
  convertQuotationToOrder: (token, quoteId, data) =>
    request(`/api/quotations/${quoteId}/convert-to-order`, { method: 'POST', token, body: data }),

  // --- V2 Seller CRM, Listing IQ, Pricing, Inventory, Ads & Financials ---
  getSellerCrmLeads: (token) => request('/api/seller-crm/leads', { token }),
  updateSellerCrmLead: (token, leadType, leadId, data) =>
    request(`/api/seller-crm/leads/${encodeURIComponent(leadType)}/${encodeURIComponent(leadId)}`, {
      method: 'PATCH',
      token,
      body: data,
    }),
  getSellerListingIq: (token) => request('/api/seller-intelligence/listing-iq', { token }),
  getSellerPricing: (token) => request('/api/seller-intelligence/pricing', { token }),
  getSellerInventory: (token) => request('/api/seller-intelligence/inventory', { token }),
  getSellerAdCampaigns: (token) => request('/api/ads/campaigns/mine', { token }),
  getSellerFinancials: (token) => request('/api/seller-finance/summary', { token }),

  // --- V3 Operations, Task Center, Admin Command & Buyer Assistant ---
  getSellerTasks: (token, status = 'OPEN') =>
    request(`/api/seller-tasks/today?status=${encodeURIComponent(status)}`, { token }),
  updateSellerTask: (token, id, data) =>
    request(`/api/seller-tasks/${id}`, { method: 'PATCH', token, body: data }),
  getInventoryExceptions: (token) => request('/api/inventory-ops/overview', { token }),
  getBuyerAssistantHub: (token) => request('/api/buyer-assistant/hub', { token }),
  requestReturn: (token, orderItemId, quantity, reason) =>
    request('/api/returns', { method: 'POST', token, body: { orderItemId, quantity, reason } }),
  getCommandCenter: (token) => request('/api/admin/v3/command-center?sync=1', { token }),
  ackOpsAlert: (token, id) =>
    request(`/api/admin/v3/command-center/alerts/${id}/acknowledge`, { method: 'PATCH', token, body: {} }),
  getTeamApprovals: (token, status = 'PENDING') =>
    request(`/api/admin/v3/team/approvals?status=${encodeURIComponent(status)}`, { token }),
  decideApproval: (token, id, decision, decisionNote) =>
    request(`/api/admin/v3/team/approvals/${id}/decide`, { method: 'PATCH', token, body: { decision, decisionNote } }),

  // --- V5 Security, Procurement & Trust ---
  getSecuritySessions: (token) => request('/api/security/sessions', { token }),
  revokeAllOtherSessions: (token) => request('/api/security/sessions', { method: 'DELETE', token, body: {} }),
  getMfaStatus: (token) => request('/api/security/mfa/status', { token }),
  getProcurementContext: (token) => request('/api/procurement/context', { token }),
  getProcurementRequisitions: (token) => request('/api/procurement/requisitions', { token }),
  getSellerTrustScorecard: (sellerId) => request(`/api/trust/seller/${encodeURIComponent(sellerId)}/scorecard`),

  // --- Amazon & IndiaMART Ecosystem Panels (Team, Brand Registry, Exporter, Affiliate, Delivery Fleet) ---
  getSellerTeamAccess: (token) => request('/api/ecosystem/seller-team/my-access', { token }),
  getSellerTeamMembers: (token) => request('/api/ecosystem/seller-team', { token }),
  inviteSellerTeamMember: (token, body) =>
    request('/api/ecosystem/seller-team/invite', { method: 'POST', token, body }),
  getMyBrands: (token) => request('/api/ecosystem/brands/mine', { token }),
  registerBrand: (token, body) => request('/api/ecosystem/brands', { method: 'POST', token, body }),
  getExporterProfile: (token) => request('/api/ecosystem/exporter/profile', { token }),
  updateExporterProfile: (token, body) =>
    request('/api/ecosystem/exporter/profile', { method: 'PUT', token, body }),
  getAffiliateProfile: (token) => request('/api/ecosystem/affiliates/me', { token }),
  enrollAffiliate: (token, body) =>
    request('/api/ecosystem/affiliates/enroll', { method: 'POST', token, body }),
  createAffiliateLink: (token, body) =>
    request('/api/ecosystem/affiliates/links', { method: 'POST', token, body }),
  getDeliveryPartnerProfile: (token) => request('/api/ecosystem/delivery-partner/me', { token }),
  enrollDeliveryPartner: (token, body) =>
    request('/api/ecosystem/delivery-partner/enroll', { method: 'POST', token, body }),
  getDeliveryLoads: (token) => request('/api/ecosystem/delivery-partner/loads', { token }),
  claimDeliveryLoad: (token, orderId) =>
    request(`/api/ecosystem/delivery-partner/loads/${encodeURIComponent(orderId)}/claim`, {
      method: 'POST',
      token,
      body: {},
    }),

  // --- Amazon & IndiaMART Parity: Generic Axios-compatible REST helpers + Wishlist, Suppliers, Visual Lens & Credit ---
  get: async (path) => {
    const token = await AsyncStorage.getItem('token');
    return { data: await request(path, { method: 'GET', token: token || undefined }) };
  },
  post: async (path, body) => {
    const token = await AsyncStorage.getItem('token');
    return { data: await request(path, { method: 'POST', token: token || undefined, body: body ?? {} }) };
  },
  put: async (path, body) => {
    const token = await AsyncStorage.getItem('token');
    return { data: await request(path, { method: 'PUT', token: token || undefined, body: body ?? {} }) };
  },
  patch: async (path, body) => {
    const token = await AsyncStorage.getItem('token');
    return { data: await request(path, { method: 'PATCH', token: token || undefined, body: body ?? {} }) };
  },
  del: async (path) => {
    const token = await AsyncStorage.getItem('token');
    return { data: await request(path, { method: 'DELETE', token: token || undefined }) };
  },
  getWishlist: (token) => request('/api/wishlist', { token }),
  addWishlist: (token, productId) => request(`/api/wishlist/${encodeURIComponent(productId)}`, { method: 'POST', token, body: {} }),
  removeWishlist: (token, productId) => request(`/api/wishlist/${encodeURIComponent(productId)}`, { method: 'DELETE', token }),
  listSuppliers: (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    ).toString();
    return request(`/api/sellers${qs ? `?${qs}` : ''}`);
  },
  getSupplierStorefront: (sellerId) => request(`/api/sellers/${encodeURIComponent(sellerId)}`),
  getFrequentlyBoughtTogether: (productId) => request(`/api/products/${encodeURIComponent(productId)}/frequently-bought-together`),
  visualSearchUpload: async ({ uri, name, mimeType }) => {
    const token = await AsyncStorage.getItem('token');
    const form = new FormData();
    form.append('image', { uri, name: name || 'lens-query.jpg', type: mimeType || 'image/jpeg' });
    const res = await fetch(`${API_BASE_URL}/api/search/visual`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Visual search failed: ${res.status}`);
    return data;
  },
  getMyCreditLines: (token) => request('/api/edge/credit-lines/mine', { token }),

  // --- Clippable Vouchers, Stacking & Seller Promos ---
  discoverCoupons: (token, params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    ).toString();
    return request(`/api/coupons/discover${qs ? `?${qs}` : ''}`, { token });
  },
  getMyClippedCoupons: (token) => request('/api/coupons/clipped/mine', { token }),
  clipCoupon: (token, id) =>
    request(`/api/coupons/${encodeURIComponent(id)}/clip`, { method: 'POST', token, body: {} }),
  unclipCoupon: (token, id) =>
    request(`/api/coupons/${encodeURIComponent(id)}/clip`, { method: 'DELETE', token }),
  validateCouponStack: (token, body) =>
    request('/api/marketing/coupons/validate-stack', { method: 'POST', token, body }),
  getSellerCoupons: (token) => request('/api/marketing/seller/coupons', { token }),
  createSellerCoupon: (token, body) =>
    request('/api/marketing/seller/coupons', { method: 'POST', token, body }),
  toggleSellerCoupon: (token, id) =>
    request(`/api/marketing/seller/coupons/${encodeURIComponent(id)}/toggle`, {
      method: 'PATCH',
      token,
      body: {},
    }),

  // --- Amazon & IndiaMART Operations Panels (Account Health, TradeKhata, Account Manager & NACH) ---
  getAccountHealth: (token) => request('/api/panels/account-health/me', { token }),
  submitPolicyAppeal: (token, violationId, body) =>
    request(`/api/panels/account-health/violations/${encodeURIComponent(violationId)}/appeal`, {
      method: 'POST',
      token,
      body,
    }),
  getTradeKhata: (token) => request('/api/panels/trade-khata', { token }),
  addTradeKhataEntry: (token, body) =>
    request('/api/panels/trade-khata/entries', { method: 'POST', token, body }),
  sendTradeKhataReminder: (token, partyName) =>
    request('/api/panels/trade-khata/remind', {
      method: 'POST',
      token,
      body: { partyName },
    }),
  getSellerAccountManager: (token) => request('/api/panels/seller/account-manager', { token }),
  updateNachMandate: (token, body) =>
    request('/api/panels/seller/nach-mandate', { method: 'PATCH', token, body }),
  submitPublicIntake: (body) =>
    request('/api/inquiries/public-intake', { method: 'POST', body }),

  // --- Mobile Technician, Returns/Warranty, Service Quotes, Product CRUD, Notifications & Payout Bank ---
  getWorkOrderDetail: (token, id) =>
    request(`/api/services/work-orders/${encodeURIComponent(id)}`, { token }),
  sendServiceQuotation: (token, bookingId, body) =>
    request(`/api/services/bookings/${encodeURIComponent(bookingId)}/quotations`, { method: 'POST', token, body }),
  respondServiceQuotation: (token, quotationId, action, note) =>
    request(`/api/services/quotations/${encodeURIComponent(quotationId)}/respond`, {
      method: 'POST',
      token,
      body: { action, ...(note ? { note } : {}) },
    }),
  rescheduleServiceBooking: (token, bookingId, preferredDate, timeSlot) =>
    request(`/api/services/bookings/${encodeURIComponent(bookingId)}/reschedule`, {
      method: 'PATCH',
      token,
      body: { preferredDate, timeSlot },
    }),
  cancelServiceBooking: (token, bookingId, reason) =>
    request(`/api/services/bookings/${encodeURIComponent(bookingId)}/cancel`, {
      method: 'POST',
      token,
      body: { reason },
    }),
  payServiceWorkOrder: (token, workOrderId) =>
    request(`/api/services/work-orders/${encodeURIComponent(workOrderId)}/pay`, {
      method: 'POST',
      token,
      body: { action: 'INITIATE' },
    }),
  getMyAmcs: (token) => request('/api/services/amc-contracts/mine', { token }),
  updateAmcContract: (token, amcId, action, note) =>
    request(`/api/services/amc-contracts/${encodeURIComponent(amcId)}`, {
      method: 'PATCH',
      token,
      body: { action, ...(note ? { note } : {}) },
    }),
  getServiceTechnicians: (token) => request('/api/services/technicians', { token }),
  getMyReturns: (token) => request('/api/returns/mine', { token }),
  requestReturnWithDetails: (token, body) =>
    request('/api/returns', { method: 'POST', token, body }),
  getMyWarranty: (token) => request('/api/returns/warranty/mine', { token }),
  registerWarranty: (token, body) =>
    request('/api/returns/warranty/register', { method: 'POST', token, body }),
  submitWarrantyClaim: (token, body) =>
    request('/api/returns/warranty/claims', { method: 'POST', token, body }),
  createPriceDropAlert: (token, productId, targetPrice) =>
    request(`/api/stock-alerts/price-drop/${encodeURIComponent(productId)}`, {
      method: 'POST',
      token,
      body: targetPrice ? { targetPrice } : {},
    }),
  createProduct: (token, body) => request('/api/products', { method: 'POST', token, body }),
  updateProduct: (token, id, body) =>
    request(`/api/products/${encodeURIComponent(id)}`, { method: 'PUT', token, body }),
  deleteProduct: (token, id) =>
    request(`/api/products/${encodeURIComponent(id)}`, { method: 'DELETE', token }),
  getMyNotifications: (token) => request('/api/notifications', { token }),
  markNotificationRead: (token, id) =>
    request(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH', token, body: {} }),
  markAllNotificationsRead: (token) =>
    request('/api/notifications/read-all', { method: 'PATCH', token, body: {} }),
  getSellerPayoutAccount: (token) => request('/api/sellers/me/payout-account', { token }),
  updateSellerPayoutAccount: (token, body) =>
    request('/api/sellers/me/payout-account', { method: 'PUT', token, body }),
  getAdminServiceOverview: (token) => request('/api/services/admin/overview', { token }),
  verifyServiceProvider: (token, providerId, verificationStatus) =>
    request(`/api/services/admin/providers/${encodeURIComponent(providerId)}/verify`, {
      method: 'PATCH',
      token,
      body: { verificationStatus },
    }),
  getProcurementPurchaseOrders: (token) => request('/api/procurement/purchase-orders', { token }),
  decideProcurementRequisition: (token, id, decision, note) =>
    request(`/api/procurement/requisitions/${encodeURIComponent(id)}/decide`, {
      method: 'POST',
      token,
      body: { decision, ...(note ? { note } : {}) },
    }),
  convertRequisitionToPo: (token, id) =>
    request(`/api/procurement/requisitions/${encodeURIComponent(id)}/convert-to-po`, {
      method: 'POST',
      token,
      body: {},
    }),
  reconcileProcurementPo: (token, id, invoiceNumber) =>
    request(`/api/commerce/b2b/purchase-orders/${encodeURIComponent(id)}/reconcile-invoice`, {
      method: 'POST',
      token,
      body: { invoiceNumber },
    }),
};
