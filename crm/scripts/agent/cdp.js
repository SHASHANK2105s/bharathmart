'use strict';
/**
 * Tiny headless-Chrome driver over the DevTools protocol (no Playwright / Puppeteer needed), shared by shot.js and
 * crawl.js. Node 22+ (global fetch and WebSocket).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function chromePath() {
  const c = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
  const hit = c.find((p) => fs.existsSync(p));
  if (!hit) throw new Error('Chrome not found. Set CHROME_PATH.');
  return hit;
}

async function open({ width = 1440, height = 1000 } = {}) {
  const port = 9400 + Math.floor(Math.random() * 400);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'technopac-agent-chrome-'));
  const chrome = spawn(chromePath(), ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--no-first-run', `--window-size=${width},${height}`, 'about:blank']);
  let tabs;
  for (let i = 0; i < 150; i += 1) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (tabs.find((t) => t.type === 'page')) break; } catch (_) { /* starting */ } await sleep(200); }
  const page = tabs && tabs.find((t) => t.type === 'page'); if (!page) throw new Error('Chrome did not start');
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  let id = 0; const pend = {}; const listeners = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; } else listeners.forEach((fn) => fn(d)); };
  const cdp = (method, params = {}) => new Promise((r) => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression) => { const x = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (x.result && x.result.exceptionDetails) throw new Error(x.result.exceptionDetails.exception?.description || x.result.exceptionDetails.text); return x.result?.result?.value; };
  await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Network.enable');
  // The current viewport; screenshots restore it afterwards (they used to reset to the opening width, so a phone-width
  // crawl silently went back to laptop width after its first full-page screenshot).
  const cur = { w: width, h: height };
  const size = (w, h) => { cur.w = w; cur.h = h; return cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 }); };
  await size(width, height);
  return {
    cdp, ev, size, on: (fn) => listeners.push(fn),
    async goto(url, waitMs = 2500) { await cdp('Page.navigate', { url }); await sleep(waitMs); },
    // Signs in through the CRM's own API from inside the page, so the session cookie is set like a real sign-in.
    async signIn(base, who, password = process.env.AGENT_PASSWORD || 'Test@1234') {
      await this.goto(`${base}/${who}`);
      const status = await ev(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'${who}@technopac.test',password:'${password}'})}).then(r=>r.status)`);
      if (status !== 200) throw new Error(`Sign-in as ${who} failed (HTTP ${status}). Too many sign-ins in a few minutes are rate-limited: wait and retry.`);
      await cdp('Page.navigate', { url: `${base}/${who}` });
      for (let i = 0; i < 40; i += 1) { const n = await ev("[...document.querySelectorAll('#seNavList .nav-item, #shdNav [data-shd-view], #navList .nav-item')].filter(b=>b.offsetParent).length"); if (n) break; await sleep(500); }
      await sleep(2000);
    },
    async screenshot(file, { full = false } = {}) {
      const keep = { ...cur };
      if (full) { const h = await ev('Math.min(document.documentElement.scrollHeight, 8000)'); await size(keep.w, h || keep.h); await sleep(400); }
      const s = await cdp('Page.captureScreenshot', { format: 'png' });
      fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(s.result.data, 'base64'));
      if (full) await size(keep.w, keep.h);
    },
    // 24 Nov 2026: the temporary Chrome profile is removed after Chrome exits - left behind, 500 runs filled the disk.
    close() { try { ws.close(); } catch (_) { /* closed */ } chrome.once('exit', () => setTimeout(() => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch (_) { /* still locked */ } }, 300)); chrome.kill(); },
  };
}

module.exports = { open, sleep };
