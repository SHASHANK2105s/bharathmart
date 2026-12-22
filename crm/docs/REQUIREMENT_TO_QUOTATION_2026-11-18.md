# Customer requirement → machine → quotation (18 Nov 2026)

**Owner's request:** "the customer requirement should be taken from the salesman; based on the capacity and speed the quotation is generated, like the quotation demo PDF".

## How it worked before

| Step | Before |
|---|---|
| Requirement | One free-text "Technical note", optional. The full technical form (TIDS) is long and sits inside the enquiry, so salesmen rarely filled it at quotation time. |
| Machine | Picked by hand from a drop-down of about 560 price-list items. Nothing linked the customer's pack size or speed to the choice, so a wrong or under-sized machine could be quoted. |
| PDF | Already printed a "Customer requirement" block, but only when the technical form had been filled in. |

## How it works now

The salesman's step 2, on New quotation and in the Log call card:

1. **Customer requirement**, about 30 seconds on the phone:
   - what will be packed;
   - the product type (powder, granules, liquid, paste, solid pieces, other);
   - the pack size with its unit;
   - the speed needed in packs per minute, also shown as packs per hour;
   - the pack style (pouch, 3/4-side seal, stand-up, bottle/jar, cup/tray, carton, bag);
   - extras (nitrogen flushing, coding, conveyor, labelling, carton sealing, shrink, strapping);
   - a short note.
2. **Find machines.** The CRM lists up to six price-list machines that can do it, best first. Each shows:
   - why it fits (handles powder; pack size 2.5–7.5 kg; up to 40 packs/min; pouch);
   - what to confirm (speed not listed, or a top speed below what the customer needs);
   - the price-list price.

   Extras come from their own categories, for example coders from Coders & Printers.
3. **Add** puts the machine on the quotation. The price always comes from the price list, and the usual approval rules apply.
4. **Generate quotation.** The requirement is saved on the enquiry's technical record. The PDF prints it under the price table:

   > Customer requirement: Product: Turmeric powder | Pack: Pillow / centre-seal pouch | Range: 5 kg per pack | Speed: 6 packs/min | Nitrogen flushing: Yes | Notes: SS 304 contact parts

   The next quotation for the same customer starts from it.

### How the CRM ranks machines

| Check | Rule |
|---|---|
| Product type | It must match. A powder requirement never gets a liquid machine. |
| Pack size | It must fall inside the machine's range. Among machines that fit, the one whose range is centred nearest the pack comes first: a 5 kg pack prefers the 2.5–7.5 kg machine over the 5–15 kg one. |
| Speed | A machine slower than needed is still shown, but marked *Check*, with its top speed. |
| Pack style | Adds to the score; a different style is shown as a warning. |
| Unknown figures | Never counted as a fit. The machine is shown as *Check*, with "confirm with the technical team". |
| Never suggested | Processing equipment, services and spares |

### Where a machine's figures come from

1. **Selection details** set by the Super Admin or Sales Head in *Price list › Edit specs*:
   - what it packs;
   - smallest and biggest pack, with the unit;
   - top speed;
   - pack styles.
2. If these are not set, the CRM reads them from the machine's name, category and specification lines, such as "Filling range: 5-15 ml", "Speed: 40 packs/min" or "A-5 kg".

**The current price list is the interim one.** Most machines have no specification lines yet, so many suggestions show *Check* until the figures are entered.

**The new price-list template** is `docs/templates/PRICE_LIST_TEMPLATE_2026-11-18.xlsx`. It has the earlier 13 columns plus the six selection columns, with a "How to fill" sheet. When the corrected list arrives in this format, every machine gets its figures in one load.

## Roles

| Who | Can |
|---|---|
| Sales Engineer | Find machines; save the requirement on **their own** enquiries |
| Inside Sales, Service Engineer | Save the requirement (same rule as the technical form) |
| Accounts and roles without quotation rights | Not offered (server refuses) |
| Super Admin, Sales Head | Set a machine's selection details |
| Everyone | Suggestions never show cost or margin |

## Code

| Part | Where |
|---|---|
| Matching | `services/machine-match.js` |
| API | `routes/requirements.js`, mounted at `/api/requirements`: `suggest`, `lead/:id`, `machine/:id` |
| Screen card | `public/js/requirement-ui.js` and `public/css/requirement.css`, used by `generator-ui.js` and `se-quick-ui.js` |
| Super Admin edit | Selection details in the *Edit specs* window (`app.js` `editPriceListSpecs`) |
| PDF | `services/pdf-generator.js` prints nitrogen flushing and the note; the heading is now "Customer requirement" |

**Data:**
- the structured requirement is saved in the new column `technical_data.machine_requirement` (JSON);
- the readable parts are copied into the fields the PDF already prints;
- the technical form's own free-text box (`requirement_form`) is never overwritten;
- the price list gains the columns `fit_product_types`, `fit_pack_min`, `fit_pack_max`, `fit_pack_unit`, `fit_speed_max` and `fit_pack_styles`. They are added automatically at start-up.

## Checks

| Check | Result |
|---|---|
| `npm run test:requirement-machine` | 17/17. Ranking (5 kg prefers the 5 kg filler; wrong type or size never offered; a slow machine is flagged); roles; the requirement is saved and printed without touching the technical form's text; selection details |
| Related suites: quotation maker, Log call card, quotation workflow, PDF / revisions, technical-data lifecycle and link, price list import, discount policy | 13/13 suites passed |
| End to end on a copy of the dev data | Requirement → quotation QT-0015 → the PDF shows the "Customer requirement" line above |
