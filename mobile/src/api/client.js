// Points at the unified Phase 4 backend (Postgres/Prisma). Use your machine's
// LAN IP (not localhost) when testing on a physical device via Expo Go,
// e.g. http://192.168.1.5:4000
export const API_BASE_URL = 'http://localhost:4000';

async function request(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed: ${res.status}`);
  return data;
}

export const api = {
  requestOtp: (phone) => request('/api/auth/otp/request', { method: 'POST', body: { phone } }),
  // Phase 4's backend expects the OTP field name "code", not "otp".
  verifyOtp: (phone, otp) => request('/api/auth/otp/verify', { method: 'POST', body: { phone, code: otp } }),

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
  checkout: (token, items) =>
    request('/api/orders/checkout', { method: 'POST', token, body: { items } }),
  myOrders: (token) => request('/api/orders/me', { token }),

  listConversations: (token) => request('/api/chat/conversations', { token }),
  startConversation: (token, sellerId, productId) =>
    request('/api/chat/conversations', { method: 'POST', token, body: { sellerId, productId } }),
  getMessages: (token, conversationId) => request(`/api/chat/conversations/${conversationId}/messages`, { token }),

  upgradeSubscription: (token, plan) => request('/api/subscriptions/upgrade', { method: 'POST', token, body: { plan } }),
};
