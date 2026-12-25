'use strict';
// 19 Dec 2026 - Product Resource Library, Milestones 2-3 through the real API: brochure and catalogue PDFs (approved
// values only), demo company brochure, upload / approve / replace / restore, sharing with honest statuses, repeat
// warning, follow-up, History, public link, regeneration, monitoring, audit and permissions.
// ISOLATED disposable database and upload folder. SMTP / WhatsApp blank: nothing real is sent. No internet: photos
// are switched off except one deliberately broken link (to test failure monitoring).
const fs = require('fs');
const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'resource-library-api', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', RESOURCE_PDF_COMPRESS: '0', RESOURCE_MEDIA_TIMEOUT_MS: '1500', APP_BASE_URL: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${!ok && detail ? ` - ${String(detail).slice(0, 600)}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
let server;
async function call(method, p, uid, body, raw = false) {
  const headers = uid ? { Cookie: `tp_token=${tokenFor(uid)}` } : {};
  let payload;
  if (body instanceof FormData) payload = body; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(`${server.baseUrl}${p}`, { method, headers, body: payload });
  if (raw) return { status: res.status, type: res.headers.get('content-type') || '', buf: Buffer.from(await res.arrayBuffer()) };
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) { data = text; } return { status: res.status, body: data };
}
const api = (m, p, uid, b) => call(m, `/api/resources${p}`, uid, b);
// Text of an uncompressed pdfkit PDF: the hex strings of each TJ operator.
function pdfText(buf) {
  return buf.toString('latin1').split('\n').filter((l) => / TJ$/.test(l)).map((l) => (l.match(/<([0-9a-fA-F]+)>/g) || []).map((h) => Buffer.from(h.slice(1, -1), 'hex').toString('latin1')).join('')).join('').replace(/\s+/g, '');
}
const ns = (x) => String(x).replace(/\s+/g, '');
const addUser = (name, email, tier, state) => Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
  VALUES(?,?,?,?,?,?,?,?,1,0,'Active',?)`).run(name, email, 'x', 'staff', tier, tier === 'sales_engineer' ? 'self_leads_only' : 'all_india', state, state, Date.now()).lastInsertRowid);
const pdfFile = (label) => Buffer.from(`%PDF-1.4\n% ${label}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`, 'latin1');

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SA = users.admin; const SE = users.seKA;
  const IT = addUser('RL IT Admin', 'rl-it2@technopac.test', 'crm_admin', null);
  const SE2 = addUser('RL Other Engineer', 'rl-se2@technopac.test', 'sales_engineer', 'Kerala');
  const now = Date.now();
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,created_at)
    VALUES ('ENQ-RL-1','Demo Buyer RL','Demo Honey Foods','9000011111','rlbuyer@example.test','Website','Honey stick packing machine for 10 g pouches','Karnataka','Bengaluru','Karnataka','assigned',?,?,4,?)`).run(SE, now, now);
  server = await tb.startTestServer({ env: { RESOURCE_MEDIA_OFFLINE: "1" } });

  // ---- refresh permissions ----
  check('refresh: Sales Engineer cannot refresh product data', (await api('POST', '/import', SE)).status === 403);
  const imp = await api('POST', '/import', IT);
  check('refresh: IT Administrator imports the 313-machine snapshot', imp.status === 200 && imp.body.machines_new === 313, JSON.stringify(imp.body).slice(0, 200));
  const bad = new FormData(); bad.append('file', new Blob(['{"kind":"nope"}']), 'x.json');
  check('refresh: a file that is not a snapshot is refused', (await call('POST', '/api/resources/import/upload', IT, bad)).status === 400);

  const honey = db.prepare("SELECT * FROM rl_machines WHERE name LIKE 'Honey stick pouch%'").get();
  check('engineer: sees no machine before approval', (await api('GET', '/machines', SE)).body.machines.length === 0);
  check('engineer: unapproved brochure refused', (await api('GET', `/machines/${honey.id}/brochure`, SE)).status === 409);
  const prev = await call('GET', `/api/resources/machines/${honey.id}/brochure?preview=1`, SA, undefined, true);
  check('preview: Super Admin preview is a watermarked PDF', prev.status === 200 && prev.type.includes('pdf') && pdfText(prev.buf).includes(ns('PREVIEW - NOT APPROVED')), prev.status);
  check('preview: not stored as a file', db.prepare('SELECT COUNT(*) n FROM rl_files').get().n === 0);

  // a deliberately broken photo link (monitoring check), then approval
  const ed = await api('PUT', `/machines/${honey.id}/fields/image:1`, SA, { value: 'http://127.0.0.1:9/missing-photo.png', note: 'test link' });
  check('approve: IT cannot approve', (await api('POST', `/machines/${honey.id}/approve`, IT, { note: 'x' })).status === 403);
  const ap = await api('POST', `/machines/${honey.id}/approve`, SA, { note: 'Checked' });
  check('approve: Super Admin approves the machine (version 1)', ed.status === 200 && ap.status === 200 && ap.body.version === 1, JSON.stringify(ap.body));

  // ---- machine brochure ----
  const b1 = await api('GET', `/machines/${honey.id}/brochure`, SE);
  check('brochure: engineer gets a customer-ready file', b1.status === 200 && b1.body.file.customer_ready && b1.body.file.status === 'current', JSON.stringify(b1.body));
  const v1 = await call('GET', b1.body.file.preview_url, SE, undefined, true);
  const t1 = pdfText(v1.buf);
  const fields = db.prepare('SELECT * FROM rl_fields WHERE machine_id = ?').all(honey.id);
  const desc = fields.find((f) => f.field_key === 'description').approved_value;
  check('brochure: prints the approved description and version', t1.includes(ns(desc.slice(0, 30))) && t1.includes('version1'), t1.slice(0, 300));
  const aiFaqs = JSON.parse(fields.find((f) => f.field_key === 'ai_faqs').value);
  check('brochure: AI-drafted spare parts and FAQs are not printed', !aiFaqs.some((q) => t1.includes(ns(q.question))) && !/SPAREPARTS|FAQ/i.test(t1));
  const heldVals = fields.filter((f) => f.status === 'held').map((f) => f.value);
  check('brochure: held capacity figures are not printed', heldVals.length > 0 && heldVals.every((v) => !t1.includes(ns(v.slice(0, 25)))), JSON.stringify(heldVals));
  check('brochure: no price and no cost', !/Rs\.|purchase cost|margin/i.test(t1));
  check('brochure: broken photo leaves a placeholder, the brochure is still made', t1.includes(ns('Photograph available on request')));
  check('monitoring: the failed photo is recorded for IT', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'resource_photo_failed'").get().n >= 1);
  const b2 = await api('GET', `/machines/${honey.id}/brochure`, SE);
  check('brochure: same request again gives the same file (no duplicate)', b2.body.file.id === b1.body.file.id && db.prepare("SELECT COUNT(*) n FROM rl_files WHERE kind='machine_brochure'").get().n === 1);
  const capKey = fields.find((f) => f.status === 'held' && /capacity/i.test(f.held_reason)).field_key;
  await api('POST', `/machines/${honey.id}/fields/${encodeURIComponent(capKey)}/approve`, SA, { note: 'Capacity confirmed by production' });
  const b3 = await api('GET', `/machines/${honey.id}/brochure`, SE);
  check('versions: a new approval makes a new file; the old one is kept as outdated', b3.body.file.id !== b1.body.file.id && db.prepare('SELECT status FROM rl_files WHERE id = ?').get(b1.body.file.id).status === 'outdated');
  check('versions: the new file prints the approved capacity', pdfText((await call('GET', b3.body.file.preview_url, SE, undefined, true)).buf).includes(ns(fields.find((f) => f.field_key === capKey).value.slice(0, 20))));

  // ---- catalogue ----
  const fam = await api('POST', '/families/approve', SA, { family: 'Turnkey', note: 'Family checked' });
  const cat = await api('POST', '/catalogue', SE, { family: 'Turnkey' });
  const ct = pdfText((await call('GET', cat.body.file.preview_url, SE, undefined, true)).buf);
  check('catalogue: family catalogue of approved machines', fam.status === 200 && cat.status === 200 && ct.includes('PRODUCTCATALOGUE') && ct.includes('Turnkey'), JSON.stringify(cat.body).slice(0, 200));
  check('catalogue: prices hidden by default', !/Rs\./.test(ct));
  check('catalogue: a family with nothing approved is refused', (await api('POST', '/catalogue', SE, { family: 'Bagging mc' })).status === 409);
  const sel = await api('POST', '/catalogue', SE, { machine_ids: [honey.id] });
  check('catalogue: selected-machines catalogue', sel.status === 200 && sel.body.file.kind === 'catalogue');

  // ---- company brochure ----
  const cb = await api('GET', '/company-brochure', SE);
  check('company: demo brochure shown while none is approved', cb.status === 200 && cb.body.current.is_demo && !cb.body.current.customer_ready);
  check('company: demo PDF is watermarked', pdfText((await call('GET', cb.body.current.preview_url, SE, undefined, true)).buf).includes('DEMO-NOTAPPROVED'));
  const shareDemo = await api('POST', '/leads/ENQ-RL-1/share', SE, { resource: 'company_brochure', channel: 'email' });
  check('company: the demo can never be shared', shareDemo.status === 409 && shareDemo.body.code === 'DEMO');
  const notPdf = new FormData(); notPdf.append('file', new Blob([Buffer.from('hello')]), 'x.pdf');
  check('upload: a non-PDF file is refused', (await call('POST', '/api/resources/company-brochure', IT, notPdf)).status === 400);
  const fd = new FormData(); fd.append('file', new Blob([pdfFile('v1')], { type: 'application/pdf' }), 'Company Brochure 2026.pdf'); fd.append('note', 'Real brochure from marketing');
  const up = await call('POST', '/api/resources/company-brochure', IT, fd);
  check('upload: IT uploads the brochure; it waits for approval', up.status === 200 && up.body.file.status === 'pending_approval', JSON.stringify(up.body));
  check('upload: engineer still sees the demo until approval', (await api('GET', '/company-brochure', SE)).body.current.is_demo);
  check('upload: IT cannot approve it', (await api('POST', `/files/${up.body.file.id}/approve`, IT, {})).status === 403);
  const dup = new FormData(); dup.append('file', new Blob([pdfFile('v1')]), 'again.pdf');
  check('upload: the same file twice is refused', (await call('POST', '/api/resources/company-brochure', IT, dup)).status === 409);
  check('approve: Super Admin approves the uploaded brochure', (await api('POST', `/files/${up.body.file.id}/approve`, SA, {})).status === 200 && (await api('GET', '/company-brochure', SE)).body.current.id === up.body.file.id);
  const fd2 = new FormData(); fd2.append('file', new Blob([pdfFile('v2')]), 'v2.pdf'); fd2.append('approve_now', '1');
  const up2 = await call('POST', '/api/resources/company-brochure', SA, fd2);
  check('replace: Super Admin uploads v2 and approves in one step; v1 kept as replaced', up2.body.file.status === 'current' && db.prepare('SELECT status FROM rl_files WHERE id = ?').get(up.body.file.id).status === 'replaced');
  await api('POST', `/files/${up.body.file.id}/approve`, SA, { note: 'Restore v1' });
  check('restore: an older version can be made current again', (await api('GET', '/company-brochure', SE)).body.current.id === up.body.file.id && db.prepare('SELECT status FROM rl_files WHERE id = ?').get(up2.body.file.id).status === 'replaced');

  // ---- sharing ----
  check('sharing: another engineer cannot share to someone else\'s customer', (await api('POST', '/leads/ENQ-RL-1/share', SE2, { resource: 'machine_brochure', machine_id: honey.id, channel: 'email' })).status === 403);
  const lr = await api('GET', '/leads/ENQ-RL-1', SE);
  check('sharing: suggestions from the requirement (honey machine first, "please check")', lr.status === 200 && lr.body.suggestions[0] && lr.body.suggestions[0].machine_id === honey.id && /please check/.test(lr.body.suggestions[0].label), JSON.stringify(lr.body.suggestions && lr.body.suggestions.slice(0, 2)));
  const em = await api('POST', '/leads/ENQ-RL-1/share', SE, { resource: 'machine_brochure', machine_id: honey.id, channel: 'email' });
  check('e-mail without a provider: "Not sent — provider not set up", never "Sent"', em.status === 200 && em.body.status === 'not_sent' && !em.body.success, JSON.stringify(em.body));
  check('e-mail not sent: no follow-up booked', !em.body.follow_up);
  const wa = await api('POST', '/leads/ENQ-RL-1/share', SE, { resource: 'machine_brochure', machine_id: honey.id, channel: 'whatsapp' });
  check('WhatsApp API without a provider: not sent', wa.body.status === 'not_sent');
  const app = await api('POST', '/leads/ENQ-RL-1/share', SE, { resource: 'machine_brochure', machine_id: honey.id, channel: 'whatsapp_app' });
  check('WhatsApp opened on the phone: "Sharing initiated", not sent', app.body.status === 'sharing_initiated' && /^https:\/\/wa\.me\/919000011111\?text=/.test(app.body.open_url) && !app.body.success, JSON.stringify(app.body));
  check('WhatsApp opened: no follow-up until the employee confirms', !app.body.follow_up);
  const rep = await api('POST', '/leads/ENQ-RL-1/share', SE, { resource: 'machine_brochure', machine_id: honey.id, channel: 'whatsapp_app' });
  check('repeat: a recent share gives a warning with the last share', rep.status === 409 && rep.body.code === 'REPEAT' && rep.body.last && rep.body.last.status === 'sharing_initiated', JSON.stringify(rep.body));
  check('confirm: only the sharer can confirm', (await api('POST', `/shares/${app.body.id}/confirm`, SE2, { sent: true })).status === 403);
  const due = Date.now() + 3 * 86400000;
  const cf = await api('POST', `/shares/${app.body.id}/confirm`, SE, { sent: true, follow_up_at: due });
  check('confirm: employee confirms -> "Sent (confirmed by the employee)" and follow-up booked', cf.status === 200 && cf.body.status === 'sent_confirmed' && cf.body.follow_up && cf.body.follow_up.booked, JSON.stringify(cf.body));
  check('follow-up: task on the engineer\'s My Day', db.prepare("SELECT COUNT(*) n FROM tasks WHERE lead_id = 'ENQ-RL-1' AND status IN ('open','scheduled') AND owner_id = ?").get(SE).n === 1);
  const again = await api('POST', '/leads/ENQ-RL-1/share', SE, { resource: 'machine_brochure', machine_id: honey.id, channel: 'whatsapp_app', confirm_repeat: true });
  check('repeat: allowed after the employee confirms the customer asked', again.status === 200 && again.body.status === 'sharing_initiated');
  await api('POST', `/shares/${again.body.id}/confirm`, SE, { sent: false });
  check('confirm "not sent": recorded as not sent', db.prepare('SELECT status FROM rl_shares WHERE id = ?').get(again.body.id).status === 'not_sent_by_employee');
  const cbShare = await api('POST', '/leads/ENQ-RL-1/share', SE, { resource: 'company_brochure', channel: 'whatsapp_app' });
  check('company brochure (approved) can be shared', cbShare.status === 200 && cbShare.body.status === 'sharing_initiated');
  const cfs = await api('POST', `/shares/${cbShare.body.id}/confirm`, SE, { sent: true, follow_up_at: Date.now() + 5 * 86400000 });
  check('follow-up: an earlier call-back is kept, not moved later', cfs.body.follow_up && cfs.body.follow_up.booked === false && /earlier/.test(cfs.body.follow_up.reason), JSON.stringify(cfs.body.follow_up));
  const hist = db.prepare("SELECT notes FROM lead_actions WHERE lead_id = 'ENQ-RL-1' AND type = 'resource_shared' ORDER BY id").all().map((r) => r.notes);
  check('History: every share and confirmation is recorded with its status', hist.length >= 6 && hist.some((h) => /Not sent — provider not set up/.test(h)) && hist.some((h) => /Sharing initiated/.test(h)) && hist.some((h) => /confirmed by the employee/.test(h)), JSON.stringify(hist));
  const dl = await call('GET', `/api/resources/files/${b3.body.file.id}/download?lead=ENQ-RL-1`, SE, undefined, true);
  check('download: PDF given and recorded on the enquiry', dl.status === 200 && db.prepare("SELECT COUNT(*) n FROM rl_shares WHERE lead_id = 'ENQ-RL-1' AND channel = 'download'").get().n === 1);
  const list = await api('GET', '/leads/ENQ-RL-1', SE);
  check('sharing history: listed with plain status words', list.body.shares.length >= 6 && list.body.shares.every((s) => s.status_label && !/^sent$/.test(s.status_label)));

  // ---- public link ----
  const tok = db.prepare('SELECT share_token FROM rl_shares WHERE id = ?').get(app.body.id).share_token;
  const pub = await call('GET', `/r/${tok}`, null, undefined, true);
  check('public link: customer opens the PDF without a login', pub.status === 200 && pub.type.includes('pdf'));
  check('public link: a wrong token gives nothing', (await call('GET', `/r/${'0'.repeat(36)}`, null, undefined, true)).status === 404);
  await api('POST', `/files/${b3.body.file.id}/withdraw`, SA, { reason: 'Superseded (test)' });
  check('public link: a withdrawn file is no longer served', (await call('GET', `/r/${tok}`, null, undefined, true)).status === 410);
  check('withdraw: a withdrawn file cannot be shared', (await api('POST', '/leads/ENQ-RL-1/share', SE, { file_id: b3.body.file.id, channel: 'email', confirm_repeat: true })).status === 409);

  // ---- regenerate, monitoring, audit, settings ----
  const b4 = await api('GET', `/machines/${honey.id}/brochure`, SE); // withdrawn -> a fresh current file from the same version
  const f4 = db.prepare('SELECT * FROM rl_files WHERE id = ?').get(b4.body.file.id);
  fs.unlinkSync(path.join(process.env.UPLOAD_DIR, f4.file_path));
  check('regenerate: a lost file is reported', (await call('GET', b4.body.file.preview_url, SE, undefined, true)).status === 410);
  check('regenerate: Sales Engineer cannot regenerate', (await api('POST', `/files/${f4.id}/regenerate`, SE)).status === 403);
  const rg = await api('POST', `/files/${f4.id}/regenerate`, IT);
  check('regenerate: IT regenerates it from the same approved version', rg.status === 200 && (await call('GET', b4.body.file.preview_url, SE, undefined, true)).status === 200, JSON.stringify(rg.body));
  const mon = await api('GET', '/monitor', IT);
  check('monitoring: IT sees imports, counts, failed shares and photo failures', mon.status === 200 && mon.body.imports.length >= 1 && mon.body.counts.machines === 313 && mon.body.failed_shares.length >= 2 && mon.body.photo_failures.length >= 1, JSON.stringify(mon.body.counts));
  check('monitoring: engineer cannot open it', (await api('GET', '/monitor', SE)).status === 403);
  const au = await api('GET', '/audit', IT);
  const acts = new Set(au.body.entries.map((e) => e.action));
  check('audit: approvals, uploads, shares, regeneration all recorded', ['resource_import', 'resource_machine_approved', 'resource_field_approved', 'resource_file_uploaded', 'resource_file_approved', 'resource_shared', 'resource_share_confirmed', 'resource_file_regenerated', 'resource_file_withdrawn'].every((a) => acts.has(a)), [...acts].join(','));
  const fe = au.body.entries.find((e) => e.action === 'resource_field_edited' || e.action === 'resource_field_approved');
  check('audit: field changes keep the old and new value', fe && fe.details && ('new_value' in fe.details));
  check('settings: IT cannot change permissions', (await api('PUT', '/settings', IT, { use_tiers: [] })).status === 403);
  await api('PUT', '/settings', SA, { use_tiers: [] });
  check('settings: Super Admin can switch sharing off for engineers', (await api('GET', '/leads/ENQ-RL-1', SE)).status === 403);
  await api('PUT', '/settings', SA, { use_tiers: ['sales_engineer'] });
  check('settings: and back on', (await api('GET', '/leads/ENQ-RL-1', SE)).status === 200);
}

run().then(() => { const failed = results.filter((x) => !x).length; console.log(`RESULT: ${results.length - failed}/${results.length} passed`); process.exitCode = failed ? 1 : 0; })
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => { if (server) tb.stopChild(server.child); });
