'use strict';

/**
 * Quotation approval workflow (23 Oct 2026): configured routing, approval queue scope and "may decide" flags, document
 * per revision with access and delete protection, rejection remarks, self-approval (incl. Super Admin), notifications
 * to the Sales Engineer, revise-and-resubmit history, and send gating. Isolated database and server; real API.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'quotation-approval-workflow', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
async function upload(qid, uid, name, text) {
  const fd = new FormData(); fd.append('file', new Blob([text], { type: 'application/pdf' }), name);
  const res = await fetch(`${server.baseUrl}/api/quotations/${qid}/files`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: fd });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const quote = (id) => db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
const notes = (uid) => db.prepare("SELECT * FROM notifications WHERE type = 'quotation_event' AND user_id = ? ORDER BY id").all(uid);

async function run() {
  const SE = users.rajesh; const SHKA = users.shKA; const SA = users.admin; const SE_TN = users.priya;
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  for (const id of [SE, SE_TN]) db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(id, today, Date.now(), Date.now());
  const shTN = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES ('Tamil Nadu State Head', 'qa.shtn@technopac.test', 'x', 'staff', 'state_head', 'state_wise', 'Tamil Nadu', 'Tamil Nadu', 1, 0, ?)`).run(Date.now()).lastInsertRowid;
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-QAW-1','Kaveri','Kaveri Foods Pvt Ltd','9876570001','k@kaveri.test','Karnataka','Bengaluru','Karnataka','Website','Pouch Packing Machine','assigned',?,?)`).run(SE, Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-QAW-TN','Chennai','Chennai Foods','9876570002','c@chennai.test','Tamil Nadu','Chennai','Tamil Nadu','Website','Pouch Packing Machine','assigned',?,?)`).run(SE_TN, Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-QAW-SA','Owner','Owner Co','9876570003','o@owner.test','Karnataka','Bengaluru','Karnataka','Website','Pouch Packing Machine','assigned',?,?)`).run(SA, Date.now());
  db.prepare('UPDATE users SET max_discount_pct = 3 WHERE id IN (?, ?)').run(SE, SE_TN);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- create: discount above the Sales Engineer's authority routes by the configured policy
  // Rs 5 L stays below the configured high-value routing (Rs 50 L goes to the Sales Head, which the queue reports).
  const item = { item_name: 'Pouch Packing Machine', quantity: 1, unit_price: 500000 };
  const c = await json('POST', '/api/quotations', { lead_id: 'ENQ-QAW-1', item: 'Pouch Packing Machine', discount_pct: 6, discount_reason: 'Competitor offer', items: [item], valid_till: Date.now() + 30 * 86400000 }, SE);
  const qid = c.body && c.body.id; const q0 = qid ? quote(qid) : {};
  check('a 6% request above the Sales Engineer\'s 3% authority is pending with the approver chosen by the configured policy', c.status === 201 && q0.approval_status === 'pending' && ['state_head', 'branch_head'].includes(q0.required_approver_tier), `${c.status} ${q0.approval_status} ${q0.required_approver_tier}`);
  const tnq = await json('POST', '/api/quotations', { lead_id: 'ENQ-QAW-TN', item: 'Pouch Packing Machine', discount_pct: 6, discount_reason: 'Competitor', items: [item], valid_till: Date.now() + 30 * 86400000 }, SE_TN);

  // ---------------- send gating while pending
  const sendPending = await json('POST', `/api/quotations/${qid}/send`, { channel: 'Email', delivery: 'manual', note: 'x' }, SE);
  check('a pending quotation cannot be sent (409)', sendPending.status === 409, `${sendPending.status}`);

  // ---------------- document per revision, scoped access
  const up = await upload(qid, SE, 'QT_v1.pdf', '%PDF-1.4 version one');
  check('the Sales Engineer uploads the quotation document; it is recorded against revision 1', up.status === 201 && up.body.version_number === 1, `${up.status} v=${up.body && up.body.version_number}`);
  const fileId = up.body && up.body.id;
  const dlSH = await fetch(`${server.baseUrl}/api/quotations/${qid}/files/${fileId}/download`, { headers: { Cookie: `tp_token=${tokenFor(SHKA)}` } });
  const dlTN = await fetch(`${server.baseUrl}/api/quotations/${qid}/files/${fileId}/download`, { headers: { Cookie: `tp_token=${tokenFor(shTN)}` } });
  check('the Karnataka State Head can download the document; the Tamil Nadu State Head cannot', dlSH.status === 200 && dlTN.status === 404, `${dlSH.status} ${dlTN.status}`);
  const delPending = await json('DELETE', `/api/quotations/${qid}/files/${fileId}`, null, SE);
  check('the document behind a pending request cannot be deleted (409, kept as the approval record)', delPending.status === 409 && delPending.body.code === 'DOCUMENT_LOCKED', `${delPending.status}`);

  // ---------------- queue scope and flags
  const qKA = await json('GET', '/api/quotation-approvals', null, SHKA);
  const qTN = await json('GET', '/api/quotation-approvals', null, shTN);
  const rowKA = (qKA.body.items || []).find((x) => x.id === qid);
  check('the Karnataka State Head\'s queue lists the Karnataka request (pending count 1) and not the Tamil Nadu one',
    qKA.status === 200 && rowKA && !(qKA.body.items || []).some((x) => x.id === tnq.body.id) && qKA.body.kpis.pending === 1, `${qKA.status} pending=${qKA.body.kpis && qKA.body.kpis.pending}`);
  check('the Tamil Nadu State Head sees only Tamil Nadu', qTN.status === 200 && !(qTN.body.items || []).some((x) => x.id === qid) && (qTN.body.items || []).some((x) => x.id === tnq.body.id), `${qTN.status}`);
  check('queue row: requested discount, value, final value, approval label and "may decide" for the State Head',
    rowKA && rowKA.discount_pct === 6 && rowKA.value === 500000 && rowKA.final_value > 0 && rowKA.final_value < 500000 && /^Pending \(/.test(rowKA.approval_label) && rowKA.can_decide === true,
    JSON.stringify(rowKA && { d: rowKA.discount_pct, v: rowKA.value, f: rowKA.final_value, a: rowKA.approval_label, c: rowKA.can_decide, n: rowKA.decide_note }));
  const qSE = await json('GET', '/api/quotation-approvals', null, SE);
  const seRow = (qSE.body.items || []).find((x) => x.id === qid);
  check('the Sales Engineer sees their own request in the queue but may not decide it', qSE.status === 200 && seRow && seRow.can_decide === false, `${seRow && seRow.decide_note}`);
  const det = await json('GET', `/api/quotation-approvals/${qid}`, null, SHKA);
  check('details: document list, PDF link, requested discount, final value and approval history', det.status === 200 && det.body.files.length === 1 && det.body.files[0].version_number === 1 && /\/pdf$/.test(det.body.pdf_url) && det.body.discount_pct === 6 && Array.isArray(det.body.history), `${det.status}`);
  check('details do not expose cost or margin to the State Head\'s view unless entitled', !/purchase_cost|unit_cost/.test(JSON.stringify(det.body)));
  const detTN = await json('GET', `/api/quotation-approvals/${qid}`, null, shTN);
  check('another state\'s State Head cannot open the details (403)', detTN.status === 403, `${detTN.status}`);
  const tnDecide = await json('POST', `/api/quotations/${qid}/discount-decision`, { action: 'approved', reason: 'x' }, shTN);
  check('another state\'s State Head cannot decide it (403)', tnDecide.status === 403, `${tnDecide.status}`);

  // ---------------- rejection needs remarks; decision recorded; Sales Engineer notified
  const noRemark = await json('POST', `/api/quotations/${qid}/discount-decision`, { action: 'rejected' }, SHKA);
  check('rejecting without remarks is refused (400)', noRemark.status === 400, `${noRemark.status}`);
  const rej = await json('POST', `/api/quotations/${qid}/discount-decision`, { action: 'rejected', reason: 'Reduce discount to 5%' }, SHKA);
  const hist1 = db.prepare("SELECT * FROM quotation_discount_approvals WHERE quotation_id = ? AND action = 'rejected'").get(qid);
  const n1 = notes(SE).filter((n) => /rejected/i.test(n.title));
  check('rejection is saved with approver, time and remarks, and the Sales Engineer is notified with the remarks',
    rej.status === 200 && quote(qid).approval_status === 'rejected' && hist1 && Number(hist1.actor_id) === SHKA && hist1.remarks === 'Reduce discount to 5%' && hist1.created_at > 0 && n1.length === 1 && /Reduce discount to 5%/.test(n1[0].message),
    `${rej.status} hist=${Boolean(hist1)} notes=${n1.length}`);
  const sendRejected = await json('POST', `/api/quotations/${qid}/send`, { channel: 'Email', delivery: 'manual', note: 'x' }, SE);
  check('a rejected quotation cannot be sent (409)', sendRejected.status === 409, `${sendRejected.status}`);
  const qSE2 = await json('GET', '/api/quotation-approvals', null, SE);
  const seRow2 = (qSE2.body.items || []).find((x) => x.id === qid);
  check('the Sales Engineer\'s view shows the rejection and the reviewer remarks', seRow2 && seRow2.approval_label === 'Rejected' && seRow2.approval_reason === 'Reduce discount to 5%', JSON.stringify(seRow2 && { a: seRow2.approval_label, r: seRow2.approval_reason }));

  // ---------------- revise and resubmit: earlier version and decision preserved
  const rev = await json('PUT', `/api/quotations/${qid}`, { discount_pct: 5, discount_reason: 'Reduced as advised', items: [{ ...item }] }, SE);
  const q1 = quote(qid);
  if (q1.approval_status !== 'pending') await json('POST', `/api/quotations/${qid}/submit-approval`, {}, SE);
  const q2 = quote(qid);
  const revRows = db.prepare('SELECT * FROM quotation_revisions WHERE quotation_id = ?').all(qid);
  check('revising after rejection creates a new revision, keeps the old one and the rejection, and resubmits for approval',
    rev.status === 200 && Number(q2.version_number) >= 2 && revRows.length >= 1 && q2.approval_status === 'pending'
      && db.prepare("SELECT COUNT(*) AS n FROM quotation_discount_approvals WHERE quotation_id = ? AND action = 'rejected'").get(qid).n === 1,
    `${rev.status} v=${q2.version_number} revs=${revRows.length} approval=${q2.approval_status} ${rev.body && rev.body.error ? rev.body.error : ''}`);
  const up2 = await upload(qid, SE, 'QT_v2.pdf', '%PDF-1.4 version two');
  check('a document uploaded for the new revision is recorded against that revision', up2.status === 201 && up2.body.version_number === Number(q2.version_number), `${up2.status} v=${up2.body && up2.body.version_number}`);
  const delOld = await json('DELETE', `/api/quotations/${qid}/files/${fileId}`, null, SHKA);
  check('an earlier revision\'s document can be removed only by its uploader or an approver (State Head allowed)', [200].includes(delOld.status), `${delOld.status}`);

  // ---------------- approve; notification; status
  const appr = await json('POST', `/api/quotations/${qid}/discount-decision`, { action: 'approved', reason: 'Approved at 5%' }, SHKA);
  const n2 = notes(SE).filter((n) => /approved/i.test(n.title));
  check('the State Head approves the resubmitted revision; status, history and a new notification are recorded',
    appr.status === 200 && quote(qid).approval_status === 'approved' && n2.length === 1 && db.prepare("SELECT COUNT(*) AS n FROM quotation_discount_approvals WHERE quotation_id = ? AND action = 'approved'").get(qid).n === 1,
    `${appr.status} ${appr.body && appr.body.error ? appr.body.error : ''} notes=${n2.length}`);
  const delApproved = await json('DELETE', `/api/quotations/${qid}/files/${up2.body.id}`, null, SE);
  check('the approved revision\'s document is locked (409)', delApproved.status === 409, `${delApproved.status}`);
  const histAll = await json('GET', `/api/quotation-approvals/${qid}`, null, SE);
  check('the approval history keeps both decisions in order (rejected, then approved)', histAll.status === 200 && histAll.body.history.map((h) => h.action).filter((a) => ['rejected', 'approved'].includes(a)).join(',') === 'rejected,approved', JSON.stringify(histAll.body.history.map((h) => h.action)));

  // ---------------- self-approval: nobody, including Super Admin
  // A Super Admin's own quotation is normally within their authority (auto-approved); the rule matters when a request
  // raised by a Super Admin is pending (e.g. routed for a margin override), so set that state directly.
  const saQ = await json('POST', '/api/quotations', { lead_id: 'ENQ-QAW-SA', item: 'Pouch Packing Machine', discount_pct: 6, discount_reason: 'Owner deal', items: [item], valid_till: Date.now() + 30 * 86400000 }, SA);
  if (saQ.body && saQ.body.id) db.prepare("UPDATE quotations SET approval_status = 'pending', required_approver_tier = 'super_admin', current_approver_tier = 'super_admin', created_by = ? WHERE id = ?").run(SA, saQ.body.id);
  const saQuote = saQ.body && saQ.body.id ? quote(saQ.body.id) : null;
  if (saQuote && saQuote.approval_status === 'pending') {
    const self = await json('POST', `/api/quotations/${saQuote.id}/discount-decision`, { action: 'approved', reason: 'Approving my own' }, SA);
    check('a Super Admin cannot approve a request they raised (403 SELF_APPROVAL)', self.status === 403 && self.body.code === 'SELF_APPROVAL', `${self.status}`);
  } else {
    check('a Super Admin cannot approve a request they raised (403 SELF_APPROVAL)', false, `setup: ${saQ.status} ${saQuote && saQuote.approval_status} ${JSON.stringify(saQ.body).slice(0, 120)}`);
  }
  const selfSE = await json('POST', `/api/quotations/${tnq.body.id}/discount-decision`, { action: 'approved', reason: 'Mine' }, SE_TN);
  check('a Sales Engineer cannot approve their own request (403)', selfSE.status === 403, `${selfSE.status}`);
  const unauth = await fetch(`${server.baseUrl}/api/quotation-approvals`).then((x) => x.status);
  check('the approval queue requires sign-in (401)', unauth === 401, `${unauth}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
