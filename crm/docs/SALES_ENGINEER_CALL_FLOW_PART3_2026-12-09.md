# Sales Engineer Call Flow — Part 3: Quotation Preparation

**Date:** 9 December 2026  
**Status:** Partially implemented locally; not committed or deployed.

## What was inspected

Part 1 and Part 2 reports, the existing Sales Engineer generator, the shared technical-requirement form, machine matcher, quotation creation and send routes, discount approvals, price list, PDF/letterhead, customer response and revision code were inspected. The CRM already has one quotation lifecycle and should continue using it.

| Area | Existing behavior | Part 3 change / result |
|---|---|---|
| Customer requirements | Existing shared form stores structured requirement data and can search the active machine price list. | The Generator now checks product, pack size, output/speed, and packaging style/material before preparation. |
| Requirement save | Generator silently ignored a failed save and continued to create the quote. | A failed save now stops preparation; the API also checks the saved record for Generator workflow requests. |
| Machine price | Quote calculation resolves active price-list codes server-side. | Generator workflow requests are checked again against active, positive-priced catalog items before quote creation. |
| GST display | Generator preview previously substituted 18% when an item's GST field was missing or invalid. | It now displays only the rate on the selected price-list item and blocks quote creation if a selected item has no valid tax value. The marked API workflow performs the same check. |
| Discount / approvals | Existing approval limits, reasons, approver routing and self-approval controls remain in the quote service. | Reused without changes. |
| Sending, responses, revisions | Existing PDF/send, customer response, follow-up and revision workflows remain. | Reused without changes. |

## Main changes

- Added a quotation-readiness result to the existing requirement form. It distinguishes “enough information to search” from “enough information to prepare a quote.”
- The Generator identifies missing requirement details and scrolls the Sales Engineer to the form.
- The Generator now saves the requirement before submitting the quote. It no longer hides save failures.
- `POST /api/quotations` validates saved requirements and active catalog price/tax data for the official Sales Engineer Generator workflow. The existing general quotation API remains compatible with legacy workflows.
- The generator explains that configurable machine options are not connected to a verified configuration master and are therefore not offered or priced.

## Data and safety

- No database schema change or live data edit was made.
- No prices, GST rates, machine details, options or commercial terms were invented.
- Existing discounts, quote approval, PDF, send, response, revision, RBAC, scope and audit behavior were not replaced.
- All workflow changes are local and uncommitted; nothing was deployed.

## Verification

- `node --check` passed for `public/js/requirement-ui.js`, `public/js/generator-ui.js`, and `routes/quotations.js`.
- `git diff --check` passed (Git printed existing LF-to-CRLF normalization notices).
- The pure machine-matching assertions passed **8/8**.
- The isolated HTTP requirement suite could not complete: one run was blocked by test-server `spawn EPERM`; an elevated retry was blocked when the temporary server exited during concurrent SQLite migration startup (`SQLITE_BUSY`). Therefore the new API assertions have not yet passed end to end.
- The isolated Sales Engineer quotation browser suite returned **13/14**, with one timeout waiting for a quotation response or machine-match result. This needs a clean isolated rerun before calling browser verification complete.

## Remaining work before Part 3 can be marked complete

1. Rerun the isolated requirement API and quotation browser suites when no other test server is starting against the temporary test setup; confirm the new incomplete-requirement rejection and valid quote result.
2. There is no machine configuration/options master in the inspected repository. Super Admin needs a verified, approved model-to-option catalog with option inclusion and pricing rules before those choices can safely appear on quotations.
3. The price-list schema has no expiry/approval-state fields. The Generator verifies active items and catalog tax values, but cannot distinguish expired or unapproved price records until that business data model exists.
4. Delivery, installation, warranty, exclusions and standard payment terms depend on the existing quotation letterhead/standard-terms setup. Missing approved company terms must be entered by an authorized owner before the issued PDF can be considered complete.
5. Technical review for a no-match or ambiguous machine fit is not an approval workflow yet. The matcher can show “Check”/warnings, but a formal technical-review queue, reviewer authority and audit transition remain unbuilt.

**Conclusion:** Part 3 is not complete. The Generator’s requirement-save and price/tax readiness gaps are fixed in the local code, but configuration, catalog lifecycle, technical review and clean end-to-end verification remain open.
