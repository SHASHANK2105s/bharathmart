# Digital Marketing panels: Super Admin configuration guide

**Audience:** the Super Admin.

**Where:** Control Centre → Panel Control → choose **2.16 Digital Marketing Manager** or **2.17 Digital Marketing Executive**.

(The Control Centre numbers the panels 2.16 and 2.17. The specification calls them 2.15 and 2.16.)

## How every change works

- Both panels share **one rule store**. A change made under either panel applies to both.
- Every save asks **why**. The reason must be at least 10 characters.
- The audit log keeps:
  - the previous value
  - the new value
  - your name
  - the time
  - the reason
- Every setting changes real server behaviour. None of them is decorative.

## Sections

### Overview

Shows the rules in force in plain words:

- approvals
- publishing
- delegated budgets
- executive visibility
- measurement
- integrations

It warns when an executive has no responsibility, because such an executive cannot open any channel.

Two buttons open the Manager and Executive panels.

### Roles & Responsibilities

One box per active Marketing Executive. Tick the responsibilities that executive holds; one person may hold several.

| Responsibility | Channels it opens |
|---|---|
| SEO Executive | SEO & Organic, Website & CRO |
| Ads Executive | Meta Ads, Google Ads |
| Content Writer | All six channels |
| Designer | All six channels |
| Video Editor | YouTube, Social Media |
| Website Administrator | Website & CRO |
| Social Media Executive | Social Media, Meta Ads |

- Executives cannot change their own responsibilities.
- Feature rights (view, create, edit, approve, export) stay in **Feature access** and the permission matrix.

### Strategy & Campaign Rules

**Setting**

- **Organic (unpaid) campaigns are approved by:** Marketing Manager (never their own campaign) or Super Admin.

**Fixed rules, shown for reference**

- Paid campaigns: the Manager recommends; the Super Admin approves the budget.
- The master plan is approved by the Super Admin.
- Only approved campaigns can be launched.

### Content & Publishing Rules

**Settings**

- **Content needing approval:** tick the content types. The default is all 25.
- **Executives may publish approved content themselves.** This is manual publishing; the live link is the evidence.

**Fixed rules**

- A material change after approval needs approval again.
- "Scheduled" is never shown as "Published".
- Invoices and confidential files are for the Manager only.

### Budget & Financial Rules

**Settings**

- **Most the Manager may delegate to one executive per campaign.** In ₹; 0 means no cap beyond the approved campaign budget.
- **Delegations above this amount need the Super Admin.** In ₹; 0 means never.

**Fixed rules**

- The Super Admin approves:
  - campaign budgets
  - monthly allocations
  - every budget change: increase, reduction, reallocation and exception
- Only Accounts marks a vendor invoice paid.
- Gross margin is never shown to marketing.
- The budget warning percentage is shared with the existing Marketing screen. It lives in **System Settings → Operations rules**.

### Lead & Attribution Rules

**Settings**

- **Executives see enquiries from:** their own campaigns and channels, or all marketing campaigns.
- **Executives see the assigned Sales Engineer.** This never includes contact details or money.
- **Attribution window.** In days; default 90.
- **Cost per acquisition counts:** confirmed orders, quotations or qualified enquiries.

**Fixed rules**

- Marketing never assigns enquiries. The central intake assigns the Sales Engineer.
- An enquiry with no evidence is "Unattributed".
- Feedback never changes the enquiry.

### Automation & Reports

**Reminder settings**

- publish reminder (hours before)
- approval waiting (hours)
- revision waiting (days)
- campaign start / end (days ahead)
- low-enquiry alert (7-day count; 0 = off)

**Recurring marketing tasks**

- Add: title, every week or month, channel, work type, plan and owner.
- Remove from the list.
- Each task is created once per period, never twice.

**Other settings**

- **Executives may download reports (CSV).** Off by default. Report E (Budget & ROI) is Manager-only. Downloads also need the Export right in the permission matrix.
- **Run it now** starts the hourly automation by hand.

### Integrations

One row per provider. Each row shows:

- status
- how many credentials are present, with the names of missing ones (never their values)
- account reference
- last success
- failures

**Use manual entry / Stop manual entry** switches the data source, with a reason. A platform shows "Connected" only after a live check succeeds.

### Feature access (existing)

The existing feature-access page for this panel, unchanged.

### Audit History

Every marketing settings change, approval and permission change, with:

- old and new values
- the person
- the time
- the reason

There is a search box.

## What a Super Admin should set before go-live

1. **Responsibilities.** Give each executive their responsibilities. Without one, they can open no channel.
2. **Delegation cap.** Set it, and the Super Admin approval threshold if needed.
3. **Content approval list.** Decide which content types need approval. The default is all.
4. **Executive downloads.** Decide whether executives may download reports. The default is no.
5. **Budget warning percentage.** Check it in Operations rules.
6. **Recurring tasks.** Add the weekly and monthly tasks the team repeats.
