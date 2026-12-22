'use strict';

/**
 * Phase 0 shared core (3 Dec 2026, specs 2.12 + 2.13): one stock ledger, one Material Request record for both panels.
 * Isolated DB / server. Covers: every stock change through the ledger (spares routes included), MR create / review /
 * approve (reserved) / partial issue / purchase / returns with inspection / quantity adjustment with a second approver /
 * reject / complete, double-submit guards, Production cannot change stock, no prices in MR responses, audit rows.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'material-requests', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}
const stock = (id) => db.prepare('SELECT stock_qty FROM spare_parts WHERE id = ?').get(id).stock_qty;
const ledgerOk = (ids) => {
  for (const id of ids) {
    const mv = db.prepare('SELECT qty, balance_after FROM stock_movements WHERE part_id = ? ORDER BY id').all(id);
    if (!mv.length) continue;
    let bal = mv[0].balance_after - mv[0].qty;
    for (const m of mv) { bal += m.qty; if (bal !== m.balance_after) return `${id} chain broken`; }
    if (mv[mv.length - 1].balance_after !== stock(id)) return `${id} ledger ${mv[mv.length - 1].balance_after} vs stock ${stock(id)}`;
  }
  return 'ok';
};

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,'x','staff',?,'all_india',NULL,NULL,1,0,?)");
  const STORE = U.run('Stores Keeper', 'stores1@mr.test', 'purchase_stores', now).lastInsertRowid;
  const STORE2 = U.run('Stores Head', 'stores2@mr.test', 'purchase_stores', now).lastInsertRowid;
  const PROD = users.production; const SE = users.seKA; const SVC = users.serviceKA; const SA = users.admin;
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-MR-1','Buyer','MR Foods','9820000001','Karnataka','Mysuru','Karnataka','Website','Pouch Packing Machine','won',?,?)").run(SE, now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage, production_status, dispatch_status) VALUES ('ORD-MR-1','ENQ-MR-1','VFFS machine','900000',?, 'confirmed','Production & Dispatch','in_production','pending')").run(now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage) VALUES ('ORD-MR-2','ENQ-MR-1','Draft order','100000',?,'pending','Order Received')").run(now);
  const P = db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, unit_price, created_at) VALUES (?,?,?,?,?,?,?,?)");
  P.run('SP-MR-1', 'Sealing jaw', 'SJ-01', 'pcs', 0, 2, 4500, now);
  P.run('SP-MR-2', 'Servo motor', 'SM-01', 'pcs', 0, 1, 52000, now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---- stock only through the ledger
  // 3 Dec 2026 (Phase 2): adjustments need approval; the Super Admin's own correction applies at once.
  const adj1 = await call('POST', '/purchase-panel/stock/SP-MR-1/adjust', SA, { delta: 10, reason: 'Opening count in rack A1' });
  const adj2 = await call('POST', '/purchase-panel/stock/SP-MR-2/adjust', SA, { delta: 3, reason: 'Opening count in rack A2' });
  check('stock added through the purchase panel writes the ledger', adj1.status === 200 && adj2.status === 200 && stock('SP-MR-1') === 10 && ledgerOk(['SP-MR-1', 'SP-MR-2']) === 'ok', `${adj1.status} ${adj2.status} ${ledgerOk(['SP-MR-1', 'SP-MR-2'])}`);
  const newPart = await call('POST', '/spares/parts', STORE, { name: 'Heater cartridge', sku: 'HC-01', stock_qty: 7 });
  const npMv = db.prepare('SELECT * FROM stock_movements WHERE part_id = ?').all(newPart.body.id);
  check('spares route: opening stock is a ledger row (type opening)', newPart.status === 201 && stock(newPart.body.id) === 7 && npMv.length === 1 && npMv[0].type === 'opening' && npMv[0].balance_after === 7, JSON.stringify(npMv));
  const patch = await call('PATCH', `/spares/parts/${newPart.body.id}/stock`, STORE, { delta: -2, reason: 'Damaged in store' });
  const pendingStock = stock(newPart.body.id);
  const apAdj = patch.body.pending_adjustment ? await call('POST', `/purchase-panel/adjustments/${patch.body.pending_adjustment.id}/decision`, SA, { decision: 'approve' }) : { status: 0 };
  const patchMv = db.prepare('SELECT * FROM stock_movements WHERE part_id = ? ORDER BY id DESC').get(newPart.body.id);
  check('spares route: a Stores stock correction waits for approval, then is a ledger adjustment with the reason', patch.status === 202 && pendingStock === 7 && apAdj.status === 200 && stock(newPart.body.id) === 5 && patchMv.type === 'adjustment' && patchMv.qty === -2 && /Damaged/.test(patchMv.notes), JSON.stringify(patchMv));
  const below = await call('PATCH', `/spares/parts/${newPart.body.id}/stock`, STORE, { delta: -50 });
  check('stock never goes below zero (refused, unchanged)', [400, 409].includes(below.status) && stock(newPart.body.id) === 5, String(below.status));
  const prodPatch = await call('PATCH', '/spares/parts/SP-MR-1/stock', PROD, { delta: 5 });
  const prodAdj = await call('POST', '/purchase-panel/stock/SP-MR-1/adjust', PROD, { delta: 5, reason: 'Production wants to add stock' });
  check('Production cannot change stock directly (spares route + purchase panel)', prodPatch.status === 403 && prodAdj.status === 403 && stock('SP-MR-1') === 10, `${prodPatch.status} ${prodAdj.status}`);

  // ---- create
  const bad1 = await call('POST', '/material-requests', PROD, { lines: [{ part_id: 'SP-MR-1', qty: 2 }] });
  const bad2 = await call('POST', '/material-requests', PROD, { order_id: 'ORD-MR-2', lines: [{ part_id: 'SP-MR-1', qty: 2 }] });
  const bad3 = await call('POST', '/material-requests', PROD, { order_id: 'ORD-MR-1', lines: [{ part_id: 'SP-MR-1', qty: 1.5 }] });
  const bad4 = await call('POST', '/material-requests', PROD, { order_id: 'ORD-MR-1', required_by: '2020-01-01', lines: [{ part_id: 'SP-MR-1', qty: 2 }] });
  check('MR validation: order required for Production, confirmed orders only, whole quantities, no past date', bad1.status === 400 && bad2.status === 409 && bad3.status === 400 && bad4.status === 400, [bad1, bad2, bad3, bad4].map((x) => x.status).join(','));
  const seMr = await call('POST', '/material-requests', SE, { reason: 'Need parts', lines: [{ part_id: 'SP-MR-1', qty: 1 }] });
  check('a Sales Engineer cannot raise a Material Request', seMr.status === 403, String(seMr.status));
  const body = { order_id: 'ORD-MR-1', priority: 'urgent', stage: 'Assembly', reason: 'Assembly of jaw unit', client_key: 'mr-click-1', lines: [{ part_id: 'SP-MR-1', qty: 6, remarks: 'for jaw unit' }, { part_id: 'SP-MR-2', qty: 5 }] };
  const [c1, c2] = await Promise.all([call('POST', '/material-requests', PROD, body), call('POST', '/material-requests', PROD, body)]);
  const mrCount = db.prepare("SELECT COUNT(*) n FROM material_requests WHERE client_key = 'mr-click-1'").get().n;
  check('double submit of the same MR creates one record', mrCount === 1 && [c1.status, c2.status].includes(201) && c1.body.id === c2.body.id, `${c1.status}/${c2.status} count=${mrCount}`);
  const MR = c1.body.id; const L1 = c1.body.lines[0].id; const L2 = c1.body.lines[1].id;
  check('MR saved as Submitted with order, priority, stage, requester, lines', c1.body.status === 'submitted' && c1.body.order_id === 'ORD-MR-1' && c1.body.priority === 'urgent' && c1.body.requested_by_name && c1.body.lines.length === 2, JSON.stringify(c1.body).slice(0, 200));
  check('Stores is notified of the new MR', db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE ?").get(STORE, `%${MR}%`).n >= 1);
  const json = JSON.stringify(c1.body);
  check('no prices in MR responses (unit_price never sent)', !/unit_price|4500|52000/.test(json));

  // ---- review / approve / reserve
  const prodApprove = await call('POST', `/material-requests/${MR}/lines/${L1}/decision`, PROD, { decision: 'approve', qty: 6 });
  check('Production cannot approve its own MR lines', prodApprove.status === 403, String(prodApprove.status));
  const rv = await call('POST', `/material-requests/${MR}/review`, STORE, {});
  check('Stores starts the review: Under review', rv.status === 200 && rv.body.status === 'under_review', `${rv.status} ${rv.body.status}`);
  const over = await call('POST', `/material-requests/${MR}/lines/${L2}/decision`, STORE, { decision: 'approve', qty: 5 });
  check('approving more than the available stock is refused', over.status === 409 && over.body.available === 3, `${over.status} ${JSON.stringify(over.body)}`);
  const ap1 = await call('POST', `/material-requests/${MR}/lines/${L1}/decision`, STORE, { decision: 'approve' });
  const l1 = ap1.body.lines.find((l) => l.id === L1);
  check('line approved for issue: reserved 6, available = 10 - 6 = 4, stock unchanged', ap1.status === 200 && l1.status === 'available' && l1.reserved_total === 6 && l1.available_stock === 4 && stock('SP-MR-1') === 10, JSON.stringify(l1));
  const opt = await call('GET', '/purchase-panel/stock', STORE);
  const ap2 = await call('POST', `/material-requests/${MR}/lines/${L2}/decision`, STORE, { decision: 'approve', qty: 3 });
  const pu = await call('POST', `/material-requests/${MR}/lines/${L2}/decision`, STORE, { decision: 'purchase', note: 'short by 2' });
  const l2 = pu.body.lines.find((l) => l.id === L2);
  const pr = l2 && l2.pr_id ? db.prepare('SELECT * FROM purchase_requests WHERE id = ?').get(l2.pr_id) : null;
  check('shortfall sent to Purchase: a purchase request of 2 is created and linked', ap2.status === 200 && pu.status === 200 && l2.qty_purchase === 2 && pr && pr.status === 'submitted' && db.prepare('SELECT qty FROM purchase_request_lines WHERE pr_id = ?').get(pr.id).qty === 2, `${pu.status} ${JSON.stringify(l2)}`);
  check('MR status follows the lines (purchase required)', pu.body.status === 'purchase_required', pu.body.status);
  const dupPu = await call('POST', `/material-requests/${MR}/lines/${L2}/decision`, STORE, { decision: 'purchase' });
  check('the same shortfall cannot be sent to Purchase twice', dupPu.status === 409, String(dupPu.status));

  // ---- partial issue
  const is1 = await call('POST', `/material-requests/${MR}/issue`, STORE, { line_id: L1, qty: 4, received_by: 'Ravi (assembly)', location: 'Rack A1', client_key: 'iss-1' });
  const is1b = await call('POST', `/material-requests/${MR}/issue`, STORE, { line_id: L1, qty: 4, client_key: 'iss-1' });
  const l1b = is1.body.lines.find((l) => l.id === L1);
  check('partial issue: 4 of 6 issued, 2 pending, stock 10 → 6, MR partially issued', is1.status === 200 && l1b.qty_issued === 4 && l1b.qty_pending === 2 && stock('SP-MR-1') === 6 && is1.body.status === 'partially_issued', `${is1.status} ${JSON.stringify(l1b)} stock=${stock('SP-MR-1')}`);
  check('a repeated issue (same click key) does not issue twice', is1b.body.duplicate === true && stock('SP-MR-1') === 6 && db.prepare('SELECT COUNT(*) n FROM material_issues WHERE mr_id = ?').get(MR).n === 1, `${is1b.status} stock=${stock('SP-MR-1')}`);
  const is2dbl = await Promise.all([call('POST', `/material-requests/${MR}/issue`, STORE, { line_id: L1, qty: 2 }), call('POST', `/material-requests/${MR}/issue`, STORE, { line_id: L1, qty: 2 })]);
  check('double-click issue of the rest: issued once, never over-issued', stock('SP-MR-1') === 4 && db.prepare('SELECT qty_issued FROM material_request_lines WHERE id = ?').get(L1).qty_issued === 6, `${is2dbl.map((x) => x.status)} stock=${stock('SP-MR-1')}`);
  const overIssue = await call('POST', `/material-requests/${MR}/issue`, STORE, { line_id: L1, qty: 1, repeat: true });
  check('issuing beyond the approved quantity is refused', overIssue.status === 409 && stock('SP-MR-1') === 4, String(overIssue.status));
  const prodIssue = await call('POST', `/material-requests/${MR}/issue`, PROD, { line_id: L2, qty: 1 });
  check('Production cannot issue material', prodIssue.status === 403, String(prodIssue.status));
  const is3 = await call('POST', `/material-requests/${MR}/issue`, STORE, { line_id: L2 });
  const issueMv = db.prepare("SELECT * FROM stock_movements WHERE ref_type = 'material_issue' ORDER BY id").all();
  check('every issue is one ledger row linked to the issue, and the ledger matches stock', issueMv.length === 3 && issueMv.every((m) => m.type === 'issue' && /^ISS-/.test(m.ref_id)) && ledgerOk(['SP-MR-1', 'SP-MR-2']) === 'ok', `${issueMv.length} ${ledgerOk(['SP-MR-1', 'SP-MR-2'])}`);

  // ---- same record in both panels
  const pv = await call('GET', `/material-requests/${MR}`, PROD);
  const sv = await call('GET', `/material-requests/${MR}`, STORE);
  const pick = (d) => JSON.stringify(d.lines.map((l) => [l.qty_requested, l.qty_issued, l.qty_pending, l.status, l.in_stock]));
  check('Production and Stores see the same MR figures', pv.status === 200 && sv.status === 200 && pick(pv.body) === pick(sv.body) && pv.body.status === sv.body.status, `${pick(pv.body)} vs ${pick(sv.body)}`);
  check('Production sees the result but has no stores actions', pv.body.can && !pv.body.can.issue && !pv.body.can.decide && sv.body.can.issue === false && sv.body.can.decide === true, JSON.stringify(pv.body.can));
  const seView = await call('GET', `/material-requests/${MR}`, SE);
  check('other roles cannot open Material Requests', seView.status === 403, String(seView.status));

  // ---- returns with inspection
  const issueId = sv.body.issues[0].id;
  const rt = await call('POST', `/material-requests/${MR}/returns`, PROD, { issue_id: issueId, qty: 3, condition: 'damaged', remarks: 'two cracked, one fine' });
  check('return recorded by Production: stock unchanged until inspection', rt.status === 200 && stock('SP-MR-1') === 4 && rt.body.returns.length === 1 && rt.body.returns[0].inspection === 'pending', `${rt.status} stock=${stock('SP-MR-1')}`);
  const rtOver = await call('POST', `/material-requests/${MR}/returns`, PROD, { issue_id: issueId, qty: 5 });
  check('cannot return more than was issued on that issue', rtOver.status === 409, String(rtOver.status));
  const insNoReason = await call('POST', `/material-requests/returns/${rt.body.return_id}/inspect`, STORE, { qty_accepted: 1 });
  const insProd = await call('POST', `/material-requests/returns/${rt.body.return_id}/inspect`, PROD, { qty_accepted: 3 });
  const ins = await call('POST', `/material-requests/returns/${rt.body.return_id}/inspect`, STORE, { qty_accepted: 1, note: 'two cracked, scrapped' });
  const ins2 = await call('POST', `/material-requests/returns/${rt.body.return_id}/inspect`, STORE, { qty_accepted: 1, note: 'again' });
  check('return inspection: only Stores, partial needs a reason, only accepted 1 goes back (4 → 5), once only', insNoReason.status === 400 && insProd.status === 403 && ins.status === 200 && stock('SP-MR-1') === 5 && ins2.status === 409 && ledgerOk(['SP-MR-1']) === 'ok', `${insNoReason.status} ${insProd.status} ${ins.status} ${ins2.status} stock=${stock('SP-MR-1')}`);

  // ---- quantity adjustment needs a reason and a second approver
  const adjNo = await call('POST', `/material-requests/${MR}/adjustments`, PROD, { line_id: L2, new_qty: 3 });
  const adjReq = await call('POST', `/material-requests/${MR}/adjustments`, STORE, { line_id: L2, new_qty: 3, reason: 'Customer dropped the second servo axis' });
  const l2before = db.prepare('SELECT qty_requested FROM material_request_lines WHERE id = ?').get(L2).qty_requested;
  const adjId = db.prepare('SELECT id FROM material_request_adjustments WHERE line_id = ?').get(L2).id;
  const selfAp = await call('POST', `/material-requests/adjustments/${adjId}/decision`, STORE, { decision: 'approve' });
  const ap = await call('POST', `/material-requests/adjustments/${adjId}/decision`, STORE2, { decision: 'approve' });
  const l2after = ap.body.lines ? ap.body.lines.find((l) => l.id === L2) : {};
  check('quantity change: reason required, requested qty unchanged until approved, no self-approval', adjNo.status === 400 && adjReq.status === 200 && l2before === 5 && selfAp.status === 403, `${adjNo.status} ${adjReq.status} ${l2before} ${selfAp.status}`);
  check('approved change applied (5 → 3), original kept, line now fully issued, MR issued', ap.status === 200 && l2after.qty_requested === 3 && l2after.qty_original === 5 && l2after.status === 'issued' && ap.body.status === 'issued', `${ap.status} ${JSON.stringify(l2after)} ${ap.body.status}`);

  // ---- complete
  const cp = await call('POST', `/material-requests/${MR}/complete`, PROD, {});
  const cpIssue = await call('POST', `/material-requests/${MR}/issue`, STORE, { line_id: L1, qty: 1 });
  check('requester completes the issued MR; nothing can be issued afterwards', cp.status === 200 && cp.body.status === 'completed' && cpIssue.status === 409, `${cp.status} ${cp.body.status} ${cpIssue.status}`);

  // ---- reject a whole MR
  const m2 = await call('POST', '/material-requests', SVC, { reason: 'Customer breakdown spare', lines: [{ part_id: 'SP-MR-1', qty: 1 }] });
  const rjNo = await call('POST', `/material-requests/${m2.body.id}/reject`, STORE, { reason: 'no' });
  const rj = await call('POST', `/material-requests/${m2.body.id}/reject`, STORE, { reason: 'Use the AMC spare request instead' });
  const rjIssue = await call('POST', `/material-requests/${m2.body.id}/issue`, STORE, { line_id: rj.body.lines[0].id, qty: 1 });
  check('Service can raise an MR; rejection needs a reason; nothing is issued against a rejected MR', m2.status === 201 && m2.body.department === 'service' && rjNo.status === 400 && rj.body.status === 'rejected' && rjIssue.status === 409, `${m2.status} ${rjNo.status} ${rj.body.status} ${rjIssue.status}`);
  const svcList = await call('GET', '/material-requests', SVC);
  check('scope: the Service Engineer sees only their own MR, not the production one', svcList.status === 200 && svcList.body.items.every((x) => x.department === 'service'), (svcList.body.items || []).map((x) => x.id).join(','));

  // ---- BOM link
  const bom = db.prepare("INSERT INTO production_materials (order_id, item_code, description, qty, unit, status, part_id, created_at) VALUES ('ORD-MR-1','SJ-01','Sealing jaw for BOM',2,'pcs','required','SP-MR-1',?)").run(now).lastInsertRowid;
  const fromBom = await call('POST', '/material-requests', PROD, { order_id: 'ORD-MR-1', material_ids: [bom] });
  const fbL = fromBom.body.lines[0];
  await call('POST', `/material-requests/${fromBom.body.id}/lines/${fbL.id}/decision`, STORE, { decision: 'approve' });
  await call('POST', `/material-requests/${fromBom.body.id}/issue`, STORE, { line_id: fbL.id });
  const pmRow = db.prepare('SELECT status FROM production_materials WHERE id = ?').get(bom);
  const fromBom2 = await call('POST', '/material-requests', PROD, { order_id: 'ORD-MR-1', material_ids: [bom] });
  check('MR from the BOM: issuing updates the production BOM line to issued; the same BOM line cannot be requested twice', fromBom.status === 201 && pmRow.status === 'issued' && fromBom2.status === 409, `${fromBom.status} ${pmRow.status} ${fromBom2.status}`);

  // ---- summary + audit
  const sum = await call('GET', '/material-requests/summary', STORE);
  check('summary counts load for Stores', sum.status === 200 && sum.body.total === 3, JSON.stringify(sum.body));
  const acts = db.prepare("SELECT DISTINCT action FROM audit_logs WHERE entity_type = 'material_request'").all().map((r) => r.action);
  const need = ['material_request_created', 'material_request_reviewing', 'material_line_approved', 'material_line_sent_to_purchase', 'material_issued', 'material_return_recorded', 'material_return_inspected', 'material_qty_change_requested', 'material_qty_change_approved', 'material_request_completed', 'material_request_rejected'];
  check('audit: every MR action is logged', need.every((a) => acts.includes(a)), need.filter((a) => !acts.includes(a)).join(',') || 'all');
  const issAudit = db.prepare("SELECT details FROM audit_logs WHERE action = 'material_issued' ORDER BY id LIMIT 1").get();
  check('audit: issue records before → after quantities and who received it', /issued_before/.test(issAudit.details) && /issued_after/.test(issAudit.details) && /Ravi/.test(issAudit.details), issAudit.details.slice(0, 160));
  const all = db.prepare('SELECT DISTINCT part_id FROM stock_movements').all().map((r) => r.part_id);
  check('final ledger check: every touched part matches its ledger', ledgerOk(all) === 'ok', ledgerOk(all));
  check('options list has no prices', !/unit_price/.test(JSON.stringify((await call('GET', '/material-requests/options', PROD)).body)) && opt.status === 200);
}

run().catch((e) => check('harness execution', false, e.stack || e.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) { }
  const p = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${p} | FAILED: ${results.length - p}`);
  process.exitCode = p === results.length && results.length ? 0 : 1;
});
