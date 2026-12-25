/**
 * Shared bootstrap for verification suites.
 *
 * WHY THIS EXISTS
 * ---------------
 * Suites used to configure themselves ad hoc, which produced two failure modes:
 *
 *   1. JWT secret mismatch. server.js calls process.loadEnvFile('.env') on startup, so a
 *      spawned server verifies tokens with JWT_SECRET from .env. A suite that required
 *      middleware/auth WITHOUT loading .env got the dev fallback
 *      ('technopac-dev-secret-change-me') instead, signed its tokens with that, and got
 *      401 on every authenticated call. sales-engineer-mnc-verification.js failed all 8 of
 *      its telephony assertions this way — a harness bug, not a product bug.
 *
 *   2. Shared development database. A suite that sets no TEST_DB_PATH writes to
 *      db/technopac.db, so a crashed run leaves rows that break unrelated suites asserting
 *      on dev-DB state.
 *
 * ORDERING MATTERS
 * ----------------
 * This module MUST be required before any application module (../db, ../middleware/auth,
 * ../routes/*), because those capture environment variables at require time.
 *
 *   const tb = require('./_bootstrap');
 *   tb.setup({ name: 'my-suite', isolate: true });
 *   const db = require('../db');            // now sees the isolated DB
 *
 * WHY PINNING BEATS LOADING .env
 * ------------------------------
 * process.loadEnvFile() does NOT overwrite variables that are already set (verified), so
 * pinning first and loading second gives a deterministic secret while still exposing the
 * rest of the app config. This is strictly more hermetic than loading .env alone: a suite's
 * auth no longer depends on whatever happens to be in the developer's .env. That difference
 * is exactly what made telephony-foundation-verification.js fail on one machine (ambient
 * TELEPHONY_MODE=simulation turned a 503 into a 201) and pass on another.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { validateTestDatabasePath, ROOT_MARKER } = require('../db/migration-backups');

// A fixed, non-secret test signing key. It is deliberately a constant, not a real
// credential: it is only ever used between a test process and the test server it spawns.
// Never reuse a production secret here, and never print this value.
const TEST_JWT_SECRET = 'technopac-verification-suite-test-key';

const ROOT = path.join(__dirname, '..');
const ENV_PATH = path.join(ROOT, '.env');

/**
 * Canonical test actors.
 *
 * WHY THIS EXISTS
 * ---------------
 * An isolated SQLite file gets the full schema (db/index.js runs schema.sql on open) but has
 * ZERO rows. Several suites genuinely need real user rows: some read the users table directly
 * (tids-lifecycle looks up "an admin" and "a staff user in Karnataka"), and some perform a
 * real POST /api/auth/login, which bcrypt-compares a password against users.password_hash.
 *
 * Those suites were therefore pinned to the shared development database. That coupled them to
 * whatever rows happened to exist there — including real people — which is exactly the
 * cross-suite contamination this bootstrap exists to remove.
 *
 * The password below is a fixed, non-secret constant used only between a test process and a
 * database it just created. It is not a production credential and must never be printed.
 */
const TEST_USER_PASSWORD = 'TestOnly@12345';

const FIXTURE_USERS = [
  { key: 'admin', name: 'Test Super Admin', email: 'admin@technopac.com', role: 'admin', tier: 'super_admin', access_scope: 'all_india', state: null, branch: null },
  { key: 'rajesh', name: 'Rajesh Kumar', email: 'rajesh@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state: 'Karnataka', branch: 'Karnataka' },
  { key: 'priya', name: 'Priya Sharma', email: 'priya@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state: 'Tamil Nadu', branch: 'Tamil Nadu' },
  { key: 'suresh', name: 'Suresh Rao', email: 'suresh@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state: 'Telangana', branch: 'Telangana' },
  { key: 'kiran', name: 'Kiran Kumar', email: 'kiran@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state: 'Andhra Pradesh', branch: 'Andhra Pradesh' },
  { key: 'nitin', name: 'Nitin Joshi', email: 'nitin@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state: 'Maharashtra', branch: 'Maharashtra' },
  { key: 'bhKA', name: 'Karnataka Branch Head', email: 'branch.karnataka@technopac.com', role: 'staff', tier: 'branch_head', access_scope: 'branch_wise', state: 'Karnataka', branch: 'Karnataka' },
  { key: 'shKA', name: 'Karnataka State Head', email: 'sales.karnataka.heads@technopac.com', role: 'staff', tier: 'state_head', access_scope: 'state_wise', state: 'Karnataka', branch: 'Karnataka' },
  { key: 'shTN', name: 'Telangana State Head', email: 'sales.telangana@technopac.com', role: 'staff', tier: 'state_head', access_scope: 'state_wise', state: 'Telangana', branch: 'Telangana' },
  { key: 'bhTN', name: 'Telangana Branch Head', email: 'branch.telangana@technopac.com', role: 'staff', tier: 'branch_head', access_scope: 'branch_wise', state: 'Telangana', branch: 'Telangana' },
  { key: 'seKA', name: 'Karnataka Sales Engineer', email: 'sales.karnataka@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state: 'Karnataka', branch: 'Karnataka' },
  { key: 'seTN', name: 'Tamil Nadu Sales Engineer', email: 'sales.tamil.nadu@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state: 'Tamil Nadu', branch: 'Tamil Nadu' },
  { key: 'seAP', name: 'Andhra Pradesh Sales Engineer', email: 'sales.andhra.pradesh@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state: 'Andhra Pradesh', branch: 'Andhra Pradesh' },
  { key: 'seKL', name: 'Kerala Sales Engineer', email: 'sales.kerala@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state: 'Kerala', branch: 'Kerala' },
  { key: 'bhKL', name: 'Kerala Branch Head', email: 'branch.kerala@technopac.com', role: 'staff', tier: 'branch_head', access_scope: 'branch_wise', state: 'Kerala', branch: 'Kerala' },
  { key: 'bhTN2', name: 'Andhra Pradesh Branch Head', email: 'branch.andhra.pradesh@technopac.com', role: 'staff', tier: 'branch_head', access_scope: 'branch_wise', state: 'Andhra Pradesh', branch: 'Andhra Pradesh' },
  { key: 'serviceKA', name: 'Test Service Engineer', email: 'svc.eng@technopac.com', role: 'staff', tier: 'service_engineer', access_scope: 'self_leads_only', state: 'Karnataka', branch: 'Karnataka' },
  { key: 'serviceTN', name: 'Test Service Engineer TN', email: 'svc.eng.tn@technopac.com', role: 'staff', tier: 'service_engineer', access_scope: 'self_leads_only', state: 'Tamil Nadu', branch: 'Tamil Nadu' },
  { key: 'accounts', name: 'Finance Accounts Lead', email: 'accounts@technopac.com', role: 'staff', tier: 'accounts', access_scope: 'all_india', state: null, branch: null },
  { key: 'production', name: 'Test Production Manager', email: 'production@technopac.com', role: 'staff', tier: 'production', access_scope: 'state_wise', state: 'Karnataka', branch: 'Karnataka' },
  { key: 'salesDirector', name: 'Test Sales Director', email: 'sales.director@technopac.com', role: 'staff', tier: 'sales_director', access_scope: 'all_india', state: null, branch: null },
];

/** Insert the canonical actors into whatever DB the app is pointed at. Idempotent by email. */
function seedFixtureUsers(db) {
  const insert = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch,
                       is_active, must_change_password, availability_status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 'Active', ?)
  `);
  const hash = bcrypt.hashSync(TEST_USER_PASSWORD, 10);
  const byKey = {};
  for (const u of FIXTURE_USERS) {
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(u.email);
    byKey[u.key] = existing ? existing.id : insert.run(
      u.name, u.email, hash, u.role, u.tier, u.access_scope, u.state, u.branch, Date.now()
    ).lastInsertRowid;
  }
  return byKey;
}

/**
 * Create the isolated DB and seed fixtures. Must be called AFTER setup({isolate:true}) and
 * after requiring ../db, because requiring ../db is what creates the file.
 */
function initIsolatedDb(opts = {}) {
  const db = require(path.join(ROOT, 'db'));
  isolatedDb = db;
  const users = seedFixtureUsers(db);
  return { db, users, password: TEST_USER_PASSWORD };
}

let initialised = false;
let suiteName = 'unknown-suite';
let usingIsolatedDb = false;
let isolatedTestRoot = null;
let isolatedTestSessionId = null;
let isolatedDb = null;
const cleanups = [];

/**
 * Configure the environment for a verification suite. Call once, before requiring any
 * application module.
 *
 * @param {object} [opts]
 * @param {string} [opts.name]    suite name, used to build the temp DB filename
 * @param {boolean} [opts.isolate=true]  allocate a throwaway SQLite file instead of using
 *                                      the shared development database
 * @param {boolean} [opts.dotenv=true]   load .env AFTER pinning, so application config is
 *                                      available but cannot change the pinned test values
 * @param {object}  [opts.env]     extra env vars to set before anything else
 */
function setup(opts = {}) {
  if (initialised) return summary();
  initialised = true;

  suiteName = opts.name || path.basename(process.argv[1] || 'suite', '.js');
  const isolate = opts.isolate !== false;
  const useDotEnv = opts.dotenv !== false;

  process.env.NODE_ENV = 'test';

  // Pin the signing key BEFORE anything can read it. Because process.loadEnvFile() never
  // overwrites an existing key, this value survives the .env load below and is what any
  // spawned server inherits via {...process.env} — so both sides always agree.
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  // Outbound channels off unless a suite set them itself (3 Nov 2026): .env holds the live SMTP account, and since
  // every call / quotation / visit / order / payment now messages the customer, a test server would otherwise send
  // real e-mail. Empty values survive the .env load below (it never overwrites a key that is set).
  for (const k of ['SMTP_HOST', 'WA_ACCESS_TOKEN', 'WA_PHONE_NUMBER_ID']) if (!(k in process.env)) process.env[k] = '';

  if (isolate) {
    const safe = suiteName.replace(/[^a-z0-9_-]/gi, '-');
    isolatedTestSessionId = crypto.randomUUID();
    isolatedTestRoot = fs.mkdtempSync(path.join(os.tmpdir(), `technopac-test-${safe}-`));
    fs.writeFileSync(path.join(isolatedTestRoot, ROOT_MARKER), isolatedTestSessionId, { flag: 'wx' });
    const dbPath = path.join(isolatedTestRoot, 'crm.sqlite');
    const backupDir = path.join(isolatedTestRoot, 'backups');
    process.env.TEST_DB_PATH = dbPath;
    process.env.TEST_TEMP_ROOT = isolatedTestRoot;
    process.env.TEST_BACKUP_DIR = backupDir;
    process.env.TEST_SESSION_ID = isolatedTestSessionId;
    process.env.TEST_ARTIFACT_DIR = path.join(isolatedTestRoot, 'artifacts');
    // In-app backups (POST /api/export/backup) write to BACKUP_DIR, else the repo's db/backups. Pin it inside the
    // isolated root (before .env is loaded, which never overrides) so no test - including the 23 suites that spawn
    // server.js themselves with ...process.env - can drop a test-database copy into the real backup folder.
    process.env.BACKUP_DIR = path.join(isolatedTestRoot, 'app-backups');
    // Uploads too (1 Dec 2026): files the app writes by itself during a test (e.g. the order-confirmation PDF after a
    // verified payment) stay inside the isolated root, never in the repository's uploads/ folder. A suite that needs its
    // own folder still passes UPLOAD_DIR (opts.env / startTestServer env override this).
    process.env.UPLOAD_DIR = path.join(isolatedTestRoot, 'uploads');
    usingIsolatedDb = true;
    onCleanup(removeIsolatedTestRoot);
  }

  if (opts.env) {
    for (const [k, v] of Object.entries(opts.env)) {
      if (v === undefined || v === null) delete process.env[k];
      else process.env[k] = String(v);
    }
  }

  // Month-to-date suites (2 Nov 2026): a stable clock in the middle of the month for the test, its server and its
  // browser (test/_clock.js). Opt-in; nothing changes for other suites.
  if (opts.stableMonthClock) {
    const clock = require('./_clock');
    const shift = clock.weeksShift();
    process.env.TEST_CLOCK_SHIFT_MS = String(shift);
    if (shift) {
      const preload = `--require=${path.join(__dirname, '_clock.js')}`;
      if (!String(process.env.NODE_OPTIONS || '').includes('_clock.js')) process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS || ''} ${preload}`.trim();
      clock.install(shift);
    }
  }

  registerExitCleanup();
  if (isolate) validateTestDatabasePath(process.env.TEST_DB_PATH);

  // Load .env last: it fills in application config (telephony DIDs, integration keys) that
  // suites may need, but cannot undo the deterministic values pinned above.
  let dotenvLoaded = false;
  if (useDotEnv && fs.existsSync(ENV_PATH) && typeof process.loadEnvFile === 'function') {
    try { process.loadEnvFile(ENV_PATH); dotenvLoaded = true; } catch (_) { /* optional */ }
  }

  return summary({ dotenvLoaded });
}

/** Environment to hand a spawned server so it sees exactly what this process sees. */
function spawnEnv(extra = {}) {
  const childEnv = { ...process.env, ...extra };
  if (childEnv.NODE_ENV === 'test' || childEnv.TEST_DB_PATH) {
    validateTestDatabasePath(childEnv.TEST_DB_PATH, childEnv);
  }
  if (usingIsolatedDb && (
    childEnv.TEST_TEMP_ROOT !== process.env.TEST_TEMP_ROOT
    || childEnv.TEST_DB_PATH !== process.env.TEST_DB_PATH
    || childEnv.TEST_BACKUP_DIR !== process.env.TEST_BACKUP_DIR
    || childEnv.TEST_SESSION_ID !== process.env.TEST_SESSION_ID
  )) {
    throw new Error('[bootstrap] Child process attempted to override the isolated database or backup paths.');
  }
  return childEnv;
}

/**
 * Register a cleanup action. Runs on normal exit, on uncaught error, and on unhandled
 * rejection. Cleanup failures are reported but never change the process exit code — this
 * helper must not mask a real test failure.
 */
function onCleanup(fn) {
  if (typeof fn === 'function') cleanups.push(fn);
  return fn;
}

function runCleanups() {
  // Reverse order, so later registrations (usually the temp DB file) unwind first.
  for (const fn of cleanups.splice(0).reverse()) {
    try { fn(); } catch (err) {
      console.error('[bootstrap] cleanup step failed:', err && err.message);
    }
  }
}

let cleanupHooked = false;
function registerExitCleanup() {
  if (cleanupHooked) return;
  cleanupHooked = true;
  process.on('exit', runCleanups);
  process.on('uncaughtException', (err) => {
    runCleanups();
    console.error('[bootstrap] uncaught exception:', err && err.stack ? err.stack : err);
    process.exit(1);
  });
  process.on('unhandledRejection', (err) => {
    runCleanups();
    console.error('[bootstrap] unhandled rejection:', err && err.stack ? err.stack : err);
    process.exit(1);
  });
}

/** Remove the isolated temp database (call from onCleanup). */
function removeIsolatedDb() {
  if (isolatedDb && isolatedDb.open) isolatedDb.close();
}

function removeIsolatedTestRoot() {
  if (!usingIsolatedDb || !isolatedTestRoot || !isolatedTestSessionId) return;
  const root = path.resolve(isolatedTestRoot);
  const tempRoot = fs.realpathSync(os.tmpdir());
  const safe = suiteName.replace(/[^a-z0-9_-]/gi, '-');
  if (path.dirname(root) !== tempRoot || !path.basename(root).startsWith(`technopac-test-${safe}-`)) {
    throw new Error('[bootstrap] Refusing to clean an isolated test root outside its generated temp directory.');
  }
  if (fs.realpathSync(root) !== root
    || fs.readFileSync(path.join(root, ROOT_MARKER), 'utf8').trim() !== isolatedTestSessionId) {
    throw new Error('[bootstrap] Refusing to clean a test root not created by this process.');
  }
  removeIsolatedDb();
  fs.rmSync(root, { recursive: true, force: false });
}

// ---------------------------------------------------------------------------
// Managed test server
// ---------------------------------------------------------------------------

/** Ask the OS for a free TCP port, then release it. */
function findFreePort() {
  const net = require('net');
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/** Poll an HTTP endpoint until it answers or the deadline passes. */
async function waitForHttp(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = 'no response yet';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      // Any HTTP status means the listener is up; we only care that it is accepting.
      return res.status;
    } catch (err) {
      lastErr = (err && err.message) || String(err);
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${url} (last error: ${lastErr})`);
}

/**
 * Spawn server.js on a free port with this process's environment, wait until it is genuinely
 * accepting connections, and register teardown.
 *
 * WHY THIS EXISTS
 * ---------------
 * Several suites used to hardcode http://localhost:5000 or http://localhost:4000 and quietly
 * assume a developer had `npm start` running. From a clean environment they failed with
 * ECONNREFUSED, and worse, when a server happened to be up they silently ran against the
 * developer's real database and real .env. Neither is acceptable for a verification suite.
 *
 * Readiness is confirmed by polling a real HTTP endpoint, not by sleeping and not by trusting
 * the child's stdout banner, so a slow start cannot turn into a flaky suite.
 *
 * @param {object} [opts]
 * @param {object} [opts.env]   extra env for the child (e.g. per-scenario TELEPHONY_MODE)
 * @param {number} [opts.timeoutMs]
 * @returns {Promise<{baseUrl:string, port:number, child:import('child_process').ChildProcess, stop:()=>Promise<void>}>}
 */
// The port from findFreePort() is released before server.js binds it (it binds only after its
// startup migrations), so another process can take it in between. server.js logs uncaught errors
// and keeps running, so a lost bind used to look like a 25 s "did not become ready". A lost port
// (EADDRINUSE in the child's output) is now detected and retried on a fresh port.
const START_ATTEMPTS = 3;
// 21 Dec 2026 (owner decision F): every administrative settings change needs a written reason, on every panel. The
// test suites act as an administrator who writes one: a request to the test server that carries no X-Change-Reason
// header gets 'Automated test: <suite>'. The rule itself (no reason -> 428 REASON_REQUIRED, the log row with old value,
// new value, employee, time and reason) is proved in test/support-coordinator-2-10-verification.js, which opts out by
// sending the header empty. Requests to other hosts are untouched.
const REASON_HOSTS = new Set();
function giveChangeReasons(baseUrl) {
  REASON_HOSTS.add(String(baseUrl).replace(/\/$/, ''));
  const suite = require('path').basename(process.argv[1] || 'test', '.js');
  const reasonValue = encodeURIComponent(`Automated test: ${suite}`);
  // Suites that use Node's http module instead of fetch: the same default on requests to the test server.
  const http = require('http');
  if (!http.request.tpReasonWrapped) {
    const plainReq = http.request;
    const hostOf = (h) => String(h).replace(/^https?:\/\//, '');
    const reqWithReason = function requestWithReason(...args) {
      const req = plainReq.apply(this, args);
      try {
        const host = req.getHeader('host') || `${req.host}`;
        if ([...REASON_HOSTS].some((h) => hostOf(h) === String(host))) {
          const cur = req.getHeader('x-change-reason');
          if (cur == null) req.setHeader('X-Change-Reason', reasonValue);
          else if (!cur) req.removeHeader('x-change-reason');
        }
      } catch (_) { /* headers already sent: leave the request as it is */ }
      return req;
    };
    reqWithReason.tpReasonWrapped = true;
    http.request = reqWithReason;
  }
  if (globalThis.fetch && globalThis.fetch.tpReasonWrapped) return;
  const plain = globalThis.fetch;
  if (typeof plain !== 'function') return;
  const wrapped = function fetchWithReason(input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || String(input);
    if (![...REASON_HOSTS].some((h) => url.startsWith(h))) return plain(input, init);
    const opts = { ...(init || {}) };
    const h = new Headers(opts.headers || (input && typeof input === 'object' && input.headers) || undefined);
    if (!h.has('x-change-reason')) h.set('x-change-reason', reasonValue);
    else if (!h.get('x-change-reason')) h.delete('x-change-reason');
    opts.headers = h;
    return plain(input, opts);
  };
  wrapped.tpReasonWrapped = true;
  globalThis.fetch = wrapped;
}

async function startTestServer(opts = {}) {
  // 11 Dec 2026: the server child opens the same isolated DB file and runs the start-up staged migrations too. If this
  // process's own migrations (started by require('db')) are still running, the two collide with 'database is locked'.
  // Let ours finish first (a failure there is reported by the suite itself, not here).
  if (isolatedDb && isolatedDb.stageMigrationsPromise) await Promise.resolve(isolatedDb.stageMigrationsPromise).catch(() => {});
  for (let attempt = 1; ; attempt++) {
    try {
      return await startTestServerOnce(opts);
    } catch (err) {
      if (err && err.code === 'TEST_PORT_TAKEN' && attempt < START_ATTEMPTS) {
        console.warn(`[bootstrap] test server port was taken before it could bind; retrying on a new port (attempt ${attempt + 1}/${START_ATTEMPTS})`);
        continue;
      }
      throw err;
    }
  }
}

async function startTestServerOnce(opts = {}) {
  const { spawn } = require('child_process');
  // Looked up through module.exports so test/bootstrap-port-retry-verification.js can hand it an
  // occupied port and prove the retry path; everyone else gets the normal findFreePort.
  const port = await module.exports.findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    // In-app backups (POST /api/export/backup) default to the repo's db/backups when BACKUP_DIR is unset, so an isolated
    // test that calls it (e.g. role-access) used to drop a copy of its test database there. Give every test server a
    // backup folder inside its own isolated temp root unless the test chooses one.
    env: spawnEnv({ PORT: String(port), NODE_ENV: 'test',
      ...(process.env.TEST_TEMP_ROOT ? { BACKUP_DIR: path.join(process.env.TEST_TEMP_ROOT, 'app-backups') } : {}),
      ...(opts.env || {}) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const logs = [];
  child.stdout.on('data', (b) => logs.push(b.toString()));
  child.stderr.on('data', (b) => logs.push(b.toString()));
  child.on('error', (err) => logs.push(`[spawn error] ${err.message}`));

  let exited = null;
  child.on('exit', (code, signal) => { exited = { code, signal }; });

  const timeoutMs = opts.timeoutMs || 90000;
  const deadline = Date.now() + timeoutMs;
  for (;;) { // until ready; a server that stopped is handled below (port taken -> retry, otherwise an error)
    try {
      await waitForHttp(`${baseUrl}/`, 1000);
      break;
    } catch (err) {
      // 24 Dec 2026: the port taken between findFreePort and listen is checked first. server.js now stops at once on
      // that error (its uncaught-exception handler exits), so the 'exited' check below used to win and the retry on a
      // new port never ran (Super Admin 2.1 browser suite: "exited before becoming ready", EADDRINUSE in its log).
      if (exited !== null) await new Promise((r) => setTimeout(r, 300)); // the last output can arrive after 'exit'
      if (logs.join('').includes('EADDRINUSE')) {
        if (exited === null) await stopChild(child);
        const taken = new Error(`Test server port ${port} was taken before it could bind.\n${logs.join('')}`);
        taken.code = 'TEST_PORT_TAKEN';
        throw taken;
      }
      if (exited !== null) {
        throw new Error(
          `Test server exited before becoming ready (code=${exited.code} signal=${exited.signal}).\n` +
          logs.join('')
        );
      }
      if (Date.now() > deadline) {
        await stopChild(child);
        throw new Error(`Test server did not become ready within ${timeoutMs}ms.\n${logs.join('')}`);
      }
    }
  }

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    await stopChild(child);
  };
  onCleanup(stop);
  giveChangeReasons(baseUrl);
  return { baseUrl, port, child, stop, logs };
}

/** Terminate a child process, escalating to SIGKILL if it ignores SIGTERM. */
// 11 Dec 2026 (owner-approved mandatory check-in): a Sales Engineer only receives an enquiry when checked in on today's
// IST date and Active. Fixtures that expect an automatic assignment check their engineers in with this.
function checkInToday(conn, userIds, now = Date.now()) {
  const day = new Date(now + 5.5 * 3600000).toISOString().slice(0, 10);
  const ins = conn.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`);
  const act = conn.prepare("UPDATE users SET availability_status = 'Active' WHERE id = ?");
  for (const id of [].concat(userIds).filter((x) => x != null)) { ins.run(id, day, now, now); act.run(id); }
  return day;
}

function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const killTimer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch (_) { /* already gone */ }
      setTimeout(resolve, 200);
    }, 4000);
    child.once('exit', () => { clearTimeout(killTimer); resolve(); });
    try { child.kill('SIGTERM'); } catch (_) { clearTimeout(killTimer); resolve(); }
  });
}

function summary(extra = {}) {
  return {
    suite: suiteName,
    isolatedDb: usingIsolatedDb,
    dbPath: usingIsolatedDb ? process.env.TEST_DB_PATH : '(shared development database)',
    testRoot: usingIsolatedDb ? process.env.TEST_TEMP_ROOT : null,
    backupDir: usingIsolatedDb ? process.env.TEST_BACKUP_DIR : null,
    jwtPinned: process.env.JWT_SECRET === TEST_JWT_SECRET,
    ...extra,
  };
}

/**
 * 5 Dec 2026 (owner decision: financial clearance by Accounts before production, services/order-release.js).
 * Fixture shortcut for suites that test something AFTER the production release (dispatch, installation, uploads, ...):
 * marks every order that needs the clearance as cleared by the Accounts fixture user, so the release gate is satisfied.
 * The clearance is checked last in the gate, so the confirmation / Stage 6A / advance refusals those suites test still
 * come first. The clearance itself is tested through the API in order-release-separation-verification.js and
 * codex-e2e-order-journey.js.
 */
function clearFinanceForProduction(orderId) {
  const Database = require('better-sqlite3');
  const file = process.env.TEST_DB_PATH; if (!file) return 0;
  const conn = new Database(file);
  try {
    const cols = conn.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
    if (!cols.includes('financial_clearance_status')) return 0;
    const acc = conn.prepare("SELECT id FROM users WHERE tier = 'accounts' ORDER BY id LIMIT 1").get();
    const sql = "UPDATE orders SET financial_clearance_status = 'cleared', financial_cleared_by = ?, financial_cleared_at = ? WHERE finance_gate = 1 AND COALESCE(financial_clearance_status, '') != 'cleared'" + (orderId ? ' AND id = ?' : '');
    const args = [acc ? acc.id : null, Date.now()]; if (orderId) args.push(orderId);
    return conn.prepare(sql).run(...args).changes;
  } finally { conn.close(); }
}

/**
 * 13 Dec 2026 (SE corrections D1): an order cannot be confirmed without a payment plan. Suites that are about something
 * else give the order a small plan (₹100 advance, balance on dispatch) before confirming. Does nothing when a plan exists.
 */
function givePaymentPlan(orderId) {
  const Database = require('better-sqlite3');
  const file = process.env.TEST_DB_PATH; if (!file || !orderId) return 0;
  const conn = new Database(file);
  try {
    conn.exec(`CREATE TABLE IF NOT EXISTS order_payment_plan (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, seq INTEGER NOT NULL,
      label TEXT NOT NULL, amount REAL NOT NULL, pct REAL, due_type TEXT NOT NULL, due_date INTEGER, milestone TEXT, promise_date INTEGER,
      promise_note TEXT, dispute_note TEXT, disputed_at INTEGER, created_by INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER)`);
    if (conn.prepare('SELECT 1 FROM order_payment_plan WHERE order_id = ?').get(orderId)) return 0;
    const o = conn.prepare('SELECT * FROM orders WHERE id = ?').get(orderId); if (!o) return 0;
    const amount = Number(o.total_amount) > 0 ? Number(o.total_amount) : (Number(String(o.amount || '').replace(/[^0-9.]/g, '')) || 1);
    // A ₹100 token first instalment, so suites that verify "an advance" keep their meaning for the production advance gate
    // (first instalment verified), while no payment at all still keeps the gate closed. The rest falls due on dispatch.
    const ins = conn.prepare(`INSERT INTO order_payment_plan (order_id, seq, label, amount, pct, due_type, milestone, created_at) VALUES (?, ?, ?, ?, NULL, 'milestone', ?, ?)`);
    const token = Math.min(100, amount);
    ins.run(orderId, 1, 'Advance (test fixture)', token, 'order_confirmed', Date.now());
    if (amount - token > 0) ins.run(orderId, 2, 'Balance (test fixture)', Math.round((amount - token) * 100) / 100, 'dispatch', Date.now());
    return 1;
  } finally { conn.close(); }
}

module.exports = {
  givePaymentPlan,
  clearFinanceForProduction,
  TEST_JWT_SECRET,
  TEST_USER_PASSWORD,
  FIXTURE_USERS,
  seedFixtureUsers,
  initIsolatedDb,
  findFreePort,
  waitForHttp,
  startTestServer,
  stopChild,
  setup,
  spawnEnv,
  // The browser half of setup({ stableMonthClock: true }): a script for Page.addScriptToEvaluateOnNewDocument, or null.
  browserClockScript: () => require('./_clock').browserScript(Number(process.env.TEST_CLOCK_SHIFT_MS || 0)),
  onCleanup,
  removeIsolatedDb,
  runCleanups,
  summary,
  checkInToday,
  giveChangeReasons,
  // The browser half of giveChangeReasons: for Page.addScriptToEvaluateOnNewDocument. When a screen's settings save is
  // refused for a missing reason, the real "Why does this setting change?" dialog (public/js/change-reason.js) opens;
  // this answers it the way an administrator would (types the reason, presses Save), so the real retry path runs.
  changeReasonAnswerScript: (reason = 'Automated browser test') => `(() => {
    const answer = () => {
      document.querySelectorAll('.tp-dialog').forEach((o) => {
        const h = o.querySelector('h2'); const t = o.querySelector('[data-field="reason"] textarea');
        if (!h || !t || o.dataset.tpAnswered || !/Why does this setting change/.test(h.textContent)) return;
        o.dataset.tpAnswered = '1'; t.value = ${JSON.stringify(reason)}; t.dispatchEvent(new Event('input', { bubbles: true }));
        const b = o.querySelector('[data-confirm]'); if (b) setTimeout(() => b.click(), 50);
      });
    };
    new MutationObserver(answer).observe(document, { childList: true, subtree: true });
  })();`,
};
