# Digital Marketing panels: manual testing guide

**Audience:** the owner or a tester checking the two marketing panels by hand.

## Start the preview

```
node scripts/marketing-preview.js
```

**Address:** http://localhost:5075

**What the preview is**

- A throw-away copy of the CRM with fictional data. Nothing touches the real database.
- Nothing is e-mailed, posted, uploaded to YouTube or spent.
- Ctrl+C stops it and deletes the copy.

**Logins**

- The password for every login below is the `PASS` value in `scripts/marketing-preview.js`.

| Role | E-mail |
|---|---|
| Digital Marketing Manager | mkt.manager.preview@technopac.test |
| Marketing Executive (Ads: Meta + Google) | mkt.ads.preview@technopac.test |
| Marketing Executive (SEO + Website, Video: YouTube + Social) | mkt.seo.preview@technopac.test |
| Super Admin | sa.preview@technopac.test |
| Accounts | accounts.preview@technopac.test |
| Sales Engineer (should see no marketing panel) | se.preview@technopac.test |
| IT Administrator | it.preview@technopac.test |

**Fictional data in the preview**

- one approved Q1 plan
- a paid Meta campaign: approved at ₹40,000, with ₹10,000 delegated to the Ads executive
- a Google campaign waiting for the Super Admin
- two organic campaigns
- four content items in different stages
- a YouTube video job at the Recording stage
- 7 days of channel figures
- five enquiries: four from the website / ad intake and one trade-show enquiry
- feedback, a UTM link and an optimisation proposal

## Marketing Manager: 14 modules

| # | Module | Try this | Expect |
|---|---|---|---|
| 1 | Dashboard | Open after sign-in; change the date range | Cards for campaigns, tasks, approvals, enquiries, budget and cost per enquiry; funnel; alerts; channel table. "Cost per qualified enquiry" shows "Unavailable" when nothing is qualified. Each card opens its module. |
| 2 | Strategy & Master Plan | Open the Q1 plan; edit products / segments; add research | Plan details, research, versions; "Submit" sends it to the Super Admin. The Manager has no approve button. |
| 3 | Campaign Management | Google campaign → **Review** → Recommend. Meta campaign → **Delegate budget** → give ₹25,000 to Arun | Paid campaigns can only be recommended. Delegation above ₹20,000 is refused (the Super Admin cap). |
| 4 | Content & Approvals | Approve "Cup filling blog post"; request changes on another | The approval list shrinks; the owner gets a bell notice; history keeps each version. |
| 5 | Content Calendar | Move between months | Scheduled and published items on their dates; "scheduled" is never shown as published. |
| 6 | Channel Management | Open each of the 6 tabs; **Enter figures**; import a CSV | Each channel has its own work types and figures; the data source and last update are shown. |
| 7 | Publishing & CRM | Look at the queues | Approved / scheduled / failed / awaiting approval / published, kept apart. |
| 8 | Leads & Sales Attribution | Open the monitor; open the UTM tab | Enquiries with campaign, validation and Sales Engineer status. No assign button: the central intake assigns. Coastal Spices shows as "Unattributed". |
| 9 | Budget & Financial Control | Request a change on an allocation | Planned, approved, actual, remaining, forecast. The request goes to the Super Admin. |
| 10 | Feedback & Optimisation | Approve Arun's carousel vs single-image proposal | It moves to approved; it can start only after approval. |
| 11 | Team & Task Management | Reassign a task (a reason is required) | Workload and availability per person. |
| 12 | Assets & Templates | Approve the brochure; download the banner | The download is audited. |
| 13 | Reports & Analytics | Open reports A to F; download B as CSV | Report E (Budget & ROI) shows ROAS and "ROI Unavailable" (no profit data). |
| 14 | Notifications & Settings | Read notices; read the marketing rules | Rules are read-only for the Manager. |

## Marketing Executive: 14 modules (sign in as Arun Ads)

| # | Module | Try this | Expect |
|---|---|---|---|
| 1 | Dashboard | Open after sign-in | Own tasks and delegated budget only: no approved-budget or order-value figures. |
| 2 | My Tasks (Content) | Start, submit, revise a task | Statuses move; submitted work waits for the Manager. |
| 3 | Content Calendar | Same as the Manager | Same calendar, own items editable. |
| 4 | Campaigns | Draft a Meta campaign; try an SEO campaign | Meta allowed. SEO refused: not Arun's responsibility. Strategy & Plans tab shows plans without money. |
| 5 | Content Library | Browse the tabs; search; upload | Content files by type (images, videos, blogs, documents, ad creatives); new uploads wait for the Manager's approval. |
| 6 | Channel Execution | Open Meta, then try YouTube | Meta opens. YouTube and SEO are greyed: "Not in your responsibilities". |
| 7 | Publishing & CRM | Publish the scheduled carousel with a live link | Allowed only because it is approved; manual publishing records the link. |
| 8 | Leads & Enquiries | Submit a trade-show enquiry; give feedback | The enquiry goes into the central intake. No phone or e-mail is shown. Feedback needs a note for spam / irrelevant. |
| 9 | Analytics & Performance | Open the tabs | Counts and rates only: no spend, ROAS or order value. |
| 10 | Reports | Open A to D, F | No Report E; no download button (Super Admin rule is off). |
| 11 | Team & Collaboration | Look at the team list | Names and availability; no workload figures of others. |
| 12 | Assets & Templates | Upload an image; try an .exe | Image accepted as "pending"; .exe refused; invoice upload refused. |
| 13 | Notifications | Read notices | Own notices only. |
| 14 | Profile & Settings | Read rights and restrictions | Responsibilities and limits are read-only. |

**Also check with Arun Ads**

- On the Meta campaign, **Log spend** above the remaining delegated amount. It is refused, even though the campaign itself has more money left.
- Use the address bar or a tool to call `/api/finance/...` or `/api/export/...`. Both are refused.

## Super Admin

1. Approve the Google campaign: Marketing screen → campaign decision.
2. Open Control Centre → Panel Control → 2.16.
3. Open each section.
4. Change the delegation cap. A reason is asked for, and the Audit History shows the old and new value.
5. In Roles & Responsibilities, give Arun "Social Media Executive". Arun can now open Social Media.
6. In Automation & Reports, add a weekly recurring task, then click **Run it now**. The task appears for its owner once.

## Sales Engineer

- Sign in. There is no marketing menu.
- `/api/marketing-hub/dashboard` answers 403.
