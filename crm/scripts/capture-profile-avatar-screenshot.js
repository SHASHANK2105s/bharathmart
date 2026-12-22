const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_PORT = 5000;
const CDP_PORT = 9235;
const SCREENSHOTS_DIR = 'C:\\Users\\91944\\.gemini\\antigravity\\brain\\628e20b7-4aed-4591-ae52-c009c1fc4a83';

let chromeProcess = null;
let pageWs = null;

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

let cdpId = 1;
const cdpPending = new Map();

function sendCdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = cdpId++;
    const timer = setTimeout(() => {
      cdpPending.delete(id);
      reject(new Error(`CDP timeout: ${method}`));
    }, 15000);

    cdpPending.set(id, (res) => {
      clearTimeout(timer);
      if (res.error) reject(new Error(`CDP error in ${method}: ${JSON.stringify(res.error)}`));
      else resolve(res.result);
    });

    if (pageWs && pageWs.readyState === 1) {
      pageWs.send(JSON.stringify({ id, method, params }));
    } else {
      clearTimeout(timer);
      cdpPending.delete(id);
      reject(new Error('WebSocket not connected'));
    }
  });
}

async function evalJs(expr) {
  const res = await sendCdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  return res.result ? res.result.value : null;
}

async function captureScreenshot(filepath) {
  const res = await sendCdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(filepath, Buffer.from(res.data, 'base64'));
  console.log(`📸 Screenshot saved: ${filepath}`);
}

async function run() {
  console.log('Launching headless Chrome...');
  chromeProcess = spawn(CHROME_PATH, [
    '--headless=new',
    '--remote-debugging-port=' + CDP_PORT,
    '--no-sandbox',
    '--disable-gpu',
    '--window-size=1440,900',
    '--user-data-dir=' + path.join(__dirname, '..', '.chrome-prof-test')
  ]);

  let versionRes = null;
  for (let i = 0; i < 20; i++) {
    try {
      versionRes = await new Promise((resolve, reject) => {
        http.get(`http://localhost:${CDP_PORT}/json/list`, res => {
          let data = '';
          res.on('data', c => data += c);
          res.on('end', () => resolve(JSON.parse(data)));
        }).on('error', reject);
      });
      if (versionRes && versionRes.length > 0) break;
    } catch (_) {
      await sleep(300);
    }
  }

  const page = versionRes.find(t => t.type === 'page') || versionRes[0];
  pageWs = new WebSocket(page.webSocketDebuggerUrl);

  await new Promise((res, rej) => {
    pageWs.onopen = res;
    pageWs.onerror = rej;
    pageWs.onmessage = (event) => {
      const parsed = JSON.parse(event.data);
      if (parsed.id && cdpPending.has(parsed.id)) {
        cdpPending.get(parsed.id)(parsed);
        cdpPending.delete(parsed.id);
      }
    };
  });

  await sendCdp('Page.enable');
  await sendCdp('Runtime.enable');

  console.log('Navigating to http://localhost:5000/hrms...');
  await sendCdp('Page.navigate', { url: 'http://localhost:5000/hrms' });
  await sleep(2000);

  // Check login
  const isLoginVisible = await evalJs(`!document.getElementById('loginScreen').classList.contains('hidden')`);
  if (isLoginVisible) {
    console.log('Logging in as rajesh@technopac.com...');
    await evalJs(`document.getElementById('li_email').value = 'rajesh@technopac.com'`);
    await evalJs(`document.getElementById('li_password').value = 'staff123'`);
    await evalJs(`document.getElementById('loginBtn').click()`);
    await sleep(2500);
  }

  // Switch to My Profile tab
  console.log('Switching to My Profile tab...');
  await evalJs(`switchHrmsTab('profile')`);
  await sleep(1500);

  // Capture My Profile with new avatar upload UI
  const profileShotPath = path.join(SCREENSHOTS_DIR, 'my_profile_avatar_upload_ui.png');
  await captureScreenshot(profileShotPath);

  pageWs.close();
  if (chromeProcess) chromeProcess.kill();
  try { fs.rmSync(path.join(__dirname, '..', '.chrome-prof-test'), { recursive: true, force: true }); } catch (_) {}
  console.log('Profile screenshot captured successfully!');
  process.exit(0);
}

run().catch(err => {
  console.error(err);
  if (chromeProcess) chromeProcess.kill();
  process.exit(1);
});
