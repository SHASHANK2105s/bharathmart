const assert = require('assert');
const crypto = require('crypto');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const tb = require('./_bootstrap');
tb.setup({ name: 'bharatmart-webhook', isolate: true });

const runId = `BM_${Date.now()}_${process.pid}`;
const secret = `bm-crm-secret-${runId}`;
const allowedSellerId = 'sel_technopac_001';
const secondAllowedSellerId = 'sel_technopac_002';
const projectRoot = path.join(__dirname, '..');

const db = require('../db');
const { branchForState } = require('../routes/settings');

let child;
let baseUrl;

function request(method, route, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? '' : (typeof body === 'string' ? body : JSON.stringify(body));
    const req = http.request(`${baseUrl}${route}`, {
      method,
      headers: {
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...headers,
      },
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        let parsed;
        try { parsed = JSON.parse(data); } catch (_) { parsed = data; }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function signHeaders(payloadObj) {
  const raw = JSON.stringify(payloadObj);
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
  return {
    'X-Webhook-Secret': secret,
    'X-BharatMart-Timestamp': ts,
    'X-BharatMart-Signature': sig,
  };
}

function waitForServer() {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => {
      request('GET', '/api/health').then((r) => {
        if (r.status === 200) return resolve();
        if (Date.now() - started > 30000) return reject(new Error('CRM server timeout'));
        setTimeout(check, 100);
      }).catch(() => {
        if (Date.now() - started > 30000) reject(new Error('CRM server timeout'));
        else setTimeout(check, 100);
      });
    };
    check();
  });
}

async function run() {
  db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,assigned_products,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,1,0,?)`).run(
    'BM Sales Eng',
    `bm_se_${runId}@technopac.local`,
    'test-only',
    'staff',
    'sales_engineer',
    'state_wise',
    'Tamil Nadu',
    branchForState('Tamil Nadu'),
    'ALL',
    Date.now()
  );

  child = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: {
      ...process.env,
      PORT: '0',
      NODE_ENV: 'test',
      LEAD_WEBHOOK_SECRET: secret,
      BHARAT_MART_ALLOWED_SELLER_IDS: `${allowedSellerId},${secondAllowedSellerId}`,
      RUN_BOOT_JOBS: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  baseUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('No listening URL printed')), 20000);
    child.stdout.on('data', (d) => {
      const m = d.toString().match(/http:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):(\d+)/);
      if (m) {
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${m[1]}`);
      }
    });
    child.stderr.on('data', (d) => process.stderr.write(d));
  });

  await waitForServer();

  try {
    // 1. Valid Bharat Mart enquiry with HMAC + ISO timestamp
    const isoTime = '2026-12-22T10:30:00+05:30';
    const payload = {
      source: 'Bharat Mart',
      seller_id: allowedSellerId,
      enquiry_id: 'BM-TEST-1001',
      name: 'Ramesh Agro',
      phone: '+919843200001',
      email: 'ramesh@agropack.invalid',
      company: 'Ramesh Agro Foods',
      city: 'Coimbatore',
      state: 'Tamil Nadu',
      pincode: '641035',
      product: 'VFFS Servo Auger 60 PPM',
      requirement: '500g turmeric pouch packing machine',
      enquiry_timestamp: isoTime,
      is_test: true,
    };

    const res1 = await request('POST', '/api/leads/webhook', payload, signHeaders(payload));
    assert.strictEqual(res1.status, 201, `Expected 201 created, got ${res1.status}: ${JSON.stringify(res1.body)}`);
    assert.strictEqual(res1.body.success, true);
    assert.strictEqual(res1.body.created, true);
    assert.strictEqual(res1.body.duplicate, false);

    const row1 = db.prepare('SELECT * FROM leads WHERE id = ?').get(res1.body.lead_id);
    assert.strictEqual(row1.source, 'Bharat Mart');
    assert.strictEqual(row1.external_lead_id, `bharatmart:${allowedSellerId}:BM-TEST-1001`);
    assert.strictEqual(row1.created_at, Date.parse(isoTime));
    assert.ok(String(row1.notes).includes('TEST_ENQUIRY: true'));

    // 2. Duplicate redelivery returns 200 idempotent duplicate: true
    const resDup = await request('POST', '/api/leads/webhook', payload, signHeaders(payload));
    assert.strictEqual(resDup.status, 200);
    assert.strictEqual(resDup.body.success, true);
    assert.strictEqual(resDup.body.created, false);
    assert.strictEqual(resDup.body.duplicate, true);
    assert.strictEqual(resDup.body.lead_id, res1.body.lead_id);

    // 3. Same enquiry_id under second allowlisted seller stays scoped cleanly
    const payload2 = { ...payload, seller_id: secondAllowedSellerId, phone: '+919843200002', email: 'other@agropack.invalid' };
    const res2 = await request('POST', '/api/leads/webhook', payload2, signHeaders(payload2));
    assert.strictEqual(res2.status, 201);
    assert.notStrictEqual(res2.body.lead_id, res1.body.lead_id);

    // 4. Unauthorized seller_id rejected with 403
    const unauthPayload = { ...payload, seller_id: 'sel_unauthorized_999', enquiry_id: 'BM-TEST-9999' };
    const res403 = await request('POST', '/api/leads/webhook', unauthPayload, signHeaders(unauthPayload));
    assert.strictEqual(res403.status, 403);

    // 5. Invalid HMAC signature rejected with 401
    const resBadSig = await request('POST', '/api/leads/webhook', payload, {
      'X-Webhook-Secret': secret,
      'X-BharatMart-Timestamp': '1700000000',
      'X-BharatMart-Signature': 'sha256=' + '0'.repeat(64),
    });
    assert.strictEqual(resBadSig.status, 401);

    // 6. Invalid ISO timestamp rejected with 400
    const badTsPayload = { ...payload, enquiry_id: 'BM-BAD-TS', enquiry_timestamp: 'not-a-timestamp' };
    const res400 = await request('POST', '/api/leads/webhook', badTsPayload, signHeaders(badTsPayload));
    assert.strictEqual(res400.status, 400);

    console.log('ALL BHARAT MART CRM WEBHOOK INTEGRATION CHECKS PASSED');
  } finally {
    if (child) child.kill();
    try { db.close(); } catch (_) {}
  }
}

run().catch((err) => {
  console.error(err);
  if (child) child.kill();
  process.exit(1);
});
