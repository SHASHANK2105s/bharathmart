# Digital Marketing panels: external integration checklist

**Audience:** the owner and IT.

**Status today (13 Dec 2026):** no external advertising or analytics platform is connected.

**What is built**

- Lead intake from website forms and Meta Lead Ads, using the existing CRM enquiry webhook with its secret and duplicate protection.
- Manual entry and CSV import of platform figures, with:
  - de-duplication
  - "empty never overwrites good data"
  - a data-source and freshness label on every channel screen
- The status, credential-presence and sync-history framework for all 14 providers.

**What is not built**

- Live API connectors that read spend and performance from Google Ads, Meta, GA4, Search Console, YouTube, LinkedIn or Google Business Profile.
- Automated external publishing.

A sync attempt with credentials present records "pending verification". It never requests data and never claims success.

**Safety:** nothing in this work connected to, changed, or spent on any live advertising account. Nothing was published, uploaded or sent (§59).

## Spending controls (owner's restriction)

> "For external advertising platforms, verify that spending controls and account permissions are configured before claiming that external budget restrictions are enforced."

**What the CRM enforces**

- The CRM refuses to **record** spend above:
  - the approved campaign budget (`BUDGET_EXCEEDED`)
  - an executive's delegated budget (`DELEGATED_BUDGET_EXCEEDED`)
  - nothing at all, when no delegation exists (`NO_DELEGATED_BUDGET`)

**What the CRM cannot stop**

- It cannot stop money being spent **inside** Google Ads or Meta. That control lives in the ad platform.

**What to do before go-live**

1. **Account spending limit.** In Meta Business Manager and Google Ads, set an account spending limit or campaign budget equal to the CRM-approved budget.
2. **Executive platform roles.** Give each executive the smallest platform role that matches their CRM responsibility:
   - Meta: Advertiser, not Admin
   - Google Ads: Standard, not Admin
3. **Record it in the CRM.** In the Meta Ads channel, add an "Account & tracking" record with the account id, pixel status and **Account spending limit in Meta = "Set and verified"**.
4. **Until then,** the CRM's budget limits govern only what is recorded. They do **not** guarantee platform spend.

## Provider checklist

| # | Provider | What it would give | Built today | Credentials (IT, server environment) | Owner / IT action | Status |
|---|---|---|---|---|---|---|
| 1 | Google Ads | Spend, clicks, conversions per campaign | Manual entry + CSV import; status framework | `GOOGLE_ADS_*` (5) | Google Ads API developer token (approval takes days), OAuth client, customer id | Blocked by external integration |
| 2 | Meta Ads Manager | Spend, reach, results | Manual entry + CSV import | `META_APP_ID`, `META_APP_SECRET`, `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID` | Meta app with `ads_read`; system-user token | Blocked by external integration |
| 3 | Meta Lead Ads | Enquiries straight into the CRM | **Built:** webhook → central intake, secret check, duplicate delivery ignored | `LEAD_WEBHOOK_SECRET`, `META_ACCESS_TOKEN` | Subscribe the page's leadgen webhook to `/api/marketing-hub/webhooks/meta_lead_ads` | Built; live delivery not tested |
| 4 | Google Analytics 4 | Sessions, conversions | Manual entry | `GA4_PROPERTY_ID`, `GOOGLE_APPLICATION_CREDENTIALS` | Service account with Viewer on the property | Blocked by external integration |
| 5 | Google Search Console | Impressions, clicks, position | Manual entry + CSV import | `GSC_SITE_URL`, `GOOGLE_APPLICATION_CREDENTIALS` | Add the service account as a user | Blocked by external integration |
| 6 | YouTube Data API | Video list, views | Manual (video pipeline + metrics) | `YOUTUBE_API_KEY`, `YOUTUBE_CHANNEL_ID` | API key | Blocked by external integration |
| 7 | YouTube Analytics API | Watch time, subscribers | Manual entry | `YOUTUBE_OAUTH_*` (3) | OAuth consent by the channel owner | Blocked by external integration |
| 8 | LinkedIn | Page and post figures | Manual entry | `LINKEDIN_ACCESS_TOKEN` | LinkedIn Marketing API access (application needed) | Blocked by external integration |
| 9 | Google Business Profile | Calls, reviews | Manual entry | `GBP_ACCOUNT_ID`, `GOOGLE_APPLICATION_CREDENTIALS` | API access request | Blocked by external integration |
| 10 | Website CMS | Page changes | Manual (change requests with approval + evidence) | `WEBSITE_CMS_URL`, `WEBSITE_CMS_TOKEN` | CMS API token | Blocked by external integration |
| 11 | Website lead forms | Enquiries into the CRM | **Built:** `/api/leads/webhook` with UTM capture and attribution | `LEAD_WEBHOOK_SECRET` | Point the site's form to the webhook with the secret | Built; tested with fictional enquiries |
| 12 | WhatsApp | Click-to-chat enquiries | Existing CRM WhatsApp module (not changed) | `WA_ACCESS_TOKEN`, `WA_PHONE_NUMBER_ID` | Existing | Unchanged |
| 13 | CRM enquiry capture (internal) | Attribution of every new enquiry | **Built**, verified in-process | none | none | Implemented and tested |
| 14 | CRM sales & finance (internal) | Quotations, confirmed orders, invoiced, collected | **Built**, verified in-process | none | none | Implemented and tested |

## Synchronisation rules (built, §50)

- Each sync run is recorded with its result, records, error, attempt and retry link. At most 3 attempts are made, then a fresh sync is needed.
- Imports are keyed by channel, date and campaign. A repeated row is skipped, not duplicated (T74).
- An empty value never overwrites a stored figure (T75).
- Executives cannot enter spend figures. Spend comes from the spend log or the Manager (T73).

## Remaining work for live connectors (Priority 4, deferred)

For each external provider, the remaining work is:

1. A read-only connector that pulls daily figures into `marketing_channel_metrics`, with source set to the provider.
2. Back-off on rate limits.
3. A token-expiry check that sets `permission_expired`.
4. Spend comparison against CRM-approved budgets.

Rough effort: 1 to 2 days per provider once credentials are available. Google Ads developer-token approval is the longest wait.
