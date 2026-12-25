'use strict';

/**
 * 24 Dec 2026 - Bharat Mart merge review (developer branch 946754d merged into work/panels-2026-12). Proves the three
 * fixes made on top of it, and that Inside Sales sees the enquiry with the usual state rule:
 *   1. the seller allowlist is required (no allowlist: 503, kept in the failed-capture queue, status card "Not configured"),
 *      and every seller value sent must be on its list;
 *   2. created_at is the CRM's receive time; Bharat Mart's time is kept in the reference note;
 *   3. every different UPDATED / CANCELLED is kept with its details; the same one delivered again is not added twice.
 * Isolated database and servers, fictional enquiries and sellers, nothing sent outside. Checks 1-3 fail on 946754d.
 */
const tb = require('./_bootstrap');
const SECRET_NOW = 'bm-review-sample-webhook-secret-0001';
const SELLER_ID = 'bm-review-seller-001';
const SELLER_EMAIL = 'seller.review@example.invalid';
const BASE_ENV = { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', LEAD_WEBHOOK_SECRET: SECRET_NOW };
const ENV = { ...BASE_ENV, BHARAT_MART_ALLOWED_SELLER_IDS: SELLER_ID, BHARAT_MART_ALLOWED_SELLER_EMAILS: SELLER_EMAIL };
tb.setup({ name: 'bharatmart-merge-review', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { seed } = require('./_inside-sales-batch-c-seed');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 400)}` : ''}`); };
const J = (v) => JSON.stringify(v);
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, extraHeaders = {}) {
  const headers = { 'X-Change-Reason': 'Automated verification (test data)', ...extraHeaders };
  if (uid) headers.Cookie = `tp_token=${tokenFor(uid)}`;
  if (body) headers['content-type'] = 'application/json';
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let j = null; try { j = JSON.parse(text); } catch (_) { j = null; }
  return { status: res.status, body: j || {}, text };
}
const hook = (body) => call('POST', '/leads/webhook', null, body, { 'X-Webhook-Secret': SECRET_NOW });
const leadCount = () => db.prepare('SELECT COUNT(*) n FROM leads').get().n;
const byExt = (enq, seller = SELLER_ID) => db.prepare('SELECT * FROM leads WHERE external_lead_id = ?').get(`bharatmart:${seller}:${enq}`);
let n = 0;
const enquiry = (over = {}) => { n++; return {
  source: 'Bharat Mart', event_type: 'NEW', seller_id: SELLER_ID, seller_email: SELLER_EMAIL, enquiry_id: `BM-REVIEW-${100 + n}`,
  name: 'Review Sample Buyer', phone: `+91990011${String(1000 + n).slice(-4)}`, email: `review${n}@example.invalid`, company: 'Review Sample Packers',
  city: 'Coimbatore', state: 'Tamil Nadu', pincode: '641035', product: 'VFFS Servo Auger 60 PPM', requirement: 'Sample requirement (test data)',
  enquiry_timestamp: '2026-12-20T10:00:00+05:30', is_test: true, ...over }; };

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const S = seed(db, users); const { IS } = S; const SA = users.admin;

  // ------------------------------------------------------------------ 1. allowlist required (server without one)
  server = await tb.startTestServer({ env: BASE_ENV });
  const before = leadCount();
  const failedBefore = db.prepare("SELECT COUNT(*) n FROM enquiry_capture_failures WHERE source LIKE 'Bharat%'").get().n;
  const noList = await hook(enquiry({ enquiry_id: 'BM-REVIEW-NOLIST' }));
  const failedAfter = db.prepare("SELECT COUNT(*) n FROM enquiry_capture_failures WHERE source LIKE 'Bharat%'").get().n;
  const web = await hook({ name: 'Web Sample', phone: '9800500091', company: 'Web Foods (sample)', state: 'Karnataka', city: 'Bengaluru', product: 'VFFS machine', source: 'Website' });
  check('1a no seller allowlist: Bharat Mart refused (503, no enquiry); the website form still works (201)',
    noList.status === 503 && /allowlist/i.test(noList.body.error || '') && web.status === 201 && leadCount() === before + 1, `${noList.status} ${J(noList.body)} web=${web.status}`);
  check('1b the refused enquiry waits in the failed-capture queue (not lost)', failedAfter === failedBefore + 1, `${failedBefore} -> ${failedAfter}`);
  const card = ((await call('GET', '/sa-console/integrations', SA)).body.items || []).find((i) => i.key === 'bharat_mart') || {};
  check('1c status card without the allowlist: "Not configured", naming the allowlist', card.status === 'not_configured' && /allowlist/i.test(J(card.missing)), J(card).slice(0, 300));
  await server.stop();

  server = await tb.startTestServer({ env: ENV });
  const n0 = leadCount();
  const mixed = await hook(enquiry({ seller_id: 'UNKNOWN-SELLER-ID' }));
  const wrongEmail = await hook(enquiry({ seller_email: 'someone.else@example.invalid' }));
  check('1d every seller value sent must be approved: approved e-mail + unknown id, or approved id + other e-mail, is refused (403)',
    mixed.status === 403 && wrongEmail.status === 403 && leadCount() === n0, `${mixed.status} ${wrongEmail.status}`);
  const idOnly = await hook(enquiry({ seller_email: undefined }));
  const emailOnly = await hook(enquiry({ seller_id: undefined }));
  check('1e approved id alone, or approved e-mail alone, is accepted (201)', idOnly.status === 201 && emailOnly.status === 201, `${idOnly.status} ${emailOnly.status}`);

  // ------------------------------------------------------------------ 2. created_at = receive time
  const t0 = Date.now();
  const oldBody = enquiry({ enquiry_id: 'BM-REVIEW-OLD', enquiry_timestamp: '2026-12-01T09:00:00+05:30' });
  const old = await hook(oldBody);
  const future = await hook(enquiry({ enquiry_id: 'BM-REVIEW-FUTURE', enquiry_timestamp: '2027-06-01T09:00:00+05:30' }));
  const t1 = Date.now();
  const L = byExt('BM-REVIEW-OLD') || {}; const F = byExt('BM-REVIEW-FUTURE') || {};
  check('2a an old or future Bharat Mart time does not change when the CRM received the enquiry (created_at = now)',
    old.status === 201 && future.status === 201 && L.created_at >= t0 && L.created_at <= t1 && F.created_at >= t0 && F.created_at <= t1, J([L.created_at, F.created_at, t0, t1]));
  check('2b Bharat Mart\'s own time is kept in the reference note', /Enquiry time \(Bharat Mart\): 2026-12-01T09:00:00\+05:30/.test(L.notes || '') && /TEST_ENQUIRY: true/.test(L.notes || ''), (L.notes || '').slice(0, 300));

  // ------------------------------------------------------------------ 3. updates keep their details (same contact details as the enquiry)
  const u1 = await hook(({ ...oldBody, event_type: 'UPDATED', status_update: 'RESPONDED', requirement: 'Now 2 machines (sample)' }));
  const u2 = await hook(({ ...oldBody, event_type: 'UPDATED', status_update: 'RESPONDED', requirement: 'Now 3 machines with printer (sample)' }));
  const u2again = await hook(({ ...oldBody, event_type: 'UPDATED', status_update: 'RESPONDED', requirement: 'Now 3 machines with printer (sample)' }));
  const c1 = await hook(({ ...oldBody, event_type: 'CANCELLED', reason: 'Buyer bought elsewhere (sample)' }));
  const L2 = byExt('BM-REVIEW-OLD') || {}; const notes = String(L2.notes || '');
  const count = (re) => (notes.match(re) || []).length;
  check('3a two different updates are both kept, each with its details', u1.status === 200 && u2.status === 200 && u1.body.updated === true && /Now 2 machines/.test(notes) && /Now 3 machines with printer/.test(notes) && count(/\[Bharat Mart UPDATED: RESPONDED\]/g) === 2, notes.slice(-500));
  check('3b the same update delivered again is not added twice (200, still one enquiry)', u2again.status === 200 && count(/Now 3 machines with printer/g) === 1 && db.prepare("SELECT COUNT(*) n FROM leads WHERE external_lead_id = ?").get(`bharatmart:${SELLER_ID}:BM-REVIEW-OLD`).n === 1, String(count(/Now 3 machines with printer/g)));
  check('3c CANCELLED is noted with its reason', c1.status === 200 && /\[Bharat Mart CANCELLED: Buyer bought elsewhere \(sample\)\]/.test(notes) && /Reason: Buyer bought elsewhere/.test(notes), notes.slice(-300));
  check('3d updates never overwrite the customer details', L2.phone === L.phone && L2.name === L.name && L2.requirement === L.requirement, J([L.phone, L2.phone]));

  // ------------------------------------------------------------------ Inside Sales sees it, state rule kept
  const isRow = db.prepare('SELECT * FROM users WHERE id = ?').get(IS);
  const cols = Object.keys(isRow).filter((c) => c !== 'id');
  const tnRow = { ...isRow, employee_code: null, email: 'is.tamilnadu@bm-review.test', name: 'Inside Sales Tamil Nadu (sample)', state: 'Tamil Nadu', branch: 'Tamil Nadu' };
  const IS_TN = db.prepare(`INSERT INTO users (${cols.join(',')}) VALUES (${cols.map((c) => '@' + c).join(',')})`).run(Object.fromEntries(cols.map((c) => [c, tnRow[c]]))).lastInsertRowid;
  tb.checkInToday(db, [IS_TN]);
  const url = `/enquiry-desk?queue=${L.owner_id ? 'new' : 'unassigned'}&search=${encodeURIComponent(L.id)}`;
  const ka = await call('GET', url, IS); const tn = await call('GET', url, IS_TN);
  const row = (tn.body.items || []).find((r) => r.id === L.id) || null;
  check('Tamil Nadu Inside Sales sees the enquiry on the Enquiry Desk with source "Bharat Mart"; the Karnataka one does not',
    tn.status === 200 && row && row.source === 'Bharat Mart' && ka.status === 200 && !(ka.body.items || []).some((r) => r.id === L.id), `${tn.status} ${J(row).slice(0, 200)} ka=${ka.body.total}`);
}

run().then(async () => {
  if (server) await server.stop();
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  process.exit(passed === results.length && results.length > 0 ? 0 : 1);
}).catch(async (e) => {
  console.error(e);
  if (server) await server.stop();
  process.exit(1);
});
