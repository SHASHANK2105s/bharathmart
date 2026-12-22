# Digital Marketing Work Plan — 5 Dec 2026

## Owner request

Build the Digital Marketing workflow in the supplied TECHNOPAC CRM image, preserve existing CRM behaviour, use manual tracking first for ad platforms, and verify it end to end.

## Image coverage

| Image section | CRM implementation | Status |
|---|---|---|
| Strategy & master plan | Annual, quarterly, and monthly plans; goals, product/category, industry, audience, geography, competitor and keyword research; lead/revenue targets; six channel objectives; active/paused/completed status. | Built and tested |
| Content & creative production | Existing content calendar and reviewer/publish approval retained; work items support briefs, type, owner, due date, source/evidence URL, channel checklists and published URL. | Built and tested |
| Six channel execution groups | SEO, Meta Ads, Google Ads, YouTube, Website/CRO, and Meta/Social each have an operational checklist and platform-specific manual metric fields. | Built and tested |
| Publishing, leads & CRM | UTM link builder; campaign attribution; lead quality/duplicate reasons; sales handover; quotation and confirmed-order counts; published URL required after approval. | Built and tested with the existing campaign/content workflow |
| Budget & financial control | Monthly channel allocations; Super Admin approval and increase approval; no self-approval; spend cap shared across campaign spend, unlinked manual spend, agency/production costs and GST; invoice/payment details; threshold warning; CPL, CPQL, CPA/CAC, ROI and ROAS. | Built and tested |
| Optimization loop | Daily/weekly/monthly review periods and pause, scale, A/B test, SEO refresh, retargeting and conversion actions; owner, hypothesis, decision, result and status. | Built and tested |
| Reporting & dashboards | Overview totals; target achievement; channel and plan/campaign attribution; content planned/published/on-time/approval turnaround; manually recorded daily reach, views, clicks, engagements, leads, conversions, and watch time; top/bottom content by engagement; confirmed-order revenue; CSV export; scheduled PDF, Excel, or CSV reports with in-app history and owner-only downloads. | Built and tested |
| Access, governance, audit | Existing Digital Marketing module permissions; manager/editor separation; read-only Sales Manager and Management Viewer scope; manager-only financials; Super Admin budget approvals; audit rows for plan, work, metrics, budget and optimization changes. | Built and tested |
| Integrations / data sync | Manual entry is supported for channel metrics, per the owner’s choice to connect platforms later. UTM and existing CRM lead attribution remain active. | Platform API sync intentionally deferred |
| Scheduled Email/PDF/Excel reports | Weekly/monthly scheduling, PDF/XLSX/CSV generation, pause/resume, run-now, owner-only in-app downloads and history. Email delivery uses the existing CRM mail service and the user’s own CRM address only. | Built and tested; live SMTP delivery depends on mail configuration |
| Specialist marketing titles | SEO Executive, Ads Executive, Designer, Video Editor, and Website Admin use the existing CRM designation field. Assignment checks, channel work, campaign visibility, content, and lead visibility are limited by the matching specialty. Marketing Manager and Super Admin retain management access; Sales Manager and Viewer are read-only. | Built and tested without adding new CRM tiers |

## Key product decisions

| Decision | Reason |
|---|---|
| Channel metrics are manually entered first. | The owner selected manual tracking before connecting ad platforms. |
| Conversion/order count means confirmed CRM orders. | Keeps Marketing numbers consistent with the CRM owner-screen rule. |
| Marketing users do not see gross margin. | Gross margin remains in the restricted finance workflow. |
| Campaign spend, manual task spend, and GST-inclusive costs share the approved channel allocation. | Prevents spend from bypassing the Super Admin-approved monthly cap. |
| Published content needs a valid live URL. | Gives the calendar a verifiable publication record. |

## Verification

- `npm run test:marketing-workplan`: **22 passed, 0 failed** on an isolated database. Checks plan targets, specialist assignment boundaries, manual metrics, financial masking, evidence URL validation, budget and GST-inclusive spend ceilings, approval separation, optimization, report totals, PDF/XLSX/CSV generation, owner-only downloads, and read-only viewer permissions.
- `node test/marketing-panels-browser.test.js`: **39 passed, 0 failed** on an isolated database and disposable local server. Includes authenticated campaign/workplan/report APIs, specialist scope for campaign/content/workplan data, campaign/content lifecycle, daily content metrics and engagement ranking, plan and channel task creation, monthly PDF schedule creation from the UI, pause/resume/run-now, manager/executive/SEO specialist/viewer roles, State Head access preservation, no browser console or HTTP errors, and 390px layout.
- Exact budget check: ₹600 manual media + ₹200 vendor cost + ₹36 GST = **₹836 actual**; ₹1,500 approved after an increase; **₹664 remaining**.
- Exact campaign regression: ₹30,000 spend, ₹300,000 confirmed-order revenue, **10.00× ROAS and 900% ROI**.
- Syntax checks and `git diff --check` are run as the final verification step.

## Files

- Service/routes: `services/marketing-workplan.js`, `routes/marketing-panel.js`, `routes/marketing.js`, `services/marketing-desk.js`, `services/admin-today.js`.
- UI: `public/js/marketing-panel-ui.js`, `public/js/sa-today-ui.js`, `public/css/marketing-panel.css`, `public/index.html`.
- Tests: `test/marketing-workplan-verification.js`, `test/marketing-panels-browser.test.js`; npm script `test:marketing-workplan`.

## Owner action

The panel is ready for manual operation after the CRM server is restarted so it loads the new routes, services, scheduler, and UI. Platform API connections remain deferred as requested. Scheduled artifacts generate in-app; live email delivery requires working SMTP settings.
