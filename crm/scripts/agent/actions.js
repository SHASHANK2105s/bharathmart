#!/usr/bin/env node
'use strict';
/**
 * Role action probe (17 Nov 2026, owner: "there is no role based action segregation").
 * Signs in as each panel, opens every menu item and lists the ACTION buttons visible on that screen (buttons and links
 * that do something: create, edit, approve, delete, import, export, assign, call...). Navigation and tab buttons are
 * skipped. Output: one JSON file, { slug: { screenLabel: ["Button text", ...] } }, to compare with the role matrix.
 *
 * Usage (preview running, scripts/agent/preview.js):
 *   node scripts/agent/actions.js --who all --out %TEMP%\actions.json
 *   node scripts/agent/actions.js --who salesengineer,accounts
 */
const fs = require('fs');
const { open, sleep } = require('./cdp');
const { PANELS } = require('../../config/panels');

const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
const BASE = `http://localhost:${Number(opt('port', 5055))}`;
let who = String(opt('who', 'all'));
who = who === 'all' ? Object.keys(PANELS).filter((s) => s !== 'hradmin') : who.split(',');
const out = opt('out', '');

const COLLECT = `(() => {
  const v = document.querySelector('.view.active'); if (!v) return [];
  const vis = (x) => x.offsetParent !== null && getComputedStyle(x).visibility !== 'hidden' && x.getBoundingClientRect().width > 0;
  const skip = (x) => x.closest('[role=tablist], .tabs, .sa-tabs, #shdNav, nav, .pagination, .lt-pager') || x.getAttribute('role') === 'tab';
  const seen = new Set(); const list = [];
  v.querySelectorAll('button, a.btn, [role=button]').forEach((x) => {
    if (!vis(x) || skip(x) || x.disabled) return;
    let t = (x.innerText || x.getAttribute('aria-label') || x.title || '').trim().replace(/\\s+/g, ' ').slice(0, 40);
    if (!t || /^[\\u00d7x✕▾▴›‹←→+]?$/.test(t)) return;
    t = t.replace(/\\d[\\d,]*/g, 'N');
    if (seen.has(t)) return; seen.add(t); list.push(t);
  });
  return list;
})()`;

async function probe(slug) {
  const b = await open({});
  const res = {};
  try {
    await b.signIn(BASE, slug);
    for (let i = 0; i < 16; i += 1) {
      const ready = await b.ev("[...document.querySelectorAll('#shdNav [data-shd-view], #seNavList .nav-item[data-view]')].some(x=>x.offsetParent!==null)");
      if (ready) break; await sleep(500);
    }
    await sleep(1500);
    await b.ev("document.querySelectorAll('#shdNav .shd-nav-group.shd-folded [data-fold]').forEach(h=>h.click()); true");
    await sleep(300);
    const items = await b.ev(`(() => { const pick = (sel) => [...document.querySelectorAll(sel)].filter(x=>x.offsetParent!==null && getComputedStyle(x).display!=='none');
      let list = pick('#shdNav [data-shd-view]'); if (!list.length) list = pick('#seNavList .nav-item[data-view]'); if (!list.length) list = pick('#navList .nav-item[data-view]');
      return list.map(x=>({key: x.dataset.shdView || x.dataset.view, inShd: !!x.dataset.shdView, label: x.textContent.trim().replace(/\\s+/g,' ')})); })()`) || [];
    res.landing = await b.ev(COLLECT);
    const seen = new Set();
    for (const it of items) {
      if (seen.has(`${it.inShd}:${it.key}`)) continue; seen.add(`${it.inShd}:${it.key}`);
      const sel = it.inShd ? `#shdNav [data-shd-view="${it.key}"]` : `.nav-item[data-view="${it.key}"]`;
      await b.ev(`(()=>{const all=[...document.querySelectorAll('${sel}')]; const el=all.find(x=>x.offsetParent)||all[0]; if(el) el.click(); return true;})()`);
      await sleep(2500);
      res[it.label] = await b.ev(COLLECT);
    }
    console.log(`${slug}: ${Object.keys(res).length} screens`);
  } catch (e) { console.log(`${slug}: FAILED ${e.message}`); res.__error = e.message; } finally { b.close(); }
  return res;
}

(async () => {
  const all = {};
  for (const s of who) { all[s] = await probe(s.trim()); await sleep(1500); }
  if (out) fs.writeFileSync(out, JSON.stringify(all, null, 1)); else console.log(JSON.stringify(all, null, 1));
})();
