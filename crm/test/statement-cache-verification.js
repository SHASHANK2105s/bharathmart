'use strict';
/**
 * Statement reuse + db.memo (db/statement-cache.js) and the start-up branch back-fill lock (db/index.js), 21 Dec 2026,
 * system acceptance. Isolated fictional database only.
 *
 *   C  a remembered answer is never served after a change: own writes, db.exec, transactions (also rolled back), writes by
 *      another process, permission changes made through the Super Admin screen, settings / branches / payment rules, and
 *      500 random reads and writes compared with a fresh query each time.
 *   L  several processes opening the same database at the same moment while another keeps writing all start (the start-up
 *      back-fill takes the write lock first: BEGIN IMMEDIATE), and the reason for the fix is shown on plain SQLite.
 */
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'statement-cache', isolate: true });
const { db, users } = tb.initIsolatedDb();
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const { SECRET } = require('../middleware/auth');

const ROOT = path.resolve(__dirname, '..');
const DB_FILE = process.env.TEST_DB_PATH;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tick = () => new Promise((r) => setImmediate(r));
function runNode(code, env = {}) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, ['-e', code], { cwd: ROOT, env: { ...process.env, ...env, SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
    let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    c.on('exit', (code2) => resolve({ code: code2, out }));
  });
}

(async () => {
  let server;
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    db.exec('CREATE TABLE IF NOT EXISTS cache_probe (id INTEGER PRIMARY KEY, v INTEGER)');
    db.prepare('INSERT INTO cache_probe (id, v) VALUES (1, 0)').run();
    const read = () => db.prepare('SELECT v FROM cache_probe WHERE id = 1').get().v;
    let calls = 0; const memoRead = () => db.memo('probe', () => { calls += 1; return read(); });

    // C1 own write
    await tick(); calls = 0; memoRead(); memoRead();
    const kept = calls === 1;
    db.prepare('UPDATE cache_probe SET v = 1 WHERE id = 1').run();
    check('C1 an answer is remembered between writes and dropped by the next write', kept && memoRead() === 1 && calls === 2, `calls=${calls}`);

    // C2 db.exec
    memoRead(); db.exec('UPDATE cache_probe SET v = 2 WHERE id = 1');
    check('C2 a change through db.exec drops remembered answers', memoRead() === 2);

    // C3 transactions: nothing remembered inside; a rolled-back change is never served
    let insideFresh = true;
    db.transaction(() => {
      db.prepare('UPDATE cache_probe SET v = 3 WHERE id = 1').run();
      insideFresh = memoRead() === 3;
      db.prepare('UPDATE cache_probe SET v = 4 WHERE id = 1').run();
      insideFresh = insideFresh && memoRead() === 4;
    })();
    const afterCommit = memoRead();
    try { db.transaction(() => { db.prepare('UPDATE cache_probe SET v = 99 WHERE id = 1').run(); memoRead(); throw new Error('undo'); })(); } catch (_) {}
    check('C3 inside a transaction every answer is fresh; after a commit the new value, after a rollback never the undone one', insideFresh && afterCommit === 4 && memoRead() === 4 && read() === 4, `after rollback ${memoRead()}`);

    // C4 another process writes the same file
    memoRead();
    const other = await runNode(`const D=require('better-sqlite3');const d=new D(process.env.TEST_DB_PATH);d.pragma('busy_timeout=5000');d.prepare('UPDATE cache_probe SET v=5 WHERE id=1').run();`);
    await tick();
    check('C4 a change made by another process is seen at once (data_version)', other.code === 0 && memoRead() === 5, other.out.slice(0, 200));

    // C5 concurrent transaction in another process: only committed data is served, the commit is seen right after
    memoRead();
    const holder = spawn(process.execPath, ['-e', `const D=require('better-sqlite3');const d=new D(process.env.TEST_DB_PATH);d.pragma('busy_timeout=5000');
      d.exec('BEGIN IMMEDIATE');d.prepare('UPDATE cache_probe SET v=6 WHERE id=1').run();process.stdout.write('HELD\\n');
      process.stdin.once('data',()=>{d.exec('COMMIT');process.stdout.write('DONE\\n');setTimeout(()=>process.exit(0),50);});`], { cwd: ROOT, env: process.env, stdio: ['pipe', 'pipe', 'inherit'] });
    let hOut = ''; holder.stdout.on('data', (d) => { hOut += d; });
    for (let i = 0; i < 200 && !/HELD/.test(hOut); i++) await new Promise((r) => setTimeout(r, 50));
    await tick(); const during = memoRead();
    holder.stdin.write('go\n');
    for (let i = 0; i < 200 && !/DONE/.test(hOut); i++) await new Promise((r) => setTimeout(r, 50));
    await tick(); const afterOther = memoRead();
    check('C5 while another process holds an uncommitted change the committed value is served; its commit is seen at once', during === 5 && afterOther === 6, `during=${during} after=${afterOther}`);

    // C6 permission changes through the Super Admin screen (server process) take effect at once, in both processes
    const now = Date.now();
    const shId = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at)
      VALUES ('Cache Sales Head', 'cache.sh@technopac.test', 'x', 'staff', 'sales_head', 'all_india', 'Karnataka', 'Karnataka', 1, 0, 'Active', ?)`).run(now).lastInsertRowid;
    const tok = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
    server = await tb.startTestServer();
    const call = async (method, url, uid, body) => { const r = await fetch(server.baseUrl + url, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tok(uid)}` }, body: body ? JSON.stringify(body) : undefined }); let b = null; try { b = await r.json(); } catch (_) {} return { status: r.status, body: b }; };
    const rbac = require('../services/rbac-discount-engine');
    const sh = db.prepare('SELECT * FROM users WHERE id = ?').get(shId);
    const s0 = (await call('GET', '/api/settings/price-list', shId)).status;
    const p0 = rbac.checkModulePermission(sh, 'price_list_margins', 'V');
    const off = await call('PATCH', '/api/admin/control-centre/permissions', users.admin, { tier: 'sales_head', module_key: 'price_list_margins', actions: [], reason: 'Cache test: remove view', confirmed: true });
    const s1 = (await call('GET', '/api/settings/price-list', shId)).status;
    await tick(); const p1 = rbac.checkModulePermission(sh, 'price_list_margins', 'V');
    const on = await call('PATCH', '/api/admin/control-centre/permissions', users.admin, { tier: 'sales_head', module_key: 'price_list_margins', actions: ['V'], reason: 'Cache test: give view back', confirmed: true });
    const s2 = (await call('GET', '/api/settings/price-list', shId)).status;
    await tick(); const p2 = rbac.checkModulePermission(sh, 'price_list_margins', 'V');
    check('C6 a permission removed on the Super Admin screen is refused on the very next request (server and other processes); given back, allowed again',
      s0 === 200 && p0 === true && off.status === 200 && s1 === 403 && p1 === false && on.status === 200 && s2 === 200 && p2 === true, JSON.stringify({ s0, p0, off: off.status, s1, p1, on: on.status, s2, p2 }));

    // C7 a direct change of the stored matrix by another process (a script) is seen by the server at once
    const script = await runNode(`const D=require('better-sqlite3');const d=new D(process.env.TEST_DB_PATH);d.pragma('busy_timeout=5000');
      const r=d.prepare("SELECT key, value FROM app_settings WHERE key LIKE '%permission%matrix%' OR key = 'rbac_permission_matrix'").all();
      if(!r.length){console.log('NOKEY');process.exit(0);} const row=r[0]; const m=JSON.parse(row.value); m.sales_head=m.sales_head||{}; m.sales_head.price_list_margins=[];
      d.prepare('UPDATE app_settings SET value=? WHERE key=?').run(JSON.stringify(m),row.key);console.log('KEY '+row.key);`);
    const s3 = (await call('GET', '/api/settings/price-list', shId)).status;
    check('C7 a permission changed in the database by another process is applied by the server on the next request', /KEY /.test(script.out) && s3 === 403, `${script.out.trim().slice(0, 120)} status=${s3}`);
    await call('PATCH', '/api/admin/control-centre/permissions', users.admin, { tier: 'sales_head', module_key: 'price_list_margins', actions: ['V'], reason: 'Cache test: restore', confirmed: true });

    // C8 settings, branches, payment rules and city lists read through db.memo follow their changes
    const settings = require('../routes/settings');
    const beforeState = settings.canonicalState('Cachestan');
    db.prepare("INSERT INTO branches (branch_name, state, is_active, created_at) VALUES ('Cachestan', 'Cachestan', 1, ?)").run(Date.now());
    const afterState = settings.canonicalState('cachestan');
    const pr = require('../services/payment-rules');
    const r0 = pr.getRules(); pr.saveRules({ overdue_after_days: 9, reminder_days_before: 2, escalation_days: [3, 6] });
    const r1 = pr.getRules(); r1.overdue_after_days = 1000; // a caller changing its copy never changes the remembered rules
    const r2 = pr.getRules();
    check('C8 a new state, changed payment rules and a caller changing its copy: answers always follow the database',
      beforeState === null && afterState === 'Cachestan' && r2.overdue_after_days === 9 && r0.overdue_after_days !== 1000, JSON.stringify({ beforeState, afterState, r2: r2.overdue_after_days }));

    // C9 500 random reads and writes: the remembered answer always equals a fresh query
    let mismatches = 0;
    for (let i = 0; i < 500; i++) {
      const roll = Math.random();
      if (roll < 0.3) db.prepare('UPDATE cache_probe SET v = ? WHERE id = 1').run(i);
      else if (roll < 0.35) { try { db.transaction(() => { db.prepare('UPDATE cache_probe SET v = -1 WHERE id = 1').run(); throw new Error('x'); })(); } catch (_) {} }
      else if (roll < 0.4) await tick();
      if (memoRead() !== read()) mismatches += 1;
    }
    check('C9 500 random reads, writes and rollbacks: the remembered answer equals a fresh query every time', mismatches === 0, `mismatches=${mismatches}`);

    // C10 statement reuse is safe for nested use
    const s = db.prepare('SELECT id FROM cache_probe'); const same = db.prepare('SELECT id FROM cache_probe') === s;
    let nestedOk = true; try { for (const row of s.iterate()) { if (db.prepare('SELECT id FROM cache_probe').get().id !== row.id) nestedOk = false; } } catch (e) { nestedOk = false; }
    check('C10 the same SQL text gives the same compiled statement; reading inside a loop over it works', same && nestedOk);
    await server.stop(); server = null;

    // L0 the reason for the fix, on plain SQLite: a read-then-write transaction fails at once when another connection
    // wrote in between (no waiting helps); BEGIN IMMEDIATE waits for its turn and succeeds.
    const raw = path.join(path.dirname(DB_FILE), 'lock-demo.db');
    const a = new Database(raw); a.pragma('journal_mode = WAL'); a.pragma('busy_timeout = 2000'); a.exec('CREATE TABLE t (v INTEGER); INSERT INTO t VALUES (0)');
    const b = new Database(raw); b.pragma('busy_timeout = 2000');
    a.exec('BEGIN'); a.prepare('SELECT v FROM t').get(); b.prepare('UPDATE t SET v = 1').run();
    let deferredError = ''; try { a.prepare('UPDATE t SET v = 2').run(); } catch (e) { deferredError = e.code || e.message; } try { a.exec('ROLLBACK'); } catch (_) {}
    let immediateOk = false; try { a.exec('BEGIN IMMEDIATE'); a.prepare('SELECT v FROM t').get(); a.prepare('UPDATE t SET v = 2').run(); a.exec('COMMIT'); immediateOk = true; } catch (_) {}
    a.close(); b.close();
    check('L0 plain SQLite: read-then-write in a deferred transaction fails at once after another write (SQLITE_BUSY); BEGIN IMMEDIATE succeeds', /BUSY/.test(deferredError) && immediateOk, deferredError);

    // L1 8 processes start on the same database at the same moment while another process keeps adding rows to back-fill
    const writer = spawn(process.execPath, ['-e', `const D=require('better-sqlite3');const d=new D(process.env.TEST_DB_PATH);d.pragma('busy_timeout=5000');
      const ins=d.prepare("INSERT INTO leads (id,name,phone,state,branch,source,status,created_at) VALUES (?,?,?,'Karnataka','Karnataka','Website','new',?)");
      let n=0;const until=Date.now()+Number(process.env.WRITE_MS);const step=()=>{if(Date.now()>until){console.log('WROTE '+n);process.exit(0);}
      try{d.transaction(()=>{for(let i=0;i<5;i++){n++;ins.run('ENQ-LOCK-'+n,'Lock test '+n,'98000'+String(10000+n).slice(-5),Date.now());}})();}catch(e){console.log('WERR '+e.message);}setTimeout(step,2);};step();`],
      { cwd: ROOT, env: { ...process.env, WRITE_MS: '15000' } });
    let wOut = ''; writer.stdout.on('data', (d) => { wOut += d; });
    await new Promise((r) => setTimeout(r, 300));
    const starts = await Promise.all(Array.from({ length: 8 }, () => runNode(`const db=require('./db');Promise.resolve(db.stageMigrationsPromise).then(()=>{console.log('OPENED');process.exit(0);}).catch((e)=>{console.log('FAILED '+e.message);process.exit(2);});`)));
    await new Promise((r) => writer.on('exit', r));
    const opened = starts.filter((x) => x.code === 0 && /OPENED/.test(x.out)).length;
    const locked = starts.filter((x) => /database is locked|SQLITE_BUSY/i.test(x.out)).length;
    const leftover = db.prepare("SELECT COUNT(*) n FROM leads WHERE id LIKE 'ENQ-LOCK-%'").get().n;
    check('L1 8 processes starting at the same moment while another keeps writing: all 8 open the database, none is locked out', opened === 8 && locked === 0 && /WROTE \d+/.test(wOut) && !/WERR/.test(wOut),
      `opened=${opened} locked=${locked} writer=${wOut.trim()} rows=${leftover} ${starts.filter((x) => x.code !== 0).map((x) => x.out.split('\n').find((l) => /Error|locked/.test(l)) || '').join(' | ').slice(0, 300)}`);
    const integrity = db.pragma('integrity_check', { simple: true });
    check('L2 the database is sound afterwards', integrity === 'ok', integrity);
  } catch (e) {
    check('harness execution', false, e.stack || e.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exit(passed === results.length ? 0 : 1);
  }
})();
