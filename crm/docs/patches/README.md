# Pending patches

Changes held as patch files because they sit on top of work that has not been committed yet,
so they cannot be committed on their own. Apply each one as its own commit once its base is
committed.

| Patch | What it contains | Base it needs | Verified |
|---|---|---|---|
| `2026-10-15-permission-matrix-enforcement.patch` | Permission matrix editor fixes (render, save, ignored-items toast), matrix enforcement on enquiries/leads, lead assignment, technical data, calls/follow-ups and discount approvals, CRM Admin restrictions, role/module validation, before/after audit, and the two tests `test/permission-matrix-enforcement-verification.js` and `test/permission-matrix-editor-browser.test.js`. User/role management is deliberately not included (login code is off limits). | The uncommitted working-tree versions of `routes/leads.js`, `routes/tasks.js`, `routes/actions.js`, `routes/quotations.js`, `routes/settings.js`, `public/js/app.js`, plus the untracked `services/rbac-discount-engine.js`, as they were on 15 Oct 2026 before this change. | Applying it to those base versions reproduces the 15 Oct working tree exactly (all 9 files identical apart from CRLF/LF line endings). |

Apply with: `git apply docs/patches/2026-10-15-permission-matrix-enforcement.patch` (on the
base versions). The working tree already contains these changes; do not apply it twice.
