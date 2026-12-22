#!/usr/bin/env node
'use strict';
/**
 * Runs the ISOLATED test suites only (files that call tb.setup({ isolate: true }); never the live-data suites) and
 * prints a summary. Plain API suites run in parallel; browser suites run one at a time.
 *
 * Usage (from tp_crm/tp_crm):
 *   node scripts/agent/run-tests.js                       # every isolated suite (about an hour)
 *   node scripts/agent/run-tests.js "sales-sheet|no-answer|proforma-send|se-quick-quote"   # a filter (regex on the file name)
 *   node scripts/agent/run-tests.js --conc 1 "<filter>"   # one at a time (use when a suite timed out)
 * Results are also written to agent-test-results.json.
 *
 * Reading the result:
 *   - "server did not start", "database is locked", "CDP timeout", "Timed out waiting for ..." are machine-load
 *     failures: re-run that suite alone (--conc 1) before concluding anything. Don't run your own Chrome or crawl at
 *     the same time.
 *   - followup-, lead-response- and service-complaint-sla-verification fail when run alone by design: they need their
 *     npm chain. Run `npm run test:lead-response` instead.
 *   - upload-dir-verification fails if a preview server is running (it checks uploads/ is untouched): stop it first.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const a = process.argv.slice(2);
const ci = a.indexOf('--conc'); const conc = ci >= 0 ? Number(a[ci + 1]) || 1 : 3;
const filter = a.filter((x, i) => !x.startsWith('--') && (ci < 0 || i !== ci + 1))[0];
const CHAIN = /^(followup|lead-response|service-complaint-sla)-verification\.js$/;
const read = (f) => fs.readFileSync(path.join(ROOT, 'test', f), 'utf8');
const files = fs.readdirSync(path.join(ROOT, 'test')).filter((f) => f.endsWith('.js') && !f.startsWith('_'))
  .filter((f) => /isolate:\s*true/.test(read(f)))
  .filter((f) => !CHAIN.test(f))
  .filter((f) => !filter || new RegExp(filter).test(f));
const isBrowser = (f) => /browser|CHROME_PATH|remote-debugging-port/.test(read(f));
const results = [];

function run(f) {
  return new Promise((resolve) => {
    const t0 = Date.now(); let buf = '';
    const p = spawn(process.execPath, [path.join('test', f)], { cwd: ROOT, env: { ...process.env, SMTP_HOST: '', SMTP_USER: '', WA_ACCESS_TOKEN: '' } });
    const kill = setTimeout(() => { buf += '\nTIMEOUT after 420s'; p.kill(); }, 420000);
    p.stdout.on('data', (d) => { buf += d; }); p.stderr.on('data', (d) => { buf += d; });
    p.on('close', (code) => {
      clearTimeout(kill);
      const lines = buf.split(/\r?\n/);
      const total = (lines.filter((l) => /TOTAL|PASSED|passed/.test(l)).slice(-1)[0] || '').trim().slice(0, 120);
      const fails = lines.filter((l) => /^\s*FAIL/.test(l) || /TIMEOUT after|Error:/.test(l)).slice(0, 5).map((l) => l.trim().slice(0, 300));
      results.push({ file: f, ok: code === 0, secs: Math.round((Date.now() - t0) / 1000), total, fails });
      console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${f} (${Math.round((Date.now() - t0) / 1000)}s) ${total}`);
      if (code !== 0) fails.forEach((l) => console.log(`       ${l}`));
      resolve();
    });
  });
}

(async () => {
  const plain = files.filter((f) => !isBrowser(f)); const browser = files.filter(isBrowser);
  console.log(`${files.length} isolated suites (${plain.length} API, ${browser.length} browser), ${conc} at a time for API suites`);
  const queue = [...plain];
  await Promise.all(Array.from({ length: conc }, async () => { while (queue.length) await run(queue.shift()); }));
  for (const f of browser) await run(f);
  fs.writeFileSync(path.join(ROOT, 'agent-test-results.json'), JSON.stringify(results, null, 1));
  const bad = results.filter((r) => !r.ok);
  console.log(`\nDONE: ${results.length - bad.length}/${results.length} passed.${bad.length ? ` Failed: ${bad.map((r) => r.file).join(', ')}` : ''}`);
  if (!filter) console.log('Also run: npm run test:lead-response   (the chained follow-up / SLA suites)');
  process.exitCode = bad.length ? 1 : 0;
})();
