'use strict';
/**
 * Permission test pack (owner plan item 10; requirement document "CRM user access and control", section 7:
 * "Permission testing: test each role and approval path before deploying the CRM").
 *
 *   node scripts/permission-test-pack.js [report.md]
 *
 * Runs every automated suite that proves a role, data-scope or approval rule (each on its own isolated test database),
 * then writes a sign-off report: each mandatory rule of the document -> the suites that prove it -> passed / failed,
 * followed by the manual checks a person must still do in UAT. Nothing touches the real database.
 */
const path = require('path'); const fs = require('fs'); const { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const out = process.argv[2] || path.join(ROOT, 'docs', 'uat', `PERMISSION_TEST_PACK_${new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)}.md`);

// Rule (document section) -> suites that prove it.
const RULES = [
  ['7 No access by default: a role gets only what the permission matrix gives it', ['permission-matrix-enforcement-verification.js', 'super-admin-matrix-enforcement-verification.js', 'role-access-verification.js']],
  ['7 Record ownership: a salesperson sees only their enquiries; engineers their tickets; dealers their records', ['se-data-isolation-verification.js', 'role-access-verification.js', 'dealer-login-hardening-verification.js']],
  ['7 Branch / state isolation: no other branch or state without authorisation', ['role-access-verification.js', 'sprint1-security-rbac-verification.js']],
  ['7 Restricted financial data: cost and margin hidden from unauthorised roles (screens, API, customer page)', ['se-data-isolation-verification.js', 'expected-price-verification.js', 'model-price-list-verification.js']],
  ['3 Discount limits by role / person, routing to the right approver, approve lower, reject, escalate', ['rbac-discount-verification.js', 'quotation-approval-workflow-verification.js', 'se-zero-limit-verification.js']],
  ['3 Customer price requests go to the Super Admin; the approved price is used; history kept', ['expected-price-verification.js', 'price-list-import-verification.js', 'plan-items-verification.js']],
  ['3 / 7 Approval enforcement: prices cannot be changed by editing values; re-approval after changes', ['price-list-import-verification.js', 'hand-typed-approval-verification.js', 'quotation-workflow-verification.js']],
  ['7 Approval separation: nobody approves their own discount, expense, purchase or budget request', ['quotation-approval-workflow-verification.js', 'expenses-workflow-verification.js', 'marketing-collab-verification.js']],
  ['7 Quotation version control: earlier versions and approvals preserved', ['quotation-revision-pdf-portal-verification.js', 'price-list-import-verification.js']],
  ['7 Automatic access removal: a leaver is signed out and their enquiries handed over', ['plan-items-verification.js', 'security-signin-verification.js']],
  ['5 Login security: security code, sessions, idle sign-out, lockout, forgot password', ['security-signin-verification.js', 'impersonation-session-security-verification.js']],
  ['7 Secure integrations: webhooks need their secret / signature', ['whatsapp-signature-verification.js', 'alibaba-webhook-auth-unit-verification.js']],
  ['8 Dashboards respect the same scope: each role lands on its own panel', ['all-roles-landing-browser.test.js']],
  ['2 Calling only for the roles allowed to call', ['calling-roles-browser.test.js']],
  ['4 The Super Admin edits the permission matrix from the screen and it takes effect', ['permission-matrix-editor-browser.test.js']],
];

const suites = [...new Set(RULES.flatMap(([, s]) => s))].filter((s) => fs.existsSync(path.join(ROOT, 'test', s)));
const results = {};
for (const s of suites) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join('test', s)], { cwd: ROOT, encoding: 'utf8', timeout: 8 * 60 * 1000, env: { ...process.env } });
  const text = `${r.stdout || ''}\n${r.stderr || ''}`;
  const pass = (text.match(/^\s*(PASS|✅|\[PASS\])/gm) || []).length; const fail = (text.match(/^\s*(FAIL|❌|\[FAIL\])/gm) || []).length;
  const failLines = text.split('\n').filter((l) => /^\s*(FAIL|❌|\[FAIL\])/.test(l)).slice(0, 5).map((l) => l.trim().slice(0, 200));
  results[s] = { ok: r.status === 0 && fail === 0, exit: r.status, pass, fail, seconds: Math.round((Date.now() - t0) / 1000), failLines };
  console.log(`${results[s].ok ? 'PASS' : 'FAIL'}  ${s}  ${pass} passed, ${fail} failed, ${results[s].seconds}s`);
}

const when = new Date(Date.now() + 5.5 * 3600e3).toISOString().replace('T', ' ').slice(0, 16);
const okRules = RULES.filter(([, s]) => s.every((x) => results[x] && results[x].ok)).length;
const lines = [
  `# Permission test pack: ${when} IST`, '',
  `Rules proved: **${okRules} of ${RULES.length}**. Suites: ${suites.filter((s) => results[s].ok).length} of ${suites.length} passed. Every suite runs on its own isolated test database.`, '',
  '| Rule (document section) | Suites | Result |', '|---|---|---|',
  ...RULES.map(([rule, s]) => `| ${rule} | ${s.map((x) => `\`${x}\` ${results[x] ? `(${results[x].pass} checks)` : '(missing)'}`).join('<br>')} | ${s.every((x) => results[x] && results[x].ok) ? 'Passed' : '**Failed**'} |`),
  '', '## Failures', '',
  ...(Object.entries(results).filter(([, v]) => !v.ok).map(([k, v]) => `- \`${k}\` (exit ${v.exit}): ${v.failLines.join(' / ') || 'see the suite output'}`)),
  ...(Object.values(results).every((v) => v.ok) ? ['None.'] : []),
  '', '## Manual checks for UAT (a person signs each)', '',
  '| # | Check | Who | Signed |', '|---|---|---|---|',
  '| 1 | Each real user has the right role, branch / state, reporting manager and discount limit (Setup > Users) | Super Admin | |',
  '| 2 | A Sales Engineer signs in and sees only their own enquiries, no cost or margin | Sales Engineer | |',
  '| 3 | A State Head sees only their state; a Branch Head only their branch | State Head, Branch Head | |',
  '| 4 | A discount above the limit goes to the right approver and the PDF shows the approved price | Sales Engineer, approver | |',
  '| 5 | Accounts can verify payments but cannot change quotation prices | Accounts | |',
  '| 6 | A dealer sees only their own enquiries and quotations | Dealer | |',
  '| 7 | Deactivating a test user signs them out and moves their enquiries | Super Admin | |',
  '| 8 | Exports and downloads are available only to the roles meant to have them | Super Admin | |',
  '', `Run again with \`node scripts/permission-test-pack.js\` before go-live.`, '',
];
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, lines.join('\n'));
console.log(`\nRules proved: ${okRules}/${RULES.length}. Report: ${out}`);
process.exitCode = okRules === RULES.length ? 0 : 1;
