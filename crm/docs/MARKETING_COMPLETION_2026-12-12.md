# Digital Marketing Manager (2.15) and Executive (2.16): completion and final acceptance report

**Audience:** the owner.

**Date:** 13 Dec 2026. Deadline Monday 14 Dec.

**Status:** built and tested locally. Not committed, pushed or deployed.

## 1. Summary

| | Marketing Manager (2.15) | Marketing Executive (2.16) |
|---|---|---|
| Workspace | 14-module navy / white sidebar, as in your image 1 | 14-module sidebar, as in your image 1; attendance and leave kept |
| Status | Implemented and tested for internal demonstration | Implemented and tested for internal demonstration |
| Workflow (image 2) | Strategy → Campaigns → Content → Channels → Publishing → Enquiries → Budget → Optimisation → Reports | Same flow, limited to own tasks, own responsibilities and own delegated budget |
| Super Admin | Control Centre → 2.16: 10 pages | Control Centre → 2.17: 6 pages, sharing one rule store |

**How it was built**

- One shared backend (`/api/marketing-hub`) on top of the existing marketing tables, approvals, notifications, file storage and central enquiry intake. Nothing existing was removed.
- The earlier Marketing screen stays reachable from a link on both dashboards.

| Measure | Count |
|---|---|
| Requirements identified (compliance matrix rows) | 71 |
| Implemented and tested | 59 |
| Built, not tested separately | 4 |
| Partially implemented | 3 |
| Blocked by external integration | 3 |
| Deferred | 1 |
| Not applicable with reason | 1 |
| Missing | 0 |

The required 80 functional tests (§56): 79 passed, 1 not applicable with reason (profit ROI).

## 2. Tests

| | Count |
|---|---|
| Executed | 692 (2 new suites + 12 regression suites) |
| Passed | 689 |
| Failed | 3, none caused by marketing. Details in `MARKETING_TEST_EVIDENCE_2026-12-12.md`. |
| Not executed | Live-data suites (phase1 / phase3 / phase2-service-lifecycle), excluded by rule |

**The 3 failures**

1. Command-centre D1: a Sales Engineer call-back rule that was already flagged earlier.
2. One role's landing page timing out on a loaded machine; the role changes between runs.
3. `sales_opportunity` refused 2 calls that only `app.js` makes.

**New suites**

- `marketing-hub-verification.js`: 175 / 175
- `marketing-hub-browser.test.js`: 150 / 150

**Screenshots:** 119 in `docs/evidence/marketing-panel-2026-12-12/screenshots/`:

- every section of both panels
- 7 main screens per role at 1280 / 1366 / 1440 / 1600 / 1920
- the Super Admin pages

None scrolls sideways, and none has console errors.

## 3. Compliance with your restrictions: Marketing Manager (2.15)

| # | Requirement (your message and the original role) | Frontend | Backend enforcement | Test | Result |
|---|---|---|---|---|---|
| 1 | Cannot access quotation margins | No margin field anywhere | Margin / purchase-cost fields never sent | T133 | Passed |
| 2 | Cannot access accounts receivables | No receivables screen | `/api/finance/*` receivables refused | T132 | Passed |
| 3 | Cannot access confidential customer documents | Customer export not offered | Customer and payments export refused | T132 | Passed |
| 4 | Cannot exceed the approved marketing budget | Remaining shown before logging | `BUDGET_EXCEEDED` | T34 | Passed |
| 5 | Budget increases and reallocations follow the approval workflow | Request change; no approve button | Only the Super Admin decides | T105–T108b | Passed |
| 6 | Cannot approve own paid campaign budget | Recommend only | `SUPER_ADMIN_APPROVAL`; own campaign refused | T24, T44 | Passed |
| 7 | Cannot approve own strategy | Submit only | Super Admin only | T18 | Passed |
| 8 | Cannot change marketing rules or responsibilities | Rules shown read-only | Super Admin only | T05, T10 | Passed |
| 9 | Cannot mark invoices paid | No paid option | Accounts / Super Admin only | T101, T103 | Passed |
| 10 | Cannot override central enquiry assignment | No assign button | Marketing refused | T90 | Passed |
| 11 | Cannot delete historical approval or campaign records | No delete; archive only | No delete route; versions and audit kept | T56, T57, T09 | Passed |
| 12 | Cannot bypass publishing restrictions | Publish only when allowed | `APPROVAL_REQUIRED` | T46 | Passed |
| 13 | Responsibilities: strategy, plans, targeting, campaigns, briefs, approvals, monitoring, optimisation, reallocation requests, reports, team, escalations | All 14 modules | — | T14–T19, T25, T41–T45, T51–T52, T64, T72, T99–T108, T112, T114–T118, T94–T98 | Passed |
| 14 | Sees money: spend, CPL, CPQL, CPA, CAC, ROAS, attributed order value, invoiced and collected kept separate; ROI "Unavailable" | Budget, Analytics, Reports E | `moneyMetrics` | T93, T98c–T98g | Passed |

## 4. Compliance with your restrictions: Marketing Executive (2.16)

| # | Requirement | Frontend | Backend enforcement | Test | Result |
|---|---|---|---|---|---|
| 1 | Cannot publish content requiring approval until approved | Publish shown only for approved items | `APPROVAL_REQUIRED` (also by direct API) | T46, T47 | Passed |
| 2 | Cannot exceed their delegated budget, even if the campaign has more | Own delegation and remainder shown | `DELEGATED_BUDGET_EXCEEDED`; no delegation gives `NO_DELEGATED_BUDGET` | T28, T33 | Passed |
| 3 | Cannot access confidential financial records | No finance screens | Finance and payments refused | T131 | Passed |
| 4 | Sees only authorised metrics and own delegated budget | Dashboard / analytics without money; budget = own delegation | Money fields stripped; own spend lines only | T36–T38, T84, T92, T92b, T98f; B (no money words on any screen) | Passed |
| 5 | Cannot export the customer database | No export button | Customer and quotation export refused; reports CSV only if the Super Admin allows | T96, T131 | Passed |
| 6 | Cannot bypass by direct API, reports or downloads | — | 6 direct-API probes refused; Report E refused; asset types / invoices refused | T95, T131, T62 | Passed |
| 7 | Cannot approve own content, budget, video, optimisation or assets | No approve buttons | Refused | T40, T50, T63, T71, T111 | Passed |
| 8 | Cannot increase approved budgets | No such control | Refused | T26 | Passed |
| 9 | Cannot work outside their responsibilities (unauthorised ad accounts) | Other channels greyed | `assertChannel` | T21, T67, T75j | Passed |
| 10 | Cannot change sales stage, assign enquiries, change quotations, confirm orders, verify payments | No controls | Refused | T89, T90, T131 | Passed |
| 11 | Cannot change own role, responsibilities or limits | Profile read-only | Super Admin only | T13 | Passed |
| 12 | Cannot see others' workload or activity | Team without workload; own activity only | Stripped | T114, T119 | Passed |
| 13 | Responsibilities: tasks, content, SEO, Ads, YouTube, website, social, submit, publish approved, updates, enquiries, recommendations, authorised reports | All 14 modules | — | T16, T20–T22, T32, T48–T49, T55, T59, T68–T70, T75b–T75k, T81, T87, T91, T109 | Passed |

**Enforcement:** every restriction above is enforced on the server. Hiding a button is never the only control.

## 5. Security

| Point | Detail |
|---|---|
| Refusal checks | About 60 refusal checks pass, including direct API probes. |
| Secrets | Never stored or shown. The screens show only whether each credential name is present. |
| Downloads | CSV downloads guard against formula injection. |
| Uploads | Assets are checked by type and size. Executable files are refused. |
| Audit | Every settings change keeps the old and new value and the reason. |

**Remaining concerns**

1. **Platform-side spend.** The CRM limits only what is **recorded**. Real spend control needs account spending limits set inside Meta and Google Ads (Integration guide).
2. **Video storage.** Large videos stored on the server use disk space (200 MB limit). Recommend YouTube or Drive links for long videos.
3. **Existing real marketing employees.** They get no responsibility automatically. The Super Admin must assign them; until then they can open no channel. This follows your rule against silently enabling settings.

## 6. Performance

**Measured response times** on the preview, Manager login, median of 5:

| Call | Median |
|---|---|
| Dashboard | 92 ms (first call 1 s, cold) |
| Analytics | 19 ms |
| Enquiry monitor | 13 ms |
| Tasks | 20 ms |
| Campaigns | 14 ms |
| Budget | 11 ms |
| Channel | 19 ms |
| Report D | 16 ms |
| Calendar | 18 ms |

**What keeps it fast and small**

- 10 new indexes.
- Server-side pagination on enquiries, tasks, assets and records.
- Reports read a bounded window (default 90 days).
- Files are stored on disk, never in the database.
- An identical file is stored once (sha256).
- Notices are de-duplicated by key.
- The hourly automation runs in the background, not on page load.

**For the CRM-wide audit**

- `index.html` loads every panel's script for every user. The marketing script (633 lines) only renders for marketing users and the Super Admin.
- Dashboard figures are computed on each request, with no cache. This is fine at today's volume. Add a short cache if enquiries in the window pass about 10,000.

## 7. Integrations

| | Detail |
|---|---|
| Verified (internal) | CRM enquiry capture and attribution; CRM quotations / orders / invoices / payments (read-only). |
| Built, tested with fictional deliveries | Website lead forms and Meta Lead Ads webhooks into the central intake: secret, duplicate-delivery protection, UTM / click-id capture. |
| Pending (no credentials; live connectors not built) | Google Ads, Meta Ads Manager, GA4, Search Console, YouTube Data and Analytics, LinkedIn, Google Business Profile, Website CMS. All show "Not configured". Figures are entered by hand or imported by CSV. |
| Unchanged | The existing WhatsApp integration. |
| Safety | Nothing connected to, changed or spent on any live account. Nothing was published, uploaded or sent. |

## 8. Decisions needed from you

| # | Decision | Default now |
|---|---|---|
| M1 | Profit ROI needs gross margin. Should the Marketing Manager ever see margin? | No; ROI shows "Unavailable" |
| M2 | May executives download marketing reports (CSV)? | No |
| M3 | Delegation cap per executive per campaign, and the amount above which you approve | No cap; you approve nothing extra |
| M4 | Who approves organic (unpaid) campaigns: Manager or you? | Manager |
| M5 | Which external platforms to connect first? Credentials and access are needed from the account owners. Google Ads developer-token approval takes the longest. | None connected |
| M6 | Set account spending limits inside Meta and Google Ads equal to the approved budgets | Not set (outside the CRM) |
| M7 | Keep the earlier Marketing screen link, or retire it after the team moves to the new panels? | Keep |
| M8 | Assign responsibilities to the real marketing employees before go-live | Not assigned |

## 9. Preview and logins

**Start:** `node scripts/marketing-preview.js`, then open http://localhost:5075.

**What it is:** a throw-away database with fictional data, isolated from ports 4000 and 5000.

**Logins** (fictional; the password is the `PASS` value in the script):

| Role | E-mail |
|---|---|
| Marketing Manager | mkt.manager.preview@technopac.test |
| Ads Executive | mkt.ads.preview@technopac.test |
| SEO / Video Executive | mkt.seo.preview@technopac.test |
| Super Admin | sa.preview@technopac.test |
| Accounts | accounts.preview@technopac.test |
| Sales Engineer | se.preview@technopac.test |
| IT | it.preview@technopac.test |

## 10. Readiness

| Area | Conclusion |
|---|---|
| Marketing Executive internal demonstration | **Ready.** All 14 modules work on fictional data; restrictions are enforced on the server. |
| Marketing Manager internal demonstration | **Ready.** All 14 modules, approvals, budgets, attribution and reports work on fictional data. |
| End-to-end internal CRM workflow | **Ready for internal testing.** Enquiries flow through the existing central intake to the Sales Engineer. Quotations, confirmed orders, invoices and payments are read back for attribution. Assignment itself is the existing, unchanged intake. |
| External integration readiness | **Not ready.** Only the webhook intake is built. Live connectors for 11 platforms need credentials, access approvals and build time (about 1 to 2 days each). Platform spending limits must be set by the account owners. |
| Production readiness | **Not ready.** Needs your decisions M1–M8, responsibilities for real employees, a review of this uncommitted work, and a release. Live integrations are optional for go-live, because manual entry works. |

## 11. Files

**New**

| Kind | Files |
|---|---|
| Services | `services/marketing-hub-core.js`, `marketing-hub-campaigns.js`, `marketing-hub-content.js`, `marketing-hub-channels.js`, `marketing-hub-leads.js`, `marketing-hub.js` |
| Routes | `routes/marketing-hub.js` |
| Frontend | `public/js/mkt-workspace-ui.js`, `public/css/mkt-workspace.css` |
| Tests | `test/marketing-hub-verification.js`, `test/marketing-hub-browser.test.js` |
| Scripts | `scripts/marketing-preview.js` |
| Documents | the 7 documents listed in section 12, plus `docs/evidence/marketing-panel-2026-12-12/` |

**Changed**

- **Server**
  - `server.js`: routes, webhook mount, hourly automation
  - `routes/webhook.js`: attribution on capture
  - `routes/notifications.js`
  - `routes/marketing.js`: executive spend needs a delegation; publish rules; own spend lines
  - `services/marketing-workplan.js`: only Accounts marks paid
- **Frontend**
  - `public/index.html`: views, scripts, version bumps
  - `public/js/sh-nav-ui.js`: the two 14-item menus
  - `public/js/marketing-panel-ui.js`: "ROI" renamed "Revenue return"
- **Super Admin**
  - `services/sa-console.js`
  - `public/js/sa-console-ui.js`: marketing pages
- **Test updates** (explained in the evidence document)
  - `test/marketing-workplan-verification.js`
  - `test/marketing-lifecycle-verification.js`
  - `test/marketing-panels-browser.test.js`
  - `test/sa-console-verification.js`
- **Tracker:** `docs/Technopac_CRM_Daily_Task_Tracker.csv`

## 12. Other documents

| Document | Path |
|---|---|
| Compliance matrix | `docs/MARKETING_WORKFLOW_COMPLIANCE_2026-12-12.md` |
| Test evidence | `docs/MARKETING_TEST_EVIDENCE_2026-12-12.md` |
| Manual testing guide | `docs/MARKETING_MANUAL_TEST_GUIDE_2026-12-12.md` |
| Super Admin configuration | `docs/MARKETING_SUPER_ADMIN_CONFIGURATION_2026-12-12.md` |
| Integration checklist | `docs/MARKETING_INTEGRATION_GUIDE_2026-12-12.md` |
| IT monitoring | `docs/it-admin/MARKETING_MONITORING_REQUIREMENTS_2026-12-12.md` |
