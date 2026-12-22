# Digital Marketing panels: IT monitoring requirements

**Audience:** the IT Administrator.

**Scope:** what to watch once the Digital Marketing Manager (spec 2.15) and Digital Marketing Executive (spec 2.16) panels are live. The IT Administrator panel is not rebuilt now (master prompt §53). This list is for later consolidation.

The IT Administrator may see technical health. The IT Administrator may **not**:

- approve budgets
- change marketing strategy
- change marketing rules
- bypass publishing approvals

The server enforces all four. Tests T06, T127, T128 and T129 in `test/marketing-hub-verification.js` check them.

## 1. Where to look

| Source | What it holds |
|---|---|
| `GET /api/marketing-hub/health` | Integration status, recent sync runs, webhook deliveries, automation runs. IT and Super Admin only; no budgets or strategy. |
| `GET /api/marketing-hub/integrations` | One row per provider: status, which credential **names** are present (never values), last success, last error, failure count, last 5 runs. |
| `GET /api/marketing-hub/audit` | Every `marketing_*` audit entry: settings, approvals, permission changes, asset downloads. IT and Super Admin only. |
| Table `marketing_sync_runs` | Every sync, retry and automation run. Fields: result, error, attempt, retry_of. `provider='automation'` rows are the hourly sweep. |
| Table `marketing_webhook_deliveries` | Every provider webhook delivery, keyed by delivery id. A repeat is ignored. |
| Table `enquiry_capture_failures` | Enquiries that failed validation at the central intake. Inside Sales recovers them. |
| Sweep status `marketing_hub_automation` | Last run and error of the hourly marketing sweep (`recordSweep` in `server.js`). Console line: `[Marketing Hub Sweep Error]`. |

## 2. Requirement checklist (§53)

| # | Requirement | What to watch | Today |
|---|---|---|---|
| 1 | Advertising API connectivity | Integration status of Google Ads, Meta Ads Manager, LinkedIn: `not_configured` / `configured_unverified` / `connected_verified` / `sync_failed` / `permission_expired` / `manual` | Live provider connectors are **not built yet**. No credentials are set, so every external provider shows "Not configured". A platform never shows "Connected" without a successful live check (T123). |
| 2 | API authentication failures | Sync runs with an error text naming credentials. The status turns `sync_failed`. | Recorded per run. Retries keep history (T125, T126). |
| 3 | Expired tokens | Status `permission_expired`. Managers and IT get a bell notice once a day. | The status and notice exist. Setting it from a live token check needs the live connectors. |
| 4 | Webhook delivery failures | 401 / 503 answers on `/api/marketing-hub/webhooks/:provider` and `/api/leads/webhook`. 503 means `LEAD_WEBHOOK_SECRET` is missing. | Secret check reused from the existing lead webhook (T78). |
| 5 | Failed lead captures | New rows in `enquiry_capture_failures`. The Manager gets one notice per day with the count. | Built (sweep "capture"). |
| 6 | Duplicate delivery monitoring | Repeated `delivery_id` in `marketing_webhook_deliveries`. The answer is `duplicate: true` and no new enquiry is made. | Built (T80). |
| 7 | Data synchronisation failures | `marketing_sync_runs.result='failed'`; `marketing_integrations.failure_count`. | Built. At most 3 attempts per run (then a new sync is needed). |
| 8 | API rate limits | Provider 429 answers. | Not applicable until the live connectors are built. The connectors must back off and record a `failed` run with the reason. |
| 9 | Background job failures | `marketing_sync_runs` rows with `provider='automation'` and `result='failed'`. Also the sweep status store. | Built. Each hourly run is recorded (T121). |
| 10 | Publishing failures | Content marked `publish_failed` (owner records the reason). Manager notified. | Built: manual publishing only. No automated external publishing. |
| 11 | Website availability | Website & CRO health checks (`record_type='health_check'`) and the `uptime_pct` metric. | Manual entry only. No uptime monitor is connected. |
| 12 | Tracking tag verification | Meta `account_ref` record fields `pixel_status` and `platform_spend_limit`; website health check "Tracking tags". | Manual entry. |
| 13 | Document upload failures | 400 (type or size) and 403 (invoice or confidential by a non-manager) on `POST /api/marketing-hub/assets`. | Built. Limits: images 15 MB, documents 25 MB, video 200 MB. Executables refused. |
| 14 | Storage utilisation | Size of the `marketing-assets` upload folder. Identical files are stored once (sha256), see T60. | Watch monthly. Large videos should go to YouTube or a CDN, not the server. |
| 15 | Database performance | Slow responses on `/api/marketing-hub/dashboard`, `/analytics`, `/leads`. These read up to the attribution window (default 90 days). | 10 new indexes. Lists are paginated on the server. |
| 16 | Notification failures | Bell notices are stored with `INSERT OR IGNORE`; a duplicate key means the item was already notified. | Built. No e-mail, WhatsApp or SMS is sent by the marketing panels. |
| 17 | Scheduled report failures | `/api/marketing-panel/reports/schedules` (existing). | Schedules are stored by the existing Marketing module. External delivery (e-mail) is not switched on. |
| 18 | Security and access logs | 403 answers on marketing routes. Watch for repeated refusals for one user: export attempts, other channels, budget approvals. | Every refusal is a normal JSON 403. Asset downloads are audited (`marketing_asset_downloaded`). |

## 3. Credentials (server environment only)

IT sets these in the server environment. They are never stored in the database and never shown on any screen. The screens show only whether each name is present.

| Provider | Variables |
|---|---|
| Google Ads | `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN`, `GOOGLE_ADS_CUSTOMER_ID` |
| Meta Ads Manager | `META_APP_ID`, `META_APP_SECRET`, `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID` |
| Meta Lead Ads | `LEAD_WEBHOOK_SECRET`, `META_ACCESS_TOKEN` |
| Google Analytics 4 | `GA4_PROPERTY_ID`, `GOOGLE_APPLICATION_CREDENTIALS` |
| Google Search Console | `GSC_SITE_URL`, `GOOGLE_APPLICATION_CREDENTIALS` |
| YouTube Data API | `YOUTUBE_API_KEY`, `YOUTUBE_CHANNEL_ID` |
| YouTube Analytics API | `YOUTUBE_OAUTH_CLIENT_ID`, `YOUTUBE_OAUTH_CLIENT_SECRET`, `YOUTUBE_OAUTH_REFRESH_TOKEN` |
| LinkedIn | `LINKEDIN_ACCESS_TOKEN` |
| Google Business Profile | `GBP_ACCOUNT_ID`, `GOOGLE_APPLICATION_CREDENTIALS` |
| Website CMS | `WEBSITE_CMS_URL`, `WEBSITE_CMS_TOKEN` |
| Website lead forms | `LEAD_WEBHOOK_SECRET` |
| WhatsApp | `WA_ACCESS_TOKEN`, `WA_PHONE_NUMBER_ID` (existing) |

## 4. Daily checks

1. **Sweep ran.** There is an `automation` run in `marketing_sync_runs` within the last 2 hours.
2. **No notice storm.** Marketing bell notices (`type='marketing_event'`) per hour stay in the tens. A jump into the hundreds means a dedupe key broke.
3. **No duplicate enquiries from webhooks.** No two leads share a `marketing_webhook_deliveries.delivery_id`.
4. **Attribution written once.** `marketing_attribution` has one row per lead (primary key). It is never updated.
5. **Executives without a responsibility.** Every active `sub_marketer` has at least one row in `marketing_responsibilities`. Otherwise they can open no channel. The Super Admin's overview flags this.

## 5. Status codes on marketing routes

| Code | Meaning | Action |
|---|---|---|
| 400 | Missing reason, invalid value, file type not allowed | Normal |
| 401 | Webhook secret wrong or missing | Check the provider's configured secret |
| 403 | Wrong role, outside responsibility, export off, own approval | Normal, unless one user collects many |
| 409 | Business rule: `APPROVAL_REQUIRED`, `BUDGET_EXCEEDED`, `DELEGATED_BUDGET_EXCEEDED`, `NO_DELEGATED_BUDGET`, `DELEGATION_CAP`, `NOT_APPROVED` | Normal; the screen explains it |
| 503 | Webhook secret not configured on the server | Set `LEAD_WEBHOOK_SECRET` |
| 500 | Server error | Alert. Collect the console line and path. |
