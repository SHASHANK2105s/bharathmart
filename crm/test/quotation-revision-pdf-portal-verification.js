/**
 * P1 (SP-11, SP-12, SP-14) — revision-specific PDF, portal PDF gating, snapshot immutability.
 *
 * Each check asserts the DESIRED behaviour, so a check that fails here is a reproduced defect.
 * Checks named "precondition:" only prove the scenario was set up as intended; if one of those
 * fails, the scenario did not run and the related result is not evidence either way.
 *
 *   A. PDF for an older revision: after v2 exists, asking for v1 must render v1 data.
 *   B. Portal PDF (/q/:token/pdf) must be refused while approval is pending,
 *      clarification_requested or rejected (a share token issued while the quote was approved
 *      survives the later revision that sends it back for approval).
 *   C. Revision snapshots are immutable: v1's row is unchanged after v2 and v3 exist, and no
 *      source file UPDATEs or DELETEs quotation_revisions rows.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'quotation-revision-pdf-portal', isolate: true });

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const jwt = require('jsonwebtoken');
const db = require('../db');
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');
const { branchForState } = require('../routes/settings');
const { getEffectiveDiscountPolicy } = require('../services/rbac-discount-engine');

const ROOT = path.join(__dirname, '..');
const runId = `P1REV_${Date.now()}_${process.pid}`;
const results = [];
let baseUrl;
let server;

function check(name, passed, detail) {
  results.push({ name, passed: Boolean(passed), detail });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name} - ${detail}`);
}

function addUser(name, tier, state) {
  const role = tier === 'super_admin' ? 'admin' : 'staff';
  const scope = tier === 'super_admin' ? 'all_india' : 'self_leads_only';
  const email = `${runId}-${tier}-${name.replace(/\W+/g, '-').toLowerCase()}@example.invalid`;
  const id = Number(db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,1,0,?)`).run(name, email, 'test-only', role, tier, scope, state || null, state ? branchForState(state) : null, Date.now()).lastInsertRowid);
  return { id, name, email, role, tier, access_scope: scope, state: state || null, branch: state ? branchForState(state) : null };
}

function addLead(ownerId) {
  const id = db.nextSequentialId('leads', 'ENQ-');
  db.prepare(`INSERT INTO leads (id,name,phone,email,company,source,product,state,city,branch,notes,status,owner_id,sla_hours,assigned_at,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, 'P1 Revision Customer', '911234567890', `${runId}@example.invalid`, 'P1 Revision Industries', 'Website', 'Processing Machine', 'Karnataka', 'Bengaluru', branchForState('Karnataka'), 'P1 revision test', 'assigned', ownerId, 4, Date.now(), Date.now());
  return id;
}

async function call(method, route, body, user, { raw = false } = {}) {
  const headers = {};
  if (body !== undefined && body !== null) headers['Content-Type'] = 'application/json';
  if (user) headers.Cookie = `tp_token=${jwt.sign(user, SECRET, { expiresIn: '1h' })}`;
  if (!raw) headers.Accept = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, { method, headers, body: body == null ? undefined : JSON.stringify(body) });
  if (raw) return { status: res.status, type: res.headers.get('content-type') || '', buf: Buffer.from(await res.arrayBuffer()) };
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch (_) { data = text; }
  return { status: res.status, body: data };
}

/**
 * PDFKit compresses page content and writes standard-font text as hex strings inside TJ/Tj
 * operators. Inflate every stream and decode those strings so assertions can read the text.
 */
function pdfText(buf) {
  const src = buf.toString('latin1');
  const out = [];
  const re = /stream\r?\n/g;
  let m;
  while ((m = re.exec(src))) {
    const start = m.index + m[0].length;
    const end = src.indexOf('endstream', start);
    if (end < 0) break;
    const chunk = Buffer.from(src.slice(start, end), 'latin1');
    let content;
    try { content = zlib.inflateSync(chunk).toString('latin1'); } catch (_) { content = chunk.toString('latin1'); }
    const ops = content.match(/\[[^\]]*\]\s*TJ|<[0-9A-Fa-f]*>\s*Tj/g) || [];
    for (const op of ops) {
      const hexes = op.match(/<([0-9A-Fa-f]*)>/g) || [];
      out.push(hexes.map((h) => Buffer.from(h.slice(1, -1), 'hex').toString('latin1')).join(''));
    }
    re.lastIndex = end + 'endstream'.length; // resume after the keyword: the stream pattern also matches inside the word endstream, which skipped every other stream
  }
  return out.join('\n');
}

async function createApprovedSharedQuote(sales, admin, leadId, label) {
  const items = [{ item_name: `${label}-V1-LINE`, quantity: 1, unit_price: 100000 }];
  const created = await call('POST', '/api/quotations', { lead_id: leadId, item: `${label}-V1-LINE`, items, valid_till: '2099-12-31' }, sales);
  const id = created.body && created.body.id;
  await call('POST', `/api/quotations/${id}/submit-approval`, null, sales);
  const approved = await call('PATCH', `/api/quotations/${id}/approval`, { status: 'approved' }, admin);
  const share = await call('POST', `/api/quotations/${id}/share-link`, null, sales);
  return { id, created, approved, share, token: share.body && share.body.token };
}

function revisionRow(quoteId, version) {
  return db.prepare('SELECT * FROM quotation_revisions WHERE quotation_id = ? AND version_number = ?').get(quoteId, version);
}

function snapshotNames(row) {
  try { return JSON.parse(row.items_snapshot_json || '[]').map((i) => i.item_name); } catch (_) { return ['<unparseable>']; }
}

const COST_MARGIN_RE = /unit[_ ]cost|purchase[_ ]cost|margin/i;

// Everything POST /q/:token/respond could touch, so a refused call can be proven side-effect free.
function respondSideEffects(quoteId, leadId) {
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  return JSON.stringify({
    quote: one('SELECT status, approval_status, customer_response, customer_response_at, updated_at FROM quotations WHERE id = ?', quoteId),
    lead: one('SELECT status, last_customer_response_at FROM leads WHERE id = ?', leadId),
    responseEvents: one("SELECT COUNT(*) AS n FROM lead_activity_events WHERE lead_id = ? AND event_type = 'customer_responded'", leadId).n,
    notifications: one('SELECT COUNT(*) AS n FROM notifications').n,
    orders: one('SELECT COUNT(*) AS n FROM orders WHERE quote_id = ?', quoteId).n,
    audits: one("SELECT COUNT(*) AS n FROM audit_logs WHERE entity_type = 'quotation' AND entity_id = ?", quoteId).n,
    readMessages: one("SELECT COUNT(*) AS n FROM outbound_messages WHERE status = 'read'").n,
  });
}

function scanSourceForRevisionWrites() {
  const hits = [];
  const pattern = /(UPDATE|DELETE\s+FROM|REPLACE\s+INTO|INSERT\s+OR\s+REPLACE\s+INTO)\s+quotation_revisions\b/i;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|sql)$/.test(entry.name)) {
        fs.readFileSync(full, 'utf8').split(/\r?\n/).forEach((line, i) => {
          if (pattern.test(line)) hits.push(`${path.relative(ROOT, full)}:${i + 1}`);
        });
      }
    }
  };
  for (const dir of ['routes', 'services', 'db', 'middleware']) walk(path.join(ROOT, dir));
  if (pattern.test(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'))) hits.push('server.js');
  return hits;
}

(async () => {
  try {
    const sales = addUser('P1 Sales Engineer', 'sales_engineer', 'Karnataka');
    const admin = addUser('P1 Super Admin', 'super_admin', null);
    const leadId = addLead(sales.id);

    // Discount that exceeds the creator's configured authority, read from the live policy
    // rather than assumed, so the revision is forced back into approval.
    const policy = getEffectiveDiscountPolicy(sales, { branch_or_state: 'Karnataka', transaction_type: 'machine_quotation' });
    const overAuthorityPct = Math.min(95, (Number(policy.max_discount_pct) || 0) + 5);
    console.log(`[info] sales_engineer max_discount_pct=${policy.max_discount_pct}; revision discount used=${overAuthorityPct}%`);

    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
    baseUrl = server.baseUrl;

    // ------------------------------------------------------------------ A. revision PDF
    const qa = await createApprovedSharedQuote(sales, admin, leadId, 'ALPHA');
    check('precondition: v1 created, approved and shared', qa.created.status === 201 && qa.approved.status === 200 && qa.approved.body.approval_status === 'approved' && qa.share.status === 201,
      `create=${qa.created.status} approve=${qa.approved.status}/${qa.approved.body && qa.approved.body.approval_status} share=${qa.share.status}`);

    const v2Items = [
      { item_name: 'BRAVO-V2-LINE-A', quantity: 2, unit_price: 150000 },
      { item_name: 'BRAVO-V2-LINE-B', quantity: 1, unit_price: 50000 },
    ];
    // v2 also changes the validity date, so the archived v1 PDF can be checked for v1's own date.
    const rev2 = await call('PUT', `/api/quotations/${qa.id}`, { items: v2Items, discount_pct: overAuthorityPct, discount_reason: 'P1 reproduction', change_reason: 'P1 v2', valid_till: '2098-06-30' }, sales);
    const v1Row = revisionRow(qa.id, 1);
    check('precondition: v2 saved with new lines/discount and v1 snapshot archived',
      rev2.status === 200 && rev2.body.version_number === 2 && v1Row && snapshotNames(v1Row).includes('ALPHA-V1-LINE'),
      `status=${rev2.status} version=${rev2.body && rev2.body.version_number} approval=${rev2.body && rev2.body.approval_status} v1Snapshot=${v1Row ? JSON.stringify(snapshotNames(v1Row)) : 'missing'}`);

    const pdfCurrent = await call('GET', `/api/quotations/${qa.id}/pdf`, null, sales, { raw: true });
    const curText = pdfText(pdfCurrent.buf);
    check('precondition: current PDF renders live v2 lines (text extraction works)',
      pdfCurrent.status === 200 && curText.includes('BRAVO-V2-LINE-A') && !curText.includes('ALPHA-V1-LINE'),
      `status=${pdfCurrent.status} hasBRAVO=${curText.includes('BRAVO-V2-LINE-A')} hasALPHA=${curText.includes('ALPHA-V1-LINE')}`);

    const pdfV1 = await call('GET', `/api/quotations/${qa.id}/pdf?revision=1`, null, sales, { raw: true });
    const v1Text = pdfText(pdfV1.buf);
    check('A1 (SP-12): PDF requested for revision 1 renders v1 lines, not v2',
      pdfV1.status === 200 && v1Text.includes('ALPHA-V1-LINE') && !v1Text.includes('BRAVO-V2-LINE-A'),
      `status=${pdfV1.status} type=${pdfV1.type} hasALPHA(v1)=${v1Text.includes('ALPHA-V1-LINE')} hasBRAVO(v2)=${v1Text.includes('BRAVO-V2-LINE-A')}`);
    check('A2 (SP-12): PDF requested for revision 1 shows v1 discount, not v2 discount',
      pdfV1.status === 200 && !v1Text.includes(`Discount (${overAuthorityPct}%)`),
      `contains "Discount (${overAuthorityPct}%)"=${v1Text.includes(`Discount (${overAuthorityPct}%)`)}`);

    // Step 2 additions: archived v1 content, approval record, parameter validation.
    check('A3 (SP-12): archived v1 PDF shows 0% discount and the v1 total (1,18,000)',
      pdfV1.status === 200 && !v1Text.includes('Discount (') && v1Text.includes('1,18,000'),
      `hasDiscountRow=${v1Text.includes('Discount (')} hasV1Total=${v1Text.includes('1,18,000')}`);
    check('A4 (SP-12): archived v1 PDF shows only stored approval info and "not recorded" for the rest',
      v1Text.includes('ARCHIVED REVISION v1') && v1Text.includes('Approval: APPROVED') && v1Text.includes(`Approved by: ${admin.name}`)
        && v1Text.includes('Approval date: not recorded') && v1Text.includes('Approved discount: not recorded'),
      `archivedBanner=${v1Text.includes('ARCHIVED REVISION v1')} approval=${v1Text.includes('Approval: APPROVED')} approver=${v1Text.includes(`Approved by: ${admin.name}`)} dateNotRecorded=${v1Text.includes('Approval date: not recorded')} discNotRecorded=${v1Text.includes('Approved discount: not recorded')}`);
    check('A5 (SP-12): "Approval State" uses approval status (current v2 is PENDING), not quotation status',
      curText.includes('PENDING') && !curText.includes('ARCHIVED REVISION'),
      `current PDF hasPENDING=${curText.includes('PENDING')} hasArchivedBanner=${curText.includes('ARCHIVED REVISION')}`);
    const pdfV2 = await call('GET', `/api/quotations/${qa.id}/pdf?revision=2`, null, sales, { raw: true });
    const v2Text = pdfText(pdfV2.buf);
    check('A6 (SP-12): revision=2 (the current revision) renders live v2 data',
      pdfV2.status === 200 && v2Text.includes('BRAVO-V2-LINE-A') && !v2Text.includes('ALPHA-V1-LINE'),
      `status=${pdfV2.status} hasBRAVO=${v2Text.includes('BRAVO-V2-LINE-A')}`);
    for (const [value, expected] of [['0', 400], ['abc', 400], ['-1', 400], ['1.5', 400], ['99', 404]]) {
      const r = await call('GET', `/api/quotations/${qa.id}/pdf?revision=${value}`, null, sales);
      check(`A7 (SP-12): revision=${value} refused with ${expected}`, r.status === expected, `status=${r.status}`);
    }
    const outsider = addUser('P1 Outsider', 'sales_engineer', 'Tamil Nadu');
    const outsiderPdf = await call('GET', `/api/quotations/${qa.id}/pdf?revision=1`, null, outsider);
    check('A8 (SP-12): out-of-scope user gets 403 for an archived revision PDF', outsiderPdf.status === 403, `status=${outsiderPdf.status}`);
    check('A9: archived v1 PDF contains no cost/margin strings', !COST_MARGIN_RE.test(v1Text), `match=${(v1Text.match(COST_MARGIN_RE) || ['none'])[0]}`);

    // 15 Oct 2026 decision: snapshots store their own valid-till and issue date.
    const quoteCreatedAt = db.prepare('SELECT created_at FROM quotations WHERE id = ?').get(qa.id).created_at;
    const v1Snap = revisionRow(qa.id, 1);
    check('A10: v1 snapshot stores v1 valid-till and its issue date (quote creation)',
      v1Snap.valid_till === '2099-12-31' && v1Snap.version_issued_at === quoteCreatedAt,
      `valid_till=${v1Snap.valid_till} version_issued_at=${v1Snap.version_issued_at} quote.created_at=${quoteCreatedAt}`);
    const fmt = (v) => { const d = new Date(typeof v === 'number' ? v : String(v)); return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
    check('A11: archived v1 PDF shows v1 validity (not v2) and v1 issue date',
      v1Text.includes(fmt('2099-12-31')) && !v1Text.includes(fmt('2098-06-30')) && v1Text.includes(fmt(quoteCreatedAt)),
      `has v1 validity ${fmt('2099-12-31')}=${v1Text.includes(fmt('2099-12-31'))} has v2 validity=${v1Text.includes(fmt('2098-06-30'))}`);

    // ------------------------------------------------------------------ B. portal PDF gating
    const control = await createApprovedSharedQuote(sales, admin, leadId, 'CONTROL');
    const ctrlPdf = await call('GET', `/q/${control.token}/pdf`, null, null, { raw: true });
    check('control: portal PDF for an approved, shared quote is served', ctrlPdf.status === 200 && ctrlPdf.type.includes('pdf'), `status=${ctrlPdf.status}`);

    const ctrlText = pdfText(ctrlPdf.buf);
    const ctrlJson = await call('GET', `/q/${control.token}?format=json`, null, null);
    const ctrlPage = await call('GET', `/q/${control.token}`, null, null, { raw: true });
    check('B1: approved quote portal page and JSON unchanged (200, current lines)',
      ctrlJson.status === 200 && (ctrlJson.body.items || []).some((i) => i.item_name === 'CONTROL-V1-LINE') && ctrlPage.status === 200 && ctrlPage.buf.toString('utf8').includes('CONTROL-V1-LINE'),
      `json=${ctrlJson.status} page=${ctrlPage.status}`);
    check('B2: customer-facing PDF and portal JSON contain no cost/margin strings',
      !COST_MARGIN_RE.test(ctrlText) && !COST_MARGIN_RE.test(JSON.stringify(ctrlJson.body)),
      `pdf=${(ctrlText.match(COST_MARGIN_RE) || ['none'])[0]} json=${(JSON.stringify(ctrlJson.body).match(COST_MARGIN_RE) || ['none'])[0]}`);
    const portalRevPdf = await call('GET', `/q/${control.token}/pdf?revision=1`, null, null, { raw: true });
    const portalRevJson = await call('GET', `/q/${control.token}?format=json&revision=1`, null, null);
    check('B3: portal rejects a revision parameter (PDF and JSON)', portalRevPdf.status === 400 && portalRevJson.status === 400,
      `pdf=${portalRevPdf.status} json=${portalRevJson.status}`);
    const gated = {};

    const scenarios = [
      { label: 'PENDING', state: 'pending', decide: null },
      { label: 'CLARIFY', state: 'clarification_requested', decide: { status: 'clarification_requested', reason: 'P1 needs clarification' } },
      { label: 'REJECT', state: 'rejected', decide: { status: 'rejected', reason: 'P1 rejected' } },
    ];
    for (const s of scenarios) {
      const q = await createApprovedSharedQuote(sales, admin, leadId, s.label);
      await call('PUT', `/api/quotations/${q.id}`, { items: [{ item_name: `${s.label}-V2-LINE`, quantity: 1, unit_price: 120000 }], discount_pct: overAuthorityPct, discount_reason: 'P1 reproduction' }, sales);
      if (s.decide) await call('PATCH', `/api/quotations/${q.id}/approval`, s.decide, admin);
      const row = db.prepare('SELECT approval_status, view_token FROM quotations WHERE id = ?').get(q.id);
      check(`precondition: ${s.label} quote is ${s.state} and still holds the token issued while approved`,
        q.share.status === 201 && row.approval_status === s.state && row.view_token === q.token,
        `share=${q.share.status} approval_status=${row.approval_status} tokenKept=${row.view_token === q.token}`);

      const shareAgain = await call('POST', `/api/quotations/${q.id}/share-link`, null, sales);
      check(`control: share-link is refused while ${s.state}`, shareAgain.status === 409, `status=${shareAgain.status}`);

      const pdf = await call('GET', `/q/${q.token}/pdf`, null, null, { raw: true });
      const text = pdf.status === 200 ? pdfText(pdf.buf) : '';
      check(`B (SP-14): portal PDF refused while ${s.state}`, pdf.status !== 200,
        `status=${pdf.status} type=${pdf.type}${pdf.status === 200 ? ` servesUnapprovedLines=${text.includes(`${s.label}-V2-LINE`)}` : ''}`);

      // Not in the Step 1 list, recorded for context: the portal HTML/JSON view and the
      // accept action use the same token-only lookup.
      const view = await call('GET', `/q/${q.token}?format=json`, null, null);
      console.log(`[info] ${s.state}: GET /q/:token?format=json -> ${view.status}${view.status === 200 ? ` items=${JSON.stringify((view.body.items || []).map((i) => i.item_name))} leaksCost=${JSON.stringify(view.body).includes('unit_cost') || JSON.stringify(view.body).includes('margin_pct')}` : ''}`);

      // Step 2 additions (SP-14b): page/JSON refused without content; respond refused with no side effects.
      const page = await call('GET', `/q/${q.token}`, null, null, { raw: true });
      const pageBody = page.buf.toString('utf8');
      check(`B4 (SP-14b): portal JSON and page refused while ${s.state}, no quote content in the refusal`,
        view.status === 409 && Object.keys(view.body || {}).join() === 'error' && page.status === 409
          && !pageBody.includes(`${s.label}-V`) && !JSON.stringify(view.body).includes(`${s.label}-V`),
        `json=${view.status} keys=${Object.keys(view.body || {}).join()} page=${page.status} pageLeaksLines=${pageBody.includes(`${s.label}-V`)}`);
      for (const action of ['accept', 'reject']) {
        const before = respondSideEffects(q.id, leadId);
        const resp = await call('POST', `/q/${q.token}/respond`, { action }, null);
        const after = respondSideEffects(q.id, leadId);
        check(`B5 (SP-14b): respond '${action}' refused while ${s.state} with zero side effects`,
          resp.status === 409 && before === after,
          `status=${resp.status} unchanged=${before === after}${before === after ? '' : ` before=${before} after=${after}`}`);
      }
      gated[s.state] = q;
    }

    // A quote revised, re-approved and sent serves the new current revision on its existing link.
    const reQ = gated.pending;
    await call('PATCH', `/api/quotations/${reQ.id}/approval`, { status: 'approved' }, admin);
    const reSend = await call('POST', `/api/quotations/${reQ.id}/send`, { channel: 'Email' }, sales);
    const rePdf = await call('GET', `/q/${reQ.token}/pdf`, null, null, { raw: true });
    const reText = rePdf.status === 200 ? pdfText(rePdf.buf) : '';
    const reRow = db.prepare('SELECT approval_status, view_token FROM quotations WHERE id = ?').get(reQ.id);
    check('B6: re-approved + sent quote serves the new revision on its original link',
      reSend.status === 201 && reRow.view_token === reQ.token && rePdf.status === 200 && reText.includes('PENDING-V2-LINE') && !reText.includes('PENDING-V1-LINE'),
      `send=${reSend.status} approval=${reRow.approval_status} tokenKept=${reRow.view_token === reQ.token} pdf=${rePdf.status} hasV2=${reText.includes('PENDING-V2-LINE')}`);

    // ------------------------------------------------------------------ C. immutability
    const v1Before = revisionRow(qa.id, 1);
    // Clear approval on v2 so v3 is a normal revision, then revise to v3.
    await call('PATCH', `/api/quotations/${qa.id}/approval`, { status: 'approved' }, admin);
    const rev3 = await call('PUT', `/api/quotations/${qa.id}`, { items: [{ item_name: 'CHARLIE-V3-LINE', quantity: 3, unit_price: 70000 }], discount_pct: 0, change_reason: 'P1 v3' }, sales);
    // Exercise the read/share/PDF paths after v3 as well.
    await call('GET', `/api/quotations/${qa.id}/revisions`, null, sales);
    await call('GET', `/api/quotations/${qa.id}/pdf?revision=1`, null, sales, { raw: true });
    await call('GET', `/q/${qa.token}/pdf`, null, null, { raw: true });
    const v1After = revisionRow(qa.id, 1);
    const v2Row = revisionRow(qa.id, 2);
    check('precondition: v3 saved and v2 snapshot archived',
      rev3.status === 200 && rev3.body.version_number === 3 && v2Row && snapshotNames(v2Row).includes('BRAVO-V2-LINE-A'),
      `status=${rev3.status} version=${rev3.body && rev3.body.version_number} v2Snapshot=${v2Row ? JSON.stringify(snapshotNames(v2Row)) : 'missing'}`);
    check('C1 (SP-11): v1 revision row is byte-identical after v2 and v3 exist',
      v1Before && v1After && JSON.stringify(v1Before) === JSON.stringify(v1After),
      `v1 items=${JSON.stringify(snapshotNames(v1After))} discount=${v1After && v1After.discount_pct} total=${v1After && v1After.total_amount} approval=${v1After && v1After.approval_status} approved_by=${v1After && v1After.approved_by}`);
    check('C2 (SP-11): exactly one revision row per archived version (no rewrite/duplication)',
      db.prepare('SELECT COUNT(*) AS n FROM quotation_revisions WHERE quotation_id = ?').get(qa.id).n === 2,
      `rows=${db.prepare('SELECT COUNT(*) AS n FROM quotation_revisions WHERE quotation_id = ?').get(qa.id).n}`);
    const writes = scanSourceForRevisionWrites();
    check('C3 (SP-11): no UPDATE/DELETE/REPLACE of quotation_revisions in routes/services/db/middleware/server.js',
      writes.length === 0, writes.length ? writes.join(', ') : 'none found');
    const v2Snap = revisionRow(qa.id, 2);
    check('C4: v2 snapshot issue date is when v2 replaced v1 (v1 archive time); validity is v2\'s',
      v2Snap.version_issued_at === v1After.created_at && v2Snap.valid_till === '2098-06-30',
      `v2.version_issued_at=${v2Snap.version_issued_at} v1.created_at=${v1After.created_at} v2.valid_till=${v2Snap.valid_till}`);

    // Snapshots archived before the columns existed have nulls; their PDF must say so rather than
    // borrow the live quote's dates. Simulated on a separate quote in this isolated test DB.
    const legacyQ = gated.rejected;
    db.prepare('UPDATE quotation_revisions SET valid_till = NULL, version_issued_at = NULL WHERE quotation_id = ? AND version_number = 1').run(legacyQ.id);
    const legacyPdf = await call('GET', `/api/quotations/${legacyQ.id}/pdf?revision=1`, null, sales, { raw: true });
    const legacyText = pdfText(legacyPdf.buf);
    check('C5: older snapshot without stored dates prints "not recorded" for quotation date and validity',
      legacyPdf.status === 200 && (legacyText.match(/not recorded/g) || []).length >= 4,
      `status=${legacyPdf.status} "not recorded" count=${(legacyText.match(/not recorded/g) || []).length} (2 dates + approval date + approved discount)`);

    // Context for Step 2: which approval fields a snapshot actually carries.
    console.log(`[info] v1 snapshot approval fields: approval_status=${v1After && v1After.approval_status} approved_by=${v1After && v1After.approved_by} approved_discount_pct=${v1After && v1After.approved_discount_pct} (no approved_at column)`);
  } catch (err) {
    check('harness execution', false, `${err.name}: ${err.message}`);
  } finally {
    if (server) await server.stop();
    try { db.close(); } catch (_) {}
    const passed = results.filter((r) => r.passed).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exitCode = passed === results.length ? 0 : 1;
  }
})();
