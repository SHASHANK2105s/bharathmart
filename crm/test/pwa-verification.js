/**
 * Progressive Web App (PWA) Verification Suite
 * Validates:
 * 1. Web App Manifest specification & structure
 * 2. Icon asset dimensions, format & file integrity
 * 3. Service Worker syntax, lifecycle hooks & strict API bypass policy
 * 4. HTML meta tags & client-side registration script
 * 5. Live HTTP delivery, MIME headers & static shell accessibility
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');

let passes = 0;
let fails = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`PASS: ${message}`);
    passes++;
  } else {
    console.error(`FAIL: ${message}`);
    fails++;
  }
}

async function runPwaVerification() {
  console.log('=== STARTING TECHNOPAC CRM PWA VERIFICATION SUITE ===\n');

  const ROOT = path.join(__dirname, '..');
  const PUBLIC_DIR = path.join(ROOT, 'public');
  const MANIFEST_PATH = path.join(PUBLIC_DIR, 'manifest.json');
  const SW_PATH = path.join(PUBLIC_DIR, 'sw.js');
  const INDEX_PATH = path.join(PUBLIC_DIR, 'index.html');
  const ICONS_DIR = path.join(PUBLIC_DIR, 'img', 'icons');

  // --- SECTION 1: MANIFEST SPECIFICATION ---
  console.log('--- SECTION 1: Web App Manifest Validation ---');
  assert(fs.existsSync(MANIFEST_PATH), 'manifest.json exists in public directory');
  
  let manifest = null;
  try {
    const raw = fs.readFileSync(MANIFEST_PATH, 'utf8');
    manifest = JSON.parse(raw);
    assert(true, 'manifest.json contains valid JSON');
  } catch (err) {
    assert(false, `manifest.json JSON parsing failed: ${err.message}`);
  }

  if (manifest) {
    assert(manifest.name === 'Technopac CRM', `manifest.name is "${manifest.name}"`);
    assert(manifest.short_name === 'Technopac', `manifest.short_name is "${manifest.short_name}"`);
    assert(manifest.start_url === '/', 'manifest.start_url is "/"');
    assert(manifest.scope === '/', 'manifest.scope is "/"');
    assert(manifest.display === 'standalone', `manifest.display is "standalone" (Actual: ${manifest.display})`);
    assert(manifest.theme_color === '#0F1B2D', `manifest.theme_color matches corporate navy (#0F1B2D)`);
    assert(manifest.background_color === '#0F1B2D', `manifest.background_color is #0F1B2D`);
    assert(Array.isArray(manifest.icons) && manifest.icons.length >= 3, `manifest.icons contains >= 3 entries (Actual: ${manifest.icons?.length})`);

    const has192 = manifest.icons.some((i) => i.sizes === '192x192' && i.src.includes('192'));
    const has512 = manifest.icons.some((i) => i.sizes === '512x512' && i.src.includes('512'));
    const hasMaskable = manifest.icons.some((i) => i.purpose === 'maskable');
    assert(has192, 'manifest specifies 192x192 icon');
    assert(has512, 'manifest specifies 512x512 icon');
    assert(hasMaskable, 'manifest specifies maskable icon for adaptive launchers');
  }

  // --- SECTION 2: ICON ASSETS INTEGRITY ---
  console.log('\n--- SECTION 2: App Icons File Integrity ---');
  const requiredIcons = [
    { file: 'icon-192.png', minSize: 1000 },
    { file: 'icon-512.png', minSize: 2000 },
    { file: 'apple-touch-icon.png', minSize: 1000 },
    { file: 'icon-maskable.png', minSize: 2000 },
  ];

  for (const ic of requiredIcons) {
    const p = path.join(ICONS_DIR, ic.file);
    const exists = fs.existsSync(p);
    assert(exists, `Icon ${ic.file} exists on disk`);
    if (exists) {
      const stat = fs.statSync(p);
      assert(stat.size >= ic.minSize, `Icon ${ic.file} is a valid non-empty image (${stat.size} bytes)`);
      // Verify PNG magic header: 89 50 4E 47 0D 0A 1A 0A
      const fd = fs.openSync(p, 'r');
      const header = Buffer.alloc(8);
      fs.readSync(fd, header, 0, 8, 0);
      fs.closeSync(fd);
      const isPng = header.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      assert(isPng, `Icon ${ic.file} contains valid PNG signature`);
    }
  }

  // --- SECTION 3: SERVICE WORKER ARCHITECTURE & BYPASS POLICY ---
  console.log('\n--- SECTION 3: Service Worker Architecture & API Bypass ---');
  assert(fs.existsSync(SW_PATH), 'sw.js exists in public directory');
  const swCode = fs.readFileSync(SW_PATH, 'utf8');

  assert(swCode.includes("addEventListener('install'"), 'sw.js implements "install" lifecycle event');
  assert(swCode.includes("addEventListener('activate'"), 'sw.js implements "activate" lifecycle event');
  assert(swCode.includes("addEventListener('fetch'"), 'sw.js implements "fetch" lifecycle event');
  
  // Verify strict API bypass:
  const hasApiBypass = swCode.includes("url.pathname.startsWith('/api/')");
  const hasMethodGuard = swCode.includes("event.request.method !== 'GET'");
  assert(hasApiBypass, 'sw.js explicitly checks and bypasses all /api/* requests');
  assert(hasMethodGuard, 'sw.js strictly bypasses all non-GET mutation requests');
  
  // Verify that bypass uses early return without calling respondWith (native network delegation)
  const bypassBlock = swCode.slice(swCode.indexOf('// 1. STRICT BYPASS'), swCode.indexOf('// 2. Navigation'));
  assert(bypassBlock.includes('return;') && !bypassBlock.includes('event.respondWith('), 
    'sw.js bypasses API calls cleanly without calling event.respondWith()');

  // Verify pre-cache asset manifest
  assert(swCode.includes("'/css/style.css'"), 'sw.js pre-caches style.css');
  assert(swCode.includes("'/js/app.js'"), 'sw.js pre-caches app.js');
  assert(swCode.includes("'/manifest.json'"), 'sw.js pre-caches manifest.json');
  assert(swCode.includes("'/img/icons/icon-192.png'"), 'sw.js pre-caches app icons');

  // --- SECTION 4: HTML METADATA & REGISTRATION WIRING ---
  console.log('\n--- SECTION 4: Frontend HTML Metadata & SW Registration ---');
  const indexHtml = fs.readFileSync(INDEX_PATH, 'utf8');
  assert(indexHtml.includes('<link rel="manifest" href="/manifest.json">'), 'index.html links manifest.json');
  assert(indexHtml.includes('<meta name="theme-color" content="#0F1B2D">'), 'index.html specifies theme-color #0F1B2D');
  assert(indexHtml.includes('<meta name="apple-mobile-web-app-capable" content="yes">'), 'index.html enables iOS standalone web app mode');
  assert(indexHtml.includes('<link rel="apple-touch-icon" href="/img/icons/apple-touch-icon.png">'), 'index.html links apple-touch-icon');
  assert(indexHtml.includes("navigator.serviceWorker.register('/sw.js')"), 'index.html registers service worker on page load');

  // --- SECTION 5: LIVE HTTP SERVER INTEGRATION ---
  console.log('\n--- SECTION 5: Live HTTP Delivery & MIME Type Validation ---');
  const app = express();
  app.use(express.static(PUBLIC_DIR));
  app.get('/api/test-bypass', (req, res) => res.json({ api_active: true, timestamp: Date.now() }));

  const TEST_PORT = 4120;
  const server = http.createServer(app);
  await new Promise((res) => server.listen(TEST_PORT, res));

  try {
    const baseUrl = `http://127.0.0.1:${TEST_PORT}`;

    // Test 5.1: Manifest HTTP delivery
    const manifestRes = await fetch(`${baseUrl}/manifest.json`);
    assert(manifestRes.status === 200, `GET /manifest.json returns 200 (Actual: ${manifestRes.status})`);
    const manifestJson = await manifestRes.json();
    assert(manifestJson.name === 'Technopac CRM', 'Live /manifest.json serves valid Technopac manifest');

    // Test 5.2: Service Worker HTTP delivery
    const swRes = await fetch(`${baseUrl}/sw.js`);
    assert(swRes.status === 200, `GET /sw.js returns 200 (Actual: ${swRes.status})`);
    const swMime = swRes.headers.get('content-type') || '';
    assert(swMime.includes('javascript'), `GET /sw.js served with JavaScript MIME type (Actual: ${swMime})`);

    // Test 5.3: Icons HTTP delivery
    const icon192Res = await fetch(`${baseUrl}/img/icons/icon-192.png`);
    assert(icon192Res.status === 200, 'GET /img/icons/icon-192.png returns 200');
    assert((icon192Res.headers.get('content-type') || '').includes('image/png'), 'icon-192.png served as image/png');

    const icon512Res = await fetch(`${baseUrl}/img/icons/icon-512.png`);
    assert(icon512Res.status === 200, 'GET /img/icons/icon-512.png returns 200');

    const touchRes = await fetch(`${baseUrl}/img/icons/apple-touch-icon.png`);
    assert(touchRes.status === 200, 'GET /img/icons/apple-touch-icon.png returns 200');

    // Test 5.4: Live API endpoint remains fully functional and unobstructed
    const apiRes = await fetch(`${baseUrl}/api/test-bypass`);
    assert(apiRes.status === 200, 'Live API endpoint /api/test-bypass returns 200');
    const apiData = await apiRes.json();
    assert(apiData.api_active === true, 'Live API endpoint payload returned intact');

  } finally {
    if (server.closeAllConnections) server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }

  // --- SUMMARY ---
  console.log('\n=============================================================');
  console.log(`PWA VERIFICATION SUMMARY: ${passes + fails} checks | PASSED: ${passes} | FAILED: ${fails}`);
  console.log('=============================================================\n');

  if (fails > 0) {
    process.exit(1);
  }
}

runPwaVerification().catch((err) => {
  console.error('PWA Verification failed with error:', err);
  process.exit(1);
});
