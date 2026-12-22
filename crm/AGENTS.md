# AGENTS.md

AI coding agents (Antigravity, Claude Code, others): read these three files before you do anything, and follow them for every request without waiting to be told how.

1. **`docs/agents/KT_ANTIGRAVITY_2026-11-17.md`**: what the product is, the safety rules, the owner's decisions to keep, what was built from 14 to 17 Nov 2026, and the open items.
2. **`docs/agents/AGENT_PLAYBOOK.md`**: how to work. It covers:
   - the standard loop (understand → find what exists → decide as PM → plan → build → verify → document → report);
   - when to decide and when to ask;
   - the daily task-row format;
   - the domain cheat-sheet;
   - the definition of done.
3. **`CLAUDE.md`**: the architecture overview.

Your tools, in `scripts/agent/`, all tested:

| Command | What it does |
|---|---|
| `node scripts/agent/preview.js` | Copies the dev database read-only and runs the CRM on port 5055. E-mail and WhatsApp are off. |
| `node scripts/agent/shot.js --who <panel> --steps "nav:<view>\|js:<code>"` | Screenshots any screen as any role, and reads values from the page |
| `node scripts/agent/crawl.js [--who all]` | Opens every screen of a panel; reports errors and failed requests |
| `node scripts/agent/run-tests.js ["<filter>"] [--conc 1]` | Runs only the isolated test suites: API suites in parallel, browser suites one at a time |

Hard rules, short version:
- Never write to `db/technopac.db`. Never stop or restart the owner's server on port 5000. Never run the live-data test suites.
- Don't commit unless the owner asks.
- Don't re-add menu items the owner removed on 16 Nov.
- Show conversion as a count of confirmed orders, never a percentage, on the owner's screens.
- HRMS, telephony and anything that needs outside credentials are out of scope.
- Plain-English screens and docs. Bump the `?v=` number in `public/index.html` when you change a frontend file.
- Work is done only when it is verified: a new test with exact numbers, related suites green, screens checked, crawl clean.
