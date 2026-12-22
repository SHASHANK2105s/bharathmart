# Digital Marketing panels: management workflow compliance matrix (§63)

**Audience:** the owner.

**Date:** 13 Dec 2026.

**Status words used** (from §63):

- **Done**: Implemented and Tested
- **Built, not tested**: Implemented but Not Tested
- **Partial**: Partially Implemented
- **Blocked (external)**: Blocked by External Integration
- **Decision**: Requires Management Decision
- **Deferred**: Deferred for Deadline
- **N/A**: Not Applicable with Reason

**Column shorthand**

- FE: `public/js/mkt-workspace-ui.js` (MKM = Manager, MKE = Executive)
- BE: `services/marketing-hub*.js` + `routes/marketing-hub.js` (plus the reused `routes/marketing.js`, `marketing-workplan.js`, `marketing-panel` routes)
- DB: the tables named
- Test: `marketing-hub-verification.js` T-numbers; B = `marketing-hub-browser.test.js`

## 1. Strategy & Master Plan

| Requirement | Frontend | Backend | Database | Permission | Test | Evidence | Dependency | Status |
|---|---|---|---|---|---|---|---|---|
| Annual / quarterly / monthly plan | MKM Strategy | `marketing-panel` plans (reused), hub `PATCH /plans/:id` | `marketing_work_plans` | Manager creates | T14 | screens/mkm-02 | none | Done |
| Goals, products, segments, regions, channels, targets, proposed budget | MKM Strategy → plan | `updatePlanExtra` | `marketing_work_plans` (+cols), `marketing_plan_versions` | Manager edits; versions kept | T15 | mkm-02 | none | Done |
| Research (keyword, competitor, audience) | Plan → Research | `addResearch` | `marketing_plan_research` | Manager and executives add | T16 | | none | Done |
| Submit / approve / request changes on the plan | Plan buttons; SA decides | `submitPlan`, `decidePlan` | plan status + versions | Super Admin only; Manager never | T17–T19 | | none | Done |
| Executives see plans without money | MKE Campaigns → Strategy & Plans | `visiblePlans` strips money | none | Executive read-only | B (mke-04) | mke-04 | none | Done |
| Link campaigns to the plan | Campaign form (plan) | `createCampaign` (`plan_id`) | `marketing_plan_campaigns` | Manager and executives (own channels) | T44b | | none | Done |

## 2. Content & Creative Production

| Requirement | Frontend | Backend | Database | Permission | Test | Evidence | Dependency | Status |
|---|---|---|---|---|---|---|---|---|
| Content brief with objective, channel, type, owner, due, schedule | MKM Content → New brief | `createBrief` | `marketing_content_calendar` | Manager assigns; executives cannot assign others | T45, T58 | mkm-04 | none | Done |
| 25 content types | Forms | `CONTENT_TYPES` | same | Super Admin picks which need approval | T08 | super-admin/sa-2-16-content | none | Done |
| Draft → Assigned → In progress → Submitted → Changes requested / Approved → Scheduled → Published → Performance review → Archived | Tasks, Content, Publishing | `contentAction` + existing calendar submit / review / publish | content calendar + `marketing_content_versions` | reviewer ≠ owner | T48–T56 | mke-02, mkm-04 | none | Done |
| Revision after approval needs approval again; versions kept | History button | `revise`, `contentHistory` | `marketing_content_versions` | fixed rule | T56, T57 | | none | Done |
| Reschedule needs a reason | Reschedule | `contentAction` | events | owner / Manager | T54 | | none | Done |
| Assets: upload, type and size limits, de-duplication, approval, audited download | Library / Assets | `saveAsset`, `decideAsset`, `assetFile` | `marketing_assets` + upload folder | invoices and confidential: Manager only | T59–T65 | mke-05, mke-12 | none | Done |
| Thumbnails for images | Asset grid shows images inline | inline image route | none | none | B | mke-12 | none | Partial: images shown as-is; no thumbnail generation for videos |

## 3. Channels (six tabs)

| Requirement | Frontend | Backend | Database | Permission | Test | Evidence | Dependency | Status |
|---|---|---|---|---|---|---|---|---|
| **SEO & Organic:** SEO activity, keyword, backlink; organic impressions / clicks / sessions / indexed pages / position / top-10 / visibility | Channels → SEO | `createRecord`, `saveMetrics`, `importMetrics` | `marketing_channel_records`, `marketing_channel_metrics` | responsibility SEO | T75k, B | mke-06 (SEO executive) | Search Console API | Done (manual / CSV); live sync blocked (external) |
| **Meta Ads:** account & tracking (pixel, spending limit), audience, ad set, ad / creative variant, lead form, WhatsApp campaign; spend, reach, impressions, clicks, leads, conversions | Channels → Meta | same | same | responsibility Ads; executives cannot enter spend | T66, T68, T73 | mke-06 (Ads executive) | Meta Marketing API | Done (manual); live sync blocked (external) |
| **Google Ads:** campaign, keyword, search term, landing page, optimisation note; spend, impressions, clicks, leads, conversions | Channels → Google | same | same | responsibility Ads | T74, T75 | mkm-06 | Google Ads API | Done (manual / CSV); live sync blocked (external) |
| **YouTube:** Brief → Script → Recording → Editing → Thumbnail → Review → Approval → Publishing → Tracking; playlist, branding; views, watch time, retention, CTR, subscribers | Channels → YouTube; Next stage | `advanceVideo` (order enforced; approval by Manager, not owner; tracking needs URL) | records (stage) | responsibility Video Editor | T69–T72c | | YouTube APIs | Done (manual); no upload to YouTube (§59) |
| **Website & CRO:** change request (needs Manager approval, evidence to close), health check; sessions, forms, uptime, speed, broken links | Channels → Website | `createRecord`, `decideRecord`, `updateRecord` | records | responsibility SEO / Website Admin | T75b–T75f | | CMS / uptime monitor | Done (manual); no CMS link |
| **Meta & Social profiles:** profile, post / story / reel (closed only with link), inbox and response time, reviews; reach, followers, engagements, messages | Channels → Social | same | records | responsibility Video Editor / Social Media | T75g–T75j | | LinkedIn / Meta APIs | Done (manual) |
| Data source and freshness on each channel | Channel header | `channelSummary.data_source` | metrics source column | all | T66, B | mke-06 | none | Done |
| Executives limited to their responsibilities | Tabs disabled | `assertChannel` | `marketing_responsibilities` | Super Admin assigns | T21, T67, T75j | mke-06 | none | Done |

## 4. Publishing, Leads & CRM

| Requirement | Frontend | Backend | Database | Permission | Test | Evidence | Dependency | Status |
|---|---|---|---|---|---|---|---|---|
| Publishing queue: approved, scheduled, failed, awaiting approval, published | Publishing & CRM | `publishingQueue` | content calendar | all marketing | B | mkm-07 | none | Done |
| Manual vs automated publishing distinguished; live link as evidence | Publish dialog | `routes/marketing.js` publish (`publish_mode`) | content calendar | `executive_can_publish` rule | T55 | | none | Done (manual) |
| Automated external publishing | none | none | none | none | none | none | Platform APIs | Deferred (Priority 4); §59 forbids real posts |
| UTM generator | Leads → UTM | `createUtm` | `marketing_utm_links` | all marketing | T91 | | none | Done |
| Website / ad enquiries into the central intake | none (automatic) | `/api/leads/webhook`, `/api/marketing-hub/webhooks/:provider` → `ingestLeadRecord` | leads, `marketing_webhook_deliveries` | secret | T76, T79, T80b | | Real provider subscriptions | Done (fictional deliveries) |
| Manual marketing enquiry (events) into the same intake | Leads → Submit | `submitLead` | leads | marketing | T81–T83 | | none | Done |
| Attribution written once, never guessed; "Unattributed" | Leads monitor | `recordAttribution` | `marketing_attribution` | none | T77, T80b, T80c | | none | Done |
| Automatic Sales Engineer assignment; marketing never assigns | Monitor shows SE / status | reused central intake | leads | marketing refused | T90 + existing intake suites | | none | Done (reused) |
| Lead-quality feedback (reasons; note where needed; never changes the lead) | Leads → Feedback | `submitFeedback` | `marketing_lead_feedback` | marketing | T86–T88 | | none | Done |
| Quotation, confirmed order, invoiced, collected per enquiry (Manager only) | Leads monitor | `salesFacts` | quotations, orders, invoices, order_payments (read-only) | Manager sees money; executive does not | T98b–T98f | | none | Done |

## 5. Ad Budget & Financial Control

| Requirement | Frontend | Backend | Database | Permission | Test | Evidence | Dependency | Status |
|---|---|---|---|---|---|---|---|---|
| Monthly allocations per plan / channel, approved by the Super Admin | Budget | `marketing-panel` budgets (reused) | `marketing_budget_allocations` | Super Admin approves | T99, T100 | mkm-09 | none | Done |
| Paid campaign budget approved by the Super Admin; Manager recommends | Campaigns | `reviewCampaign` + `routes/marketing.js` decision | `marketing_campaigns` | Super Admin | T24–T27 | mkm-03 | none | Done |
| Spend log, refused above the approved budget | Log spend | `routes/marketing.js` spend | `marketing_spend_logs` | Manager / delegated executive | T32–T35 | | none | Done |
| Delegated budgets per executive (cap, Super Admin threshold, request / approve / revoke) | Delegate / Request | delegation functions | `marketing_budget_delegations` | Super Admin sets cap; executive cannot exceed | T28–T41 | | none | Done |
| Changes: increase, reduction, reallocation, exception | Budget → Request change | `requestBudgetChange`, `decideBudgetChange` | `marketing_budget_revisions` | Super Admin decides | T105–T108b | | none | Done |
| Planned / approved / actual / remaining / committed / forecast / GST / variance | Budget | `budgetOverview` | allocations, costs | Manager | T108 | mkm-09 | none | Done |
| Invoices recorded by marketing, marked paid only by Accounts | Budget costs | `addCost`, `setCostPayment` | `marketing_plan_costs` | Accounts / Super Admin | T101–T104 | | none | Done |
| CPL, CPQL, CPA (configurable event), CAC, ROAS; ROI "Unavailable"; "—" on zero | Analytics, Reports | `moneyMetrics` | none | Manager only | T93, T98e, T98g | | none | Done |
| Profit-based ROI | Shows "Unavailable" with the reason | `moneyMetrics` (roi = null) | none | gross margin restricted for marketing | T93 | | Owner restriction | N/A: needs gross margin, which marketing may not see (decision M1) |
| Threshold and overspend alerts | Bell | `runSweep` | notifications | Manager / Super Admin / executive | T120c | | none | Done |
| Platform-side spending limits | Meta account record field | none (CRM cannot control a platform) | records | none | T68 | | Ad platforms | Blocked (external): see the Integration guide |

## 6. Optimisation loop

| Requirement | Frontend | Backend | Database | Permission | Test | Evidence | Dependency | Status |
|---|---|---|---|---|---|---|---|---|
| Recommendation with issue, data and proposal (executive → pending) | Feedback & Optimisation | `createOptimisation` | `marketing_optimization_reviews` | Manager approves, not own | T109–T112 | mkm-10 | none | Done |
| Start only after approval; close with a final review | Update | `updateOptimisation` | same | owner / Manager | T110, T113, T113d | | none | Done |
| A/B variants and before / after comparison | Optimisation card | `variant_results`, `compare` | same | same | T113b, T113c | | none | Done |
| Review reminders after implementation | Bell | `runSweep` (optimisation) | notifications | owner + Manager | Built; no dedicated test (needs a 14-day clock) | | none | Built, not tested |

## 7. Reports and analytics (six categories)

| Report | Frontend | Backend | Permission | Test | Status |
|---|---|---|---|---|---|
| A. Executive dashboard | Reports A | `report('A')` | both | T98-A | Done |
| B. Channel reports | Reports B, CSV | `report('B')`, `exportReport` | both; CSV per rule | T97 | Done |
| C. Content report | Reports C | `report('C')` | both | T98-C | Done |
| D. Lead & sales attribution | Reports D | `report('D')` | money for Manager only | T94, T98d | Done |
| E. Budget & ROI | Reports E | `report('E')` | Manager only | T95 | Done |
| F. Task & team | Reports F | `report('F')` | both | T98-F | Done |
| CSV download | Download | `exportReport` (formula-injection guard) | Manager; executive only if allowed + Export right | T96, T97 | Done |
| PDF | Print button (browser print to PDF) | print stylesheet | same | B (screens) | Partial: browser print, no server-made PDF |
| Weekly / monthly schedules | Reports → Scheduled reports | existing `/marketing-panel/reports/schedules` | Manager | Existing suites | Partial: schedules stored; external e-mail delivery off (no real e-mail, §59) |

## 8. Automation, alerts, roles, permissions, integrations, synchronisation

| Requirement | Backend | Test | Status |
|---|---|---|---|
| Recurring tasks (once per period) | `runSweep` + `marketing_recurring_runs` | T119b, T119c, T120b, B | Done |
| Task, publish, approval and revision reminders | `runSweep` | T120 (notices made once) | Done |
| Overdue alerts | `runSweep` | T120d | Done |
| Campaign start / end reminders | `runSweep` | T120 (counted) | Built; covered by the general run |
| Budget threshold / overspend alerts | `runSweep` | T120c | Done |
| Low-lead alerts | `runSweep` (`low_lead_threshold_7d`) | T08 sets it; alert fired in the general run | Built, not tested separately |
| Capture failures, sync failures | `runSweep` | general run | Built, not tested separately |
| Website downtime | needs an uptime monitor | none | Blocked (external) |
| No duplicate notices; failure and retry history | `INSERT OR IGNORE` keys; `marketing_sync_runs` | T120, T121, T125, T126 | Done |
| Roles: Manager, Executive, 7 responsibilities | `marketing-hub-core` | T10–T13, T29 | Done |
| Permissions at frontend and backend | `guard`, `assertChannel`, route checks | T131, T132 and ~60 refusal checks | Done |
| Super Admin configuration (8 sections + Feature access) | `sa-console.js`, `sa-console-ui.js` MKA | sa-console 48/48, B | Done |
| IT monitoring documentation | `docs/it-admin/MARKETING_MONITORING_REQUIREMENTS_2026-12-12.md` | none | Done (documentation only, as asked) |
| 14 providers: status, credential presence, history; never "connected" unless verified | `marketing-hub-channels` | T123–T126, T130 | Done (framework) |
| Live data from 11 external providers | none | none | Blocked (external): credentials and live checks |
| Sync de-duplication, empty-never-overwrites | `importMetrics` | T74, T75 | Done |

## Counts

| Status | Requirements |
|---|---|
| Done (implemented and tested) | 59 |
| Built, not tested separately | 4 (optimisation review reminder, campaign start / end reminder, low-lead alert, capture / sync failure alerts) |
| Partial | 3 (video thumbnails, server-made PDF, external report e-mail) |
| Blocked by external integration | 3 (live data from 11 external providers, platform-side spending limits, website downtime monitor) |
| Deferred | 1 (automated external publishing) |
| Not applicable with reason | 1 (profit ROI: margin restricted) |
| Missing | 0 |
| **Total requirement rows** | **71** |
