# TECHNOPAC CRM — Panel documentation tracker

Standard: [docs/TECHNOPAC_CRM_MASTER_PPT_STANDARD.md](../TECHNOPAC_CRM_MASTER_PPT_STANDARD.md). Cumulative ZIP: `docs/TECHNOPAC_CRM_ALL_18_PANELS.zip`.

Status words: Not started · In progress · Done · Pending (reason given).

## Cross-panel documents

- `00_CRM_Use_Case_Diagrams/` (13 Dec 2026): use case diagrams for all 18 panels, one slide each (employee tasks vs CRM automation, receives from / sends to, status and open items). PPTX + PDF.

## Deck plan (user, 13 Dec 2026): 11 decks

1. Inside Sales: **Done**
2. Sales Engineer: **Done**
3. Production: **Done**
4. Purchase / Stores: **Done**
5. Accounts / Finance: **Done**
6. HR / Attendance: **Done**
7. Dealer: **Done**
8. Digital Marketing Manager: **Done**
9. Sales Manager: **Done**
10. Super Admin: **Done**
11. IT Administrator: **Done**

**Progress: 11 / 11.**

Panels without their own deck:

- AMC Coordinator (2.11) and Support / Service Coordinator (2.10) are covered by the Inside Sales deck. A red line plus a differences table are on slide 19.
- Service Engineer (2.9) will be covered by the Sales Engineer deck, with a red line.
- State Head, Branch Head, Service Manager and Marketing Executive: the covering deck awaits owner confirmation.
- Related panels are never described as identical or as accepted without evidence.

| Panel | Name | Folder | Implementation | Testing | PPT | PDF | Screenshots | Captioned recordings | Employee guide | In ZIP | Last updated | Pending work |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 2.1 | Super Admin | `2.01_Super_Admin` | Done (local, not released) | Done: Control Centre 48/48, SA 2.1 35/35 (13 Dec) | Done (18 slides) | Done | Done (10) | Done: 3 of 3 (+2 optional pending) | Done | Yes | 2026-12-13 | 11 of 18 panels with full admin pages; integrations not set up |
| 2.2 | CRM / IT Administrator | `2.02_CRM_IT_Administrator` | Done (local, not released) | Done: IT Admin 43/43 (13 Dec) | Done (19 slides) | Done | Done (10) | Done: 3 of 3 (+2 optional pending) | Done | Yes | 2026-12-14 | Integrations not set up; no backup recorded yet |
| 2.3 | State Head | `2.03_State_Head` | Done (local, not released) | Covered by 2.05 deck | Red line in 2.05 deck (no separate deck) | — | Supervision shot in 2.05 | — | — | Yes | 2026-12-13 | Same screens as Sales Manager, whole state + Service & AMC + Supervision |
| 2.4 | Branch / Regional Head | `2.04_Branch_Regional_Head` | Done (local, not released) | Branch Head panel 61/61, access 123/123 (13 Dec) | Red line in 2.05 deck (no separate deck) | — | — | — | — | Yes | 2026-12-13 | Same as State Head, limited to branch access |
| 2.5 | Sales Manager | `2.05_Sales_Manager` | Done (local, not released) | Done: server 47/47 (13 Dec) | Done (20 slides, State Head + Branch Head red line) | Done | Done (13) | Done: 3 of 3 (+2 optional pending) | Done | Yes | 2026-12-13 | Default reassign rights; real managers/territories/limits |
| 2.6 | Sales Engineer | `2.06_Sales_Engineer` | Done (local, not released) | Done: E2E audit 87/88, payment plan 26/26 (13 Dec) | Done (20 slides) | Done | Done (13) | Done: 3 of 3 | Done | Yes | 2026-12-14 | Audit D2–D4 and owner decisions open; call-log redesign postponed |
| 2.7 | Inside Sales / Enquiry Desk Executive | `2.07_Inside_Sales_Enquiry_Desk_Executive` | Done (local, not released) | Done: 28/28, 38/38, 32/32, 16/16, three-panel 72/72 (13 Dec) | Done (20 slides) | Done | Done (15) | Done: 3 of 3 planned (+4 optional pending, see recording guide) | Done | Yes | 2026-12-13 | Owner decision on breach reassignment; optional recordings P1–P4 |
| 2.8 | Service Manager | `2.08_Service_Manager` | See project memory / panel reports | — | Covered: red line in 2.06 deck (slide 19) | — | — | — | — | No | 2026-12-14 | No own deck; differences shown in red in the Sales Engineer deck |
| 2.9 | Service Engineer | `2.09_Service_Engineer` | See project memory / panel reports | — | Covered: red line in 2.06 deck (slide 19) | — | — | — | — | No | 2026-12-14 | No own deck; differences shown in red in the Sales Engineer deck |
| 2.10 | Support / Service Coordinator | `2.10_Support_Service_Coordinator` | See project memory / panel reports | — | Covered by shared deck | — | — | — | — | No | 2026-12-13 | No own deck: covered by the 2.7 deck (red line + slide 19 differences) |
| 2.11 | AMC Coordinator | `2.11_AMC_Coordinator` | See project memory / panel reports | — | Covered by shared deck | — | — | — | — | No | 2026-12-13 | No own deck: covered by the 2.7 deck (red line + slide 19 differences) |
| 2.12 | Production / Project Team | `2.12_Production_Project_Team` | Done (local, not released) | Done: server 86/86, browser 44/44 (12 Dec) | Done (20 slides) | Done | Done (14) | Done: 3 of 3 (+2 optional pending) | Done | Yes | 2026-12-13 | Owner OK to switch on dispatch clearance; real templates/masters |
| 2.13 | Purchase / Stores / Spare Parts Team | `2.13_Purchase_Stores_Spare_Parts_Team` | Done (local, not released) | Done: server 55/55, browser 42/42 (12 Dec) | Done (19 slides) | Done | Done (12) | Done: 3 of 3 (+2 optional pending) | Done | Yes | 2026-12-13 | Real item master, opening stock, suppliers; e-mail not connected |
| 2.14 | Accounts / Finance Team | `2.14_Accounts_Finance_Team` | Done (local, not released) | Done: server 56/56, browser 55/55 (13 Dec) | Done (19 slides) | Done | Done (14) | Done: 3 of 3 (+2 optional pending) | Done | Yes | 2026-12-13 | Owner decisions A1–A11; bank account and billing data |
| 2.15 | HR / Attendance Administrator | `2.15_HR_Attendance_Administrator` | Done (local, not released) | Done: acceptance 57/57, regression 1050/1050 (12 Dec) | Done (19 slides) | Done | Done (13) | Done: 3 of 3 (+2 optional pending) | Done | Yes | 2026-12-13 | Leave entitlements placeholders; company checklists/holidays/locations |
| 2.16 | Digital Marketing Manager | `2.16_Digital_Marketing_Manager` | Done (local, not released) | Done: server 175/175, browser 150/150 | Done (20 slides, Executive red line) | Done | Done (15) | Done: 3 of 3 (+2 optional pending) | Done | Yes | 2026-12-13 | Owner decisions M1–M8; no ad platforms connected |
| 2.17 | Digital Marketing Executive / Sub Marketer | `2.17_Digital_Marketing_Executive_Sub_Marketer` | Done (local, not released) | Covered by 2.16 tests | Red line in 2.16 deck (no separate deck) | — | Exec dashboard shot in 2.16 | — | — | Yes | 2026-12-13 | Same as Marketing Manager, own tasks/channels/delegated budget only |
| 2.18 | Dealer / Distributor Login | `2.18_Dealer_Distributor_Login` | Done (local, frozen, not released) | Done: acceptance 111/111, regression 28 suites / 767 checks | Done (19 slides) | Done | Done (14) | Done: 3 of 3 (+2 optional pending) | Done | Yes | 2026-12-13 | Needs product master, corrected price list, bank account, SMTP, SE coverage; invoices tab off |
