# UI / UX sweep of every panel (17 Nov 2026)

**Scope:** every menu item of all 17 panels (`config/panels.js`, except HR, which moved to the HRMS app), on a copy of the dev data:
- at laptop width (1440 px);
- at phone width (390 px).

**Tools:** `scripts/agent/crawl.js` (now with `--width`, `--shots` and `--menu-only`), plus screenshots looked at by eye.

**Checked on every screen:**
- JavaScript errors, console errors, and API calls answered with an error;
- error text on the screen;
- the page scrolling sideways;
- elements sticking out past the screen edge (outside boxes that scroll on their own);
- **menu check:** menu items overlapping each other, or sticking out.

## Results

| Width | Panels | Screens | Errors | Layout problems |
|---|---|---|---|---|
| Laptop 1440 px | 17 | 124 | 0 | 0 |
| Phone 390 px | 17 | 134 | 0 | 0 |

## Faults found and fixed

| # | Fault | Found by | Fix |
|---|---|---|---|
| U1 | **Super Admin phone menu unusable.** 26 items and their group headings squeezed into the 56 px bottom bar: headings showed as letters, a group's items sat on top of each other, and labels were cut ("Sales repor…"). | Looking at the phone screenshots | The bar shows Dashboard, Sales report, Enquiries, Approvals + **Menu**. Menu opens the whole grouped menu full screen; choosing an item closes it; Menu is highlighted when the open screen is in the full menu. |
| U2 | **Sales Engineer phone menu labels overlapped** ("Quotations Proforma invoices Orders & p…"). The salesman works mostly on the phone. | Menu check + screenshot | The same pattern: Home, My Day, Enquiries, Quotations + **Menu**. The 16 Nov hidden items stay hidden. |
| U3 | **Users screen showed the word "null"** in the Access scope column, and printed unknown values unescaped | Looking at the laptop screenshots | Shows "Not set" / "—"; unknown values are escaped |
| U4 | **41 lines of `public/index.html` were deleted** by a parallel edit. The "Cancel Field Visit" window lost its buttons and closing tags, and the floating dialer lost its header, tabs and customer card. | `calling-roles-browser` test | Restored line-for-line from the 14 Nov copy; id comparison now matches except the intended removal |

**Safety:** the phone menus only hide items after the script has marked the menu. If the script ever failed, the older (crowded) bar would show, never an empty one.

**Not changed (judged acceptable):**
- State Head and Sales Manager phone bars: they scroll sideways, the last item is half visible as a hint, and no items overlap.
- The Price list page is long (about 100 machines, names wrapping). It works; search and paging would be an improvement.

## Tool fixes made during the sweep

- **Screenshots reset the browser to laptop width.** A phone crawl silently became a laptop crawl after the first screen. The first phone results were discarded and re-run.
- **The crawl read the menu before the Sales Engineer menu had loaded.** It now waits for the role's own menu.
- **New `--menu-only` check:** overlapping or off-screen menu items.

## Tests after the fixes

| Suite | Result |
|---|---|
| Calling roles (dialer intact) | 15/15 |
| Generator | 13/13 (updated: Proforma invoices is now under Menu on phones) |
| One-tap call | 8/8 |
| Working day | 23/23 |
| All roles' landing | 21/21 |
| Viewport sweep | 10/10 |
| Log call card | 30/30 |
| Super Admin panel | 14/14 |
| AMC / dealer read-only | 8/8 |

Crawl after the fixes: Super Admin 26 and Sales Engineer 9 screens clean at both widths; phone menus pass for every panel.

## Round 2: friendlier long screens (17 Nov, later)

| Screen | Before | After |
|---|---|---|
| **Price list & discounts** | <ul><li>561 machines in one table.</li><li>The table started about 2,400 px down the page, with no search.</li></ul> | <ul><li>**Jump to** bar at the top: Price list, Discount rules, Who approves discounts, Payment terms.</li><li>The price table has **search** (code, name, category, HSN), a **category filter** (36 categories), "N of 561 machines", and **20 per page** with Previous / Next.</li><li>Re-applied whenever the table is redrawn.</li></ul> |
| **Team & users / Audit log** | One page held both. "Team & users" ran into hundreds of audit entries (5,376 px). | "Team & users" shows only the users (2,272 px); "Audit log" shows only the audit trail, under its own title |
| **HR & attendance** | Every state's staff cards open, about 6,000 px | States start **collapsed**; each header still shows its counts (free, off, calls today). Page about 2,480 px. **Searching opens** the state with the match. |
| Attendance page label | "Enterprise HRMS & Workforce Operations" (HRMS moved out on 29 Oct) | "People & attendance" |

**Code:**
- `public/js/list-tools-ui.js` and `public/css/list-tools.css`: add-on only; the screens' own code is unchanged;
- two lines in `public/js/app.js`: attendance collapsed by default, and a search opens the matching states.

**Tool fix:** `crawl.js` opened folded menu groups before the menu finished drawing. It now waits; the Super Admin is back to 26 screens.

**Tests:**

| Suite | Result |
|---|---|
| Discount policy settings | 11/11 |
| Super Admin panel | 14/14 |
| Price history | 7/7 |
| Price master authority | pass |
| Attendance hours | 9/9 |
| All roles' landing | 21/21 |
| Approval SLA settings | 7/7 |
| Calling roles | 15/15 |
| Lost reasons | 11/11 |
| Super Admin menu | 90/90 |

**Crawl:** Super Admin 26, Sales Engineer 9, State Head 10, HR Admin 5 screens, all clean.
