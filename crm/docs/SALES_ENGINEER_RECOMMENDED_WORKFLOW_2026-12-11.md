# Recommended Sales Engineer workflow

**Plain-English decision paper — 11 December 2026**  
This document recommends a workflow for management approval. It does not change the CRM or make a new discount, approval, or HOT-lead rule.

## Current workflow

```mermaid
flowchart LR
  A[Enquiry received] --> B[Inside Sales checks details and assigns]
  B --> C[Sales Engineer calls customer]
  C --> D[Record outcome and next step]
  D --> E[Capture technical requirements]
  E --> F[Follow up or request field visit]
  E --> G[Prepare quotation from price list]
  G --> H[Approval if outside authority]
  H --> I[Send quote and record customer response]
  I --> J[Customer PO and order confirmation]
  J --> K[Sales Engineer reports payment]
  K --> L[Accounts verifies bank receipt]
  L --> M[Production and dispatch handoff]
  M --> N[Installation, service and AMC]
  D -->|HOT opportunity, if configured| O[State Head review / handover]
```

The CRM already represents most of these steps, but the exact HOT trigger and ownership transfer rule need management approval. The New Enquiry save path also needs a fix before the employee flow is accepted.

## Workflow options

| Measure | Option A: Sales Engineer owns routine sale end to end | Option B: State Head takes every HOT opportunity | Hybrid: routine deals stay with Engineer; selected HOT/complex deals go to State Head |
|---|---|---|---|
| Employee workload | Sales Engineer carries calls, requirements, quote, follow-up, PO and payment reporting. | Engineer handles initial qualification, then transfers the HOT customer. | Engineer handles normal deals; only a defined subset is handed over. |
| Manager workload | Lower for ordinary deals; managers focus on exceptions and approvals. | High: State Head must accept and drive every HOT enquiry. | Moderate; manager attention is reserved for value, complexity or strategic importance. |
| Customer experience | One contact person can build trust and respond quickly. | Customer may need to repeat details or meet a new contact unless history is transferred well. | One contact for ordinary sales; senior help for complex/high-value opportunities. |
| Manual steps | Fewest handover steps. | More acceptance, handover and follow-up coordination. | Some handovers; can be limited to genuinely important deals. |
| Approval delays | May wait for discount/technical/order decisions. | May add a manager queue, but senior authority is closer to the customer. | Existing approvals continue; State Head joins only where useful. |
| Accountability | Simple: named Sales Engineer owns the enquiry through order; Accounts/Production own their functions. | Shared accountability can be unclear unless State Head accepts explicitly. | Named owner stays clear; accepted handover records when the State Head assumes closure responsibility. |
| Startup suitability | Strong when there are few employees and many normal deals. | Can overload a small management team. | Strongest if the company can agree simple handover triggers. |
| Scalability | Works with clear work limits and specialist help. | Becomes management-heavy as leads grow. | Scales by adding objective triggers without creating another department. |
| Implementation cost | Lowest; most existing workflows can be reused. | Medium: require acceptance, reassignment, notifications and handover history. | Medium: reuse the same handover workflow only for selected cases. |

## Recommendation: approve a hybrid, but keep ordinary deals with the Sales Engineer

For a small team, the practical default is **Option A for routine opportunities**. The Sales Engineer remains the named customer contact through the quotation, normal negotiation, customer PO and payment report. Accounts verifies actual payment, and Production/Dispatch/Service take over their own work after order confirmation.

Use a **recorded State Head handover** only when management identifies a clear reason, such as high value, technical complexity, strategic customer, special pricing or a customer request. Those reasons are examples for discussion, not active triggers. Management must define the exact trigger and approval authority before implementation.

The customer should not need to explain the same machine requirements again after a handover. The existing enquiry, call history, technical notes, quotation versions, objections, attachments and next action should carry forward. The State Head should explicitly accept the handover before ownership changes; until acceptance, the current Sales Engineer remains responsible for the next customer action.

## Proposed responsibilities

### Sales Engineer

1. Review assigned enquiries and prioritize work due today or late.
2. Call the customer and record the real call result.
3. Capture requirements, budget, timing and unanswered technical questions.
4. Set one next action for every open enquiry.
5. Request a visit only after required technical notes are saved.
6. Prepare quotations from the approved price list; request approval where required.
7. Record customer response, objections, customer PO and payment report.
8. Keep the customer informed while Accounts checks payment and other departments execute the order.
9. Escalate technical or commercial decisions to the authorized person.

### State Head

- Review team workload, first-contact breaches, exceptions and requested handovers.
- Accept or return a HOT handover with a reason and next action.
- Join complex customer discussions and use the existing approval authority only where policy grants it.
- Do not replace Accounts' bank verification or Production's execution responsibility.

### Inside Sales

- Capture inbound enquiries, check required fields, resolve duplicates/location questions and assign through the eligible-engineer process.
- Do not create call evidence or claim customer contact on behalf of a Sales Engineer.

### Accounts

- Independently verify bank receipts, refunds and financial records.
- Confirm financial clearance according to the approved order-release policy.

### Technical/Design

- Confirm feasibility when the customer request or machine match needs technical review.
- Maintain accurate product specifications for machine suggestions and quotation configuration.

### Production, Dispatch and Service

- Own production release, build status, dispatch, installation, warranty/service and AMC execution after their approved handover points.
- Return blockers and customer-facing dates to the CRM so Sales can communicate accurately.

### Super Admin

- Provision accounts; configure coverage, assignment, role rights, approval matrix, notifications and audit visibility.
- Approve company-level commercial policy. Do not infer that opening `/salesopportunity` as Super Admin should display an employee workspace; use `/salesengineer` with a Sales Engineer account for the original panel.

### IT Administrator

- Diagnose account access, API/provider failures, job health, backup and technical logs.
- Do not receive discount, quotation, payment approval or unrestricted customer-data authority as a side effect of support work.

## Manual work versus automation

| Work | Automation in the CRM | Employee action that remains |
|---|---|---|
| Assign enquiry | Coverage/availability/workload assignment can choose an eligible Sales Engineer. | Inside Sales checks missing or ambiguous details and handles unassigned exceptions. |
| Contact customer | The system lists what is due and can open a phone link. | Sales Engineer makes the call and records the real result; a phone link is not proof of a connected conversation. |
| Follow-up | My Day presents callbacks/tasks and overdue work. | Sales Engineer completes the customer contact and schedules the next step. |
| Machine fit | The CRM ranks price-list machines using entered data. | Sales Engineer verifies answers; Technical confirms uncertain specifications. |
| Quote | The system calculates from current catalog/terms and tracks revisions/approval. | Sales Engineer selects model/quantity, checks suitability and customer details, and follows up. |
| Send quote | Provider can send if configured and record its response. | Employee confirms the intended contact/channel and checks customer received it. |
| Visit | System can schedule, record OTP check-in/out and calculate verified time. | Sales Engineer attends, enters required codes and records the outcome. Live OTP delivery requires provider setup. |
| Payment | System stores employee report/proof and routes it to Accounts. | Sales Engineer reports exactly what the customer paid; Accounts verifies actual bank receipt. |
| Order delivery | Shared departments can update stage/handoff records. | Sales Engineer supports the customer and follows up; Production/Dispatch/Service perform their own tasks. |

## Management decisions required before changing workflow

1. Confirm whether the Sales Engineer keeps ownership through ordinary order closure.
2. Define objective HOT handover triggers and whether handover is optional or mandatory at each trigger.
3. Define State Head accept/return time and backup owner if no response.
4. Confirm who may approve each discount band. Current code/test evidence references a zero-percent default, which conflicts with the earlier 3% expectation.
5. Confirm technical-review gates and which requirements are mandatory before a field visit or quotation.
6. Confirm order-release and advance-payment conditions with Accounts and Production.
7. Confirm the intended Sales Engineer menu; current screenshots include Customer POs and AMC/spares beyond the earlier nine-item simplified menu.
8. Choose/configure telephony, email, WhatsApp and OTP providers; no real provider is claimed live by this audit.

## Suggested implementation sequence after approval

1. Fix and verify New Enquiry save behavior.
2. Align stale visit test fixtures with the saved-requirement and OTP rules.
3. Confirm discount authority and menu decisions.
4. Run role-specific quote → approval → customer PO → Accounts verification → order release journey.
5. Validate real provider sandbox deliveries and record the integration's actual limitations.
6. Test the approved HOT handover on a disposable enquiry; preserve history and ensure only one person owns the next action.

No code or role policy was changed by this recommendation.
