# State Head integration requests

These items touch protected files in the State Head prompt. They are requests for the owning agent; this task did not edit those files.

## 1. Allow an authorised State Head to delegate an in-state subordinate

- **File:** `routes/auth.js`
- **Exact change:** Extend `POST/DELETE /api/auth/users/:id/delegate` so a `state_head` may set or revoke temporary delegation for an active employee in their own state. Validate both the delegating employee and delegate as same-state and active; keep the existing time-window and audit behaviour. Require a non-empty delegation reason. Do not allow cross-state delegation or a user to grant themselves a higher role.
- **Reason:** The current POST gate accepts Super Admin/CRM Admin or the manager acting on their own account (`routes/auth.js:545-549`). That does not let the State Head use delegation for a subordinate who is temporarily absent.
- **Tests needed:** State Head can delegate an in-state employee to an active in-state colleague; delegation/revocation across states returns 403 and does not modify rows; Sales Engineer and Branch Head cannot use State Head delegation authority; audit records include actor, user, delegate, dates and reason.

## 2. Remove the implicit high-value threshold and expose only explicit configuration

- **File:** `services/rbac-discount-engine.js` (protected)
- **Exact change:** Remove the hard-coded `2,500,000` fallback/seed values for `high_value_threshold` in the schema bootstrap, default policy seed and effective-policy fallback. Represent an unset threshold as `null`/not configured. Preserve an explicitly saved Super Admin policy value and expose whether the effective value came from an explicit active policy.
- **Reason:** The State Head requirement says the threshold is a Super Admin configuration and must display “not configured” until set. Current code defaults to 2,500,000 at lines 594, 890, 1082 and 1124, which would make an invented default look configured.
- **Tests needed:** No explicit policy returns a null/unconfigured threshold; a Super Admin-set threshold is returned for its effective state/category/transaction; a high-value list uses that threshold and is state-scoped; unset threshold returns no guessed opportunities and the UI says “not configured”.

## 3. Add a per-state sales-target source

- **Decision needed:** Confirm whether State Head targets are already managed elsewhere and, if so, identify the source and API. If no source exists, Super Admin must decide target period, state mapping, effective dates and target values before implementation. This task shows “not configured” and invents no targets.
- **Test needed after decision:** No configured target renders the not-configured state; a configured Karnataka target appears only to authorised Karnataka users and is not editable by a State Head.

## 4. Require a caller-supplied reason on the legacy State Head lead-assign route

- **File:** `routes/leads.js`
- **Exact change:** In the existing `POST /api/leads/:id/assign` handler (around lines 1294-1329), require a non-empty caller-supplied reason when `req.user.tier === 'state_head'`, persist that value to `leads.reassignment_reason` and `assignment_history`, and preserve the existing same-state owner validation, audit and notification. Alternatively, return 403 for State Head callers and direct them to `/api/state-panel/reassign`.
- **Reason:** The new State Head UI reroutes the existing unassigned-lead button to the reasoned State Head workflow, but the legacy API still stores the hard-coded text “Manual reassignment by management”. File ownership prevents changing that non-scope behaviour here; direct API calls therefore remain a reason-required gap until the owner applies this request.
- **Tests needed:** State Head call without a reason is rejected; a supplied reason is stored and audited; cross-state lead/owner remain refused; Branch Head and Sales Engineer permissions are unchanged.
