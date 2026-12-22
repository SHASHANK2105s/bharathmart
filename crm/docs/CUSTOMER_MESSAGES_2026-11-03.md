# Customer messages after each step (3 Nov 2026)

After each step, the customer gets a short thank-you or update by e-mail and WhatsApp.

## When a message goes

| Step | Message (standard wording, editable) |
|---|---|
| Call logged, **connected** | "Thank you for speaking with {engineer} from {company} today. We will call you again on {date, time}." |
| Call logged, **not connected** (RNR, switched off, not reachable, busy, no answer) | "{engineer} from {company} tried to call you today about your enquiry. We will call you again on …" |
| **Quotation** sent / shared | "Thank you for your interest … Your quotation {number} for {machine} has been shared with you. {engineer} will call you on {date}." |
| **Visit** booked | "{engineer} … will visit you on {date} for {purpose}." |
| **Order** confirmed | "Thank you for your order {number} for {machine} …" |
| **Payment** verified | "We have received your payment of Rs. {amount} for order {number}. Thank you." |

Every message ends with "Regards, {company}". The company name comes from Setup → Quotation letterhead; until that is filled in, it says "Technopac".

## Channels

| Channel | How it works | Cost |
|---|---|---|
| **E-mail** | Sent automatically through the company Gmail account set in `.env` (SMTP with a Gmail app password). | Free. Gmail allows about 500 e-mails a day. |
| **WhatsApp (free mode, today)** | After the step, a bar shows **"Send on WhatsApp"**. One tap opens WhatsApp with the message typed for the customer's number; the engineer presses send. The message goes from the WhatsApp on that phone or PC. To send from the company number (9448722820), the engineer uses WhatsApp / WhatsApp Business logged in with that number, on the phone or on WhatsApp Web. | Free |
| **WhatsApp (automatic, later)** | With a WhatsApp Cloud API account (`WA_ACCESS_TOKEN`, `WA_PHONE_NUMBER_ID`), the same messages go without a tap. A first message to a customer needs Meta-approved templates. | Paid per message, after Meta approval |

## Safeguards

- No message to a customer who replied STOP / opted out, and none on a "Wrong number" call.
- One "missed call" message per customer per day, however many times the engineer tries.
- The same step for the same record is never sent twice within 10 minutes.
- A quotation shared on WhatsApp gets the e-mail copy (with the PDF) and no second WhatsApp. A quotation sent by e-mail gets the WhatsApp note.
- Delivery never blocks the step. If the e-mail fails, the call / quotation / order is still saved, and the failure shows in the bar and in the message log (`outbound_messages`, templates `touchpoint_*`).

## Super Admin settings

**Setup → Customer messages** has:
- a master switch, and an e-mail / WhatsApp switch;
- each step on or off;
- the subject and the wording of each step, with a button to go back to the standard wording.

Sales Engineers cannot change these settings.

## Live test on 3 Nov 2026

`node scripts/send-test-customer-messages.js --email rishitha.k.murthy@gmail.com,rishitha.it.technopac@gmail.com --whatsapp 9448722820,8618435893`

- **E-mail:** 3 sample messages (call thank-you, quotation, payment) to each address. All 6 were accepted by Gmail SMTP.
- **WhatsApp:** one-tap links for 919448722820 and 918618435893. They are sent by hand from the phone, as in free mode.

Automated checks: `test/customer-messages-verification.js`, 26/26. It runs on an isolated database with outbound delivery off.
