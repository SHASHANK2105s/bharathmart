# CRM / IT Administrator — daily operating guide

**Sign in:** `/itadmin` · Use the individual account issued for IT administration.

## Your job

Maintain CRM access and technical health. This panel is for account administration, diagnostics, audit review, and backups. It is not a sales or finance work queue.

## Daily checks

1. Open **Overview Dashboard**. Review the system health and any items needing attention.
2. Open **Integrations Status** and **System Health & Workers**. Read each status and its last-check time. A green status means the check succeeded; it does not guarantee an outside provider account is configured for production.
3. Open **Technical & Audit Logs** when investigating a user report. Search by person, event, or time where available. Keep the original event details in your incident notes.
4. Check **Backup Archives** and confirm the latest backup completed. Use **Take a backup now** before an approved maintenance task; verify it appears before continuing.
5. Review **Duplicate Records** and **Maintenance Notes**. Do not merge or remove customer records without the business owner’s approved process.

## Common controls

| Control | Use |
|---|---|
| **Add a user / User & Access Management** | Create or update the account only after the manager confirms the person's identity, role, and territory. Give each person their own login. |
| **Check connections** | Runs a connection check. It reports configuration; it does not send a real message when the integration is disabled. |
| **Check the database** | Runs a health check. Read the result before using any repair action. |
| **Backup / Download** | Create or retrieve a backup according to company policy; store it only in an approved protected location. |
| **Announce planned maintenance** | Notify users only after the maintenance time is agreed. Include the time window and support contact. |

## Safety rules

- Do not use a shared admin login or disclose credentials in chat.
- Do not change business permissions, approval limits, prices, or accounting data unless your assigned authority explicitly includes that task.
- Do not open or edit the production database file directly.
- Escalate suspected account compromise immediately. Record what happened, when, who was affected, and what containment was performed.
- CRM HR and attendance screens are covered by the HR Administrator role. The separate HRMS application is outside this guide.

## Practice checklist

On a safe training copy, locate the last backup, run a read-only health check, find a sign-in event, and explain how you would add an account without granting excess access. Do not run repair or sign-out-all actions during practice.
