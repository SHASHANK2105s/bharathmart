'use strict';

/**
 * Proves the port-collision retry in test/_bootstrap.js startTestServer: the first port handed to
 * the server is already held by a listener in this process, so server.js cannot bind it
 * (EADDRINUSE). startTestServer must detect that, stop that child, and come up on a fresh port.
 */

const net = require('net');
const tb = require('./_bootstrap');
tb.setup({ name: 'bootstrap-port-retry', isolate: true });
const { db } = tb.initIsolatedDb();

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }

let blocker; let server;
async function run() {
  // Hold a port on all interfaces, the way server.js binds (HOST 0.0.0.0).
  blocker = net.createServer();
  await new Promise((resolve, reject) => { blocker.once('error', reject); blocker.listen(0, '0.0.0.0', resolve); });
  const takenPort = blocker.address().port;

  const realFindFreePort = tb.findFreePort;
  const handedOut = [];
  tb.findFreePort = async () => { const p = handedOut.length === 0 ? takenPort : await realFindFreePort(); handedOut.push(p); return p; };
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => { warnings.push(args.join(' ')); origWarn(...args); };
  const t0 = Date.now();
  try {
    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  } finally {
    console.warn = origWarn;
    tb.findFreePort = realFindFreePort;
  }
  const elapsed = Date.now() - t0;

  check('first attempt was handed the occupied port', handedOut[0] === takenPort, `handed=${JSON.stringify(handedOut)} taken=${takenPort}`);
  check('the retry path ran (warning logged, a second port requested)', warnings.some((w) => w.includes('retrying on a new port')) && handedOut.length === 2, JSON.stringify(warnings));
  check('the server came up on the fresh port, not the occupied one', server && server.port === handedOut[1] && server.port !== takenPort, `port=${server && server.port}`);
  const res = await fetch(`${server.baseUrl}/`);
  check('the fresh server answers HTTP', res.status > 0 && res.status < 500, `status=${res.status} elapsed=${elapsed}ms`);
  check('the collision was detected well before the 25 s readiness timeout', elapsed < 25000, `elapsed=${elapsed}ms`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  try { blocker?.close(); } catch (_) {}
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
