# BharathMart Seller API (v1)

Programmatic catalog and inventory sync for your own systems — ERP,
warehouse software, a spreadsheet macro, whatever you run. This is the
same API surface a seller could otherwise only use through the
BharathMart dashboard, exposed so your systems can call it directly.

This is a real integration surface other people's software will depend
on — if you're the seller, get an API key from **Seller Dashboard → API
Keys**, and keep it secret.

## Authentication

Every request needs an `Authorization` header with your API key as a
bearer token:

```
Authorization: Bearer bm_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

Get a key from **Seller Dashboard → API Keys → Create key** (verified sellers only). Keys support granular scopes (`products:read`, `products:write`, `orders:read`, `orders:ship`, `returns:read`, `webhooks:manage`), `SANDBOX` (`bm_test_`) or `PRODUCTION` (`bm_live_`) environments, configurable expiry (`expiresInDays`), optional IP allowlists, and key rotation.

## Rate limits & Quotas

**Per-key configurable rate limit (default 60 requests per minute) and daily quota (default 10,000 requests/day).** Exceeding either returns HTTP `429` (`API_KEY_RATE_LIMIT_EXCEEDED` or `API_KEY_DAILY_QUOTA_EXCEEDED`) with `X-RateLimit-Limit` and `X-RateLimit-Remaining` headers.

OpenAPI 3.0 specification: `GET /api/v1/seller/openapi.json`.
Additional V7 endpoints: `GET /api/v1/seller/orders`, `PATCH /api/v1/seller/orders/:id/ship`, `GET /api/v1/seller/returns`.

## Base URL

```
https://<your-deployment>/api/v1/seller
```

Everything below is relative to this base.

## Products

### List your products

```
GET /products?page=1&pageSize=25
```

`pageSize` maxes out at 100. Response:

```json
{
  "products": [ /* full product objects, each with its variants array */ ],
  "page": 1,
  "pageSize": 25,
  "total": 143
}
```

### Get one product

```
GET /products/:id
```

404s if the product doesn't exist or isn't yours.

### Create a product

```
POST /products
Content-Type: application/json
```

Body: the same fields the seller dashboard's "Add Product" form sends —
`title`, `description`, `categoryId`, `images`, pricing fields
(`priceFixed` for a B2C-style fixed price, or `priceMin`/`priceMax`/`moq`
for a B2B wholesale listing — which set applies depends on your account
type), `stock`, `hsnCode`, `gstRatePercent`, and an optional `variants`
array for size/color/etc. combinations. See the dashboard's own product
form for the full field list — this endpoint validates and shapes data
identically to it (same Zod schema, same B2B/B2C field stripping).

**A product created here enters the same moderation queue as one created
through the dashboard** (`status: "PENDING"`) — this API is not a way to
skip review. It becomes visible to buyers once an admin approves it,
same as always.

Returns `201` with the created product (including its assigned `id`) on
success, `400` with a validation error otherwise.

### Update a product

```
PUT /products/:id
Content-Type: application/json
```

Partial updates are fine — send only the fields you're changing. **Like
creating one, editing a product's content (title, description, images,
category, etc.) re-sends it through moderation** — same as editing it in
the dashboard. If you only need to update the stock count, use the stock
endpoint below instead, which does not require re-approval.

### Delete a product

```
DELETE /products/:id
```

Returns `204` on success. This is permanent — there's no "un-delete."

### Update stock

```
PATCH /products/:id/stock
Content-Type: application/json

{ "stock": 42 }
```

For a variant, include which one:

```json
{ "stock": 12, "variantId": "clxxxxxxxxxxxx" }
```

**This is the one write in this API that does NOT require moderation
re-approval** — a bare quantity change doesn't need a content review,
and inventory sync jobs typically run far too often to wait on one. It
also triggers the same back-in-stock/low-stock buyer and seller alerts
the dashboard does — set `stock` above zero on a previously out-of-stock
item and BharathMart notifies every buyer who asked to be told.

## Webhooks (optional)

Configure a webhook URL from **Seller Dashboard → API Keys → your key →
Webhook**. Once set, BharathMart will `POST` a signed payload to that URL
whenever one of your orders changes:

- `order.placed` — a new order came in
- `order.status_changed` — an existing order's status changed (shipped,
  delivered, cancelled, etc.)

### Payload

```json
{
  "event": "order.status_changed",
  "orderId": "clxxxxxxxxxxxx",
  "status": "SHIPPED",
  "totalAmount": 1499.0,
  "createdAt": "2026-09-10T09:00:00.000Z"
}
```

### Verifying a delivery actually came from BharathMart

Every delivery includes an `X-BharathMart-Signature` header — an
HMAC-SHA256 hex digest of the raw request body, signed with the
`webhookSecret` you were shown when you set the webhook URL (shown again
any time you update the URL, since a different receiving endpoint needs
it too). Recompute it yourself and compare:

```js
const crypto = require("crypto");

function isValidSignature(rawBody, signatureHeader, webhookSecret) {
  const expected = crypto.createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader));
}
```

Reject anything that doesn't match — treat a mismatched signature as if
the request never happened.

### Webhook Delivery Guarantees & Retries

- **Durable Retries:** Webhooks are enqueued onto `BackgroundJob` (`WEBHOOK_DELIVERY`) and retried up to **5 attempts** with exponential backoff and SSRF validation (`isSafeRemoteUrlAsync`, `redirect: "error"`).
- **Delivery History & Secret Rotation:** Inspect 24h usage metrics & webhook delivery logs via `GET /api/seller/api-keys/usage` or Seller Dashboard → API Keys, and rotate signing secrets anytime via `POST /api/seller/api-keys/:id/rotate-webhook-secret`.

## Errors

Standard HTTP status codes. Error responses are always
`{ "error": "human-readable message" }`. Common ones:

| Status | Meaning |
|---|---|
| 401 | Missing, malformed, or revoked API key |
| 403 | The resource exists but isn't yours |
| 404 | Doesn't exist |
| 400 | Validation failed — see the message for which field |
| 429 | Rate limited — see "Rate limits" above |
