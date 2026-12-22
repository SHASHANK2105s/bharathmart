# Sales Engineer machine finder fix — 9 Dec 2026

## What was wrong

The **Find machines** button already called the suggestion API, but the matcher only checked product type, pack size, speed and pack style. It ignored many answers collected in the customer requirement, including automation, construction, machine make, power phase, compressed air, filling accuracy, pouch dimensions, fitted options and budget. As a result, a powder machine could be suggested even when the other customer requirements were unknown or conflicted.

## What changed

- The matcher now checks every supported, structured requirement against confirmed machine capability fields.
- A confirmed incompatibility removes that machine from the suggestions. Unknown catalog specifications remain visible as **Check** and name what must be confirmed. The system never guesses a machine capability from the customer’s request.
- Budget is advisory: a machine above budget remains visible with a clear price warning. It is not hidden or discounted automatically.
- Super Admin **Edit specs** now lets an authorized user record the machine’s handling needs, automation, construction, make, power, compressed-air needs, fitted options, accuracy and pouch-size range.
- The existing permissions and audit record for price-list specification changes remain in place. New catalog columns are added safely with the existing additive startup migration.
- The test-only requirement and browser suites use disposable databases. No live financial or customer records were changed.

## How to use it

1. Record and save the customer’s structured technical requirement.
2. Select **Find machines**. Review the suggested machines and each **Check** note before adding one to the quotation.
3. If key machine details are missing, a Super Admin can open the machine in Price List → **Edit specs**, enter only confirmed capabilities, and save. Run Find machines again to refresh the recommendations.

Existing price-list items are not automatically marked compatible. This protects sales staff from treating undocumented machine capabilities as confirmed. A machine such as PL-093 may continue to show **Check** until its actual specifications are recorded by an authorized user.

## Verification

- `test/requirement-machine-verification.js`: **27/27 passed**. Covers ranking, exclusion of known incompatible machines, warnings for unknown capabilities, budget warnings, supported field matching, API persistence, access control and invalid size ranges.
- `test/se-quick-quote-browser.test.js`: **51/51 passed**. Covers the Sales Engineer call/requirement flow, clicking Find machines, adding a suggested machine to the quotation builder, and maintaining machine capability fields through the Super Admin editor.
- JavaScript syntax checks for the matcher, requirements API, app script and API test passed; `git diff --check` passed.
- Browser tests report no console errors or refused requests in the tested flow. Tests used isolated databases; the code remains local, uncommitted and undeployed.

## Files

- `services/machine-match.js`
- `routes/requirements.js`
- `public/js/app.js`
- `public/index.html`
- `test/requirement-machine-verification.js`
- `test/se-quick-quote-browser.test.js`
- `docs/reports/DAILY_TRACKER.md`
