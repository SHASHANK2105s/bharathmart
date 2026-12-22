#!/usr/bin/env node
'use strict';
/**
 * Opens every menu item of one or more panels and reports, per screen: uncaught JavaScript errors, console errors,
 * API calls answered 4xx/5xx, failed requests, and error text on the screen ("could not load"...). Run it after any
 * change to the frontend, against the preview server (scripts/agent/preview.js).
 *
 * Usage (from tp_crm/tp_crm, preview running):
 *   node scripts/agent/crawl.js                          # Super Admin and Sales Engineer
 *   node scripts/agent/crawl.js --who all                # every panel in config/panels.js (takes a few minutes)
 *   node scripts/agent/crawl.js --who statehead,dealer --port 5055
 * Note: "/api/auth/me 401" on the sign-in page is the normal "am I signed in?" check, not a fault.
 * --width 390 checks every screen at phone width (menus are read at desktop width first). Each screen is also checked
 * for layout: the page scrolling sideways, and elements sticking out past the screen edge (outside any box that scrolls
 * on its own, like a wide table). --shots <dir> saves a screenshot of every screen for a visual review.
 * Sign-in is rate-limited: crawling many panels quickly can make a sign-in fail; wait a minute and retry that panel.
 */
const { open, sleep } = require('./cdp');
const { PANELS } = require('../../config/panels');

const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
const port = Number(opt('port', 5055)); const BASE = `http://localhost:${port}`;
let whoList = String(opt('who', 'superadmin,salesengineer'));
const width = Number(opt('width', 1440)); const shots = opt('shots', '');
const path = require('path');
whoList = whoList === 'all' ? Object.keys(PANELS).filter((s) => s !== 'hradmin') : whoList.split(',');

async function crawl(who) {
  const b = await open({});
  let current = 'sign-in'; const issues = {}; const reqs = {};
  const add = (k, v) => { (issues[current] = issues[current] || []).push(`${k}: ${String(v).slice(0, 220)}`); };
  b.on((d) => {
    if (d.method === 'Runtime.exceptionThrown') add('EXCEPTION', d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') add('CONSOLE', d.params.args.map((x) => x.value || x.description || '').join(' '));
    if (d.method === 'Network.requestWillBeSent') reqs[d.params.requestId] = `${d.params.request.method} ${d.params.request.url.replace(BASE, '')}`;
    if (d.method === 'Network.responseReceived' && d.params.response.status >= 400 && /\/api\//.test(d.params.response.url)) add(`HTTP ${d.params.response.status}`, reqs[d.params.requestId] || d.params.response.url);
    if (d.method === 'Network.loadingFailed' && !d.params.canceled) add('NETFAIL', `${reqs[d.params.requestId] || ''} ${d.params.errorText}`);
  });
  try {
    await b.signIn(BASE, who);
    current = 'landing';
    // The menu the user actually sees: the grouped menu (#shdNav) or the Sales Engineer menu (#seNavList). The older
    // generic rail (#navList) stays in the page out of sight for those roles, so it is used only when neither exists.
    // Those two menus are drawn a moment after sign-in (and redrawn when the role's rights load), so wait for them,
    // then open the folded groups (opening them earlier was undone by the redraw).
    for (let i = 0; i < 16; i += 1) {
      const ready = await b.ev("[...document.querySelectorAll('#shdNav [data-shd-view], #shdNav [data-sac], #seNavList .nav-item[data-view]')].some(x=>x.offsetParent!==null && getComputedStyle(x).display!=='none')");
      if (ready) break; await sleep(500);
    }
    await sleep(1500);
    await b.ev("document.querySelectorAll('#shdNav .shd-nav-group.shd-folded [data-fold]').forEach(h=>h.click()); true");
    // 10 Dec 2026: the Super Admin's Control Centre menu folds its Work screens; open them too.
    await b.ev("(()=>{const l=document.getElementById('sacWorkList'); if(l&&l.hidden) document.getElementById('sacWorkToggle').click(); return true;})()");
    await sleep(300);
    const items = await b.ev(`(() => { const pick = (sel) => [...document.querySelectorAll(sel)].filter(x=>x.offsetParent!==null && getComputedStyle(x).display!=='none' && getComputedStyle(x).visibility!=='hidden');
      // 10 Dec 2026: Control Centre items carry data-sac (common pages) / data-sac-work (work screens).
      let list = pick('#shdNav [data-shd-view], #shdNav [data-sac], #shdNav [data-sac-work]'); if (!list.length) list = pick('#seNavList .nav-item[data-view]'); if (!list.length) list = pick('#navList .nav-item[data-view]');
      const selOf = (x) => x.dataset.shdView ? '#shdNav [data-shd-view="' + x.dataset.shdView + '"]' : x.dataset.sac ? '#shdNav [data-sac="' + x.dataset.sac + '"]' : x.dataset.sacWork ? '#shdNav [data-sac-work="' + x.dataset.sacWork + '"]' : '.nav-item[data-view="' + x.dataset.view + '"]';
      const out = list.map(x=>({key: selOf(x), sel: selOf(x), label: x.textContent.trim().replace(/\\s+/g,' ')}));
      // The Control Centre's panel workspaces are not menu items: visit every Inside Sales section and one generic panel.
      if (typeof window.saConsoleGo === 'function') { ['dashboard','access','workflow','coverage','assignment','sla','sources','routing','exceptions','notifications','reports','activity'].forEach((ps) => out.push({ key: 'is:' + ps, js: "saConsoleGo('panels',{panel:'2-7',ps:'" + ps + "'})", label: 'Inside Sales: ' + ps })); out.push({ key: 'p212', js: "saConsoleGo('panels',{panel:'2-12',ps:'status'})", label: 'Panel 2.12 status' }); }
      return out; })()`) || [];
    if (width !== 1440) { await b.size(width, width < 600 ? 844 : 1000); await sleep(800); }
    // Menu check (17 Nov 2026: the Super Admin phone bar once stacked 26 items on top of each other, which the screen
    // checks below cannot see): visible menu items must not overlap each other, nor stick out of the screen.
    const menu = await b.ev(`(() => { const vis = [...document.querySelectorAll('#shdNav [data-shd-view], #shdNav [data-sac], #shdNav [data-sac-work], #seNavList .nav-item[data-view], #saMobMenuBtn')]
        .filter((x) => x.offsetParent !== null && getComputedStyle(x).display !== 'none').map((x) => ({ t: x.textContent.trim().replace(/\\s+/g, ' ').slice(0, 24), r: x.getBoundingClientRect() }))
        .filter((o) => o.r.width > 0 && o.r.height > 0 && o.r.bottom > 0 && o.r.top < innerHeight && o.r.right > 0 && o.r.left < innerWidth);
      const hit = []; for (let i = 0; i < vis.length; i += 1) for (let j = i + 1; j < vis.length; j += 1) { const a = vis[i].r; const c = vis[j].r;
        if (a.left < c.right - 2 && c.left < a.right - 2 && a.top < c.bottom - 2 && c.top < a.bottom - 2) hit.push(vis[i].t + ' / ' + vis[j].t); }
      const off = vis.filter((o) => o.r.right > innerWidth + 2).map((o) => o.t);
      return { overlap: hit.slice(0, 4), overlaps: hit.length, off: off.slice(0, 4) }; })()`);
    if (menu.overlaps || menu.off.length) (issues.landing = issues.landing || []).push(`MENU at ${width}px: ${menu.overlaps ? `${menu.overlaps} overlapping item pair(s) e.g. ${menu.overlap.join('; ')}` : ''}${menu.off.length ? ` items past the screen edge: ${menu.off.join(', ')}` : ''}`);
    if (a.includes('--menu-only')) { const bad = menu.overlaps || menu.off.length; console.log(`${who} @${width}px menu: ${bad ? `PROBLEM ${(issues.landing || []).slice(-1)[0]}` : 'ok'}`); return bad ? 1 : 0; }
    const seen = new Set(); const screens = [];
    for (const it of items) {
      if (seen.has(it.key)) continue; seen.add(it.key);
      current = it.label;
      if (it.js) await b.ev(`(()=>{${it.js}; return true;})()`);
      else await b.ev(`(()=>{const all=[...document.querySelectorAll('${it.sel}')]; const el=all.find(x=>x.offsetParent)||all[0]; if(el) el.click(); return true;})()`);
      await sleep(3000);
      const onScreen = await b.ev("(()=>{const v=document.querySelector('.view.active')||document.body; return {view:v.id||'', err:/could not load|something went wrong|error loading|failed to load/i.test(v.innerText)};})()");
      const layout = await b.ev(`(()=>{ const vw = innerWidth; const v = document.querySelector('.view.active') || document.body;
        const scrollsX = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return true; } return false; };
        const out = [...v.querySelectorAll('*')].filter((el) => { if (!el.offsetParent) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.right > vw + 2 && !scrollsX(el); });
        const top = out.filter((el) => !out.includes(el.parentElement)).slice(0, 3).map((el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '') + ' ' + Math.round(el.getBoundingClientRect().right) + 'px');
        return { pageScroll: document.documentElement.scrollWidth > vw + 1, sticking: out.length, sample: top }; })()`);
      if (layout.pageScroll || layout.sticking) (issues[it.label] = issues[it.label] || []).push(`LAYOUT at ${width}px: ${layout.pageScroll ? 'page scrolls sideways; ' : ''}${layout.sticking} element(s) past the edge ${layout.sample.join(', ')}`);
      if (shots) await b.screenshot(path.join(shots, who, `${String(screens.length + 1).padStart(2, '0')}-${it.label.replace(/[^a-z0-9]+/gi, '_').slice(0, 30)}.png`), { full: true });
      screens.push({ label: it.label, view: onScreen.view, errText: onScreen.err, issues: issues[it.label] || [] });
    }
    const bad = screens.filter((s) => s.issues.length || s.errText);
    console.log(`${who} @${width}px: ${screens.length} screens, ${bad.length} with problems`);
    bad.forEach((s) => console.log(`  - ${s.label} [${s.view}] ${s.errText ? 'ERROR TEXT ON SCREEN; ' : ''}${s.issues.slice(0, 4).join(' | ')}`));
    const landing = (issues.landing || []).filter((x) => !/auth\/me/.test(x));
    if (landing.length) console.log(`  landing: ${landing.slice(0, 5).join(' | ')}`);
    return bad.length;
  } catch (e) { console.log(`${who}: FAILED - ${e.message}`); return 1; } finally { b.close(); }
}

(async () => {
  let problems = 0;
  for (const w of whoList) problems += await crawl(w.trim());
  process.exitCode = problems ? 1 : 0;
})();
