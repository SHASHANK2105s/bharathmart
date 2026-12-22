'use strict';

/**
 * SP-10: Setup > Discounts > "Discount Approval Policies" in a real browser (headless Chrome over
 * CDP; same harness as approval-sla-settings-browser.test.js). The 4% employee override typed here
 * is a TEST INPUT, not Technopac policy.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'discount-policy-settings-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');

db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,created_at)
  VALUES ('ENQ-DP-1','DP Customer','DP Foods','9876508888','Karnataka','Karnataka','Website','Packing Machine','assigned',?,?)`).run(users.rajesh, Date.now());
db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,created_at)
  VALUES ('ENQ-DP-2','DP Customer 2','DP Foods 2','9876508889','Karnataka','Karnataka','Website','Packing Machine','assigned',?,?)`).run(users.seKA, Date.now());

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
const problems = [];
const results = [];

function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(timer); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
async function waitFor(fn, label, timeout = 15000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
async function createQuote(userId, leadId, pct) {
  const res = await fetch(`${server.baseUrl}/api/quotations`, {
    method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` },
    body: JSON.stringify({ lead_id: leadId, item: 'DP-LINE', items: [{ item_name: 'DP-LINE', quantity: 1, unit_price: 100000 }], discount_pct: pct, discount_reason: 'dp test', valid_till: '2099-12-31' }),
  });
  return { status: res.status, body: await res.json() };
}
async function openDiscountsPanel() {
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
  await evaluate(`document.getElementById('navAdmin').click()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-admin'`), 'admin view');
  await evaluate(`switchSetupPanel('setup-panel-discounts')`);
  await waitFor(() => evaluate(`document.querySelectorAll('#discountPoliciesBody tr').length > 0 && document.getElementById('dp_role').options.length > 0 && document.getElementById('dp_user').options.length > 1`), 'policy table and form options');
}

async function run() {
  // D-B (P17): this suite is about discount-policy overrides, not hand-typed items, so its items are put on the price list at the same prices
  // (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('DP-LINE', 'DP-LINE', 100000, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950',
    `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 20000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) problems.push(`${m.params.type}: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ')}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Page.setLifecycleEventsEnabled', { enabled: true });
  await evaluate('true');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(users.admin), httpOnly: true, sameSite: 'Lax' });

  const seeded = db.prepare("SELECT COUNT(*) n FROM discount_approval_policies WHERE status = 'active'").get().n;
  await openDiscountsPanel();
  const table = await evaluate(`({ rows: document.querySelectorAll('#discountPoliciesBody tr').length, firstCells: [...document.querySelectorAll('#discountPoliciesBody tr:first-child td')].map((td) => td.textContent.trim()), roleOptions: [...document.getElementById('dp_role').options].map((o) => o.value), approverOptions: [...document.getElementById('dp_next_tier').options].map((o) => o.value) })`);
  check('policy table renders the stored policies with real columns', table.rows >= seeded && table.rows > 0 && table.firstCells.length === 14 && !table.firstCells.includes('undefined'),
    `rows=${table.rows} seeded=${seeded} first=${JSON.stringify(table.firstCells.slice(0, 7))}`);
  check('role and approver dropdowns come from the role catalogue', table.roleOptions.includes('sales_engineer') && table.approverOptions.includes('branch_head') && !table.approverOptions.includes('sales_engineer'),
    `roles=${table.roleOptions.length} approvers=${JSON.stringify(table.approverOptions)}`);

  // Baseline: 4% is above the Sales Engineer limit for both engineers.
  const before = await createQuote(users.rajesh, 'ENQ-DP-1', 4);
  check('baseline: a 4% quote from the Sales Engineer needs approval', before.body.approval_status === 'pending', `${before.status} ${before.body.approval_status}`);

  // Add a 4% override for rajesh only, through the form.
  await evaluate(`(() => {
    document.getElementById('toastWrap').innerHTML = '';
    document.getElementById('dp_name').value = 'Rajesh override (test)';
    document.getElementById('dp_role').value = 'sales_engineer';
    document.getElementById('dp_user').value = '${users.rajesh}';
    document.getElementById('dp_branch').value = 'Karnataka';
    document.getElementById('dp_txn').value = 'machine_quotation';
    document.getElementById('dp_max_pct').value = '4';
    document.getElementById('dp_next_tier').value = 'branch_head';
    document.getElementById('dp_next_max_pct').value = '5';
    document.getElementById('dp_further_tier').value = 'state_head';
    document.getElementById('dp_mandatory_intermediate').checked = true;
    document.getElementById('dp_final_tier').value = 'super_admin';
    document.getElementById('dp_effective_from').value = '2026-10-15';
    document.querySelector('#discountPolicyCard button[onclick="saveDiscountPolicyRule()"]').click();
  })()`);
  const toast = await waitFor(() => evaluate(`(document.getElementById('toastWrap').textContent || '').trim()`), 'save toast');
  const saved = db.prepare("SELECT * FROM discount_approval_policies WHERE policy_name = 'Rajesh override (test)'").get();
  check('form saves the rule with every field stored', toast.includes('saved') && saved && saved.role_tier === 'sales_engineer' && saved.user_id === users.rajesh && saved.branch_or_state === 'Karnataka'
    && saved.transaction_type === 'machine_quotation' && saved.max_discount_pct === 4 && saved.next_approver_tier === 'branch_head' && saved.next_approver_max_pct === 5
    && saved.further_escalation_tier === 'state_head' && Number(saved.mandatory_intermediate) === 1
    && saved.final_approver_tier === 'super_admin' && saved.effective_from === '2026-10-15' && saved.status === 'active',
    `toast="${toast}" row=${JSON.stringify(saved && { role: saved.role_tier, user: saved.user_id, branch: saved.branch_or_state, txn: saved.transaction_type, max: saved.max_discount_pct, next: saved.next_approver_tier, nextMax: saved.next_approver_max_pct, further: saved.further_escalation_tier, mandatory: saved.mandatory_intermediate, final: saved.final_approver_tier, eff: saved.effective_from })}`);
  await waitFor(() => evaluate(`document.getElementById('discountPoliciesBody').textContent.includes('Rajesh override (test)')`), 'new row rendered');
  check('the new rule appears in the table after saving', true, '');

  const afterRajesh = await createQuote(users.rajesh, 'ENQ-DP-1', 4);
  const afterOther = await createQuote(users.seKA, 'ENQ-DP-2', 4);
  check('the override takes effect without code changes: Rajesh can now give 4%; another engineer still needs approval',
    afterRajesh.body.approval_status !== 'pending' && afterOther.body.approval_status === 'pending',
    `rajesh=${afterRajesh.body.approval_status} other=${afterOther.body.approval_status}`);

  // Delete it through the table (confirm dialog auto-accepted).
  await evaluate(`window.confirm = () => true; document.getElementById('toastWrap').innerHTML = ''`);
  await evaluate(`(() => { const row = [...document.querySelectorAll('#discountPoliciesBody tr')].find((tr) => tr.textContent.includes('Rajesh override (test)')); row.querySelector('button').click(); })()`);
  await waitFor(() => evaluate(`(() => { const row = [...document.querySelectorAll('#discountPoliciesBody tr')].find((tr) => tr.textContent.includes('Rajesh override (test)')); return row && !row.querySelector('button') && row.textContent.includes('inactive'); })()`), 'row shown as inactive');
  const gone = db.prepare("SELECT * FROM discount_approval_policies WHERE policy_name = 'Rajesh override (test)'").get();
  const afterDelete = await createQuote(users.rajesh, 'ENQ-DP-1', 4);
  check('deactivating the rule (kept as inactive, not deleted) restores the role limit', (!gone || gone.status !== 'active') && afterDelete.body.approval_status === 'pending', `row=${gone ? gone.status : 'deleted'} quote=${afterDelete.body.approval_status}`);

  // ---- Price List Master on the same screen
  await evaluate(`(() => {
    document.getElementById('toastWrap').innerHTML = '';
    document.getElementById('pl_code').value = 'TP-TEST-VFFS';
    document.getElementById('pl_name').value = 'Test VFFS Machine';
    document.getElementById('pl_category').value = 'Packaging Machinery';
    document.getElementById('pl_base_price').value = '450000';
    document.getElementById('pl_gst').value = '18';
    document.getElementById('pl_hsn').value = '84224000';
    document.getElementById('pl_cost').value = '300000';
    document.getElementById('pl_margin').value = '20';
    document.querySelector('button[onclick="savePriceListItem()"]').click();
  })()`);
  const plToast = await waitFor(() => evaluate(`(document.getElementById('toastWrap').textContent || '').trim()`), 'price list toast');
  const plRow = db.prepare("SELECT * FROM product_price_list WHERE product_code = 'TP-TEST-VFFS'").get();
  check('price list item saves through the form with category and HSN/SAC as entered', plToast.includes('saved') && plRow && plRow.category === 'Packaging Machinery' && plRow.hsn_sac === '84224000' && plRow.base_selling_price === 450000 && plRow.purchase_cost === 300000,
    `toast="${plToast}" row=${JSON.stringify(plRow && { category: plRow.category, hsn: plRow.hsn_sac, price: plRow.base_selling_price, cost: plRow.purchase_cost })}`);
  await waitFor(() => evaluate(`document.getElementById('priceListMasterBody').textContent.includes('TP-TEST-VFFS')`), 'price row rendered');
  const plCells = await evaluate(`[...[...document.querySelectorAll('#priceListMasterBody tr')].find((tr) => tr.textContent.includes('TP-TEST-VFFS')).querySelectorAll('td')].map((td) => td.textContent.trim())`);
  check('price list table shows real fields; Super Admin sees cost and margin', plCells[2] === 'Packaging Machinery' && plCells[5] === '84224000' && plCells[6].includes('3,00,000') && plCells[7] === '20%', JSON.stringify(plCells.slice(0, 8)));
  const seView = await (await fetch(`${server.baseUrl}/api/settings/price-list`, { headers: { Cookie: `tp_token=${tokenFor(users.rajesh)}` } })).json();
  const seItem = (seView.items || []).find((i) => i.product_code === 'TP-TEST-VFFS');
  check('a Sales Engineer gets the item without cost or margin', seView.can_view_confidential_margins === false && seItem && seItem.purchase_cost === null && seItem.min_margin_pct === null, JSON.stringify(seItem && { cost: seItem.purchase_cost, margin: seItem.min_margin_pct }));

  console.log(`[browser] console/network problems: ${JSON.stringify(problems)}`);
  check('no console errors/warnings or failed requests on the Discounts screen', problems.length === 0, `${problems.length}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
