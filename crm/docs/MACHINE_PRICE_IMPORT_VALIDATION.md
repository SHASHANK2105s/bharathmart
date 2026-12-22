# Machine Price Workbook — Import Validation Preview

Source: `Packing_Machines_Secondary_Packaging_corrected_2.xlsx` (read-only analysis). Preview generated from 404 non-empty source rows.

**No prices were imported or activated.** The CSV preserves source row numbers and raw cell values. `currency` remains `UNCONFIRMED`; parsed values are candidates only, not approved selling prices.

## Sheet findings

| Sheet | Non-empty data rows reviewed | Rows with price-like values | Rows needing manual mapping / incomplete |
|---|---:|---:|---:|
| Packing Machines | 177 | 109 | 177 |
| Secondary Packaging | 227 | 203 | 227 |

## Confirmed from the workbook structure

- `Secondary Packaging` has explicit Delhi/Kolkata, Chennai and +30% columns. Its formula cells are preserved as formula strings and marked as formula-derived candidates. The workbook does not explain whether the 30% adjustment is a markup, discount, commission or other rule.
- `Packing Machines` has changing or ambiguous headers, material/construction labels, and cells where price, model and notes can shift columns. Rows remain unmapped until reviewed.
- The workbook provides no confirmed currency, tax/GST treatment, price effective dates, approval state, price-validity rule or customer-facing status.
- Duplicate-looking model codes and missing model/price rows are preserved independently; no automatic merge or correction was made.

## Business decisions required before activation

1. Confirm currency and whether tax is included or applied separately, with applicable tax rules by product.
2. Confirm the meaning and commercial use of +30% columns.
3. Define regional applicability (including whether Delhi/Kolkata is one price region) and configuration/material matching rules.
4. Confirm which rows are approved standard selling prices, their effective dates/expiry and who may approve changes.
5. Resolve ambiguous source rows, duplicate candidates and incomplete machine/model mappings shown in the CSV.

## Existing application integration findings

- The application already uses `product_price_list` and the quotation discount approval engine; no parallel price master was added.
- Current price-list create/update operations write directly to the active row and do not retain price versions or effective-date history. The UI/API does not represent the workbook's region/material variants.
- Existing quote items/revisions support commercial snapshots, but the quote creation payload and price resolution require focused verification before relying on them as authoritative against client-submitted prices.
- Existing seeded catalog examples are not workbook-confirmed prices and must not be treated as approved source records.

## Files

- Preview: `docs/machine_price_import_preview.csv`
- Generator: `scripts/build_machine_price_preview.py`
