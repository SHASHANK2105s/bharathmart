# Enquiries page and New Enquiry page: search, filters and layout

Date: 13 Dec 2026 · Panels: every panel that opens the shared Enquiries list and New Enquiry form (Inside Sales, Super Admin, sales management, Sales Engineer)
Audience: the owner, and whoever tests these two screens.

## 1. Root cause of the search problem

On a clean test database, deleting the search text did bring the list back. The exact failure from the screenshot could not be repeated. These were the causes found:

| # | Cause | Effect |
|---|---|---|
| 1 | The search box had no styling of its own on most panels (page styles only covered text boxes, not search boxes). It was 159 px wide, and the browser's own × only shows on hover. | Small box, no visible way to clear it. |
| 2 | Clearing the search only clears the text. Other narrowing stays on: dashboard-card drill-downs, the salesperson drill-down and the Sales Engineer machine chip. There was no single reset. | After clearing, the list can still show fewer enquiries than "All Enquiries", which looks as if the search did not clear. |
| 3 | The search did not trim spaces, and phone numbers had to be typed exactly as saved. | "DEMO Quote " (with a trailing space) or "+91 98458 01105" found nothing. |
| 4 | Clicking a stage tile also changed the highlight on the Tasks and Quotations tiles (same style name). | Wrong tile highlighted elsewhere. |

The list is filtered in the browser from the enquiries already loaded for that person. No server call happens on each search, so a late reply cannot overwrite a newer search.

## 2. What changed

**Enquiries page** (shared, all panels):
- Search box: wide, search icon, placeholder "Search customer, company, phone or enquiry ID".
  - An × appears when there is text and clears it at once. Backspace and Escape also clear it.
  - Enter searches without a page reload. Other filters are kept when the search is cleared.
  - Phone numbers match with or without spaces or +91.
- Filter card, as in the design: Received From / To, a count pill (enquiries · urgent), and labelled Status, Assignment (engineer), Source, State, City, Product and Quick view.
  - City follows the chosen state.
  - The bottom row has "Show follow-ups scheduled for later", Saved views, Save view, **Clear All** and Apply Filters.
- Clear All resets the search, dates, every filter, quick view, the check boxes, drill-downs, the machine chip and the saved-view choice. Saved views themselves are kept.
- Any search or filter change returns to page 1.
- When nothing matches, the list says "No matching enquiries found" and offers Clear All.
- Stage tiles have icons. "Showing x – y of N enquiries" and "Per page" sit above the table.
- Table rows:
  - ID link
  - customer over company
  - phone icon, source chip
  - engineer avatar
  - callback date chip
  - Actions: eye (open) and ⋮ (Open enquiry, Stage and next action, Assign/Reassign for managers, Technical specs)
- The Actions column stays visible on the right. No sideways page scroll from 1280 to 1920 px.
- Country and Export columns show only in the "Export Leads" quick view.
- The Sales Engineer workspace keeps its own compact list (owner decision). It gets the new search box, Clear All and labelled filters behind its "Filters" button.

**New Enquiry page**:
- Shown beside the sidebar as a page with 5 steps:
  1. Customer Details
  2. Enquiry Details
  3. Location Details
  4. Assignment
  5. Review & Submit
- A step turns green when its section is complete.
- Fields as in the design: phone with country code (+91 default), e-mail and PIN icons, GST box, and a 500-character requirement box with a counter. City suggestions come from the verified list for the chosen state.
- Assignment panel (Inside Sales, Super Admin and sales management with the assignment right):
  - **Automatic (default):** the normal rule, unchanged.
  - **Specific Sales Engineer:** the list shows only eligible, checked-in engineers for that state, city and product. A reason of at least 5 characters is required, on screen and on the server, and is saved in the assignment history.
  - For service, AMC and "not sure" requests, manual choice is off and the panel says where the request goes.
- Save as Draft keeps the typed values on this computer only. They come back the next time the form opens, with a "Discard draft" button. Nothing is sent to the server.
- Sales Engineers do not see the Assignment panel; their button says "Create Enquiry". Their existing city and coverage checks are unchanged.

Not changed: assignment, validation, SLA and duplicate rules; the Inside Sales dashboard; the Dealer panel.

## 3. Files

| File | Change |
|---|---|
| `public/index.html` | Enquiries filter card, list header; New Enquiry page markup (all field ids kept); new CSS / JS links; version bumps |
| `public/js/app.js` | Search trim and phone matching; engineer, city and date filters; count pill; Showing text; "No matching enquiries found"; new row design; stage tile highlight limited to Enquiries; save sends the chosen engineer and reason and the country code, and clears the draft |
| `public/js/enquiries-page-ui.js` (new) | × button, Enter / Escape, Clear All, Apply, Per page, ⋮ menu, tile icons |
| `public/js/enquiry-form-ui.js` (new) | New Enquiry page placement, steps, Assignment panel, draft, counters, city suggestions |
| `public/css/enquiries-page.css`, `public/css/enquiry-form.css` (new) | Styles, scoped to these two screens |
| `public/js/saved-views-ui.js` | Picker sits on the filter card; views also store engineer, city and dates |
| `public/js/se-workflow-ui.js` | Sales Engineer "Filters" fold works with the new filter card |
| `routes/leads.js` | `GET /api/leads/eligible-engineers-preview` (read-only; same roles, right and state scope as the Assign window). Inside Sales may choose the engineer when creating an enquiry, with a required reason (same right as Assignment & Routing). The reason is saved in the history. |
| `test/enquiries-page-browser.test.js` (new) | 51 browser checks (below) |

## 4. Tests

All on isolated throw-away databases with fictional data (13 Dec 2026):

| Suite | Result |
|---|---|
| test/enquiries-page-browser.test.js (headless Chrome) | 51/51 |
| test/three-panel-browser.test.js | 72/72 |
| test/my-day-unified-browser.test.js | 20/20 |
| test/three-panel-backend-verification.js | 62/62 |
| test/inside-sales-workflow-corrections-browser.test.js | 23/23 |
| test/calling-roles-browser.test.js | 16/16 |
| test/saved-views-verification.js | 6/6 |
| test/sprint1-security-rbac-verification.js | 40/40 |
| test/permission-matrix-enforcement-verification.js | 25/25 |

Four browser / backend tests had stale expectations after the Inside Sales dashboard redesign (card names, bell title); they were updated, not the product.
Known older failures, not caused by this work: sales-engineer-crm-workflows-browser (looks for a `#userBox` element that no longer exists) and mnc-super-admin-verification (expects Unix line endings; the files use Windows line endings).

Later fix (13 Dec, owner feedback): emptying the header search box ("Search customer, phone or enquiry no.") now also clears the Enquiries search it filled in, so the list no longer stays on the old result.

Screenshots (before / after, widths, New Enquiry, Sales Engineer): `docs/evidence/enquiries-page-2026-12-13/`.

## 5. Remaining points

- Inside Sales rows show no Assign item in the ⋮ menu. The list's Assign button has always been for managers only; Inside Sales assigns in Assignment & Routing and now also on the New Enquiry page.
- Saved views made before today do not include engineer, city or dates. They still apply.
- A draft lives only in that browser on that computer.
- Received From / To start empty, so all dates are shown. The design picture shows dates filled in; tell me if a default range is wanted.
- The top header search box ("Search customer, phone or enquiry no.") was not changed.
