# Panel 2.7 Inside Sales / Enquiry Desk: recordings

All recordings were made on 13 Dec 2026 in the working CRM, using the isolated demo preview with fictional customers and employees.

- Captions are burned into a band under the screen, so they never cover buttons. No audio is needed.
- An orange ring marks the button or field being used, and a pointer shows the cursor.
- Format: MP4 (H.264), 1440 × 1030.

## Completed recordings

| File | Length | Slide | What it shows |
|---|---|---|---|
| `IS-REC-01_New_enquiry_automatic_assignment.mp4` | 52 s | 15 | A phone enquiry is entered and the CRM assigns it automatically (ENQ-0018 → Engineer A, Bengaluru) |
| `IS-REC-02_Overdue_first_contact_remind_escalate.mp4` | 57 s | 16 | An overdue first contact (ENQ-SLA-03) is reminded and escalated by hand, then its History is opened |
| `IS-REC-03_Exception_queue_verify_location.mp4` | 36 s | 16 | A location is verified in the exception queue; the CRM then re-assigns the enquiry by itself (ENQ-0013 → Engineer B, Mysuru) |

### Captions: Recording 1

1. Step 1: The Inside Sales dashboard shows today's enquiries and what needs attention.
2. Step 2: A customer phoned the office. Open New Enquiry.
3. Step 3: Enter the customer details. Phone or e-mail is enough to start.
4. Step 4: Choose where the enquiry came from and the machine the customer needs.
5. Step 5: Enter the state and city. The CRM uses them to find the right Sales Engineer.
6. Step 6: Leave "Automatic Assignment" selected. The CRM picks an eligible engineer by area, product, availability and workload.
7. Step 7: Click "Create Enquiry & Assign".
8. Step 8: Check the result in Enquiries. Search for the customer.
9. Result: the CRM assigned ENQ-0018 automatically to Engineer A (Bengaluru). The Sales Engineer now sees it in My Day and must make the first call.

### Captions: Recording 2

1. Step 1: Open Follow-up Monitoring. It lists enquiries where the Sales Engineer has not contacted the customer in time.
2. Step 2: The "Overdue first contact" tab shows how late each one is, the next escalation time and the current level.
3. Step 3: ENQ-SLA-03 is overdue. Inside Sales never calls the customer: click "Remind" to send the Sales Engineer an internal reminder.
4. Step 4: Write a short note. It goes to the engineer's bell. No e-mail, SMS or WhatsApp is sent.
5. Result: the row now shows "Last reminder" with time and name. The enquiry stays with the same Sales Engineer.
6. Step 5: Still no contact? Click "Escalate". The CRM tells the next level (Sales Manager → State Head → Super Admin).
7. Result: the escalation level moves up and the manager gets a bell notice. Escalation never reassigns the enquiry by itself.
8. Every reminder and escalation is saved in History, with who, when and why. The CRM also sends reminders and escalations automatically on schedule.

The History part (caption 8) was recorded as a separate short take straight after the escalation, then joined on.

### Captions: Recording 3

1. Step 1: The dashboard shows problems that need a person. Here: enquiries whose location must be checked.
2. Step 2: The queue shows what the customer entered, the CRM's suggestion and why it needs checking.
3. Step 3: Click "Verify Location".
4. Step 4: After confirming with the enquiry details, choose the verified state and city and give a short reason.
5. Step 5: Save. The CRM records who verified it and why.
6. Result: the enquiry leaves the queue and the CRM retries assignment automatically under the current rules. No manual hand-off needed.

After the recording, the automatic re-assignment was checked directly: ENQ-0013 was owned by Engineer B (Mysuru), status assigned.

## Pending recordings (not created)

These are optional extras. The deck does not claim them.

| # | Title | Screen to open | Demo record | Steps | Captions to show | Expected result | Length |
|---|---|---|---|---|---|---|---|
| P1 | Assigning by hand with a reason | New Enquiry → "Assign to a Specific Sales Engineer" | New fictional customer, Bengaluru, Auto Pouch Packing Machine | Fill steps 1–3 → choose manual → pick an available engineer → type a reason → Create | "Only eligible engineers are listed." · "A reason is required and saved in the history." | Enquiry saved with the chosen engineer; history method "manual" with the reason | 45 s |
| P2 | Reviewing a possible duplicate | Exception Queues → Possible duplicates | Two fictional enquiries with the same phone | Open the card → compare → decide (keep both / mark duplicate) with a reason | "The CRM never deletes duplicates by itself." · "A person decides; the decision is recorded." | Queue count drops by one; decision in Review History | 45 s |
| P3 | Super Admin changes reminder times | Super Admin → Control Centre → Panel 2.7 → SLA, Reminders & Escalation Rules | Demo settings | Change "remind minutes" → give a reason → Save | "Business rules are set only by the Super Admin." · "The change is audited." | New reminder times apply to new deadlines | 40 s |
| P4 | IT checks the automatic jobs | IT Admin → Automation by panel → 2.7 | Demo jobs | Open the page → point at health, last and next run → Run now | "IT watches the jobs; it cannot change business rules." | Job runs; "last success" updates | 30 s |

How to record a pending one: start the demo preview (`node scripts/inside-sales-automation-preview.js`), log in with the demo account for the role, and follow the steps.

- The recorder used for the completed videos is a small Chrome script with a caption track (`rec-lib.js` and `record-is.js`). It is kept in the session scratchpad, not in the project.
- If it is needed again, ask for it to be added under `scripts/`.
