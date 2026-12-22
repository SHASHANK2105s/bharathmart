# Production panel: Super Admin configuration

How the Super Admin sets up the Production / Project Team panel before the team uses it.

**Where:** Control Centre → Panels → **2.12 Production**.

**Every change** needs a reason of at least 5 characters. It is saved in the audit log and shown on the **Activity** page. Only the Super Admin can change these settings; Production staff can only read them.

## 1. Pages

| Page | What you set | Default |
|---|---|---|
| Overview | Read only: live counts and the rules in force. **Open panel** shows the panel itself. | — |
| Masters | Machine categories, models, locations / factories, departments, workstations, teams, operations. One per line. | Empty |
| Workflow | Stage table: parallel or in sequence, and weight. Switches: BOM approval required, serial number required for completion, Accounts clears each dispatch, dispatch approval required. | All switches off |
| Quality | Separation of duties (the builder cannot inspect). Inspection templates and test templates per machine category. | Separation on; no templates |
| People | Project managers, supervisors, quality inspectors, testers. Designers and technical approvers (drawings). | Empty (see 2) |
| Notifications | Reminder limits: job card due (days ahead), inspection pending, testing pending, technical approval pending. Issue escalation on or off, and who is escalated to. | 1, 2, 2 and 2 days; escalation on |
| Activity | Audit of rule changes, BOM decisions, machine completions, dispatch approvals, handovers, report downloads and Accounts clearance decisions. | — |

## 2. What an empty list means

| List | If empty | If filled |
|---|---|---|
| Inspectors | Anyone in Production with the Edit right may record an inspection. | Only the people named. |
| Testers | Anyone in Production with the Edit right may record a test. | Only the people named. |
| Designers | The earlier rule decides who designs. | Only the people named. |
| Technical approvers | The earlier rule decides who approves drawings. | Only the people named approve. |

Nobody approves their own drawing, BOM, test or completion, whichever way the lists are set.

## 3. Template format (Quality page)

One line per item.

**Inspection templates:**

```
Category | item | standard
VFFS | Sealing jaw alignment | As per approved drawing
```

**Test templates:**

```
Category | parameter | unit | expected value
VFFS | Output speed | packs/min | As per order specification
```

The CRM does not invent tolerances or expected values. Enter them from the engineering standards.

## 4. Rights (User Access → action permissions)

| Right | Who | What it allows |
|---|---|---|
| `production_qc` V | Production staff | See the panel |
| `production_qc` E | Production staff | Work on job cards, record inspections and tests |
| `production_qc` A | Supervisors and managers | Approve: verify cards, approve BOM, tests, completion |
| `production_qc` X | Managers | Download reports |
| `production_release` A | Production head | Release an order to production |
| `financial_clearance` A | Accounts | Clear an order for dispatch, or put it on commercial hold |
| `dispatch_installation` A | Dispatch approver | Approve dispatch, when "dispatch approval required" is on |

## 5. Recommended order of set-up

1. Masters: locations, categories, operations, workstations.
2. People: project managers, supervisors, inspectors, testers, designers, approvers.
3. Quality templates for each machine category.
4. Stage weights: check the defaults match how the factory reports progress.
5. Decide the four Workflow switches with management. Switch on "Accounts clears each dispatch" only after the Accounts panel has its clearance button (see the completion report, §7).
6. Reminder limits.
