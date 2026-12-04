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

Get a key from **Seller Dashboard → API Keys → Create key**. The full
key is shown to you exactly once, at creation — BharathMart never stores
it in a retrievable form, only a hash, the same way it never stores your
account password in plain text. If you lose it, revoke it and create a
new one.

A revoked key stops working immediately. There's no automatic expiry —
keys are valid until you revoke them.

## Rate limits

**60 requests per minute per API key.** This is generous for a real
catalog sync (bulk product updates, a full inventory refresh), but it is
a real ceiling — a `429` response means you've hit it; back off and
retry after the window resets (see the `RateLimit-*` response headers).

The limit is per key, not per IP — if you run multiple integrations,
give each its own key so they don't share one limit.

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

### What NOT to assume about webhook delivery

Being upfront about the current limits, since your system will build
around them:

- **No retries.** If your endpoint is down or times out (5 second
  timeout on our side), that delivery is simply lost — BharathMart does
  not queue and retry it later. If reliability matters to you, poll
  `GET /products/:id` (or a future orders-list endpoint) periodically as
  a backstop rather than trusting webhooks as your only source of truth.
- **No delivery log or replay.** There's currently no way to see past
  deliveries or ask BharathMart to resend one.
- **At-most-once, not guaranteed-once.** A delivery that times out on
  our side but actually reached your endpoint (a slow response) won't be
  retried — you may occasionally get zero deliveries for an event, never
  more than one.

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
