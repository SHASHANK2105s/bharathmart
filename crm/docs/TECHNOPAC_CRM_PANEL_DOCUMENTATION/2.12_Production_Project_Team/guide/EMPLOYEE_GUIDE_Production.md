# Production / Project Team — employee guide (Panel 2.12)

For new Production staff of the TECHNOPAC CRM. Pictures and recordings use fictional demo data only.

## What this panel is for

Goal: every confirmed order is built on time, checked properly and handed over complete.

- **Track every order:** From release to dispatch, with one page per order.
- **Give out the work:** Job cards and stage plans for each fitter and electrician.
- **Get materials:** Material requests to Stores; shortages go to Purchase.
- **Check quality:** Inspections, machine tests, rework and reinspection.
- **Get ready to dispatch:** Packing, clearance, handover to Service.

**Production never sees…** prices, order values, payment terms or customer payments. Production cannot clear an order for dispatch — Accounts does. Production cannot change stock — Stores does.

## Your day

1. **Punch in** — Attendance
2. **Check the Dashboard** — Delayed, waiting, pending
3. **Work the job cards** — Job Cards
4. **Chase materials** — Material Requests
5. **Inspect and test** — Quality Inspection
6. **Check dispatch** — Dispatch Readiness
7. **Punch out** — Attendance

Meanwhile the CRM recounts every card, flags delays, blocks work behind open issues and sends hourly reminders — without anyone pressing a button.

## What you do by hand

1. **Release and plan.** Give technical / production release; plan stages with people, dates and hours.
2. **Create and assign job cards.** One card per piece of work and machine.
3. **Do the work.** Start, update progress, pause (reason), report shortage or problem, submit.
4. **Verify or send back.** Supervisor checks each submitted card; send back needs a reason.
5. **Inspect and test.** Record inspections and machine tests; record rework and reinspection.
6. **Pack, dispatch, hand over.** Packing note, dispatch once cleared, handover to the Service team.

## What the CRM does for you

- Counts cards, delays and progress live
- Lists what is missing before completion
- Runs the job-card clock from start to submit
- Blocks work behind an open blocking issue
- Stops the builder from inspecting their own machine
- Sends material shortages to Stores and Purchase
- Sends bell notices: approvals, due cards, failed checks
- Keeps a history of every action with who and when
- Hides prices, order values and payments
- Builds 16 reports from the same data

## Screens

### Screen 1 — Dashboard

Picture: `screenshots/01-dashboard.png`
1. Filters: dates, machine, project manager, status, priority, location
2. Shortcuts to the most used lists
3. 10 live count cards: click one to open that list
4. Status summary: each order counted once
5. Pending actions for you
6. Deadlines in the next 14 days

Tip: Delayed, waiting for materials, QC and testing can overlap; the status summary counts each order once.

### Screens 2 & 3 — Production Orders and the order page

Picture: `screenshots/02-production-orders.png`
1. Status tabs with counts (delayed, waiting for QC, blocked…)
2. Click an order number to open it

Picture: `screenshots/03-order-overview.png`
1. 9 tabs: overview, stages, job cards, BOM, design, quality, issues, dispatch, history
2. Release: production and dispatch release are separate decisions
3. Completion: the CRM lists what is still missing
4. Record machine serial numbers

### Screen 4 — Job Cards (what a fitter sees)

Picture: `screenshots/04-my-job-cards.png`
1. Counts: in progress, on hold, delayed, completed
2. "My job cards": only the work given to you
3. Open a card to start, pause, report a problem or submit

Picture: `screenshots/05-job-card.png`
1. Start work (then pause, report shortage or problem, submit)
2. History: every step with who and when

### Screens 5 & 6 — Material Requests and Work Orders / Planning

Picture: `screenshots/06-material-requests.png`
1. Counts: open, waiting for Stores, purchase needed, issued
2. Tabs by status
3. Open a request: what Stores issued and what went to Purchase
4. BOM lines still short

Picture: `screenshots/07-work-orders.png`
1. Plan a stage: who, when, hours
2. Reschedule / assign (moving dates needs a reason)

### Screens 7 & 8 — Production Stages and Quality Inspection

Picture: `screenshots/08-production-stages.png`
1. How many orders sit at each stage
2. Issues and rework; blocking issues stop dependent work

Picture: `screenshots/09-quality.png`
1. Quality inspections and machine testing
2. Record an inspection
3. Record a machine test
4. Failed items wait here for reinspection

### Screen 9 — Dispatch Readiness

Picture: `screenshots/10-dispatch.png`
1. Waiting for Accounts clearance or dispatch approval
2. Ready for dispatch: all checks met
3. Open the order to pack, dispatch and hand over to Service

Tip: Production cannot clear payment. Accounts clears the dispatch from its own panel.

### Screens 10–12 — Reports, Notifications, Attendance

Picture: `screenshots/11-reports.png`

Picture: `screenshots/12-notifications.png`

Picture: `screenshots/13-attendance.png`

## Recordings (captioned, no sound)

- **Fitter: start, update and submit a job card** — `recordings/PRD-REC-01_Fitter_job_card_start_progress_submit.mp4` (43 s)
- **Manager: order checks and serial number** — `recordings/PRD-REC-02_Order_completion_checks_and_serial.mp4` (49 s)
- **Supervisor: verify a submitted job card** — `recordings/PRD-REC-03_Supervisor_verifies_job_card.mp4` (31 s)

## Who to ask

- Business rules (limits, approvals, timings): **Super Admin**.
- Login, access or system problems: **IT Administrator** (the ? button in the header).
