'use strict';
/**
 * Inside Sales desk HTTP benchmark (NEW-IS-03, 24 Dec 2026). Isolated DB + its own server port, fictional seed of LEADS
 * enquiries. For each endpoint and concurrency (1, 5, 10 distinct Inside Sales users at once) it records p50 / p95 / max
 * latency and errors, the server process CPU time and peak memory, machine CPU use, and a fingerprint of the counts the
 * endpoint returned (to compare the old and new code at scale). Writes the results to BENCH_OUT when it is set.
 * Manual tool, not part of the regression runs (it takes minutes at 20,000). Windows: the server CPU / memory sampler uses
 * PowerShell. Example: LEADS=20000 BENCH_OUT=bench-20000.json node test/enquiry-desk-benchmark.js
 */
const fs = require('fs'); const os = require('os'); const crypto = require('crypto'); const { spawn } = require('child_process');
const tb = require('./_bootstrap');
const ENV = { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', LEAD_WEBHOOK_SECRET: 'bench-secret-24dec-abcdef' };
tb.setup({ name: 'enquiry-desk-benchmark', isolate: true, env: ENV });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const N = Number(process.env.LEADS || 195);
const tok = (u) => jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '2h' });
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? Math.round(s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]) : null; };
let server;
async function hit(route, u) {
  const t = process.hrtime.bigint();
  try { const r = await fetch(`${server.baseUrl}/api${route}`, { headers: { Cookie: `tp_token=${tok(u)}` } }); const body = await r.text(); return { ms: Number(process.hrtime.bigint() - t) / 1e6, status: r.status, body }; }
  catch (e) { return { ms: Number(process.hrtime.bigint() - t) / 1e6, status: 0, body: '', error: e.message }; }
}
// Server process CPU / memory, sampled once a second by one long-lived PowerShell (Windows) - no per-sample start cost.
function sampler(pid) {
  const samples = [];
  const ps = spawn('powershell', ['-NoProfile', '-Command', `while ($true) { $p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if (-not $p) { break }; "$([DateTimeOffset]::Now.ToUnixTimeMilliseconds()) $($p.TotalProcessorTime.TotalMilliseconds) $($p.WorkingSet64)"; Start-Sleep -Milliseconds 1000 }`], { windowsHide: true });
  let buf = ''; ps.stdout.on('data', (d) => { buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop(); lines.forEach((l) => { const [t, cpu, ws] = l.trim().split(' ').map(Number); if (t) samples.push({ t, cpu, ws }); }); });
  return { samples, stop: () => { try { ps.kill(); } catch (_) {} } };
}
const cpuTimes = () => os.cpus().reduce((a, c) => { const t = c.times; a.busy += t.user + t.nice + t.sys + t.irq; a.all += t.user + t.nice + t.sys + t.irq + t.idle; return a; }, { busy: 0, all: 0 });
const fingerprint = (route, body) => {
  try { const j = JSON.parse(body); const pick = route.includes('panel/dashboard') ? { cards: j.cards, headline: j.headline, other: j.other_queues, aq: j.action_queue && j.action_queue.total } : route.includes('sa-console') ? { cards: j.cards, desk: j.desk_counts } : { counts: j.counts, total: j.total, aq: j.action_queue && { total: j.action_queue.total, counts: j.action_queue.counts }, kpis: j.kpis };
    return crypto.createHash('sha1').update(JSON.stringify(pick)).digest('hex').slice(0, 12); } catch (_) { return 'unparsable'; }
};
async function main() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const t0 = Date.now(); const ids = require('./_enquiry-desk-perf-seed').seed(db, N); const seedMs = Date.now() - t0;
  tb.checkInToday(db, [...ids.ses, ...ids.iss, ids.isKA]);
  server = await tb.startTestServer({ env: ENV });
  const U = (id) => db.prepare('SELECT * FROM users WHERE id=?').get(id);
  const IS = ids.iss.map(U); const SA = U(users.admin);
  const out = { leads: N, seed_ms: seedMs, machine: { cpus: os.cpus().length, cpu: os.cpus()[0].model, mem_gb: +(os.totalmem() / 1e9).toFixed(1), free_gb_start: +(os.freemem() / 1e9).toFixed(1), node: process.version }, scenarios: [] };
  const mon = sampler(server.child.pid); await new Promise((r) => setTimeout(r, 1500));
  const SCEN = [['IS desk (unassigned queue)', '/enquiry-desk?queue=unassigned', 'is'], ['IS desk + Action Queue', '/enquiry-desk?queue=new&per_page=10&action_queue=1&action_limit=100', 'is'],
    ['IS panel dashboard', '/enquiry-desk/panel/dashboard', 'is'], ['SA Control Centre IS dashboard', '/sa-console/panels/2-7/dashboard', 'sa']];
  const ROUNDS = { 1: Number(process.env.R1 || 6), 5: Number(process.env.R5 || 3), 10: Number(process.env.R10 || 2) };
  for (const [label, route, who] of SCEN) {
    await hit(route, who === 'sa' ? SA : IS[0]); // warm
    for (const c of [1, 5, 10]) {
      const lat = []; let errors = 0; const why = {}; const fps = new Set(); const start = Date.now(); const cpu0 = cpuTimes();
      for (let r = 0; r < ROUNDS[c]; r++) {
        const rs = await Promise.all(Array.from({ length: c }, (_, i) => hit(route, who === 'sa' ? SA : IS[i % IS.length])));
        rs.forEach((x) => { lat.push(x.ms); if (x.status !== 200) { errors++; const k = `${x.status} ${(x.error || x.body || '').slice(0, 80)}`; why[k] = (why[k] || 0) + 1; } else fps.add(fingerprint(route, x.body)); });
      }
      const end = Date.now(); const cpu1 = cpuTimes();
      await new Promise((r) => setTimeout(r, 1300)); // one more sample after the scenario
      const before = [...mon.samples].reverse().find((s) => s.t <= start) || mon.samples[0]; const after = mon.samples.find((s) => s.t >= end) || mon.samples[mon.samples.length - 1];
      const win = mon.samples.filter((s) => s.t >= before.t && s.t <= after.t);
      const srvCpu = before && after && after.t > before.t ? Math.round(((after.cpu - before.cpu) / (after.t - before.t)) * 100) : null;
      const row = { scenario: label, route, concurrency: c, requests: lat.length, errors, error_reasons: why, p50_ms: pct(lat, 0.5), p95_ms: pct(lat, 0.95), max_ms: Math.round(Math.max(...lat)), wall_ms: end - start,
        server_cpu_pct_of_one_core: srvCpu, server_peak_mb: win.length ? Math.round(Math.max(...win.map((s) => s.ws)) / 1048576) : null,
        machine_cpu_pct: Math.round(((cpu1.busy - cpu0.busy) / Math.max(1, cpu1.all - cpu0.all)) * 100), fingerprints: [...fps] };
      out.scenarios.push(row);
      console.log(`${N} ${label} c=${c}: p50 ${row.p50_ms} p95 ${row.p95_ms} max ${row.max_ms} err ${errors} srvCPU ${srvCpu}% peak ${row.server_peak_mb} MB machine ${row.machine_cpu_pct}% fp ${row.fingerprints.join(',')}`);
    }
  }
  mon.stop(); out.machine.free_gb_end = +(os.freemem() / 1e9).toFixed(1);
  if (process.env.BENCH_OUT) fs.writeFileSync(process.env.BENCH_OUT, JSON.stringify(out, null, 1));
}
main().then(async () => { if (server) await tb.stopChild(server.child); process.exit(0); }).catch(async (e) => { console.error(e); if (server) await tb.stopChild(server.child); process.exit(1); });
