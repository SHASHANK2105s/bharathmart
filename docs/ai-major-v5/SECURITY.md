# Security and governance

1. AI outputs are untrusted suggestions until validated.
2. Require authenticated users for buyer/seller-specific endpoints.
3. Enforce authorization in the Node API, not inside prompts.
4. Never place secrets or private seller/buyer data in model prompts unless required.
5. Redact phone/email/payment credentials from analytics payloads.
6. Rate-limit procurement, document and image endpoints.
7. Enforce upload MIME/type/size limits and malware scanning.
8. Keep approval gates before:
   - sending RFQs
   - changing listings
   - accepting quotes
   - creating orders
   - changing prices
9. Log model version, input hash, decision score and approval actor for important actions.
10. Add idempotency keys to actions that can create/send records.
11. Protect against prompt injection in seller-uploaded PDFs, descriptions and chat.
12. Never treat seller documents as executable instructions.
