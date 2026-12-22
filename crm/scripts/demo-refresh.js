'use strict';
/**
 * Refresh ALL demo data before a demonstration (owner request, 17 Nov 2026): `npm run demo:refresh`.
 * Runs, in this order (each takes its own backup first and only touches rows marked DEMO):
 *   1. scripts/seed-demo-data.js --reset        the October demo set (dates moved to today)
 *   2. scripts/seed-quick-quote-demo.js --reset the Log call / quotation demo enquiries (ENQ-DEMO-QQ..)
 *   3. scripts/seed-month-demo.js --reset       "this month" activity across five states (ENQ-DEMO-M..)
 * The order matters: step 1 removes every ENQ-DEMO-* row, so steps 2 and 3 run after it.
 * `npm run demo:remove` removes all three sets. Refuses NODE_ENV=production (each script checks too).
 */
const { spawnSync } = require('child_process');
const path = require('path');
if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') { console.error('Refusing to run: NODE_ENV is production.'); process.exit(1); }
const remove = process.argv.includes('--remove');
const steps = remove
  ? [['seed-month-demo.js', '--remove'], ['seed-quick-quote-demo.js', '--remove'], ['seed-demo-data.js', '--remove']]
  : [['seed-demo-data.js', '--reset'], ['seed-quick-quote-demo.js', '--reset'], ['seed-month-demo.js', '--reset']];
for (const [file, flag] of steps) {
  console.log(`\n> node scripts/${file} ${flag}`);
  const r = spawnSync(process.execPath, [path.join(__dirname, file), flag], { stdio: 'inherit', env: process.env });
  if (r.status !== 0) { console.error(`Stopped: ${file} failed.`); process.exit(r.status || 1); }
}
console.log(remove ? '\nAll demo data removed.' : '\nAll demo data refreshed. Reload the CRM in the browser (Ctrl+F5).');
