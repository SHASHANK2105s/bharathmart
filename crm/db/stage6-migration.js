/**
 * Stage 6 Migration: Production-Ready Monthly Payroll, Payslips & Registered Email Delivery
 * Idempotent schema & seed setup for Technopac HRMS.
 */

function runStage6Migration(db) {
  db.exec(`
    -- 1. Configurable Statutory & Company Payroll Rules
    CREATE TABLE IF NOT EXISTS payroll_statutory_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_code TEXT NOT NULL UNIQUE,
      rule_name TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('employee_deduction', 'employer_contribution')),
      calc_type TEXT NOT NULL CHECK(calc_type IN ('percentage_of_basic', 'percentage_of_gross', 'fixed_slab', 'fixed_amount', 'custom')),
      rate_pct REAL NOT NULL DEFAULT 0,
      fixed_amount REAL NOT NULL DEFAULT 0,
      wage_ceiling REAL NOT NULL DEFAULT 0,
      effective_from TEXT NOT NULL,
      effective_to TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      approved_by INTEGER,
      approved_at INTEGER,
      notes TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- 2. Effective-Dated Employee Salary Structures
    CREATE TABLE IF NOT EXISTS employee_salary_structures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      effective_from TEXT NOT NULL,
      effective_to TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      basic_salary REAL NOT NULL DEFAULT 0,
      hra REAL NOT NULL DEFAULT 0,
      conveyance_allowance REAL NOT NULL DEFAULT 0,
      special_allowance REAL NOT NULL DEFAULT 0,
      other_allowance REAL NOT NULL DEFAULT 0,
      epf_applicable INTEGER NOT NULL DEFAULT 1,
      epf_rate_pct REAL NOT NULL DEFAULT 12,
      employer_epf_rate_pct REAL NOT NULL DEFAULT 12,
      esi_applicable INTEGER NOT NULL DEFAULT 0,
      pt_applicable INTEGER NOT NULL DEFAULT 1,
      pt_amount REAL NOT NULL DEFAULT 200,
      tds_monthly REAL NOT NULL DEFAULT 0,
      other_deduction_default REAL NOT NULL DEFAULT 0,
      incentive_eligible INTEGER NOT NULL DEFAULT 1,
      bank_name TEXT,
      bank_account_masked TEXT,
      pan_number TEXT,
      uan_number TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'superseded', 'draft')),
      revision_reason TEXT,
      created_by INTEGER,
      approved_by INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_emp_sal_struct_user ON employee_salary_structures(user_id, status);

    -- 3. Controlled Payroll Adjustments, Bonuses & Incentives
    CREATE TABLE IF NOT EXISTS payroll_adjustments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      payroll_month TEXT NOT NULL,
      adjustment_type TEXT NOT NULL CHECK(adjustment_type IN ('bonus', 'incentive', 'arrear', 'allowance_addition', 'deduction', 'advance_recovery', 'reimbursement')),
      component_label TEXT NOT NULL,
      direction TEXT NOT NULL CHECK(direction IN ('earning', 'deduction')),
      amount REAL NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'approved' CHECK(status IN ('pending', 'approved', 'rejected', 'cancelled')),
      created_by INTEGER NOT NULL,
      approved_by INTEGER,
      approved_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payroll_adj_user_month ON payroll_adjustments(user_id, payroll_month);

    -- 4. Monthly Payroll Runs (Stage A-E Workflow Lifecycle)
    CREATE TABLE IF NOT EXISTS payroll_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payroll_month TEXT NOT NULL,
      period_label TEXT NOT NULL,
      pay_period_range TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'reviewed', 'approved', 'published', 'superseded')),
      branch_filter TEXT,
      eligible_count INTEGER NOT NULL DEFAULT 0,
      calculated_count INTEGER NOT NULL DEFAULT 0,
      exception_count INTEGER NOT NULL DEFAULT 0,
      blocking_exception_count INTEGER NOT NULL DEFAULT 0,
      total_gross REAL NOT NULL DEFAULT 0,
      total_deductions REAL NOT NULL DEFAULT 0,
      total_employer_contributions REAL NOT NULL DEFAULT 0,
      total_net_payable REAL NOT NULL DEFAULT 0,
      rule_version INTEGER NOT NULL DEFAULT 1,
      payment_status TEXT NOT NULL DEFAULT 'Pending' CHECK(payment_status IN ('Pending', 'Processing', 'Paid')),
      payment_date TEXT,
      prepared_by INTEGER,
      prepared_at INTEGER,
      reviewed_by INTEGER,
      reviewed_at INTEGER,
      review_notes TEXT,
      approved_by INTEGER,
      approved_at INTEGER,
      approval_notes TEXT,
      published_by INTEGER,
      published_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payroll_runs_month ON payroll_runs(payroll_month, status);

    -- 5. Per-Employee Payroll Line Items
    CREATE TABLE IF NOT EXISTS payroll_line_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payroll_run_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      payroll_month TEXT NOT NULL,
      structure_id INTEGER,
      working_days INTEGER NOT NULL DEFAULT 26,
      paid_days REAL NOT NULL DEFAULT 26,
      present_days REAL NOT NULL DEFAULT 24,
      approved_leave_days REAL NOT NULL DEFAULT 2,
      lop_days REAL NOT NULL DEFAULT 0,
      basic_salary REAL NOT NULL DEFAULT 0,
      hra REAL NOT NULL DEFAULT 0,
      conveyance_allowance REAL NOT NULL DEFAULT 0,
      special_allowance REAL NOT NULL DEFAULT 0,
      bonus_incentive REAL NOT NULL DEFAULT 0,
      other_earnings REAL NOT NULL DEFAULT 0,
      reimbursements REAL NOT NULL DEFAULT 0,
      gross_earnings REAL NOT NULL DEFAULT 0,
      epf_employee REAL NOT NULL DEFAULT 0,
      esi_employee REAL NOT NULL DEFAULT 0,
      professional_tax REAL NOT NULL DEFAULT 0,
      tds_deduction REAL NOT NULL DEFAULT 0,
      lop_deduction REAL NOT NULL DEFAULT 0,
      other_deductions REAL NOT NULL DEFAULT 0,
      total_deductions REAL NOT NULL DEFAULT 0,
      epf_employer REAL NOT NULL DEFAULT 0,
      esi_employer REAL NOT NULL DEFAULT 0,
      total_employer_contributions REAL NOT NULL DEFAULT 0,
      net_salary REAL NOT NULL DEFAULT 0,
      calculation_status TEXT NOT NULL DEFAULT 'calculated' CHECK(calculation_status IN ('calculated', 'exception_blocked', 'warning')),
      exceptions_json TEXT DEFAULT '[]',
      breakdown_json TEXT DEFAULT '{}',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payroll_items_run ON payroll_line_items(payroll_run_id, user_id);

    -- 6. Durable, Versioned Employee Payslips (Published Only After Final Approval)
    CREATE TABLE IF NOT EXISTS payslips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payslip_number TEXT NOT NULL UNIQUE,
      payroll_run_id INTEGER NOT NULL,
      line_item_id INTEGER,
      user_id INTEGER NOT NULL,
      payroll_month TEXT NOT NULL,
      month_label TEXT NOT NULL,
      month_short TEXT NOT NULL,
      pay_period_range TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      is_latest_version INTEGER NOT NULL DEFAULT 1,
      revision_reason TEXT,
      gross_earnings REAL NOT NULL,
      total_deductions REAL NOT NULL,
      employer_contributions REAL NOT NULL DEFAULT 0,
      net_salary REAL NOT NULL,
      net_salary_words TEXT NOT NULL,
      payment_status TEXT NOT NULL DEFAULT 'Paid' CHECK(payment_status IN ('Paid', 'Pending', 'Processing')),
      payment_date TEXT,
      generated_date TEXT,
      snapshot_json TEXT NOT NULL,
      pdf_filename TEXT,
      published_by INTEGER,
      published_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payslips_user_month ON payslips(user_id, payroll_month, is_latest_version);

    -- 7. Registered Email Notification Delivery & Audit Tracking
    CREATE TABLE IF NOT EXISTS payslip_email_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payslip_id INTEGER NOT NULL,
      payroll_run_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      payroll_month TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      delivery_status TEXT NOT NULL DEFAULT 'queued' CHECK(delivery_status IN ('queued', 'sent', 'failed', 'retried')),
      transport_mode TEXT DEFAULT 'smtp',
      attempt_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      access_token_hash TEXT,
      token_expires_at INTEGER,
      queued_at INTEGER NOT NULL,
      sent_at INTEGER,
      last_attempt_at INTEGER,
      triggered_by INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_payslip_emails_run ON payslip_email_deliveries(payroll_run_id, user_id);

    -- 8. Payroll Immutable Audit Logs
    CREATE TABLE IF NOT EXISTS payroll_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      payroll_month TEXT,
      details_json TEXT,
      created_at INTEGER NOT NULL
    );

    -- 9. Employee Payslip Queries & Discrepancy Requests
    CREATE TABLE IF NOT EXISTS payslip_queries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payslip_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      payroll_month TEXT NOT NULL,
      category TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'in_review', 'resolved')),
      resolution_notes TEXT,
      resolved_by INTEGER,
      resolved_at INTEGER,
      created_at INTEGER NOT NULL
    );
  `);

  const now = Date.now();

  // Seed default statutory rules if none exist
  const ruleCount = db.prepare('SELECT COUNT(*) as c FROM payroll_statutory_rules').get().c;
  if (ruleCount === 0) {
    const insRule = db.prepare(`
      INSERT INTO payroll_statutory_rules (
        rule_code, rule_name, category, calc_type, rate_pct, fixed_amount, wage_ceiling,
        effective_from, version, is_active, approved_by, approved_at, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, '2026-04-01', 1, 1, 1, ?, ?, ?, ?)
    `);

    insRule.run('EPF_EMPLOYEE', 'Provident Fund (EPF) - Employee Share', 'employee_deduction', 'percentage_of_basic', 12, 0, 15000, now, '12% of Basic Salary', now, now);
    insRule.run('EPF_EMPLOYER', 'Provident Fund (EPF) - Employer Contribution', 'employer_contribution', 'percentage_of_basic', 12, 0, 15000, now, '12% Employer PF Contribution (separate from employee deductions)', now, now);
    insRule.run('PT_STANDARD', 'Professional Tax (PT) - State Slab', 'employee_deduction', 'fixed_amount', 0, 200, 15000, now, '₹200/month when Gross >= ₹15,000', now, now);
    insRule.run('ESI_EMPLOYEE', 'ESI - Employee Contribution', 'employee_deduction', 'percentage_of_gross', 0.75, 0, 21000, now, '0.75% of Gross when Gross <= ₹21,000', now, now);
    insRule.run('ESI_EMPLOYER', 'ESI - Employer Contribution', 'employer_contribution', 'percentage_of_gross', 3.25, 0, 21000, now, '3.25% of Gross when Gross <= ₹21,000', now, now);
    insRule.run('TDS_MONTHLY', 'Income Tax (TDS) - Monthly Withholding', 'employee_deduction', 'custom', 0, 0, 0, now, 'Monthly TDS per approved employee tax declaration', now, now);
  }

  // Clean up any legacy hardcoded dummy PAN, UAN, or masked bank account values
  try {
    db.prepare(`
      UPDATE employee_salary_structures
      SET pan_number = CASE WHEN pan_number IN ('ABCPK1234D') OR pan_number LIKE 'ABCPT%F' THEN NULL ELSE pan_number END,
          uan_number = CASE WHEN uan_number IN ('100984512390') OR uan_number LIKE '10098451%' THEN NULL ELSE uan_number END,
          bank_name = CASE WHEN bank_account_masked IN ('*********4321') OR bank_account_masked LIKE '*********4%' THEN NULL ELSE bank_name END,
          bank_account_masked = CASE WHEN bank_account_masked IN ('*********4321') OR bank_account_masked LIKE '*********4%' THEN NULL ELSE bank_account_masked END
      WHERE pan_number IN ('ABCPK1234D') OR pan_number LIKE 'ABCPT%F'
         OR uan_number IN ('100984512390') OR uan_number LIKE '10098451%'
         OR bank_account_masked IN ('*********4321') OR bank_account_masked LIKE '*********4%'
    `).run();
  } catch (_) {}

  if (process.env.NODE_ENV === 'production') {
    return;
  }

  // Seed Employee Salary Structures & Historical Payslips for Rajesh Kumar (user_id = 2) in non-production
  const rajesh = db.prepare('SELECT * FROM users WHERE id = 2').get();
  if (rajesh) {
    // Ensure Rajesh has employee_code EMP-0012 if not set or keep compatible
    const structCount = db.prepare('SELECT COUNT(*) as c FROM employee_salary_structures WHERE user_id = 2').get().c;
    if (structCount === 0) {
      const insStruct = db.prepare(`
        INSERT INTO employee_salary_structures (
          user_id, effective_from, effective_to, version,
          basic_salary, hra, conveyance_allowance, special_allowance, other_allowance,
          epf_applicable, epf_rate_pct, employer_epf_rate_pct, esi_applicable,
          pt_applicable, pt_amount, tds_monthly, other_deduction_default, incentive_eligible,
          bank_name, bank_account_masked, pan_number, uan_number,
          status, revision_reason, created_by, approved_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 12, 12, 0, 1, 200, ?, ?, 1, NULL, NULL, NULL, NULL, ?, ?, 1, 1, ?, ?)
      `);

      // Version 1: Apr 2026 - Jul 2026 (Gross: 30,000, Deductions: 4,500, Net: 25,500)
      insStruct.run(
        2, '2026-04-01', '2026-07-31', 1,
        16800, 7500, 2850, 2850, 0,
        1800, 484,
        'superseded', 'FY 2026-27 Initial Compensation Structure', now, now
      );

      // Version 2: Aug 2026 onwards (Gross: 32,000, Deductions: 4,800, Net: 27,200)
      insStruct.run(
        2, '2026-08-01', null, 2,
        18000, 8000, 3000, 3000, 0,
        2000, 440,
        'active', 'Mid-Year Appraisal & Allowance Revision (Effective Aug 2026)', now, now
      );
    }

    // Seed active salary structures for other active employees so monthly runs have realistic defaults
    const allUsers = db.prepare('SELECT id, role, tier, branch, designation FROM users WHERE is_active = 1 AND id != 2').all();
    const checkUserStruct = db.prepare('SELECT id FROM employee_salary_structures WHERE user_id = ? LIMIT 1');
    const insOtherStruct = db.prepare(`
      INSERT INTO employee_salary_structures (
        user_id, effective_from, effective_to, version,
        basic_salary, hra, conveyance_allowance, special_allowance, other_allowance,
        epf_applicable, epf_rate_pct, employer_epf_rate_pct, esi_applicable,
        pt_applicable, pt_amount, tds_monthly, other_deduction_default, incentive_eligible,
        bank_name, bank_account_masked, pan_number, uan_number,
        status, revision_reason, created_by, approved_by, created_at, updated_at
      ) VALUES (?, '2026-04-01', null, 1, ?, ?, ?, ?, 0, 1, 12, 12, 0, 1, 200, ?, ?, 1, NULL, NULL, NULL, NULL, 'active', 'Standard FY 2026-27 Structure', 1, 1, ?, ?)
    `);

    for (const u of allUsers) {
      if (!checkUserStruct.get(u.id)) {
        const isBH = u.role === 'branch_head' || u.tier === 'branch_head';
        const isSA = u.role === 'admin' || u.tier === 'super_admin';
        const isAcc = u.role === 'accounts' || u.tier === 'accounts';
        const basic = isSA ? 45000 : isBH ? 30000 : isAcc ? 22000 : 18000;
        const hra = isSA ? 18000 : isBH ? 12000 : isAcc ? 8800 : 8000;
        const conv = isSA ? 5000 : isBH ? 4000 : 3000;
        const spec = isSA ? 7000 : isBH ? 4000 : 3000;
        const tds = isSA ? 6500 : isBH ? 3500 : isAcc ? 2200 : 2000;
        const otherDed = 440;
        insOtherStruct.run(u.id, basic, hra, conv, spec, tds, otherDed, now, now);
      }
    }

    // Seed Historical Published Payroll Runs & Payslips for Rajesh Kumar (Apr 2026 - Sep 2026)
    const existingPayslips = db.prepare('SELECT COUNT(*) as c FROM payslips WHERE user_id = 2').get().c;
    if (existingPayslips === 0) {
      const activeStruct = db.prepare("SELECT id FROM employee_salary_structures WHERE user_id = 2 AND status = 'active' LIMIT 1").get();
      const oldStruct = db.prepare("SELECT id FROM employee_salary_structures WHERE user_id = 2 AND status = 'superseded' LIMIT 1").get();

      const historicalMonths = [
        {
          month: '2026-04',
          monthLabel: 'April 2026',
          monthShort: 'Apr 2026',
          range: '01 Apr - 30 Apr 2026',
          payDate: '30 Apr 2026',
          structId: oldStruct ? oldStruct.id : 1,
          basic: 16800, hra: 7500, conv: 2850, spec: 2850,
          gross: 30000,
          epf: 2016, pt: 200, tds: 1800, otherDed: 484,
          totalDed: 4500,
          net: 25500,
          words: 'Rupees Twenty Five Thousand Five Hundred Only'
        },
        {
          month: '2026-05',
          monthLabel: 'May 2026',
          monthShort: 'May 2026',
          range: '01 May - 31 May 2026',
          payDate: '31 May 2026',
          structId: oldStruct ? oldStruct.id : 1,
          basic: 16800, hra: 7500, conv: 2850, spec: 2850,
          gross: 30000,
          epf: 2016, pt: 200, tds: 1800, otherDed: 484,
          totalDed: 4500,
          net: 25500,
          words: 'Rupees Twenty Five Thousand Five Hundred Only'
        },
        {
          month: '2026-06',
          monthLabel: 'June 2026',
          monthShort: 'Jun 2026',
          range: '01 Jun - 30 Jun 2026',
          payDate: '30 Jun 2026',
          structId: oldStruct ? oldStruct.id : 1,
          basic: 16800, hra: 7500, conv: 2850, spec: 2850,
          gross: 30000,
          epf: 2016, pt: 200, tds: 1800, otherDed: 484,
          totalDed: 4500,
          net: 25500,
          words: 'Rupees Twenty Five Thousand Five Hundred Only'
        },
        {
          month: '2026-07',
          monthLabel: 'July 2026',
          monthShort: 'Jul 2026',
          range: '01 Jul - 31 Jul 2026',
          payDate: '31 Jul 2026',
          structId: oldStruct ? oldStruct.id : 1,
          basic: 16800, hra: 7500, conv: 2850, spec: 2850,
          gross: 30000,
          epf: 2016, pt: 200, tds: 1800, otherDed: 484,
          totalDed: 4500,
          net: 25500,
          words: 'Rupees Twenty Five Thousand Five Hundred Only'
        },
        {
          month: '2026-08',
          monthLabel: 'August 2026',
          monthShort: 'Aug 2026',
          range: '01 Aug - 31 Aug 2026',
          payDate: '31 Aug 2026',
          structId: activeStruct ? activeStruct.id : 2,
          basic: 18000, hra: 8000, conv: 3000, spec: 3000,
          gross: 32000,
          epf: 2160, pt: 200, tds: 2000, otherDed: 490,
          totalDed: 4850,
          net: 27150,
          words: 'Rupees Twenty Seven Thousand One Hundred Fifty Only'
        },
        {
          month: '2026-09',
          monthLabel: 'September 2026',
          monthShort: 'Sep 2026',
          range: '01 Sep - 30 Sep 2026',
          payDate: '30 Sep 2026',
          structId: activeStruct ? activeStruct.id : 2,
          basic: 18000, hra: 8000, conv: 3000, spec: 3000,
          gross: 32000,
          epf: 2160, pt: 200, tds: 2000, otherDed: 440,
          totalDed: 4800,
          net: 27200,
          words: 'Rupees Twenty Seven Thousand Two Hundred Only'
        }
      ];

      const insRun = db.prepare(`
        INSERT INTO payroll_runs (
          payroll_month, period_label, pay_period_range, version, status,
          eligible_count, calculated_count, exception_count, blocking_exception_count,
          total_gross, total_deductions, total_employer_contributions, total_net_payable,
          rule_version, payment_status, payment_date,
          prepared_by, prepared_at, reviewed_by, reviewed_at, approved_by, approved_at, published_by, published_at,
          created_at, updated_at
        ) VALUES (?, ?, ?, 1, 'published', 1, 1, 0, 0, ?, ?, ?, ?, 1, 'Paid', ?, 27, ?, 27, ?, 1, ?, 1, ?, ?, ?)
      `);

      const insLine = db.prepare(`
        INSERT INTO payroll_line_items (
          payroll_run_id, user_id, payroll_month, structure_id,
          working_days, paid_days, present_days, approved_leave_days, lop_days,
          basic_salary, hra, conveyance_allowance, special_allowance,
          bonus_incentive, other_earnings, reimbursements, gross_earnings,
          epf_employee, esi_employee, professional_tax, tds_deduction, lop_deduction, other_deductions, total_deductions,
          epf_employer, esi_employer, total_employer_contributions, net_salary,
          calculation_status, exceptions_json, breakdown_json, created_at, updated_at
        ) VALUES (?, 2, ?, ?, 26, 26, 24, 2, 0, ?, ?, ?, ?, 0, 0, 0, ?, ?, 0, ?, ?, 0, ?, ?, ?, 0, ?, ?, 'calculated', '[]', ?, ?, ?)
      `);

      const insPayslip = db.prepare(`
        INSERT INTO payslips (
          payslip_number, payroll_run_id, line_item_id, user_id,
          payroll_month, month_label, month_short, pay_period_range,
          version, is_latest_version, gross_earnings, total_deductions, employer_contributions,
          net_salary, net_salary_words, payment_status, payment_date, generated_date,
          snapshot_json, published_by, published_at, created_at
        ) VALUES (?, ?, ?, 2, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, 'Paid', ?, ?, ?, 1, ?, ?)
      `);

      const insEmail = db.prepare(`
        INSERT INTO payslip_email_deliveries (
          payslip_id, payroll_run_id, user_id, payroll_month, version,
          recipient_email, subject, delivery_status, transport_mode,
          attempt_count, queued_at, sent_at, last_attempt_at, triggered_by
        ) VALUES (?, ?, 2, ?, 1, ?, ?, 'sent', 'seeded_historical', 1, ?, ?, ?, 1)
      `);

      for (const hm of historicalMonths) {
        const runRes = insRun.run(
          hm.month, hm.monthLabel, hm.range,
          hm.gross, hm.totalDed, hm.epf, hm.net,
          hm.payDate,
          now, now, now, now, now, now
        );
        const runId = runRes.lastInsertRowid;

        const snapshot = {
          employee: {
            id: 2,
            name: rajesh.name || 'Rajesh Kumar',
            employee_code: 'EMP-0012',
            designation: rajesh.designation || 'Sales Engineer',
            department: rajesh.department || 'Sales',
            branch: rajesh.branch || 'Karnataka',
            email: rajesh.email || 'rajesh@technopac.in',
            bank_name: null,
            bank_account_masked: null,
            pan_number: null,
            uan_number: null
          },
          period: {
            payroll_month: hm.month,
            month_label: hm.monthLabel,
            month_short: hm.monthShort,
            pay_period_range: hm.range,
            pay_date: hm.payDate,
            generated_date: hm.payDate,
            working_days: 26,
            paid_days: 26,
            lop_days: 0
          },
          earnings: [
            { label: 'Basic Salary', amount: hm.basic },
            { label: 'House Rent Allowance (HRA)', amount: hm.hra },
            { label: 'Conveyance Allowance', amount: hm.conv },
            { label: 'Special Allowance', amount: hm.spec }
          ],
          deductions: [
            { label: 'Provident Fund (EPF)', amount: hm.epf },
            { label: 'Professional Tax (PT)', amount: hm.pt },
            { label: 'Income Tax (TDS)', amount: hm.tds },
            { label: 'Other Deductions', amount: hm.otherDed }
          ],
          employer_contributions: [
            { label: 'Employer PF Contribution (12%)', amount: hm.epf }
          ],
          totals: {
            gross_earnings: hm.gross,
            total_deductions: hm.totalDed,
            employer_contributions: hm.epf,
            net_salary: hm.net,
            net_salary_words: hm.words
          }
        };

        const lineRes = insLine.run(
          runId, hm.month, hm.structId,
          hm.basic, hm.hra, hm.conv, hm.spec, hm.gross,
          hm.epf, hm.pt, hm.tds, hm.otherDed, hm.totalDed,
          hm.epf, hm.epf, hm.net,
          JSON.stringify(snapshot), now, now
        );
        const lineId = lineRes.lastInsertRowid;

        const psNumber = `PS-${hm.month.replace('-', '')}-0012-V1`;
        const psRes = insPayslip.run(
          psNumber, runId, lineId,
          hm.month, hm.monthLabel, hm.monthShort, hm.range,
          hm.gross, hm.totalDed, hm.epf,
          hm.net, hm.words, hm.payDate, hm.payDate,
          JSON.stringify(snapshot), now, now
        );
        const psId = psRes.lastInsertRowid;

        insEmail.run(
          psId, runId, hm.month,
          rajesh.email || 'rajesh@technopac.in',
          `Technopac HRMS — Payslip Available for ${hm.monthLabel}`,
          now, now, now
        );
      }
    }
  }
}

module.exports = { runStage6Migration };

