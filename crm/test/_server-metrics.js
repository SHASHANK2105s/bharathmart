'use strict';
// Loaded into the server process by the load test only (NODE_OPTIONS --require). Writes memory, CPU and event-loop delay.
const file = process.env.LOAD_METRICS_FILE;
if (file && /server\.js$/.test(process.argv[1] || '')) {
  const fs = require('fs'); const { monitorEventLoopDelay } = require('perf_hooks');
  const h = monitorEventLoopDelay({ resolution: 20 }); h.enable(); let cpu = process.cpuUsage(); let at = Date.now();
  setInterval(() => {
    const c = process.cpuUsage(cpu); const now = Date.now(); const m = process.memoryUsage();
    fs.appendFileSync(file, `${JSON.stringify({ t: now, rss: Math.round(m.rss / 1048576), heap: Math.round(m.heapUsed / 1048576), cpu: Math.round(((c.user + c.system) / 1000 / (now - at)) * 100), lagP99: Math.round(h.percentile(99) / 1e6), lagMax: Math.round(h.max / 1e6) })}\n`);
    cpu = process.cpuUsage(); at = now; h.reset();
  }, 5000).unref();
}
// 22 Dec 2026: LOAD_SERVER_PROFILE=<ms> records a CPU profile of the server under load (after 20 s of warm-up) and writes
// it to LOAD_SERVER_PROFILE_FILE, so the bottleneck is measured rather than guessed.
if (process.env.LOAD_SERVER_PROFILE && process.env.LOAD_SERVER_PROFILE_FILE && /server\.js$/.test(process.argv[1] || '')) {
  const inspector = require('inspector'); const fs = require('fs'); const s = new inspector.Session(); s.connect();
  setTimeout(() => {
    s.post('Profiler.enable', () => s.post('Profiler.setSamplingInterval', { interval: 1000 }, () => s.post('Profiler.start', () => {
      setTimeout(() => s.post('Profiler.stop', (err, r) => { if (!err && r) fs.writeFileSync(process.env.LOAD_SERVER_PROFILE_FILE, JSON.stringify(r.profile)); }), Number(process.env.LOAD_SERVER_PROFILE)).unref();
    })));
  }, 20000).unref();
}
