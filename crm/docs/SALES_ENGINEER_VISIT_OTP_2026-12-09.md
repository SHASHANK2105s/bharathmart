# Sales Engineer visit OTP confirmation

## Visit flow

1. The assigned Sales Engineer taps **Check In** at a scheduled customer visit.
2. The CRM sends a six-digit arrival code to the customer's registered mobile and a different six-digit code to the engineer's registered work mobile.
3. The engineer enters both codes. The server validates both, then records the check-in time and changes the visit to **In Progress**.
4. At departure, the engineer records the visit outcome and requests a second pair of codes. Both recipients receive new, independent codes.
5. The engineer enters both departure codes. Successful server verification records the check-out time and calculates the site duration from the verified arrival and departure timestamps.
6. The Sales Engineer visit list and Super Admin Control Tower show the verified times and duration. The Super Admin report labels older records as earlier timestamp records because no OTP proof exists for them.

## Delivery setup required

The CRM has WhatsApp Cloud delivery, not an SMS gateway. Configure these server environment variables before enabling the flow:

- `WA_ACCESS_TOKEN`
- `WA_PHONE_NUMBER_ID`
- `WA_TEMPLATE_VISIT_OTP` — name of an approved WhatsApp authentication template with three body placeholders in this order: code, event (`site arrival` or `site departure`), visit ID.
- `WA_TEMPLATE_LANG` — optional template language, default `en`.

The same approved template is sent to both recipients with their separate code. The system treats the provider accepting both sends as delivered for workflow purposes; it does not receive WhatsApp handset delivery receipts. The recorded attendance times are the server timestamps when both codes are submitted and successfully verified, rather than message-send time.

If the template, recipient number, WhatsApp connection or either send is unavailable, the CRM reports an error and does not start or complete an OTP-protected Sales Engineer visit. Failed challenges are invalidated. Codes expire after five minutes, allow up to five attempts, and are limited to five requests per visit phase per hour with a 30-second resend wait. Only keyed hashes of codes are stored; OTP values are not put in audit details or visit reports.

## Super Admin visibility

The Super Admin Control Tower includes **Sales Engineer customer visit time**. It shows customer, engineer, status, confirmed arrival/departure, time at site and whether the time came from both OTPs or an earlier legacy timestamp. `GET /api/admin/field-visit-times` is restricted to the Super Admin tier and returns no phone numbers or OTP hashes.

## Verification

The isolated test suite `test/field-visit-otp-verification.js` uses a disposable SQLite database and a local WhatsApp API stub. It covers missing delivery configuration, missing employee contact, partial-send failure, separate codes, resend throttling, invalid and expired codes, verified arrival/departure, duration calculation, hash-only storage and Super Admin-only reporting. No real WhatsApp messages are sent by the test.
