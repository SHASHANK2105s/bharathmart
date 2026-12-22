#!/usr/bin/env node
'use strict';
/**
 * Screenshot any screen as any role, against the preview server (scripts/agent/preview.js). Look at the PNGs to judge
 * layout and wording; a screenshot is the only way to see what the owner will see.
 *
 * Usage (from tp_crm/tp_crm, preview running):
 *   node scripts/agent/shot.js --who superadmin --steps "nav:admintower|nav:salessheet" --out shots
 *   node scripts/agent/shot.js --who salesengineer --width 390 --full --steps "nav:tasks|js:document.querySelector('#view-tasks button').click()"
 *
 * Steps, separated by "|":
 *   nav:<view>      press the menu item for that screen (Super Admin menu keys like "admin>setup-panel-salesrules" work)
 *   js:<code>       run JavaScript in the page; its result is printed (use for clicks and for reading values)
 *   file:<path>     run JavaScript from a file (easier than quoting in a shell); result printed
 *   wait:<ms>       wait
 * A PNG is saved after every step: <out>/<nn>-<step>.png. --full captures the whole page height.
 * Options: --who (panel slug, default superadmin), --port (5055), --width (1440), --full, --out (agent-shots).
 */
const fs = require('fs');
const path = require('path');
const { open, sleep } = require('./cdp');

const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
const who = opt('who', 'superadmin'); const port = Number(opt('port', 5055)); const width = Number(opt('width', 1440));
const full = a.includes('--full'); const out = path.resolve(opt('out', 'agent-shots')); const steps = String(opt('steps', '')).split('|').filter(Boolean);
const BASE = `http://localhost:${port}`;

(async () => {
  const b = await open({ width, height: width < 600 ? 844 : 1000 });
  const errors = [];
  b.on((d) => { if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); });
  try {
    await b.signIn(BASE, who);
    let n = 0;
    await b.screenshot(path.join(out, `${String(n).padStart(2, '0')}-landing.png`), { full });
    for (const s of steps) {
      n += 1;
      const [kind, ...rest] = s.split(':'); const arg = rest.join(':');
      let result;
      if (kind === 'nav') result = await b.ev(`(() => { const sel = ['#shdNav [data-shd-view="${arg}"]', '#seNavList .nav-item[data-view="${arg}"]', '#navList .nav-item[data-view="${arg}"]']; const el = sel.map((q) => document.querySelector(q)).find(Boolean); if (el) el.click(); return el ? 'opened ${arg}' : 'menu item not found: ${arg}'; })()`);
      else if (kind === 'js') result = await b.ev(arg);
      else if (kind === 'file') result = await b.ev(fs.readFileSync(arg, 'utf8'));
      else if (kind === 'wait') { await sleep(Number(arg) || 1000); result = `waited ${arg} ms`; }
      await sleep(kind === 'wait' ? 0 : 3000);
      const file = path.join(out, `${String(n).padStart(2, '0')}-${s.replace(/[^a-z0-9]+/gi, '_').slice(0, 40)}.png`);
      await b.screenshot(file, { full });
      console.log(`step ${n} ${s.slice(0, 60)} -> ${typeof result === 'string' ? result : JSON.stringify(result)} | ${file}`);
    }
    if (errors.length) console.log('PAGE ERRORS:', errors.slice(0, 10));
  } catch (e) { console.error('FAILED:', e.message); process.exitCode = 1; } finally { b.close(); }
})();
