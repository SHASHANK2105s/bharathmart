"""Build a non-importing, row-preserving review preview from the supplied workbook."""
from __future__ import annotations

import csv
import json
import re
from collections import Counter
from pathlib import Path

from openpyxl import load_workbook

SOURCE = Path(r"C:\Users\91944\Downloads\Packing_Machines_Secondary_Packaging_corrected_2.xlsx")
OUT = Path(__file__).resolve().parents[1] / "docs"
CSV_PATH = OUT / "machine_price_import_preview.csv"
REPORT_PATH = OUT / "MACHINE_PRICE_IMPORT_VALIDATION.md"


def plain(value):
    if value is None:
        return ""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return str(value)
    return str(value).strip()


def json_cell(value):
    return json.dumps(value, ensure_ascii=False, default=str)


def price_candidate(header, value, formula=False):
    raw = plain(value)
    if not raw:
        return None
    # Only label columns explicitly describing a price/rate or formulas in the
    # Secondary Packaging sheet. The first sheet has inconsistent headers, so
    # those cells remain raw and are never treated as approved prices.
    if not re.search(r"price|rate|delhi|kolkata|chennai|30%", header, re.I) and not formula:
        return None
    numeric = re.sub(r"[,₹\s]", "", raw)
    try:
        parsed = float(numeric)
        if parsed <= 0:
            return {"source_value": raw, "parsed_numeric": None, "status": "invalid_nonpositive"}
        return {"source_value": raw, "parsed_numeric": parsed, "status": "formula_derived" if formula else "parsed_unapproved"}
    except ValueError:
        return {"source_value": raw, "parsed_numeric": None, "status": "not_numeric_or_ambiguous"}


def main():
    if not SOURCE.exists():
        raise SystemExit(f"Workbook not found: {SOURCE}")
    OUT.mkdir(parents=True, exist_ok=True)
    book = load_workbook(SOURCE, data_only=False, read_only=True)
    rows = []
    sheet_stats = {}
    for ws in book.worksheets:
        headers = {}
        category = ""
        stats = Counter()
        data_rows = 0
        for row_num, cells in enumerate(ws.iter_rows(), start=1):
            values = [cell.value for cell in cells]
            if not any(v is not None and plain(v) for v in values):
                continue
            raw_values = [plain(v) for v in values]
            joined = " | ".join(v for v in raw_values if v)
            if ws.title == "Packing Machines":
                data_rows += 1
                # Retain headings only as a working category hint; never infer a
                # commercial classification from row position as final truth.
                if any(re.search(r"machine|filler|sealer|packing|conveyor|printer|compressor|shrink|weigher|bagging|liquid|granule|powder", v, re.I) for v in raw_values) and not any(re.search(r"\d", v or "") for v in raw_values):
                    category = joined
                price_headers = [plain(v) for v in values]
                candidates = []
                for idx, value in enumerate(values):
                    raw = plain(value)
                    looks_like_amount = bool(re.fullmatch(r"\d[\d,]*(?:\.\d+)?", raw)) and ("," in raw or (raw.isdigit() and len(raw) >= 5))
                    cand = None
                    if looks_like_amount:
                        numeric = raw.replace(",", "")
                        try:
                            cand = {"source_value": raw, "parsed_numeric": float(numeric), "status": "ambiguous_column_candidate"}
                        except ValueError:
                            cand = {"source_value": raw, "parsed_numeric": None, "status": "not_numeric_or_ambiguous"}
                    if cand:
                        cand["column"] = idx + 1
                        candidates.append(cand)
                status = "needs_manual_mapping"
                reason = "Packing Machines has inconsistent/moving headers; raw cells preserved and price columns not safely resolved."
                machine_name = joined
                model = ""
            else:
                if row_num == 1:
                    headers = {idx: plain(v) for idx, v in enumerate(values)}
                    continue
                data_rows += 1
                candidates = []
                for idx, value in enumerate(values):
                    header = headers.get(idx, "")
                    formula = isinstance(value, str) and value.startswith("=")
                    cand = None
                    if formula:
                        match = re.fullmatch(r"=\$?([A-Z]+)\$?(\d+)\s*\*\s*([0-9.]+)", value.strip(), re.I)
                        if match:
                            col_letters, source_row, factor = match.groups()
                            source_col = 0
                            for char in col_letters.upper():
                                source_col = source_col * 26 + ord(char) - ord('A') + 1
                            source_value = ws.cell(int(source_row), source_col).value
                            try:
                                base = float(re.sub(r"[,₹\s]", "", plain(source_value)))
                                cand = {"source_value": plain(value), "source_formula_base": plain(source_value), "formula_factor": float(factor), "parsed_numeric": base * float(factor), "status": "formula_derived_unapproved"}
                            except (TypeError, ValueError):
                                cand = {"source_value": plain(value), "source_formula_base": plain(source_value), "parsed_numeric": None, "status": "formula_base_unresolved"}
                    else:
                        cand = price_candidate(header, value, False)
                    if cand:
                        cand.update({"column": idx + 1, "header": header})
                        candidates.append(cand)
                machine_name = raw_values[0] if raw_values else ""
                model = raw_values[1] if len(raw_values) > 1 else ""
                if candidates and machine_name and model:
                    status = "needs_approval_and_business_mapping"
                    reason = "Currency, tax treatment, effective dates, construction/configuration and approval are not established by this sheet."
                elif candidates:
                    status = "incomplete_record"
                    reason = "Price-like value exists but machine name or model is missing."
                else:
                    status = "incomplete_record"
                    reason = "No safely identified numeric price value for this row."
            if candidates:
                stats["rows_with_price_like_values"] += 1
            else:
                stats["rows_without_resolved_price"] += 1
            rows.append({
                "source_sheet": ws.title,
                "source_row": row_num,
                "category_hint": category if ws.title == "Packing Machines" else "",
                "machine_name_raw": machine_name,
                "model_code_raw": model,
                "description_configuration_raw": joined,
                "source_cells_json": json_cell(raw_values),
                "price_candidates_json": json_cell(candidates),
                "currency": "UNCONFIRMED",
                "validation_status": status,
                "validation_reason": reason,
            })
            stats[status] += 1
        sheet_stats[ws.title] = {"data_rows": data_rows, **dict(stats)}

    fields = list(rows[0].keys()) if rows else []
    with CSV_PATH.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)

    lines = [
        "# Machine Price Workbook — Import Validation Preview",
        "",
        f"Source: `{SOURCE.name}` (read-only analysis). Preview generated from {len(rows)} non-empty source rows.",
        "",
        "**No prices were imported or activated.** The CSV preserves source row numbers and raw cell values. `currency` remains `UNCONFIRMED`; parsed values are candidates only, not approved selling prices.",
        "",
        "## Sheet findings",
        "",
        "| Sheet | Non-empty data rows reviewed | Rows with price-like values | Rows needing manual mapping / incomplete |",
        "|---|---:|---:|---:|",
    ]
    for sheet, stats in sheet_stats.items():
        lines.append(f"| {sheet} | {stats['data_rows']} | {stats.get('rows_with_price_like_values', 0)} | {stats.get('needs_manual_mapping', 0) + stats.get('incomplete_record', 0) + stats.get('needs_approval_and_business_mapping', 0)} |")
    lines += [
        "",
        "## Confirmed from the workbook structure",
        "",
        "- `Secondary Packaging` has explicit Delhi/Kolkata, Chennai and +30% columns. Its formula cells are preserved as formula strings and marked as formula-derived candidates. The workbook does not explain whether the 30% adjustment is a markup, discount, commission or other rule.",
        "- `Packing Machines` has changing or ambiguous headers, material/construction labels, and cells where price, model and notes can shift columns. Rows remain unmapped until reviewed.",
        "- The workbook provides no confirmed currency, tax/GST treatment, price effective dates, approval state, price-validity rule or customer-facing status.",
        "- Duplicate-looking model codes and missing model/price rows are preserved independently; no automatic merge or correction was made.",
        "",
        "## Business decisions required before activation",
        "",
        "1. Confirm currency and whether tax is included or applied separately, with applicable tax rules by product.",
        "2. Confirm the meaning and commercial use of +30% columns.",
        "3. Define regional applicability (including whether Delhi/Kolkata is one price region) and configuration/material matching rules.",
        "4. Confirm which rows are approved standard selling prices, their effective dates/expiry and who may approve changes.",
        "5. Resolve ambiguous source rows, duplicate candidates and incomplete machine/model mappings shown in the CSV.",
        "",
        "## Existing application integration findings",
        "",
        "- The application already uses `product_price_list` and the quotation discount approval engine; no parallel price master was added.",
        "- Current price-list create/update operations write directly to the active row and do not retain price versions or effective-date history. The UI/API does not represent the workbook's region/material variants.",
        "- Existing quote items/revisions support commercial snapshots, but the quote creation payload and price resolution require focused verification before relying on them as authoritative against client-submitted prices.",
        "- Existing seeded catalog examples are not workbook-confirmed prices and must not be treated as approved source records.",
        "",
        "## Files",
        "",
        f"- Preview: `{CSV_PATH.relative_to(Path(__file__).resolve().parents[1]).as_posix()}`",
        "- Generator: `scripts/build_machine_price_preview.py`",
    ]
    REPORT_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Wrote {CSV_PATH} ({len(rows)} records)")
    print(f"Wrote {REPORT_PATH}")
    for sheet, stats in sheet_stats.items():
        print(sheet, dict(stats))


if __name__ == "__main__":
    main()
