'use strict';

// Lead-response verification runner.
// The suite's last check ("Regression suites") confirms that the follow-up, routing and service-SLA suites passed
// before it. `npm run test:lead-response` runs them first with && and only then this file, so the flag is true there.
// 11 Dec 2026 (Sales Engineer final completion, brief §15): run on its own (`node test/run-lead-response-verification.js`)
// this file used to set the flag WITHOUT running anything. It now runs the same prerequisite chain itself and sets the
// flag only when every prerequisite exits successfully. The assertion in lead-response-verification.js is unchanged.
const { spawnSync } = require('child_process');
const path = require('path');

const PREREQUISITES = ['routing-verification.js', 'run-service-sla-verification.js', 'run-followup-verification.js'];

function prerequisitesPass() {
  if (process.env.npm_lifecycle_event === 'test:lead-response') return true; // npm already ran them with &&
  for (const file of PREREQUISITES) {
    const r = spawnSync(process.execPath, [path.join(__dirname, file)], { stdio: 'inherit', env: process.env });
    if (r.status !== 0) { console.log(`[run-lead-response] prerequisite ${file} failed (exit ${r.status}); the "Regression suites" check will report it.`); return false; }
  }
  return true;
}

if (prerequisitesPass()) process.env.LEAD_RESPONSE_REGRESSION_COMPLETED = '1';
require('./lead-response-verification');
