'use strict';
/**
 * Demo deploy + "today" scenario (1 Dec 2026). Rehearses the Render demo start (scripts/demo-site-start.js, DEMO_SITE=1)
 * on an EMPTY temporary database (never the dev database) and checks, through the API, that the demo shows every newer
 * feature for TEST Sales Engineer: 2 fresh leads assigned today, 2 follow-ups today with the requirement on file,
 * payment follow-ups (instalment due today / promised today), the 3% -> State Head rule, the requirement sheet (TIDS),
 * location sharing on by default, and a clean start-up log.
 */
const fs = require('fs'); const os = require('os'); const path = require('path'); const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-deploycheck-')); const dbPath = path.join(dir, 'demo.db');
const PORT = 5600 + Math.floor(Math.random() * 300); const PW = 'DemoCheck#2026';
const env = { ...process.env, DEMO_SITE: '1', NODE_ENV: 'production', AUTO_BACKUP: 'off', DATABASE_PATH: dbPath, DB_PATH: dbPath, PORT: String(PORT), JWT_SECRET: 'deploy-check-secret-0123456789abcdef', TEST_ACCOUNTS_PASSWORD: PW, SMTP_HOST: '', WA_ACCESS_TOKEN: '', UPLOAD_DIR: path.join(dir, 'uploads') };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let log = '';
  const p = spawn(process.execPath, ['scripts/demo-site-start.js'], { cwd: ROOT, env });
  p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}: ${n}${d ? ' - ' + d : ''}`); };
  try {
    let up = false;
    for (let i = 0; i < 120 && !up; i++) { await sleep(1000); try { const r = await fetch(`http://localhost:${PORT}/`); up = r.status === 200; } catch (_) { /* starting */ } }
    ok('demo site starts on an empty database (schema, test accounts, demo data)', up, up ? '' : log.slice(-800));
    if (!up) return;
    ok('seeding printed no failure', !/seeding failed|Failed:/i.test(log), (log.match(/skipped:[^\n]*/) || [''])[0]);
    const login = await fetch(`http://localhost:${PORT}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'salesengineer@technopac.test', password: PW }) });
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    ok('the TEST Sales Engineer can sign in with TEST_ACCOUNTS_PASSWORD', login.status === 200 && cookie, `${login.status}`);
    const get = async (u) => { const r = await fetch(`http://localhost:${PORT}/api${u}`, { headers: { cookie } }); return { status: r.status, body: await r.json().catch(() => null) }; };
    const leads = await get('/leads'); const L = Array.isArray(leads.body) ? leads.body : (leads.body && leads.body.leads) || [];
    ok('today scenario: 2 fresh leads assigned today', L.filter((l) => /^ENQ-DEMO-T[12]$/.test(l.id)).length === 2);
    ok('today scenario: 2 follow-ups with a call-back today', L.filter((l) => /^ENQ-DEMO-T[34]$/.test(l.id) && l.callback_at).length === 2);
    const req = await get('/requirements/mine');
    ok('the requirement on file shows for the follow-up', req.status === 200 && /coconut/i.test((req.body.summaries || {})['ENQ-DEMO-T3'] || ''), JSON.stringify(req.body).slice(0, 120));
    const col = await get('/collections/mine').catch(() => ({}));
    const pend = await get('/collections/pending');
    ok('payment follow-ups: the two orders with an instalment due / promised today have money to collect', pend.status === 200 && (pend.body.items || []).filter((i) => /ORD-DEMO-T[67]/.test(i.order_id || i.id)).length === 2, `${pend.status} ${col && col.status}`);
    const rule = await get('/quotations/discount-rule?lead_id=ENQ-DEMO-T8');
    ok('discount rule: up to 3%, above it the State Head', rule.status === 200 && rule.body.self_max_pct === 3 && rule.body.approver === 'state_head', JSON.stringify(rule.body).slice(0, 120));
    const q = await get('/quotations/QT-DEMO-T8');
    ok('QT-DEMO-T8 (5%) waits with the State Head', q.status === 200 && q.body.approval_status === 'pending' && q.body.effective_approver_tier === 'state_head', q.body && `${q.body.approval_status} ${q.body.effective_approver_tier}`);
    const sheet = await get('/requirements/lead/ENQ-DEMO-T3/sheet');
    ok('requirement sheet with the TIDS group', sheet.status === 200 && sheet.body.groups.some((g) => /TIDS/.test(g.title)), sheet.body && sheet.body.groups.map((g) => g.title).join(', '));
    const loc = await get('/attendance/location/status');
    ok('location sharing is on by default (consent still asked)', loc.status === 200 && loc.body.enabled === true && loc.body.consent === false, JSON.stringify(loc.body));
    const page = await fetch(`http://localhost:${PORT}/`); const html = await page.text();
    ok('the page loads the new screens (clock, My Day, requirement steps)', /clock-picker\.js/.test(html) && /se-myday-ui\.js/.test(html) && /requirement-ui\.js/.test(html));
    ok('no server error logged during start-up', !/Error:|Unhandled|TypeError/.test(log.replace(/\[demo\][^\n]*/g, '')), (log.match(/.*(Error:|Unhandled|TypeError).*/) || [''])[0].slice(0, 200));
  } catch (e) { ok('harness', false, e.stack); } finally {
    try { p.kill(); } catch (_) {}
    await sleep(1500); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
    console.log(`TOTAL: ${results.length} | PASSED: ${results.filter(Boolean).length} | FAILED: ${results.filter((x) => !x).length}`);
    process.exitCode = results.length && results.every(Boolean) ? 0 : 1;
  }
})();
