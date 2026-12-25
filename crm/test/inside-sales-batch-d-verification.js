'use strict';

/**
 * 23 Dec 2026 - Inside Sales 2.07 independent audit, Batch D (Super Admin and IT Administrator controls): DEF-IS-14
 * (Bharat Mart / Chatbot status), DEF-IS-25 (IT workspace), DEF-IS-26 (integration monitoring), DEF-IS-32 (Super Admin
 * controls) and the Batch C follow-up (Action Queue with more than 100 records). Server side; the screens are checked in
 * inside-sales-batch-d-browser.test.js. Isolated database, server and backup folders, fictional records, nothing sent
 * outside (no SMTP, no WhatsApp, no provider calls).
 *
 * Every check uses records that exist (an empty list, a 404 or a configuration error never passes) and the checks that
 * prove a fix fail on the code before it (commit 5240c20).
 */
const fs = require('fs'); const path = require('path');
const tb = require('./_bootstrap');
const LEAD_SECRET = 'batch-d-sample-webhook-secret-0001';
// 24 Dec 2026 (acceptance audit): a fictional encryption key of its own, so the suite never depends on (or reads) the
// developer's .env to save the sample integration secrets.
const ENV = { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', LEAD_WEBHOOK_SECRET: LEAD_SECRET, IMAP_ENCRYPTION_KEY: Buffer.alloc(32, 11).toString('base64') };
tb.setup({ name: 'inside-sales-batch-d', isolate: true, env: ENV });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { seed, H } = require('./_inside-sales-batch-c-seed');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 500)}` : ''}`); };
const J = (v) => JSON.stringify(v);
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, dealer_id: u.dealer_id || null }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, extraHeaders = {}) {
  const headers = { 'X-Change-Reason': 'Automated verification (test data)', ...extraHeaders };
  if (uid) headers.Cookie = `tp_token=${tokenFor(uid)}`;
  if (body) headers['content-type'] = 'application/json';
  const res = await fetch(`${server.baseUrl}${route.startsWith('/api') ? '' : '/api'}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let j = null; try { j = JSON.parse(text); } catch (_) { j = null; }
  return { status: res.status, body: j || {}, text };
}
const src = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const leadCount = () => db.prepare('SELECT COUNT(*) n FROM leads').get().n;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const S = seed(db, users); const { IS, IT, SE } = S; const SA = users.admin;
  tb.checkInToday(db, [IS, SE]);
  const now = Date.now();
  // History only: an old enquiry typed in with the source name "JustDial" and one named "Bharat Mart".
  const ins = (id, source, extra = {}) => db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, created_at) VALUES (?,?,?,?, 'Karnataka', 'Bengaluru', 'Karnataka', ?, 'VFFS machine', ?, ?)")
    .run(id, extra.name || 'Sample Customer', extra.company || 'Sample Foods (sample)', extra.phone || `98003${String(Math.floor(Math.random() * 99999)).padStart(5, '0')}`, source, extra.status || 'contacted', extra.created_at || now - 40 * 86400000);
  ins('ENQ-D-HIST1', 'JustDial'); ins('ENQ-D-HIST2', 'Bharat Mart');
  const backupDir = process.env.BACKUP_DIR; const mirrorDir = path.join(process.env.TEST_TEMP_ROOT, 'mirror-copy');
  fs.mkdirSync(backupDir, { recursive: true }); fs.mkdirSync(mirrorDir, { recursive: true });
  const serverEnv = { ...ENV, BACKUP_MIRROR_DIR: mirrorDir };
  server = await tb.startTestServer({ env: serverEnv });

  // ============================================================================ DEF-IS-26 integration monitoring
  const item = async (key, uid = SA) => { const r = await call('GET', '/sa-console/integrations', uid); return (r.body.items || []).find((i) => i.key === key) || { missing: true, status_code: r.status }; };
  const all = await call('GET', '/sa-console/integrations', SA);
  const keys = (all.body.items || []).map((i) => i.key);
  const want = ['google_ads', 'meta_ads', 'website', 'chatbot', 'bharat_mart', 'indiamart', 'justdial', 'whatsapp', 'email_inbox', 'email_smtp', 'telephony'];
  check('DEF-IS-26 one integration list covers Google Ads, Meta, Website, Chatbot, Bharat Mart, IndiaMART, JustDial, WhatsApp, e-mail (in and out) and Telephony',
    all.status === 200 && want.every((k) => keys.includes(k)), `${all.status} ${keys.join(',')}`);
  const labels = new Set((all.body.items || []).map((i) => i.status_label));
  check('DEF-IS-26 every item carries one of the six statuses with its label', (all.body.items || []).length >= 11 && (all.body.items || []).every((i) => ['not_implemented', 'not_configured', 'configured_unverified', 'verified', 'disabled', 'failed'].includes(i.status) && i.status_label),
    [...labels].join(' | '));
  const bm = await item('bharat_mart'); const cb = await item('chatbot');
  // 24 Dec 2026 (merge review): the adapter is built; this server sets no seller allowlist, which the webhook requires,
  // so the card says "Not configured" and names it. An enquiry typed in with the name "Bharat Mart" is never proof.
  check('DEF-IS-14 Bharat Mart adapter is implemented; without a seller allowlist it is "Not configured" (naming the allowlist), even with a "Bharat Mart" enquiry in history',
    bm.implemented === true && bm.status === 'not_configured' && /allowlist/i.test(bm.detail) && bm.history_enquiries >= 1, `${bm.status} h=${bm.history_enquiries} ${bm.detail}`);
  check('DEF-IS-14 Chatbot sales enquiries are "Not implemented": the chatbot creates service tickets only', cb.status === 'not_implemented' && /service tickets/i.test(cb.detail), `${cb.status} ${cb.detail}`);
  const meta = await item('meta_ads');
  check('DEF-IS-26 Meta lead ads without app secret / page token: "Not configured", the missing settings named (never their values)',
    meta.status === 'not_configured' && meta.missing.length >= 2 && meta.missing.every((m) => !/[=:]/.test(m)), `${meta.status} ${J(meta.missing)}`);
  let jd = await item('justdial');
  check('DEF-IS-26 JustDial without a webhook secret is "Not configured" although a "JustDial" enquiry exists in history (history is no proof)',
    jd.status === 'not_configured' && jd.history_enquiries >= 1, `${jd.status} history=${jd.history_enquiries}`);
  const ga = await item('google_ads');
  check('DEF-IS-26 Google Ads with old "Google Ads" enquiries but no delivery through the connection is never "Verified working"',
    ga.status !== 'verified' && ga.history_enquiries >= 1 && !ga.last_success_at, `${ga.status} h=${ga.history_enquiries} ${ga.detail}`);
  // JustDial secret set by the Super Admin: configured, not yet verified.
  const jdSecret1 = 'jd-sample-secret-0001';
  const setJd = await call('PATCH', '/settings/integrations', SA, { justdial_webhook_secret: jdSecret1 });
  jd = await item('justdial');
  check('DEF-IS-26 secret saved, nothing received yet: "Configured but not verified"', setJd.status === 200 && jd.status === 'configured_unverified' && /Nothing has been received/i.test(jd.detail), `${setJd.status} ${jd.status} ${jd.detail}`);
  // A real delivery through the JustDial adapter (wrong secret first: refused and not counted).
  const jdLead = { leadid: 'JD-D-0001', name: 'Harish Bhat (sample)', mobile: '9800300101', city: 'Bengaluru', state: 'Karnataka', category: 'VFFS machine', comp: 'Bhat Foods (sample)' };
  const wrong = await call('POST', '/leads/webhook/justdial', null, jdLead, { 'X-Justdial-Secret': 'jd-sample-secret-9999' });
  jd = await item('justdial');
  check('DEF-IS-26 a delivery with the wrong secret is refused (401) and proves nothing', wrong.status === 401 && jd.status === 'configured_unverified', `${wrong.status} ${jd.status}`);
  const good = await call('POST', '/leads/webhook/justdial', null, jdLead, { 'X-Justdial-Secret': jdSecret1 });
  jd = await item('justdial');
  check('DEF-IS-26 a real JustDial delivery that is captured makes it "Verified working" with the time of the last success',
    [200, 201].includes(good.status) && jd.status === 'verified' && jd.last_success_at > now - 60000, `${good.status} ${jd.status} ${jd.detail}`);
  // Changed secret: the old proof no longer counts.
  await call('PATCH', '/settings/integrations', SA, { justdial_webhook_secret: 'jd-sample-secret-0002' });
  jd = await item('justdial');
  check('DEF-IS-26 a changed secret needs a new delivery: back to "Configured but not verified" (settings changed)',
    jd.status === 'configured_unverified' && /settings changed/i.test(jd.detail), `${jd.status} ${jd.detail}`);
  const bad = await call('POST', '/leads/webhook/justdial', null, { leadid: 'JD-D-0002', name: 'No Number (sample)', city: 'Bengaluru', state: 'Karnataka' }, { 'X-Justdial-Secret': 'jd-sample-secret-0002' });
  jd = await item('justdial');
  check('DEF-IS-26 a delivery the CRM cannot capture shows "Failed / degraded" with the reason (no customer data, no secret)',
    bad.status >= 400 && jd.status === 'failed' && jd.last_failure_reason && !/jd-sample-secret/.test(J(jd)), `${bad.status} ${jd.status} ${jd.detail}`);
  check('DEF-IS-26 no key, token or secret value appears anywhere in the integration list', !/jd-sample-secret|batch-d-sample-webhook-secret/.test((await call('GET', '/sa-console/integrations', SA)).text)
    && !/jd-sample-secret|batch-d-sample-webhook-secret/.test((await call('GET', '/it-admin/integrations', IT)).text));
  // Website: real deliveries through the lead webhook.
  const webLead = { name: 'Sunita Kamath (sample)', phone: '9800300201', company: 'Kamath Snacks (sample)', state: 'Karnataka', city: 'Bengaluru', product: 'VFFS machine', source: 'Website' };
  const w1 = await call('POST', '/leads/webhook', null, webLead, { 'X-Webhook-Secret': LEAD_SECRET });
  const web = await item('website');
  check('DEF-IS-26 website form delivered through the webhook: "Verified working"', [200, 201].includes(w1.status) && web.status === 'verified', `${w1.status} ${web.status} ${w1.text.slice(0, 120)}`);

  // Super Admin switch: refused for others, reason required, audited, enforced by the adapter.
  const swIS = await call('PUT', '/sa-console/integrations/website/switch', IS, { enabled: false, reason: 'Sample: website form under repair' });
  const swIT = await call('PUT', '/sa-console/integrations/website/switch', IT, { enabled: false, reason: 'Sample: website form under repair' });
  check('DEF-IS-32 only the Super Admin switches a source off (Inside Sales and IT refused)', swIS.status === 403 && swIT.status === 403, `${swIS.status} ${swIT.status}`);
  const swNo = await call('PUT', '/sa-console/integrations/website/switch', SA, { enabled: false, reason: 'no' });
  const swCb = await call('PUT', '/sa-console/integrations/chatbot/switch', SA, { enabled: false, reason: 'Sample: not built' });
  check('DEF-IS-32 a switch needs a reason (5+ characters); a connection without an adapter has no switch', swNo.status === 400 && swCb.status === 400, `${swNo.status} ${swCb.status}`);
  const swOff = await call('PUT', '/sa-console/integrations/website/switch', SA, { enabled: false, reason: 'Sample: website form under repair' });
  const leadsBefore = leadCount();
  const w2 = await call('POST', '/leads/webhook', null, { ...webLead, phone: '9800300202', name: 'Off Switch (sample)' }, { 'X-Webhook-Secret': LEAD_SECRET });
  const webOff = await item('website');
  check('DEF-IS-32 switched off: the webhook refuses with 503 SOURCE_DISABLED, nothing is created, the status reads "Disabled" with the reason',
    swOff.status === 200 && w2.status === 503 && w2.body.code === 'SOURCE_DISABLED' && leadCount() === leadsBefore && webOff.status === 'disabled' && /under repair/.test(webOff.detail), `${swOff.status} ${w2.status} ${webOff.status}`);
  const again = await call('PUT', '/sa-console/integrations/website/switch', SA, { enabled: false, reason: 'Sample: website form under repair' });
  const aud = db.prepare("SELECT details FROM audit_logs WHERE action='integration_switch_changed' AND entity_id='website' ORDER BY id DESC LIMIT 1").get();
  const audD = aud ? JSON.parse(aud.details) : {};
  check('DEF-IS-32 the switch is audited with old value, new value and reason; switching to the same state again is refused (409)',
    again.status === 409 && audD.previous_value === 'on' && audD.new_value === 'off' && /under repair/.test(audD.reason), `${again.status} ${J(audD)}`);
  const act = await call('GET', '/sa-console/panels/2-7/activity', SA);
  check('DEF-IS-32 the Inside Sales audit history lists the switch as an "Integration / source change"', act.status === 200 && J(act.body).includes('integration_switch_changed') && J(act.body).includes('Integration / source change'), `${act.status}`);
  const src27 = await call('GET', '/sa-console/panels/2-7/sources', SA);
  const webRow = ((src27.body.sources || src27.body.items || src27.body.rows || [])).find((r) => r.key === 'website' || /website/i.test(r.name || r.label || '')) || null;
  check('DEF-IS-32 Super Admin "Sources & Integrations" shows the real status and the switch state', src27.status === 200 && (webRow ? webRow.status === 'disabled' && webRow.switched_off === true : /"disabled"/.test(src27.text)),
    `${src27.status} ${webRow ? J({ s: webRow.status, off: webRow.switched_off }) : src27.text.slice(0, 200)}`);

  // ============================================================================ IT health report (DEF-IS-26)
  const ihr = await call('GET', '/settings/it-health-report', IT);
  const rows = (ihr.body.report && ihr.body.report.rows) || [];
  const gRow = rows.find((r) => r.key === 'google_ads'); const jRow = rows.find((r) => r.key === 'justdial'); const bRow = rows.find((r) => r.key === 'bharat_mart');
  check('DEF-IS-26 IT health report: connections from the same status list (Google Ads not "configured" by history, JustDial failed, Bharat Mart not configured)',
    ihr.status === 200 && gRow && !/^configured$|operational/i.test(gRow.value) && jRow && jRow.status === 'bad' && bRow && bRow.value === 'Not configured', `${ihr.status} ${J([gRow, jRow, bRow].map((r) => r && [r.status, r.value]))}`);
  const sent = await call('POST', '/settings/it-health-report/send-me', IT);
  const notice = db.prepare("SELECT type FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 1").get(IT);
  check('DEF-IS-26 the daily report bell notice has its own type (it_health_report), not "automation job failed"', sent.status === 200 && notice && notice.type === 'it_health_report', `${sent.status} ${notice && notice.type}`);

  // ============================================================================ DEF-IS-25 IT workspace
  const failures = require('../services/enquiry-capture-failures');
  const okPayload = { name: 'Retry Works (sample)', phone: '9800300301', company: 'Retry Foods (sample)', state: 'Karnataka', city: 'Bengaluru', product: 'VFFS machine', source: 'Website' };
  const kept = failures.recordFailure({ source: 'Website / External Webhook', payload: okPayload, reason: 'database is locked (sample)' });
  const keptId = kept && (kept.id || kept);
  const cap = await call('GET', '/it-admin/inside-sales/failed-captures', IT);
  const capItems = cap.body.items || [];
  check('DEF-IS-25 IT Failed Captures lists real failures (source, reason, attempts) without customer name, phone, e-mail or company',
    cap.status === 200 && capItems.length >= 2 && capItems.every((i) => !('payload' in i) && !('phone' in i) && !('name' in i)) && !/Retry Works|9800300301|Kulkarni|Retry Foods/.test(cap.text), `${cap.status} n=${capItems.length}`);
  const capIS = await call('GET', '/it-admin/inside-sales/failed-captures', IS);
  check('DEF-IS-25 Inside Sales cannot open the IT technical queue', capIS.status === 403, `${capIS.status}`);
  const retry = await call('POST', `/it-admin/inside-sales/failed-captures/${Number(keptId)}/retry`, IT);
  const retried = db.prepare('SELECT status FROM enquiry_capture_failures WHERE id=?').get(Number(keptId));
  check('DEF-IS-25 IT retry re-sends the same delivery: resolved, the enquiry exists, the answer carries no customer details, audited',
    retry.status === 200 && retry.body.resolved === true && retried && retried.status === 'resolved' && !/Retry Works|9800300301/.test(retry.text)
      && !!db.prepare("SELECT 1 FROM audit_logs WHERE action='enquiry_capture_retried_technical' AND entity_id=?").get(String(keptId)), `${retry.status} ${retry.text.slice(0, 160)}`);
  const locRow = { state: 'Karnataka', city: 'Sample Nagar', source: 'Sample India Post list (test)', last_updated: '2026-12-01', pincodes: ['560999'] };
  const locIS = await call('POST', '/it-admin/inside-sales/locations', IS, { entries: [locRow] });
  const locBad = await call('POST', '/it-admin/inside-sales/locations', IT, { entries: [{ ...locRow, pincodes: ['12'] }] });
  const locOk = await call('POST', '/it-admin/inside-sales/locations', IT, { entries: [locRow] });
  const locList = await call('GET', '/it-admin/inside-sales/locations?search=560999', IT);
  const pending = (locList.body.queue || []).find((r) => r.city === 'Sample Nagar');
  check('DEF-IS-25 Location Master: IT stages a city with PIN and source; it waits for the Super Admin and assignment does not use it yet',
    locIS.status === 403 && locBad.status === 400 && locOk.status === 201 && pending && pending.status === 'pending' && (locList.body.found || []).length === 0 && locList.body.totals && locList.body.totals.pending_review >= 1,
    `${locIS.status} ${locBad.status} ${locOk.status} ${J(pending)} found=${(locList.body.found || []).length}`);
  const nh = await call('GET', '/it-admin/inside-sales/notifications', IT);
  check('DEF-IS-25 notification delivery health: e-mail and WhatsApp channel status (not configured here), bell notices counted, no message text',
    nh.status === 200 && (nh.body.channels || []).length === 2 && nh.body.channels.every((c) => c.status === 'not_configured') && Number(nh.body.bell_notices_24h) >= 1, `${nh.status} ${J(nh.body.channels && nh.body.channels.map((c) => c.status))} bell=${nh.body.bell_notices_24h}`);
  const logs = await call('GET', '/it-admin/logs?panel=2-7&limit=200', IT);
  const logActions = new Set((logs.body.items || []).map((r) => r.action));
  check('DEF-IS-25 panel-scoped technical log for Inside Sales: switch, retry and location staging listed; logins of other panels are not',
    logs.status === 200 && ['integration_switch_changed', 'enquiry_capture_retried_technical', 'location_master_import_staged'].every((a) => logActions.has(a)) && !logActions.has('login'), `${logs.status} ${[...logActions].join(',')}`);
  const p27 = await call('GET', '/it-admin/automation/panels/2-7', IT);
  check('DEF-IS-25 Inside Sales automation view has a run history list', p27.status === 200 && Array.isArray(p27.body.runs), `${p27.status} ${typeof p27.body.runs}`);

  // ---------------------------------------------------------------- backups: real check results, Back up now, mirror
  const b0 = await call('GET', '/it-admin/backups', IT);
  check('DEF-IS-25 backups before any run: no copy, second-copy folder set but empty (no hardcoded success)', b0.status === 200 && (b0.body.files || []).length === 0 && (b0.body.mirror || {}).state === 'empty', `${b0.status} ${J(b0.body.mirror)}`);
  const runIS = await call('POST', '/it-admin/backups/run', IS);
  const run1 = await call('POST', '/it-admin/backups/run', IT);
  const b1 = await call('GET', '/it-admin/backups', IT);
  const f1 = (b1.body.files || [])[0] || {};
  check('DEF-IS-25 Back up now (IT only): a checked copy is made and copied to the second folder; both show as checked',
    runIS.status === 403 && run1.status === 200 && run1.body.ok === true && run1.body.mirrored === true && f1.verification && f1.verification.state === 'passed' && (b1.body.mirror || {}).state === 'verified',
    `${runIS.status} ${run1.status} ${J(run1.body).slice(0, 200)} ${J(f1.verification)} ${J(b1.body.mirror)}`);
  const junk = path.join(backupDir, 'technopac-backup-2026-12-01-1000000000000.sqlite');
  fs.writeFileSync(junk, 'this is not a database (sample)'); const old = (Date.now() - 5 * 86400000) / 1000; fs.utimesSync(junk, old, old);
  const b2 = await call('GET', '/it-admin/backups', IT);
  const j2 = (b2.body.files || []).find((f) => f.file === path.basename(junk));
  const v = await call('POST', '/it-admin/backups/verify', IT, { file: path.basename(junk) });
  const b3 = await call('GET', '/it-admin/backups', IT);
  const j3 = (b3.body.files || []).find((f) => f.file === path.basename(junk));
  check('DEF-IS-25 a damaged copy is "Not checked yet" until checked, then "Checked: failed" with the reason (genuine result, audited)',
    j2 && j2.verification.state === 'not_checked' && v.status === 200 && v.body.local && v.body.local.ok === false && j3 && j3.verification.state === 'failed'
      && !!db.prepare("SELECT 1 FROM audit_logs WHERE action='backup_verified' AND entity_id=?").get(path.basename(junk)), `${j2 && j2.verification.state} ${v.status} ${J(v.body.local)} ${j3 && j3.verification.state}`);
  const vBad = await call('POST', '/it-admin/backups/verify', IT, { file: '../../db/technopac.db' });
  check('DEF-IS-25 only a backup copy from the list can be checked (a path outside is refused)', vBad.status === 400, `${vBad.status}`);
  // Second-copy folder broken (a file where the folder should be): the run fails, is recorded and alerted.
  fs.rmSync(mirrorDir, { recursive: true, force: true }); fs.writeFileSync(mirrorDir, 'not a folder');
  const run2 = await call('POST', '/it-admin/backups/run', IT);
  const b4 = await call('GET', '/it-admin/backups', IT);
  check('DEF-IS-25 a backup failure is shown as a failure: 502, failing count, the failed run first in the history, and the second copy not "verified"',
    run2.status === 502 && run2.body.ok === false && b4.body.failing && b4.body.failing.count >= 1 && (b4.body.recent_runs || []).length >= 2 && Number(((b4.body.recent_runs || [])[0] || {}).ok) === 0 && (b4.body.mirror || {}).state !== 'verified',
    `${run2.status} ${J(run2.body).slice(0, 160)} ${J(b4.body.failing)} ${J(b4.body.mirror)}`);
  check('DEF-IS-25 the IT screen no longer shows a fixed "Header Validated" badge on every copy', !/>Header Validated</.test(src('public/js/it-admin.js')) && !/Header Validated/.test(src('public/js/it-inside-sales-ui.js')));

  // ============================================================================ DEF-IS-32 Super Admin controls
  const asg0 = await call('GET', '/sa-console/panels/2-7/assignment', SA);
  check('DEF-IS-32 Assignment & Routing shows the unanswered-call rules (retry hours, ladder, hand-over, close) from the settings the call flow uses',
    asg0.status === 200 && asg0.body.calls && Number(asg0.body.calls.no_answer_retry_hours) >= 1 && asg0.body.calls.retry_ladder && 'no_answer_handover_enabled' in asg0.body.calls, `${asg0.status} ${String(J(asg0.body.calls)).slice(0, 200)}`);
  const badRule = await call('PATCH', '/settings/assignment-rules', SA, { no_answer_handover_after: 4, no_answer_close_after: 4 });
  const badRetry = await call('PATCH', '/settings/assignment-rules', SA, { no_answer_retry_hours: 72 });
  const okRule = await call('PATCH', '/settings/assignment-rules', SA, { no_answer_retry_hours: 5, no_answer_handover_after: 2, no_answer_close_after: 5 });
  const asg1 = await call('GET', '/sa-console/panels/2-7/assignment', SA);
  const isRule = await call('PATCH', '/settings/assignment-rules', IS, { no_answer_retry_hours: 2 });
  check('DEF-IS-32 unanswered-call rules: invalid values refused, a valid save reloads with the new values, Inside Sales cannot change them',
    badRule.status === 400 && badRetry.status === 400 && okRule.status === 200 && Number((asg1.body.calls || {}).no_answer_retry_hours) === 5 && Number((asg1.body.calls || {}).no_answer_close_after) === 5 && isRule.status === 403,
    `${badRule.status} ${badRetry.status} ${okRule.status} ${J(asg1.body.calls)} ${isRule.status}`);
  const sla0 = await call('GET', '/sa-console/panels/2-7/sla', SA);
  const cfg = sla0.body.config || {};
  const bodyFor = (extra) => ({ enabled: cfg.enabled === true, escalate_on_overdue: cfg.escalate_on_overdue !== false, deadline_hours: cfg.deadline_hours, reminder_minutes_before_deadline: cfg.reminder_minutes_before_deadline || [], ...extra });
  const pBad = await call('PUT', '/settings/lead-first-contact-sla', SA, bodyFor({ max_number_check_pauses: 11 }));
  const pOk = await call('PUT', '/settings/lead-first-contact-sla', SA, bodyFor({ max_number_check_pauses: 0 }));
  const sla1 = await call('GET', '/sa-console/panels/2-7/sla', SA);
  const slaSvc = require('../services/lead-first-contact-sla');
  db.prepare("UPDATE leads SET owner_id=?, status='assigned', assigned_at=? WHERE id='ENQ-C10'").run(SE, Date.now());
  try { slaSvc.startAssignmentCycle('ENQ-C10', SE, Date.now()); } catch (_) { /* cycle may already exist */ }
  try { slaSvc.pauseForNumberCheck('ENQ-C10', SE, Date.now()); } catch (_) { /* refused is the expected outcome */ }
  const refused = db.prepare("SELECT 1 FROM audit_logs WHERE action='first_contact_pause_refused' AND entity_id='ENQ-C10'").get();
  check('DEF-IS-32 wrong-number pause limit: 11 refused, 0 saved and reloaded, and with 0 a wrong-number report does not pause the first-contact clock',
    pBad.status === 400 && pOk.status === 200 && Number((sla1.body.config || {}).max_number_check_pauses) === 0 && !!refused, `${pBad.status} ${pOk.status} ${sla1.body.config && sla1.body.config.max_number_check_pauses} refused=${!!refused}`);
  // Working hours switched on by the Super Admin: the page must say so (the old text was fixed and said 24 x 7).
  const esc0 = cfg.escalation || {};
  const whOn = await call('PUT', '/settings/lead-first-contact-sla', SA, bodyFor({ escalation: { ...esc0, levels: esc0.levels || [], working_hours: { enabled: true, start: '09:30', end: '18:00', days: [1, 2, 3, 4, 5, 6] } } }));
  const slaW = await call('GET', '/sa-console/panels/2-7/sla', SA);
  const whOff = await call('PUT', '/settings/lead-first-contact-sla', SA, bodyFor({ escalation: { ...esc0, levels: esc0.levels || [], working_hours: { enabled: false, start: '09:30', end: '18:00', days: [1, 2, 3, 4, 5, 6] } } }));
  const slaE = await call('GET', '/sa-console/panels/2-7/sla', SA);
  check('DEF-IS-32 the SLA page states the calendar actually in use: working hours when switched on, 24 x 7 when off (not a fixed text)',
    whOn.status === 200 && String(slaW.body.calendar).includes('09:30-18:00') && whOff.status === 200 && /24 x 7/.test(String(slaE.body.calendar)) && !String(slaE.body.calendar).includes('09:30-18:00'),
    `${whOn.status} ${whOn.text.slice(0, 120)} | ${slaW.body.calendar} | ${slaE.body.calendar}`);
  const dSet = await call('PATCH', '/settings/default-lead-sla', SA, { hours: 2 });
  const slaSet = require('../routes/settings').getSlaHours;
  const withDefault = slaSet('IndiaMART', 'VFFS machine');
  const dClr = await call('PATCH', '/settings/default-lead-sla', SA, { hours: '' });
  const afterClear = slaSet('IndiaMART', 'VFFS machine');
  check('DEF-IS-32 the company-wide response time replaces every source time, and can be cleared so each source\'s own time applies again',
    dSet.status === 200 && withDefault === 2 && dClr.status === 200 && dClr.body.default_lead_response_sla_hours === null && afterClear !== 2, `${dSet.status} ${withDefault} ${dClr.status} ${afterClear}`);
  const esc = await call('GET', '/settings/inside-sales-escalation', SA);
  const escCfg = { unknown_state_role: esc.body.unknown_state_role, technical_role: esc.body.technical_role, rules: esc.body.rules };
  const changed = JSON.parse(J(escCfg)); const lv = ((changed.rules || {}).first_contact_overdue || { levels: [{}] }).levels; lv[lv.length - 1].after_minutes = Number(lv[lv.length - 1].after_minutes) + 30;
  const escBad = await call('PUT', '/settings/inside-sales-escalation', SA, changed);
  const escOk = await call('PUT', '/settings/inside-sales-escalation', SA, escCfg);
  check('DEF-IS-32 first-contact overdue escalation has one place (its own ladder): changing it in Exceptions is refused and points there; other rules still save',
    esc.status === 200 && !!esc.body.own_ladder && escBad.status === 400 && /SLA, Reminders/i.test(escBad.body.error || '') && escOk.status === 200, `${esc.status} ${escBad.status} ${escBad.body.error} ${escOk.status}`);
  const notif = await call('GET', '/sa-console/panels/2-7/notifications', SA);
  const types = (notif.body.types || []).map((t) => (typeof t === 'string' ? t : t.type || t.key));
  check('DEF-IS-32 notification list has no duplicate key and no retired notice', notif.status === 200 && types.length > 5 && new Set(types).size === types.length && !types.includes('lead_details_overdue'), `${types.length} unique=${new Set(types).size}`);
  // The master account is the one designated in Setup > Users (Super Admin 2.1), not an e-mail address in the page.
  const me0 = await call('GET', '/auth/me', SA);
  const des = await call('PUT', '/settings/master-account', SA, { user_id: SA });
  const me = await call('GET', '/auth/me', SA); const meIT = await call('GET', '/auth/me', IT);
  const pageJs = fs.readdirSync(path.join(__dirname, '..', 'public', 'js')).filter((f) => f.endsWith('.js')).map((f) => src(`public/js/${f}`)).join('\n');
  check('DEF-IS-32 no hardcoded administrator e-mail: the master account is the one designated in Setup (/auth/me follows it)',
    (me0.body.user || {}).is_master_admin === false && des.status === 200 && (me.body.user || {}).is_master_admin === true && (meIT.body.user || {}).is_master_admin === false
      && !/admin@technopac\.com/.test(pageJs) && !src('public/index.html').includes('superadmin-ui.js'), `${(me0.body.user || {}).is_master_admin} ${des.status} ${(me.body.user || {}).is_master_admin} ${(meIT.body.user || {}).is_master_admin}`);
  // Dropdown lists: change and audited restore appear in the Inside Sales history.
  const dl = await call('GET', '/settings/dropdown-lists', SA);
  const langs = ((dl.body.lists || []).find((l) => l.key === 'languages') || {}).items || [];
  const dSave = await call('PUT', '/settings/dropdown-lists/languages', SA, { items: [...langs.map((i) => ({ value: i.value, label: i.label, active: i.active !== false })), { label: 'Tulu (sample)' }], reason: 'Sample: customers in Mangaluru' });
  const hist = await call('GET', '/settings/dropdown-lists/history?limit=5', SA);
  const change = (hist.body.items || []).find((h) => (h.entity_id || h.list_key || h.key) === 'languages' || /Language/i.test(h.list || h.title || '')) || (hist.body.items || [])[0];
  const restore = change ? await call('POST', `/settings/dropdown-lists/history/${change.id}/restore`, SA, { reason: 'Sample: added by mistake' }) : { status: 0 };
  const act2 = await call('GET', '/sa-console/panels/2-7/activity', SA);
  check('DEF-IS-32 business dropdown change and its audited restore are listed in the Inside Sales audit history',
    dl.status === 200 && langs.length > 0 && dSave.status === 200 && restore.status === 200 && act2.text.includes('Dropdown list change') && act2.text.includes('Dropdown list restored'), `${dSave.status} ${restore.status} ${dSave.text.slice(0, 120)}`);

  // ============================================================================ Batch C follow-up: Action Queue > 100
  const stmt = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at, request_type) VALUES (?,?,?,?, 'Karnataka', 'Hubballi', 'Karnataka', 'Website', 'VFFS machine', 'new', NULL, ?, 'sales')");
  const t0 = Date.now() - 3 * H;
  db.transaction(() => { for (let i = 1; i <= 105; i += 1) stmt.run(`ENQ-DQ${String(i).padStart(3, '0')}`, `Queue Sample ${i}`, `Queue Foods ${i} (sample)`, `98004${String(i).padStart(5, '0')}`, t0 + i * 1000); })();
  const dash = await call('GET', '/enquiry-desk/panel/dashboard', IS);
  const aq = dash.body.action_queue || {};
  check('Batch C follow-up: the Action Queue total counts every pending record (over 100) while 100 rows are shown',
    dash.status === 200 && Number(aq.total) >= 106 && (aq.items || []).length === 100 && Number((aq.counts || {}).unassigned) >= 106, `${dash.status} total=${aq.total} shown=${(aq.items || []).length} ${J(aq.counts)}`);
  const p1 = await call('GET', '/enquiry-desk/panel/action-queue?type=unassigned&offset=0&limit=100', IS);
  const p2 = await call('GET', '/enquiry-desk/panel/action-queue?type=unassigned&offset=100&limit=100', IS);
  const ids1 = new Set((p1.body.items || []).map((r) => String(r.id || r.lead_id || r.entity_id)));
  const ids2 = (p2.body.items || []).map((r) => String(r.id || r.lead_id || r.entity_id));
  check('Batch C follow-up: the full queue pages past 100 (items 101+ reachable, no repeats, same total)',
    p1.status === 200 && p2.status === 200 && ids1.size === 100 && ids2.length === Number(p2.body.filtered_total) - 100 && ids2.length >= 6 && ids2.every((x) => !ids1.has(x)) && p1.body.filtered_total === p2.body.filtered_total,
    `${p1.status} ${p2.status} p1=${ids1.size} p2=${ids2.length} total=${p2.body.filtered_total}`);
  const pSE = await call('GET', '/enquiry-desk/panel/action-queue', SE);
  check('Batch C follow-up: the full queue is for Inside Sales (a Sales Engineer is refused)', [401, 403].includes(pSE.status), `${pSE.status}`);

  // ============================================================================ restart: state survives
  await tb.stopChild(server.child);
  server = await tb.startTestServer({ env: serverEnv });
  const webR = await item('website'); const jdR = await item('justdial');
  const bR = await call('GET', '/it-admin/backups', IT);
  check('Restart: switches, connection evidence and backup check results survive a server / scheduler restart',
    webR.status === 'disabled' && jdR.status === 'failed' && bR.status === 200 && bR.body.failing && bR.body.failing.count >= 1 && (((bR.body.files || []).find((f) => f.file === path.basename(junk)) || {}).verification || {}).state === 'failed',
    `${webR.status} ${jdR.status} ${J(bR.body.failing)}`);
  const swOn = await call('PUT', '/sa-console/integrations/website/switch', SA, { enabled: true, reason: 'Sample: repair finished' });
  const w3 = await call('POST', '/leads/webhook', null, { ...webLead, phone: '9800300203', name: 'Back On (sample)' }, { 'X-Webhook-Secret': LEAD_SECRET });
  check('DEF-IS-32 switched back on: deliveries are captured again', swOn.status === 200 && [200, 201].includes(w3.status), `${swOn.status} ${w3.status}`);
}

run().then(async () => {
  if (server) await tb.stopChild(server.child);
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
}).catch(async (e) => { console.error(e); if (server) await tb.stopChild(server.child); process.exit(1); });
