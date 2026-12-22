# BHARATHMART — SECURITY AND ACCESS CONTROL REPORT

- **Zero Credential & Secret Exposure:** Sensitive secrets read from environment variables; bank account & PAN fields encrypted at rest (`AES-256-GCM`, `encryption.ts`); JWT HS256 secret checks enforced in production.
- **Role & Resource Ownership Enforcement Across All New Endpoints (`master_commercial_journeys.test.ts` + `panel_rbac_parity.test.ts`):**
  - Cross-buyer IDOR blocked: `GET /api/services/work-orders/:id` rejects unrelated buyer (`403`), verified in `master_commercial_journeys.test.ts`.
  - Technician scope: `GET /api/services/technician/work-orders` returns strictly work orders assigned to caller's `TechnicianProfile.id`.
  - State transition role guards: Providers cannot self-approve `CUSTOMER_APPROVED` (`403`); buyers cannot self-settle `SETTLED` or assign technicians (`403`); invalid state jumps rejected (`400`).
  - Admin RBAC boundaries: Service Category CRUD, Provider Verification, SLA Policies, Consolidated Analytics (`/commerce/analytics/consolidated`), and 2027 Compliance Checklist reject `BUYER` / `SELLER` callers (`403`).
- **Dark Pattern & Payment Bypass Guards:** Paid subscriptions & sponsored service boosts block non-mock upgrades without verified gateway signatures (`402 PAYMENT_REQUIRED` in production); `ProductServiceAddon` forces `isDefaultChecked: false`.
