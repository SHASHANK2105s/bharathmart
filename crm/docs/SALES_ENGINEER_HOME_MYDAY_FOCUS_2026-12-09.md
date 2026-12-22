# Sales Engineer Home and My Day update — 9 Dec 2026

## Request

Make the four Home work cards open My Day with the matching work, and show assigned versus achieved monthly targets.

## Decisions

| Area | Decision |
|---|---|
| Calls | Focus My Day on open items due today or overdue, matching the Home calls count. |
| Uncontacted enquiries | Use the same `new_leads` list as Home, including leads assigned earlier that remain uncontacted. |
| Quotations and orders | Show the same scoped API lists used for the Home counts. Keep a direct record button and the normal Log call action. |
| Targets | Use the existing `/api/rewards/targets` definitions: calls, orders won, and service SLA. Show achieved / assigned target and omit metrics with no assigned target. |

## What changed

- All four Home work cards open a focused My Day view; a clear button returns to the regular all-calls view.
- Quotation and order rows include buttons to open their existing record screens.
- Home target progress now shows achieved and assigned counts from the existing target service. The existing My targets page remains available for details.
- Home “Log call” buttons now open the call logging card when available.
- Updated asset versions so browsers load the new scripts and styles.

## Verification

| Check | Result |
|---|---|
| `node --check public/js/se-today-ui.js` | Passed |
| `node --check public/js/se-myday-ui.js` | Passed |
| `git diff --check` | Passed |
| Rewards and target API verification | 82 passed, 0 failed |
| Machine-type API verification | 13 passed, 0 failed |
| My Day machine-filter check on isolated preview | All machines showed 25 open work items; VFFS showed 13 open items, 8 due/late cards and 5 without a next step. Every visible VFFS customer had type VFFS. |
| Home → focused My Day navigation | Uncontacted Home card opened My Day; it showed 6 uncontacted records, matching its focused queue count. |
| Sales Engineer screen crawl | 11 screens, 0 with problems |
| Desktop and phone screenshots | Captured and visually checked; machine selector fits both layouts. |

All browser checks used the repository's temporary preview database copy. The live database was not modified.

Screenshots:

- Desktop, all machine types: `agent-shots/se-myday-machine/01-nav_tasks.png`
- Desktop, VFFS selected: `agent-shots/se-myday-machine-filters/02-js_const_s_document_querySelector_smtMyD.png`
- Phone: `agent-shots/se-myday-machine-phone/01-nav_tasks.png`

## Files

- `public/js/se-today-ui.js`
- `public/js/se-myday-ui.js`
- `public/js/se-machine-ui.js`
- `public/js/app.js` (Enquiries filter supports unclassified machine type)
- `public/css/se-simple.css`
- `public/index.html` (asset cache versions)


## Follow-up fix — 9 Dec 2026

The owner reported that the machine selector did not respond and that My Day lacked a dedicated quotation follow-up option. Fixed both issues:

- The My Day machine dropdown now calls the filter action directly and refreshes the matching queue. Its helper text confirms the selected machine and how to clear the filter.
- Added a **Quotation follow-ups** My Day tab from the same scoped quotation list used by Home. It shows each quote, the customer, its follow-up timing (or that a follow-up needs scheduling), and **Open quote** / **Log call** actions.
- Added **Quotation follow-ups** to the clickable daily plan as a fifth card, so it is visible alongside All calls, Fresh leads, Follow-ups, and Payment follow-ups.
- The machine filter also filters quotation rows.

Verification on the isolated preview: choosing VFFS refreshed the due-call queue from 16 to 8 visible items; the quote card showed 12 records across all types, and VFFS showed 1 matching quote with 0 wrong-machine rows. My Day browser suite: 10/10; machine-type verification: 13/13; dashboard accuracy: 7/7; Sales Engineer crawl: 11 screens, 0 problems. These checks passed in the isolated preview. A later rerun attempt was blocked by the environment (`spawn EPERM`); JavaScript syntax checks and `git diff --check` passed.

Screenshot of the updated plan: `agent-shots/se-myday-user-fix/02-js_cards_document_querySelectorAll_smdBo.png`.

Updated browser asset versions: se-myday-ui.js?v=1.5.3 and se-machine-ui.js?v=dd5.

## Follow-up — machine dropdown still unresponsive (9 Dec 2026)

The owner reported that the visible machine dropdown still did not filter My Day. The change handler is now delegated from the document, so it remains active when My Day replaces its controls during redraws. Machine codes are normalized before counting and matching, including items that already carry their own machine type. `se-machine-ui.js` cache version is now `dd7`.

Checks in this environment: `node --check` passed for both My Day scripts and `git diff --check` passed. The isolated My Day browser and machine-type API tests could not start their test server because child-process creation returned `spawn EPERM`; therefore the dropdown has not been reverified in a browser in this run. Re-run those suites and the Sales Engineer crawl when the local test environment permits child processes.
