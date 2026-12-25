'use strict';

/**
 * 23 Dec 2026 - Inside Sales 2.07 independent audit, Batch B (functional correctness and automation): DEF-IS-06, 07, 09,
 * 10, 11, 12, 13, 15, 16, 24, 27 and 28, the extra automation checks and the Batch A follow-ups (saved RBAC cells,
 * telephony account checks, public dev webhook secret). Isolated database and servers, fictional records, simulated
 * providers (Meta is stubbed in-process), nothing sent outside.
 *
 * Each fix is checked with a positive control on real fictional records (an empty list or a 404 never passes), and the
 * checks that prove a fix are written so that they fail on the code before it (commit 61569ef).
 */
const fs = require('fs'); const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-batch-b', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server; let open;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 400)}` : ''}`); };
const J = (v) => JSON.stringify(v);
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, dealer_id: u.dealer_id || null }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, extraHeaders = {}, base) {
  const headers = { 'X-Change-Reason': 'Automated verification (test data)', ...extraHeaders };
  if (uid) headers.Cookie = `tp_token=${tokenFor(uid)}`;
  if (body) headers['content-type'] = 'application/json';
  const res = await fetch(`${base || server.baseUrl}${route.startsWith('/api') ? '' : '/api'}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let j = null; try { j = JSON.parse(text); } catch (_) { j = null; }
  return { status: res.status, body: j || {}, text };
}
const DAY = 86400000; const HOUR = 3600000; const MIN = 60000;
const LEAD_SECRET = 'batch-b-lead-webhook-secret-41d7a0';
const lead = (id) => db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
const attribution = (leadId) => db.prepare('SELECT * FROM marketing_attribution WHERE lead_id = ?').get(leadId);

/** The two functions of public/js/app.js the Enquiries pill uses, evaluated on their own (no browser). */
function appUrgency() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  const grab = (name) => { const i = src.indexOf(`function ${name}(`); if (i < 0) return ''; let depth = 0; let j = src.indexOf('{', i);
    for (let k = j; k < src.length; k += 1) { if (src[k] === '{') depth += 1; else if (src[k] === '}') { depth -= 1; if (depth === 0) return src.slice(i, k + 1); } } return ''; };
  // eslint-disable-next-line no-new-func
  return new Function(`${grab('leadFirstContactDeadline')}\n${grab('isLeadUrgentOrOverdue')}\nreturn isLeadUrgentOrOverdue;`)();
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const SA = users.admin; const SE = users.seKA;
  const mk = (name, email, tier, state = 'Karnataka', extra = {}) => {
    const id = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,'x','staff',?,?,?,?,1,0,?)")
      .run(name, email, tier, ['crm_admin', 'super_admin'].includes(tier) ? 'all_india' : 'state_wise', ['crm_admin'].includes(tier) ? null : state, ['crm_admin'].includes(tier) ? null : state, now).lastInsertRowid;
    for (const [k, v] of Object.entries(extra)) db.prepare(`UPDATE users SET ${k} = ? WHERE id = ?`).run(v, id);
    return Number(id);
  };
  const IS = mk('Meera Desk (Inside Sales)', 'meera.isb@sample.test', 'inside_sales');
  const IT = mk('Ravi Systems (IT Admin)', 'ravi.itb@sample.test', 'crm_admin');
  const PW = mk('Deepa Sales (new login)', 'deepa.newpw@sample.test', 'sales_engineer', 'Karnataka', { must_change_password: 1 });
  // A Sales Engineer based in Tamil Nadu who ALSO covers Karnataka and speaks Urdu (multi-state coverage).
  const FARAH = mk('Farah Multi-State (SE)', 'farah.se@sample.test', 'sales_engineer', 'Tamil Nadu', { languages: 'English,Urdu,Tamil' });
  require('../services/sales-engineer-coverage').ensureSchema();
  const cov = db.prepare('INSERT OR IGNORE INTO sales_engineer_state_coverage (user_id, state, city, all_cities, created_at) VALUES (?,?,NULL,1,?)');
  cov.run(FARAH, 'Tamil Nadu', now); cov.run(FARAH, 'Karnataka', now);
  if (!db.prepare("SELECT 1 FROM sales_engineer_state_coverage WHERE user_id = ? AND state = 'Karnataka'").get(SE)) cov.run(SE, 'Karnataka', now);
  db.prepare("UPDATE users SET languages = 'English,Kannada' WHERE id = ?").run(SE);
  tb.checkInToday(db, [IS, SE, FARAH]);

  // Fictional dealer for DEF-IS-27
  db.prepare("INSERT INTO dealers (id, name, type, status, state, contact_person, email, phone, assigned_sales_rep_id, created_at) VALUES ('DLR-BB','Sample Gamma Dealers','dealer','active','Karnataka','Gamma Contact','gamma.office@sample.test','9800002001',?,?)").run(SE, now);
  const DLR = Number(db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, dealer_id, is_active, must_change_password, created_at) VALUES ('Sample Gamma Login','gamma.login@sample.test','x','staff','dealer','self_leads_only','Karnataka','Karnataka','DLR-BB',1,0,?)").run(now).lastInsertRowid);

  // ---------------------------------------------------------------------------------------------------- records
  require('../services/intake-workflow').ensureSchema(); // request_type and the intake columns (the server adds them at start too)
  const L = db.prepare(`INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at, assigned_at, sla_hours, sla_deadline, request_type)
    VALUES (?,?,?,?,'Karnataka',?,'Karnataka','Website',?,?,?,?,?,?,?,?)`);
  // DEF-IS-12: one sales enquiry and three non-sales requests in the same state and owner
  L.run('ENQ-BB-SAL', 'Anil Sample', 'Sample Snacks', '9811800101', 'Mysuru', 'VFFS Machine', 'contacted', SE, now - 3 * DAY, now - 3 * DAY, 4, now - 3 * DAY + 4 * HOUR, 'sales');
  L.run('ENQ-BB-REV', 'Bina Sample', 'Sample Rice Mill', '9811800102', 'Mysuru', 'VFFS Machine', 'request_pending', SE, now - 3 * DAY, now - 3 * DAY, 4, null, 'review');
  L.run('ENQ-BB-SVC', 'Chetan Sample', 'Sample Dal Co', '9811800103', 'Mysuru', 'VFFS Machine', 'request_pending', SE, now - 3 * DAY, now - 3 * DAY, 4, null, 'service');
  L.run('ENQ-BB-AMC', 'Divya Sample', 'Sample Oils', '9811800104', 'Mysuru', 'AMC / Service Only', 'request_pending', SE, now - 3 * DAY, now - 3 * DAY, 4, null, 'amc');
  // DEF-IS-10: missed-call records
  L.run('ENQ-BB-MC1', 'Esha Sample', 'Sample Pickles', '9811800201', 'Mysuru', 'VFFS Machine', 'new', SE, now - DAY, now - DAY, 4, now - DAY + 4 * HOUR, 'sales');
  L.run('ENQ-BB-MC2', 'Farooq Sample', 'Sample Masala', '9811800202', 'Mysuru', 'VFFS Machine', 'new', SE, now - DAY, now - DAY, 4, now - DAY + 4 * HOUR, 'sales');
  L.run('ENQ-BB-MC4', 'Gita Sample', 'Sample Papads', '9811800204', 'Mysuru', 'VFFS Machine', 'new', SE, now - DAY, now - DAY, 4, now - DAY + 4 * HOUR, 'sales');
  db.prepare(`INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at, request_type)
    VALUES ('ENQ-BB-TN', 'Hari Sample', 'Sample TN Foods', '9811800203', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'Website', 'VFFS Machine', 'new', ?, ?, 'sales')`).run(users.seTN || SE, now - DAY);
  // DEF-IS-16 / SLA guard: an overdue, never-contacted enquiry owned by the Karnataka engineer
  L.run('ENQ-BB-LNG', 'Imran Sample', 'Sample Bakery', '9811800301', 'Bengaluru', 'VFFS Machine', 'new', SE, now - 6 * HOUR, now - 6 * HOUR, 2, now - 4 * HOUR, 'sales');
  L.run('ENQ-BB-SLA', 'Jaya Sample', 'Sample Sweets', '9811800302', 'Bengaluru', 'VFFS Machine', 'new', SE, now - 6 * HOUR, now - 6 * HOUR, 2, now - 4 * HOUR, 'sales');

  const calls = (() => { try { return db.prepare(`INSERT INTO telephony_calls (id, lead_id, direction, status, caller_number, recipient_number, started_at, answered_at, duration_seconds, salesperson_id, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`); } catch (e) { return null; } })();
  const C = (id, leadId, dir, status, from, to, at, dur = 0, sp = SE) => { try { calls.run(id, leadId, dir, status, from, to, at, dur ? at + 5000 : null, dur, sp, at, at); } catch (e) { console.log('[seed] call', id, e.message); } };
  if (calls) {
    // MC1: missed ("no-answer" as the provider spells it), then ONE failed call-back attempt -> attempted, NOT called back
    C('CALL-BB-1', 'ENQ-BB-MC1', 'inbound', 'no-answer', '9811800201', '08000000000', now - 5 * HOUR);
    C('CALL-BB-2', 'ENQ-BB-MC1', 'outbound', 'failed', '08000000000', '9811800201', now - 4 * HOUR);
    // MC2: missed, then a connected call-back -> called back
    C('CALL-BB-3', 'ENQ-BB-MC2', 'inbound', 'missed', '9811800202', '08000000000', now - 5 * HOUR);
    C('CALL-BB-4', 'ENQ-BB-MC2', 'outbound', 'completed', '08000000000', '9811800202', now - 3 * HOUR, 75);
    // MC4: missed, then the customer got through on a later inbound call -> contact made, not "called back"
    C('CALL-BB-5', 'ENQ-BB-MC4', 'inbound', 'busy', '9811800204', '08000000000', now - 5 * HOUR);
    C('CALL-BB-6', 'ENQ-BB-MC4', 'inbound', 'completed', '9811800204', '08000000000', now - 2 * HOUR, 40);
    // An unknown caller (no enquiry anywhere) and a caller whose enquiry is in Tamil Nadu (outside this desk's scope)
    C('CALL-BB-7', null, 'inbound', 'missed', '9811899999', '08000000000', now - 90 * MIN, 0, SA); // rang through to a desk line, not this Inside Sales user
    C('CALL-BB-8', null, 'inbound', 'canceled', '9811800203', '08000000000', now - 80 * MIN, 0, users.seTN || SA);
  }

  // Batch A follow-up: a saved permission matrix that still holds the OLD Inside Sales service/AMC defaults, next to a
  // deliberate Super Admin choice (AMC View + Edit) that must be kept.
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('rbac_permission_matrix', ?, ?)")
    .run(J({ inside_sales: { service_tickets: ['V', 'C'], amc_management: ['V', 'E'] } }), now);
  db.prepare("DELETE FROM app_settings WHERE key = 'is_service_amc_v1'").run();
  // a run of a job that was cut off by a server stop before this process started
  try { require('../services/automation-monitor').ensureSchema(); } catch (_) { /* ignore */ }
  const STALE_RUN = Number(db.prepare("INSERT INTO automation_job_runs (job_key, trigger, actor_id, started_at, status) VALUES ('lead_sla','schedule',NULL,?,'running')").run(now - 2 * HOUR).lastInsertRowid);

  const ENC = Buffer.alloc(32, 7).toString('base64');
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', LEAD_WEBHOOK_SECRET: LEAD_SECRET, IMAP_ENCRYPTION_KEY: ENC, GOOGLE_ADS_LEAD_KEY: '', META_APP_SECRET: '', META_PAGE_ACCESS_TOKEN: '', META_VERIFY_TOKEN: '' } });

  // ================================================================================================ DEF-IS-06
  const urgent = appUrgency();
  const t = Date.now();
  const odRow = { owner_id: SE, status: 'new', assigned_at: t - 5 * HOUR, sla_hours: 2, sla_deadline: t - 3 * HOUR, first_contacted_at: null };
  check('DEF-IS-06 a never-contacted enquiry 3 h past its first-contact deadline (sla_deadline) counts as overdue (no false "All on track")', urgent(odRow, t) === true);
  check('DEF-IS-06 the deadline worked out from assigned_at + sla_hours (no stored deadline) also counts', urgent({ ...odRow, sla_deadline: null }, t) === true);
  check('DEF-IS-06 control: the same enquiry already contacted is not urgent', urgent({ ...odRow, first_contacted_at: t - 4 * HOUR }, t) === false);
  check('DEF-IS-06 control: an enquiry whose deadline is still ahead is not urgent', urgent({ ...odRow, sla_deadline: t + HOUR, assigned_at: t }, t) === false);

  // ================================================================================================ DEF-IS-07
  const SECRETS = { google_ads_lead_key: 'gads-sample-key-9c1e77ab', meta_app_secret: 'meta-sample-appsecret-55aa', meta_page_access_token: 'EAAsample-page-token-0b9f', meta_verify_token: 'meta-sample-verify-31c2' };
  const saved = await call('PATCH', '/settings/integrations', SA, SECRETS);
  check('DEF-IS-07 Super Admin saves the Google / Meta lead credentials (200, reported as configured)', saved.status === 200 && (saved.body.integrations || {}).google_ads_configured === true && (saved.body.integrations || {}).meta_ads_configured === true && J(saved.body.saved_fields) === J(Object.keys(SECRETS)), J({ s: saved.status, b: saved.body }));
  const st = await call('GET', '/settings', SA);
  const ic = st.body.integration_config || {};
  check('DEF-IS-07 settings show both as configured, masked', ic.google_ads_configured === true && ic.meta_ads_configured === true, J(ic));
  const leak = [saved.text, st.text].some((x) => Object.values(SECRETS).some((s) => String(x).includes(s)));
  const rawCred = (db.prepare("SELECT value FROM app_settings WHERE key = 'integration_credentials'").get() || {}).value || '';
  check('DEF-IS-07 no secret value comes back in any response or sits in plain text in the database', !leak && rawCred && !Object.values(SECRETS).some((s) => rawCred.includes(s)), J({ leak, stored: rawCred ? 'present' : 'missing' }));
  const unknown = await call('PATCH', '/settings/integrations', SA, { google_ads_key_typo: 'x' });
  check('DEF-IS-07 an unknown field is refused by name (no silent 200)', unknown.status === 400 && unknown.body.code === 'UNKNOWN_INTEGRATION_FIELD', J(unknown.body));
  const itTry = await call('PATCH', '/settings/integrations', IT, { google_ads_lead_key: 'it-should-not-save-0001' });
  check('DEF-IS-07 control: the IT Administrator cannot set business integration credentials', itTry.status === 403, itTry.status);
  const gBody = (key, id) => ({ google_key: key, lead_id: id, form_id: 'GF-BB-1', gcl_id: 'gclid-sample-bb-1', user_column_data: [
    { column_id: 'FULL_NAME', string_value: 'Kavitha Sample' }, { column_id: 'PHONE_NUMBER', string_value: '+91 98118 00401' },
    { column_id: 'CITY', string_value: 'Mysuru' }, { column_id: 'REGION', string_value: 'Karnataka' }, { column_id: 'COMPANY_NAME', string_value: 'Sample Agro Foods' }] });
  const gOk = await call('POST', '/api/leads/webhook/google-ads', null, gBody(SECRETS.google_ads_lead_key, 'GL-BB-1'));
  const gBad = await call('POST', '/api/leads/webhook/google-ads', null, gBody('wrong-key-000000', 'GL-BB-2'));
  check('DEF-IS-07 the saved Google key is the one the Google Ads webhook accepts (wrong key refused)', [200, 201].includes(gOk.status) && gBad.status === 401, J({ ok: gOk.status, okb: gOk.body, bad: gBad.status }));
  const mv = await fetch(`${server.baseUrl}/api/leads/webhook/meta?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(SECRETS.meta_verify_token)}&hub.challenge=4711`);
  check('DEF-IS-07 the saved Meta verify token completes the Meta webhook check', mv.status === 200 && (await mv.text()) === '4711', mv.status);

  // ================================================================================================ DEF-IS-09
  const deskIS = await call('GET', '/enquiry-desk', IS);
  const dash = await call('GET', '/enquiry-desk/panel/dashboard', IS);
  const want = { classify: !!deskIS.body.can_classify_requests, escalate: !!deskIS.body.can_escalate, review_duplicates: !!deskIS.body.can_review_duplicates };
  check('DEF-IS-09 Inside Sales dashboard flags match the desk permissions (classify / escalate / duplicates are on for Inside Sales)', dash.status === 200 && J(dash.body.can) === J(want) && want.classify && want.review_duplicates, J({ can: dash.body.can, want, s: dash.status }));

  // ================================================================================================ DEF-IS-10
  const deskMissed = await call('GET', '/enquiry-desk?queue=missed&per_page=50', IS);
  const missed = deskMissed.body.items || [];
  const m = (id) => missed.find((x) => x.id === id) || null;
  check('DEF-IS-10 setup: the desk returns the missed-call queue for Inside Sales', deskMissed.status === 200 && Array.isArray(missed) && missed.length > 0, J({ s: deskMissed.status, n: missed.length, q: deskMissed.body.queue }));
  check('DEF-IS-10 a provider "no-answer" missed call is listed', !!m('CALL-BB-1'), J(missed.map((x) => x.id)));
  check('DEF-IS-10 a FAILED call-back attempt is not "called back": counted as an attempt, still open', m('CALL-BB-1') && m('CALL-BB-1').called_back === false && m('CALL-BB-1').contact_made === false && m('CALL-BB-1').callback_attempts === 1 && m('CALL-BB-1').state === 'attempted', J(m('CALL-BB-1')));
  check('DEF-IS-10 control: a connected call-back closes the missed call', m('CALL-BB-3') && m('CALL-BB-3').called_back === true && m('CALL-BB-3').state === 'called_back', J(m('CALL-BB-3')));
  check('DEF-IS-10 the customer getting through later is contact made (not a call-back)', m('CALL-BB-5') && m('CALL-BB-5').called_back === false && m('CALL-BB-5').contact_made === true && m('CALL-BB-5').state === 'customer_reached_us', J(m('CALL-BB-5')));
  check('DEF-IS-10 an unknown caller (no enquiry) is shown to Inside Sales, marked as unknown', m('CALL-BB-7') && m('CALL-BB-7').unknown_caller === true, J(m('CALL-BB-7')));
  check('DEF-IS-10 a caller whose enquiry is in another state stays hidden from this desk', !m('CALL-BB-8'), J(m('CALL-BB-8')));
  const deskSA = await call('GET', '/enquiry-desk?queue=missed&per_page=50', SA);
  const mSA = (deskSA.body.items || []).find((x) => x.id === 'CALL-BB-8');
  check('DEF-IS-10 control: the Super Admin sees that out-of-state missed call ("canceled" spelling recognised)', !!mSA, J((deskSA.body.items || []).map((x) => x.id)));
  const openCount = missed.filter((x) => !x.contact_made).length;
  check('DEF-IS-10 the "not called back" figure counts only missed calls with no contact made (MC1 and the unknown caller)', deskMissed.body.kpis && deskMissed.body.kpis.missed_not_called_back === openCount && openCount === 2, J({ kpi: deskMissed.body.kpis && deskMissed.body.kpis.missed_not_called_back, openCount }));

  // ================================================================================================ DEF-IS-11 + location auto-fix
  const corr = require('../services/inside-sales-corrections');
  const esc = require('../services/exception-escalation');
  db.prepare(`INSERT INTO leads (id, name, company, phone, state, city, pincode, branch, source, product, status, created_at, request_type)
    VALUES ('ENQ-BB-LOC1','Kiran Sample','Sample Coffee','9811800501','Karnataka','Hubballi','570001','Karnataka','Website','VFFS Machine','new',?, 'sales')`).run(now - 2 * HOUR);
  db.prepare(`INSERT INTO leads (id, name, company, phone, state, city, pincode, branch, source, product, status, created_at, request_type)
    VALUES ('ENQ-BB-LOC2','Lata Sample','Sample Tea','9811800502','Karnataka','Mysuuru','570001','Karnataka','Website','VFFS Machine','new',?, 'sales')`).run(now - 2 * HOUR);
  const fixRun = corr.runLocationAutoFix();
  const fixed2 = fixRun.fixed.find((f) => f.lead_id === 'ENQ-BB-LOC2');
  check('location: the PIN-confirmed misspelling is corrected automatically and routing resumes (an engineer is assigned)', fixed2 && lead('ENQ-BB-LOC2').city === 'Mysuru' && !!lead('ENQ-BB-LOC2').owner_id, J({ fixed2, owner: lead('ENQ-BB-LOC2').owner_id }));
  check('location: the contradicting PIN / city is NOT corrected (ambiguous: left for a person)', !fixRun.fixed.some((f) => f.lead_id === 'ENQ-BB-LOC1') && lead('ENQ-BB-LOC1').city === 'Hubballi' && !lead('ENQ-BB-LOC1').owner_id, J(fixRun.fixed));
  const v1 = db.prepare("SELECT id FROM lead_location_verifications WHERE lead_id = 'ENQ-BB-LOC1' AND status = 'pending'").get();
  const fu = v1 ? corr.requestLocationFollowUp(v1.id, 'Customer to confirm the factory address', db.prepare('SELECT * FROM users WHERE id = ?').get(IS)) : null;
  check('DEF-IS-11 setup: Inside Sales sends the location for further checking', fu && fu.status === 200, J(fu));
  const detected = esc.detect(Date.now()).filter((x) => x.type === 'location_verification' && x.lead_id === 'ENQ-BB-LOC1');
  check('DEF-IS-11 a location sent for further checking stays an open escalation item (not dropped)', detected.length === 1, J(detected));
  const verifiedGone = esc.detect(Date.now()).some((x) => x.type === 'location_verification' && x.lead_id === 'ENQ-BB-LOC2');
  check('DEF-IS-11 control: a verified location is no longer escalated', !verifiedGone);

  // ================================================================================================ DEF-IS-12
  const listSA = await call('GET', '/leads', SA);
  const ids = (Array.isArray(listSA.body) ? listSA.body : (listSA.body.leads || listSA.body.items || [])).map((l) => l.id);
  check('DEF-IS-12 control: the sales enquiry is in the sales list', ids.includes('ENQ-BB-SAL'), J({ s: listSA.status, n: ids.length }));
  check('DEF-IS-12 review / service / AMC requests are not in the sales enquiry list', !ids.includes('ENQ-BB-REV') && !ids.includes('ENQ-BB-SVC') && !ids.includes('ENQ-BB-AMC'), J(ids.filter((x) => /REV|SVC|AMC/.test(x))));
  const listSE = await call('GET', '/leads', SE);
  const idsSE = (Array.isArray(listSE.body) ? listSE.body : (listSE.body.leads || [])).map((l) => l.id);
  check('DEF-IS-12 the Sales Engineer owning them sees only the sales enquiry too', idsSE.includes('ENQ-BB-SAL') && !idsSE.some((x) => /BB-(REV|SVC|AMC)/.test(x)), J(idsSE.filter((x) => /BB-/.test(x))));

  // ================================================================================================ DEF-IS-13
  const rn = await call('POST', '/it-admin/automation/jobs/email_imap/run', SA);
  const runRow = db.prepare("SELECT * FROM automation_job_runs WHERE job_key = 'email_imap' ORDER BY id DESC LIMIT 1").get();
  check('DEF-IS-13 the e-mail (IMAP) pull is a monitored automation job: Run now works and is recorded in the run history', rn.status === 200 && runRow && runRow.trigger === 'manual' && runRow.status === 'success', J({ s: rn.status, b: rn.body, runRow }));
  const jobRow = db.prepare("SELECT * FROM automation_jobs WHERE key = 'email_imap'").get();
  check('DEF-IS-13 the job is registered for the Inside Sales panel with a schedule', jobRow && jobRow.panel === 'inside_sales' && Number(jobRow.interval_ms) > 0, J(jobRow));
  const rnIS = await call('POST', '/it-admin/automation/jobs/email_imap/run', IS);
  check('DEF-IS-13 control: Inside Sales cannot press Run now', rnIS.status === 403, rnIS.status);
  const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  check('DEF-IS-13 no second, unmonitored IMAP timer in server.js', !/runEmailImapPollerSweep/.test(serverSrc));

  // ================================================================================================ DEF-IS-15
  const lists = await call('GET', '/settings/dropdown-lists', SA);
  const lost = (lists.body.lists || []).find((l) => l.key === 'lost_reasons');
  const original = lost ? lost.items.filter((i) => i.active !== false).map((i) => i.label) : [];
  const ch1 = await call('PUT', '/settings/dropdown-lists/lost_reasons', SA, { reason: 'Add a sample reason (test)', items: [...lost.items, { label: 'Sample reason one', active: true }] });
  const afterOne = (await call('GET', '/settings/dropdown-lists', SA)).body.lists.find((l) => l.key === 'lost_reasons').items;
  const ch2 = await call('PUT', '/settings/dropdown-lists/lost_reasons', SA, { reason: 'Add a second sample reason (test)', items: [...afterOne, { label: 'Sample reason two', active: true }] });
  const hist = await call('GET', '/settings/dropdown-lists/history', SA);
  const h1 = (hist.body.items || []).filter((h) => h.list_key === 'lost_reasons').slice(-1)[0] || (hist.body.items || []).find((h) => h.list_key === 'lost_reasons' && /sample reason \(test\)/i.test(h.reason));
  check('DEF-IS-15 setup: two saved changes are in the history with what was there before', ch1.status === 200 && ch2.status === 200 && h1 && Array.isArray(h1.previous_value), J({ c1: ch1.status, c2: ch2.status, h1 }));
  const noReason = h1 ? await call('POST', `/settings/dropdown-lists/history/${h1.id}/restore`, SA, {}, { 'X-Change-Reason': '' }) : { status: 0 };
  const blocked = h1 ? await call('POST', `/settings/dropdown-lists/history/${h1.id}/restore`, SA, { reason: 'Undo the sample reason' }) : { status: 0, body: {} };
  check('DEF-IS-15 restoring an older change never silently overwrites a later change (409 with the later change listed)', blocked.status === 409 && blocked.body.code === 'LATER_CHANGES' && (blocked.body.later_changes || []).length >= 1, J({ s: blocked.status, b: blocked.body, nr: noReason.status }));
  const itRestore = h1 ? await call('POST', `/settings/dropdown-lists/history/${h1.id}/restore`, IT, { reason: 'IT tries a business list', confirm_overwrite: true }) : { status: 0 };
  check('DEF-IS-15 control: the IT Administrator cannot restore a Super Admin business list', itRestore.status === 403, itRestore.status);
  const done = h1 ? await call('POST', `/settings/dropdown-lists/history/${h1.id}/restore`, SA, { reason: 'Undo the sample reasons', confirm_overwrite: true }) : { status: 0 };
  const restoredItems = (await call('GET', '/settings/dropdown-lists', SA)).body.lists.find((l) => l.key === 'lost_reasons').items;
  const activeNow = restoredItems.filter((i) => i.active !== false).map((i) => i.label);
  check('DEF-IS-15 confirmed restore brings back the list as it was (sample options switched off, not deleted)', done.status === 200 && J(activeNow.slice().sort()) === J(original.slice().sort()) && restoredItems.some((i) => i.label === 'Sample reason one' && i.active === false), J({ s: done.status, activeNow, original }));
  const restAudit = db.prepare("SELECT details FROM audit_logs WHERE action = 'dropdown_list_restored' ORDER BY id DESC LIMIT 1").get();
  check('DEF-IS-15 the restore is audited with the reason and the overwritten change', restAudit && /Undo the sample reasons/.test(restAudit.details) && /overwritten_changes/.test(restAudit.details), restAudit && restAudit.details);

  // ================================================================================================ DEF-IS-16
  const lr = require('../services/language-reassignment');
  const picked = lr.selectEmployee(lead('ENQ-BB-LNG'), 'Urdu');
  check('DEF-IS-16 an Urdu enquiry in Karnataka goes to the Urdu-speaking engineer based in Tamil Nadu who covers Karnataka', picked && Number(picked.id) === FARAH, J(picked));
  check('DEF-IS-16 control: nobody is picked for a language no eligible engineer speaks', !lr.selectEmployee(lead('ENQ-BB-LNG'), 'Assamese'));
  const seUser = db.prepare('SELECT * FROM users WHERE id = ?').get(SE);
  const pend = lr.request(seUser, 'ENQ-BB-SLA', 'Assamese', 'Customer speaks only Assamese');
  const told = db.prepare("SELECT user_id FROM notifications WHERE type = 'language_reassignment_pending' AND lead_id = 'ENQ-BB-SLA'").all().map((r) => Number(r.user_id));
  check('DEF-IS-16 a language case nobody can take is a business matter: Super Admin and Inside Sales are told, the IT Administrator is not', pend.status === 202 && told.includes(SA) && told.includes(IS) && !told.includes(IT), J({ pend: pend.status, told, SA, IS, IT }));
  check('DEF-IS-16 the waiting enquiry keeps its owner (no reassignment)', Number(lead('ENQ-BB-SLA').owner_id) === SE);

  // ================================================================================================ DEF-IS-24
  const its = require('../services/it-admin-service');
  require('../routes/audit-log').audit(SA, 'lead_updated', 'lead', 'ENQ-BB-SAL', { field: 'company' });
  const rc = its.recordCheck('ENQ-BB-SAL');
  check('DEF-IS-24 IT record check lists the recent actions on the record (who and what)', rc.status === 200 && (rc.body.recent_actions || []).some((a) => a.action === 'lead_updated' && Number(a.actor_id) === SA), J(rc.body.recent_actions));
  check('DEF-IS-24 IT record check never shows the audit details (customer data)', !(rc.body.recent_actions || []).some((a) => 'details' in a));
  require('../routes/audit-log').audit(SA, 'settings_changed', 'app_settings', 'sample_setting', { key: 'sample_setting' });
  const tl = its.getTechnicalLogs({ action: 'settings_changed' });
  check('DEF-IS-24 IT technical logs find settings changes (settings_changed)', Number(tl.total) >= 1, J({ total: tl.total }));
  const otherJob = db.prepare("SELECT key FROM automation_jobs WHERE panel <> 'inside_sales' ORDER BY key LIMIT 1").get();
  db.prepare("INSERT INTO automation_job_runs (job_key, trigger, started_at, finished_at, status, error) VALUES ('email_imap','schedule',?,?,'failed','Sample IMAP login failure')").run(now - MIN, now - MIN);
  if (otherJob) db.prepare("INSERT INTO automation_job_runs (job_key, trigger, started_at, finished_at, status, error) VALUES (?,'schedule',?,?,'failed','Sample other-panel failure')").run(otherJob.key, now - MIN, now - MIN);
  const p27 = await call('GET', '/it-admin/automation/panels/2-7', IT);
  const errs = p27.body.errors || [];
  check('DEF-IS-24 the Inside Sales (2.7) error log shows its own failures only', p27.status === 200 && errs.some((e) => e.job_key === 'email_imap') && !errs.some((e) => otherJob && e.job_key === otherJob.key), J({ s: p27.status, keys: errs.map((e) => e.job_key), other: otherJob }));
  const itJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'it-admin.js'), 'utf8');
  check('DEF-IS-24 no dead "Manage Credentials" button on the IT page', !/Manage Credentials/.test(itJs));

  // ================================================================================================ DEF-IS-27
  const intake = require('../services/intake-workflow');
  const k = (text, product) => intake.classify({ text, product }).type;
  check('DEF-IS-27 "spare parts" / "machine stopped" / "error code" / "overhaul" / "troubleshoot" read as service (same as the WhatsApp / e-mail classifier)',
    k('Need spare parts for our sealing unit') === 'service' && k('Our machine stopped since morning') === 'service' && k('Panel shows error code E-14') === 'service' && k('Please overhaul the old line') === 'service' && k('Can someone troubleshoot the heater') === 'service',
    J(['Need spare parts', 'machine stopped', 'error code', 'overhaul', 'troubleshoot'].map((x) => k(x))));
  check('DEF-IS-27 control: a purchase question that mentions warranty stays a sales enquiry', k('What warranty do you give on a new VFFS machine?', 'VFFS Machine') === 'sales');
  const dBase = { name: 'Lokesh Sample', company: 'Sample Dealer Customer', email: 'lokesh@sample.test', city: 'Mysuru', state: 'Karnataka', product_category: 'VFFS', quantity: 1 };
  const dSales = await call('POST', '/dealer-portal/enquiries', DLR, { ...dBase, phone: '9822300001', description: 'Needs a pouch packing line for 1 kg rice packs' });
  const dsLead = dSales.body.id ? lead(dSales.body.id) : null;
  check('DEF-IS-27 control: a dealer sales enquiry stays sales (Dealer workflow unchanged)', dSales.status === 201 && dsLead && dsLead.request_type === 'sales' && dsLead.dealer_id === 'DLR-BB', J({ s: dSales.status, b: dSales.body, rt: dsLead && dsLead.request_type }));
  const dSvc = await call('POST', '/dealer-portal/enquiries', DLR, { ...dBase, phone: '9822300002', name: 'Mohan Sample', email: 'mohan@sample.test', company: 'Sample Broken Line Co', description: 'Customer machine broken down, needs spare parts and a technician' });
  const dvLead = dSvc.body.id ? lead(dSvc.body.id) : null;
  check('DEF-IS-27 a dealer enquiry that reads like a service request goes to "Request type to confirm", not to a Sales Engineer and not away from the dealer', dSvc.status === 201 && dvLead && dvLead.request_type === 'review' && dvLead.status === 'request_pending' && !dvLead.owner_id && dvLead.dealer_id === 'DLR-BB', J({ s: dSvc.status, b: dSvc.body, l: dvLead && { rt: dvLead.request_type, st: dvLead.status, o: dvLead.owner_id } }));
  const dView = dSvc.body.id ? await call('GET', `/dealer-portal/enquiries/${dSvc.body.id}`, DLR) : { status: 0, text: '' };
  check('DEF-IS-27 the dealer still sees that enquiry (on hold with Technopac)', dView.status === 200 && /hold/i.test(dView.text), J({ s: dView.status }));

  // ================================================================================================ DEF-IS-28
  const failures = require('../services/enquiry-capture-failures');
  const auto = require('../services/capture-auto-retry');
  const ageRow = (id, ms) => db.prepare('UPDATE enquiry_capture_failures SET created_at = ?, last_attempt_at = NULL WHERE id = ?').run(Date.now() - ms, id);
  const f1 = failures.recordFailure({ source: 'Website', reason: 'ETIMEDOUT', payload: { external_lead_id: 'WEB-BB-1', name: 'Manoj Sample', company: 'Sample Flour Mill', phone: '9822400001', state: 'Karnataka', city: 'Mysuru', product: 'VFFS Machine',
    utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'sample-vffs-dec', gclid: 'gclid-sample-bb-2' } }).id;
  ageRow(f1, 10 * MIN);
  const adLeads = require('../services/ad-lead-connectors'); const realFetch = adLeads.fetchMetaLead;
  adLeads.fetchMetaLead = async (id) => ({ ok: true, lead: { id, form_id: 'MF-BB-1', ad_id: 'MA-BB-1', campaign_id: 'MC-BB-1', campaign_name: 'Sample Meta Campaign', platform: 'fb',
    field_data: [{ name: 'full_name', values: ['Nisha Sample'] }, { name: 'phone_number', values: ['+919822400002'] }, { name: 'city', values: ['Mysuru'] }, { name: 'state', values: ['Karnataka'] }, { name: 'company_name', values: ['Sample Ghee Co'] }] } });
  const f2 = failures.recordFailure({ source: 'Meta Lead Ads', reason: 'Meta lead could not be read: fetch failed', payload: adLeads.metaPendingPayload({ leadgen_id: 'LG-BB-1', form_id: 'MF-BB-1', ad_id: 'MA-BB-1' }) }).id;
  ageRow(f2, 10 * MIN);
  await auto.runSweep(Date.now());
  adLeads.fetchMetaLead = realFetch;
  const r1 = db.prepare('SELECT * FROM enquiry_capture_failures WHERE id = ?').get(f1); const r2 = db.prepare('SELECT * FROM enquiry_capture_failures WHERE id = ?').get(f2);
  const a1 = r1.resolved_lead_id ? attribution(r1.resolved_lead_id) : null; const a2 = r2.resolved_lead_id ? attribution(r2.resolved_lead_id) : null;
  check('DEF-IS-28 setup: both failed captures are recovered by the automatic retry', r1.status === 'resolved' && r2.status === 'resolved', J({ r1: [r1.status, r1.failure_reason], r2: [r2.status, r2.failure_reason] }));
  check('DEF-IS-28 the website enquiry recovered by automatic retry keeps its UTM / click attribution', a1 && a1.utm_campaign === 'sample-vffs-dec' && a1.gclid === 'gclid-sample-bb-2', J(a1));
  check('DEF-IS-28 the Meta lead recovered after a failed fetch keeps its form / ad / campaign attribution', a2 && a2.lead_form_id === 'MF-BB-1' && a2.external_ad_id === 'MA-BB-1' && a2.external_campaign_id === 'MC-BB-1', J(a2));
  const f3 = failures.recordFailure({ source: 'IndiaMART', reason: 'phone number is not valid', payload: { external_lead_id: 'IM-BB-1', name: 'Om Sample', company: 'Sample Jaggery', phone: '12345', state: 'Karnataka', city: 'Mysuru', product: 'VFFS Machine', utm_source: 'indiamart', utm_campaign: 'sample-im-dec' } }).id;
  const man = await call('POST', `/enquiry-desk/failed-captures/${f3}/retry`, IS, { payload: { phone: '9822400003' } });
  const r3 = db.prepare('SELECT * FROM enquiry_capture_failures WHERE id = ?').get(f3);
  const a3 = r3.resolved_lead_id ? attribution(r3.resolved_lead_id) : null;
  check('DEF-IS-28 a capture corrected and retried by Inside Sales keeps its attribution', man.status === 200 && r3.status === 'resolved' && a3 && a3.utm_campaign === 'sample-im-dec', J({ s: man.status, b: man.body, a3 }));
  const gLead = db.prepare("SELECT id FROM leads WHERE external_lead_id = 'GL-BB-1'").get();
  check('DEF-IS-28 control: the direct Google Ads capture is attributed too (form id / click id)', gLead && attribution(gLead.id) && attribution(gLead.id).gclid === 'gclid-sample-bb-1', J(gLead && attribution(gLead.id)));

  // ================================================================================================ automation checks
  const f4 = failures.recordFailure({ source: 'Meta Lead Ads', reason: 'Meta lead could not be read: fetch failed', payload: adLeads.metaPendingPayload({ leadgen_id: 'LG-BB-2', form_id: 'MF-BB-2' }) }).id;
  db.prepare("UPDATE enquiry_capture_failures SET attempts = 4, status = 'pending', last_attempt_at = ? WHERE id = ?").run(Date.now() - 5 * HOUR, f4);
  const sw = await auto.runSweep(Date.now());
  const r4 = db.prepare('SELECT * FROM enquiry_capture_failures WHERE id = ?').get(f4);
  check('automation: a Meta retry record with its attempts used up is closed as failed with the reason (not stuck as pending)', r4.status === 'failed' && r4.attempts === 4 && /used up/i.test(r4.failure_reason || ''), J({ s: r4.status, a: r4.attempts, r: r4.failure_reason, sw }));
  const sw2 = await auto.runSweep(Date.now());
  check('automation: the next sweep does not touch it again (no extra attempt, not counted again)', db.prepare('SELECT attempts FROM enquiry_capture_failures WHERE id = ?').get(f4).attempts === 4 && sw2.gave_up === 0, J(sw2));
  const stale = db.prepare('SELECT * FROM automation_job_runs WHERE id = ?').get(STALE_RUN);
  check('automation: a job run cut off by a server stop is closed as interrupted when the server starts (not "running" for ever)', stale && stale.status === 'interrupted' && stale.finished_at, J(stale));
  // SLA breach: alerts only, never an automatic move unless the Super Admin switched that on (default off)
  const sla = require('../services/lead-first-contact-sla');
  check('automation: "move after the first-contact deadline" is off by default', sla.getConfig().auto_move_on_overdue === false);
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('lead_first_contact_sla_config', ?, ?)").run(J({ ...sla.getConfig(), enabled: true, auto_move_on_overdue: false }), Date.now());
  const before = lead('ENQ-BB-LNG');
  require('../routes/leads').runSlaBreachSweep();
  const after = lead('ENQ-BB-LNG');
  check('automation: an SLA breach alone never reassigns; owner, assignment time, deadline and creation time are kept', Number(after.owner_id) === SE && after.assigned_at === before.assigned_at && after.sla_deadline === before.sla_deadline && after.created_at === before.created_at,
    J({ before: [before.owner_id, before.assigned_at, before.sla_deadline], after: [after.owner_id, after.assigned_at, after.sla_deadline] }));

  // ================================================================================================ Batch A follow-ups
  const rb = await call('GET', '/settings/rbac-matrix', SA);
  const isRow = (rb.body.matrix || {}).inside_sales || {};
  check('follow-up: the saved matrix loses the OLD Inside Sales Service tickets default (View + Create)', Array.isArray(isRow.service_tickets) && isRow.service_tickets.length === 0, J(isRow.service_tickets));
  check('follow-up: a deliberate Super Admin grant on the saved matrix is kept (AMC View + Edit)', J(isRow.amc_management) === J(['V', 'E']), J(isRow.amc_management));
  const tPw = await call('GET', '/telephony/status', PW);
  const tOk = await call('GET', '/telephony/status', SE);
  check('follow-up: a login that must change its password cannot use the telephony APIs (same rule as every API)', tPw.status === 403 && tPw.body.code === 'PASSWORD_CHANGE_REQUIRED', J({ s: tPw.status, b: tPw.body }));
  check('follow-up: control: a normal Sales Engineer login uses the telephony status API', tOk.status === 200, tOk.status);
  const twh = await call('POST', '/telephony/webhook', null, { CallSid: 'sample-bb' });
  check('follow-up: the provider telephony webhook is still reachable without a login (its own secret check answers)', twh.status !== 401 && twh.status !== 403 ? true : !/Authentication|login/i.test(twh.text), J({ s: twh.status, t: twh.text.slice(0, 120) }));
  // A server started without NODE_ENV (a staging / demo copy) and without its own secret must refuse the public dev secret.
  open = await tb.startTestServer({ env: { NODE_ENV: '', LEAD_WEBHOOK_SECRET: '', SMTP_HOST: '', WA_ACCESS_TOKEN: '', JWT_SECRET: 'batch-b-staging-jwt-secret-8e1f', IMAP_ENCRYPTION_KEY: ENC } });
  const devLead = { name: 'Pooja Sample', phone: '9822400009', state: 'Karnataka', city: 'Mysuru', product: 'VFFS Machine', source: 'Website' };
  const dev = await call('POST', '/api/leads/webhook', null, devLead, { 'X-Webhook-Secret': 'technopac-webhook-dev-secret-change-me' }, open.baseUrl);
  check('follow-up: the public dev webhook secret is refused on a server without NODE_ENV and without its own secret', [401, 403, 503].includes(dev.status) && !db.prepare("SELECT 1 FROM leads WHERE phone LIKE '%9822400009'").get(), J({ s: dev.status, b: dev.body }));
  const own = await call('POST', '/api/leads/webhook', null, { ...devLead, name: 'Pooja Sample 2', phone: '9822400010' }, { 'X-Webhook-Secret': LEAD_SECRET });
  check('follow-up: control: the test server with its own secret accepts a website enquiry', [200, 201].includes(own.status), J({ s: own.status, b: own.body }));

  const failed = results.filter((x) => !x).length;
  console.log(`\nTOTAL: ${results.length} | PASSED: ${results.length - failed} | FAILED: ${failed}`);
  return failed;
}

run().then(async (failed) => { if (server) await server.stop(); if (open) await open.stop(); process.exit(failed ? 1 : 0); })
  .catch(async (e) => { console.error(e); if (server) await server.stop().catch(() => {}); if (open) await open.stop().catch(() => {}); process.exit(1); });
