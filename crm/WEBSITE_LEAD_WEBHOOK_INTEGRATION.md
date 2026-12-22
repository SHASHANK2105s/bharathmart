# Website Lead Webhook Integration

## Endpoint

- Method: `POST`
- URL: `/api/leads/webhook`
- Content-Type: `application/json`
- Authentication: `X-Webhook-Secret: YOUR_LEAD_WEBHOOK_SECRET`

The secret must be stored only on the website backend/server and must never be exposed to browser JavaScript.

## Fields

Required:

- `name`
- At least one of `phone` or `email`

Optional:

- `company`
- `state`
- `city`
- `product`
- `category` (used as the product when `product` is absent)
- `source` (defaults to `Website`)
- `campaign`
- `notes`
- `requirement` or `details`
- `external_lead_id` (idempotency key for retries)

## Example request

```json
{
  "name": "Website Test Customer",
  "company": "Website Test Industries",
  "phone": "9000000001",
  "email": "website-test@example.com",
  "state": "Karnataka",
  "city": "Mysuru",
  "product": "Processing Machine",
  "category": "Processing",
  "source": "Website",
  "campaign": "CRM Website Test",
  "notes": "Automated website webhook test"
}
```

Example backend request:

```js
await fetch(`${CRM_URL}/api/leads/webhook`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Webhook-Secret': process.env.YOUR_LEAD_WEBHOOK_SECRET,
  },
  body: JSON.stringify(formData),
});
```

## Responses

Created (`201`):

```json
{
  "success": true,
  "created": true,
  "lead_id": "ENQ-0001",
  "status": "assigned",
  "assigned_to": 12
}
```

Duplicate (`409`):

```json
{
  "success": true,
  "created": false,
  "duplicate": true,
  "existing_lead": { "id": "ENQ-0001" }
}
```

Common errors:

- `400`: invalid JSON, missing required fields, or malformed phone/email
- `401`: missing or incorrect `X-Webhook-Secret`
- `503`: `LEAD_WEBHOOK_SECRET` is not configured in production
- `500`: unexpected server-side failure

Configure `LEAD_WEBHOOK_SECRET` in the CRM server environment. Never commit it, print it in logs, place it in a URL, or send it from customer-facing browser code. Website retries should reuse `external_lead_id` (`enquiry_id`); ordinary repeated phone/email submissions within 30 days are reported as duplicates.

## SLA & Territory Management
The website developer does not need to implement SLA logic. SLA management is handled entirely by the CRM based on the **Configured Response SLA** set by the Super Admin in the CRM settings. The CRM automatically handles lead creation, state + category routing, SLA initialization, countdown tracking, breach escalation, reassignment, and notifications.

For the complete developer handover package, refer to:
- `docs/WEBSITE_TO_CRM_INTEGRATION_HANDOVER_PACKAGE.md`
