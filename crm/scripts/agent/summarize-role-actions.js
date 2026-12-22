#!/usr/bin/env node
'use strict';

// Summarize scripts/agent/actions.js output without printing the full role/button inventory.
const fs = require('fs');
const file = process.argv[2];
if (!file) throw new Error('Usage: node scripts/agent/summarize-role-actions.js <actions.json>');
const all = JSON.parse(fs.readFileSync(file, 'utf8'));
for (const [role, screens] of Object.entries(all)) {
  if (screens && screens.__error) {
    console.log(`${role}: ERROR ${screens.__error}`);
    continue;
  }
  const entries = Object.entries(screens || {}).filter(([name]) => name !== '__error');
  const labels = entries.flatMap(([, buttons]) => buttons || []);
  console.log(`${role}: ${entries.length} screens, ${labels.length} visible control-label observations (deduplicated within each screen)`);
  for (const [screen, buttons] of entries) console.log(`  ${screen}: ${(buttons || []).join(' | ') || '(no visible action buttons)'}`);
}
