"""Project the existing traceability matrix into an audit register without altering it."""
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "requirement_traceability_matrix.csv"
OUT = ROOT / "docs" / "APPLICATION_FEATURE_REGISTER_2026-10-13.csv"

CLUSTERS = {
    "SEC-PKG-01": "Admin settings / governance",
    "SEC-SEED-01": "Admin settings / governance",
    "SEC-UPL-01": "File access / uploads",
    "REQ-1.1": "Role and permission administration",
    "REQ-1.2": "Role and permission administration",
    "REQ-1.3": "Role and permission administration",
    "REQ-1.4": "Role and permission administration",
    "REQ-1.5": "Role and permission administration",
    "REQ-2.1": "Quotations / pricing",
    "REQ-2.2": "Quotation approvals",
    "REQ-2.3": "Quotation approvals / revision history",
    "REQ-2.4": "Quotations / pricing / approvals",
    "REQ-2.5": "Quotations / multi-line items",
    "REQ-2.6": "Quotations / PDF / public share",
    "REQ-2.7": "Quotations / orders",
    "REQ-3.1": "Sales cockpit / daily work",
    "REQ-3.2": "Sales cockpit / daily tracker / reports",
    "REQ-3.3": "Enquiries / pipeline / customer master",
    "REQ-3.4": "Enquiry assignment / follow-up queues",
    "REQ-3.5": "Enquiries / technical data / attachments",
    "REQ-3.6": "Machine catalog / price list / quotations",
    "REQ-3.7": "Enquiries / customer master / service / AMC",
    "REQ-4.1": "Orders / accounts / approvals",
    "REQ-4.2": "Orders / production / dispatch",
    "REQ-4.3": "Orders / installation / AMC / service",
    "REQ-4.4": "Service tickets / field visits / feedback",
    "REQ-4.5": "Service estimates / quotation approvals",
    "REQ-4.6": "AMC / service reminders / field visits",
    "REQ-4.7": "Spare inventory / service tickets",
    "REQ-4.8": "Feedback / service / AMC",
    "REQ-5.1": "Attendance / field visits / route plans",
    "REQ-5.2": "Route plans / field visits / approval history",
    "REQ-5.3": "Expenses / route plans / attendance / approvals",
    "REQ-6.1": "HRMS employee master / CRM users",
    "REQ-6.2": "HRMS approvals / permissions",
    "REQ-6.3": "HRMS performance / sales metrics",
    "REQ-6.4": "HRMS payroll / accounts / approvals",
    "REQ-6.5": "Integrated HRMS / standalone HRMS portal",
    "REQ-7.1": "Dealers / enquiries / orders / commissions",
    "REQ-7.2": "Marketing campaigns / content calendar / approvals",
    "REQ-8.1": "Dashboard / DSR / state panel / reports",
    "REQ-8.2": "Notifications / reminders / integration settings",
    "PRICE-01": "Machine price list / quotations / safe import",
}

EVIDENCE = {
    "REQ-3.1": "public/index.html view-dashboard; public/js/app.js renderDashboard; runtime and KPI definitions not rechecked.",
    "REQ-3.2": "public/index.html view-dailytracker; routes/reports.js /daily-tracker; export routes; calculations not compared across screens.",
    "REQ-3.6": "routes/settings.js /price-list; product_price_list in services/rbac-discount-engine.js; price version/region semantics not verified.",
    "REQ-4.5": "routes/service-estimates.js and service_repair_estimates tables; new flow exists in working tree; no HTTP test run for this audit.",
    "REQ-5.2": "routes/field-routes.js and field_route_plans / field_route_stops tables; APIs include weekly, submit, review, history; UI action wiring not rechecked.",
    "REQ-5.3": "routes/expenses.js policy-rates, claims and status endpoints; expense_policy_rates and field_expenses tables; no current test run.",
    "REQ-6.5": "public/index.html view-hrms and public/hrms.html separate portal; routes/hrms.js shared API; identical data scope/workflows not established.",
    "REQ-7.2": "routes/marketing.js /calendar, submit, review, publish, history; launch and activate call the same handler (possible API alias).",
    "REQ-8.1": "routes/admin.js overview, routes/state-panel.js sales-overview, routes/reports.js summary and daily-tracker; metric equivalence not established.",
    "REQ-8.2": "routes/notifications.js, routes/reminders.js, routes/settings.js; header, rail, utility and page entry points overlap visually.",
    "PRICE-01": "docs/machine_price_import_preview.csv; docs/MACHINE_PRICE_IMPORT_VALIDATION.md; no prices activated.",
}


def main():
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with SOURCE.open(encoding="utf-8-sig", newline="") as src:
        reader = csv.reader(src)
        source_fields = next(reader, [])
        rows = []
        for values in reader:
            record = dict(zip(source_fields, values[:len(source_fields)]))
            record["legacy_extra_columns"] = json.dumps(values[len(source_fields):], ensure_ascii=False) if len(values) > len(source_fields) else ""
            rows.append(record)
    additions = [
        "legacy_extra_columns",
        "Duplicate / overlap cluster (candidate)",
        "Current audit evidence",
        "Current audit verification status",
        "Dependencies / risk / next action",
    ]
    with OUT.open("w", encoding="utf-8-sig", newline="") as out:
        writer = csv.DictWriter(out, fieldnames=source_fields + additions, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            row["Duplicate / overlap cluster (candidate)"] = CLUSTERS.get(row.get("Req ID", ""), "No overlap assessed in this pass")
            row["Current audit evidence"] = EVIDENCE.get(row.get("Req ID", ""), "Prior matrix evidence carried forward; not re-run in this audit.")
            row["Current audit verification status"] = "Historical status retained; not independently function-tested in this audit"
            row["Dependencies / risk / next action"] = "Preserve current behavior/data; compare source/API semantics and role permissions before any consolidation; add focused regression and browser checks for affected role flows."
            writer.writerow(row)
    print(f"Wrote {OUT} with {len(rows)} requirement rows")


if __name__ == "__main__":
    main()
