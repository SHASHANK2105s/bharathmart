#!/usr/bin/env node
'use strict';
/**
 * Role workspace check (18 Nov 2026): for each panel prints what the person actually gets - menu items, how many
 * alerts the server sends, the bottom-bar buttons, the calling status pill, and the field-visit parts of Attendance.
 * Use it to confirm each role sees only what its work needs.
 *   node scripts/agent/role-check.js --who all        (preview running, scripts/agent/preview.js)
 */
const { open, sleep } = require('./cdp');
const { PANELS } = require('../../config/panels');

const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
const BASE = `http://localhost:${Number(opt('port', 5055))}`;
let who = String(opt('who', 'all'));
who = who === 'all' ? Object.keys(PANELS).filter((s) => s !== 'hradmin') : who.split(',');

(async () => {
  for (const slug of who) {
    const b = await open({});
    try {
      await b.signIn(BASE, slug);
      await sleep(2500);
      const r = await b.ev(`(async () => {
        const vis = (el) => !!el && el.offsetParent !== null && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden';
        let menu = [...document.querySelectorAll('#shdNav [data-shd-view], #seNavList .nav-item[data-view]')].filter(vis).map((x) => x.textContent.trim().replace(/\\s+/g, ' '));
        if (!menu.length) menu = [...document.querySelectorAll('#shdNav .shd-nav-group [data-shd-view]')].map((x) => x.textContent.trim().replace(/\\s+/g, ' ') + '*');
        const alerts = await fetch('/api/reports/alerts').then((x) => x.json()).catch(() => null);
        const kinds = {}; (alerts || []).forEach((x) => { kinds[x.kind] = (kinds[x.kind] || 0) + 1; });
        const att = document.querySelector('.nav-item[data-view="attendance"], #shdNav [data-shd-view="attendance"]');
        return { tier: (window.currentUser || {}).tier, menu, alerts: Array.isArray(alerts) ? alerts.length : 'ERR', kinds,
          todo: vis(document.getElementById('sldsUtilTodo')), notif: vis(document.getElementById('sldsUtilNotif')),
          status: vis(document.getElementById('sldsPresencePillWrap')) || vis(document.getElementById('sldsLiveStatusIndicator')),
          fieldTab: !document.getElementById('attSubTabVisitsBtn').classList.contains('ra-off'),
          clientVisit: [...document.querySelectorAll('.hrms-status-pill[data-status="In Meeting"]')].some((x) => !x.classList.contains('ra-off')) };
      })()`);
      const k = Object.entries(r.kinds).map(([x, n]) => `${x} ${n}`).join(', ');
      console.log(`${slug} (${r.tier})\n  menu: ${r.menu.join(' | ')}\n  alerts: ${r.alerts}${k ? ` (${k})` : ''}\n  bottom bar: To Do ${r.todo ? 'shown' : 'hidden'}, Notifications ${r.notif ? 'shown' : 'hidden'}; status pill ${r.status ? 'shown' : 'hidden'}; attendance field visits ${r.fieldTab ? 'shown' : 'hidden'}, Client Visit ${r.clientVisit ? 'shown' : 'hidden'}`);
    } catch (e) { console.log(`${slug}: FAILED ${e.message}`); } finally { b.close(); }
    await sleep(1200);
  }
})();
