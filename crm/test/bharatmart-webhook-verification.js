const assert = require('assert');
const crypto = require('crypto');
const http = require('http');

const tb = require('./_bootstrap');
tb.setup({ name: 'bharatmart-webhook', isolate: true });

const runId = `BM_${Date.now()}_${process.pid}`;
const secret = `bm-crm-secret-${runId}`;
const prevSecret = `bm-crm-prev-${runId}`;
const allowedSellerId = 'sel_technopac_001';
const secondAllowedSellerId = 'sel_technopac_002';

const db = require('../db');
const { branchForState } = require('../routes/settings');

let server;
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

function signHeaders(payloadObj, signingSecret = secret) {
  const raw = JSON.stringify(payloadObj);
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = 'sha256=' + crypto.createHmac('sha256', signingSecret).update(`${ts}.${raw}`).digest('hex');
  return {
    'X-Webhook-Secret': signingSecret,
    'X-BharatMart-Timestamp': ts,
    'X-BharatMart-Signature': sig,
  };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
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

  server = await tb.startTestServer({
    timeoutMs: 60000,
    env: {
      LEAD_WEBHOOK_SECRET: secret,
      LEAD_WEBHOOK_PREVIOUS_SECRET: prevSecret,
      BHARAT_MART_ALLOWED_SELLER_IDS: `${allowedSellerId},${secondAllowedSellerId}`,
      RUN_BOOT_JOBS: '0',
    },
  });
  baseUrl = server.baseUrl;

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
    // 24 Dec 2026 (merge review): created_at is the CRM's receive time; Bharat Mart's time is kept in the reference note.
    assert.ok(Math.abs(row1.created_at - Date.now()) < 5 * 60 * 1000, `created_at should be the receive time, got ${row1.created_at}`);
    assert.ok(String(row1.notes).includes(`Enquiry time (Bharat Mart): ${isoTime}`));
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

    // 7. Key rotation via LEAD_WEBHOOK_PREVIOUS_SECRET accepted cleanly
    const rotatedPayload = {
      ...payload,
      enquiry_id: 'BM-TEST-ROTATED',
      phone: '+919843200009',
      email: 'rotated@agropack.invalid',
    };
    const resRot = await request('POST', '/api/leads/webhook', rotatedPayload, signHeaders(rotatedPayload, prevSecret));
    assert.strictEqual(resRot.status, 201, `Expected 201 with previous rotated secret, got ${resRot.status}`);

    // 8. Event UPDATED for existing external_lead_id appends note idempotently without duplicating lead
    const updatePayload = {
      ...payload,
      event_type: 'UPDATED',
      status_update: 'RESPONDED',
    };
    const resUpd = await request('POST', '/api/leads/webhook', updatePayload, signHeaders(updatePayload));
    assert.strictEqual(resUpd.status, 200);
    assert.strictEqual(resUpd.body.duplicate, true);
    assert.strictEqual(resUpd.body.updated, true);
    const updatedRow = db.prepare('SELECT notes FROM leads WHERE id = ?').get(res1.body.lead_id);
    assert.ok(String(updatedRow.notes).includes('[Bharat Mart UPDATED: RESPONDED]'));

    // 9. Bharat Mart polling endpoint: 503 when unconfigured, 200 with cursor/dedupe when polling mock server
    const resPoll503 = await request('POST', '/api/leads/webhook/bharatmart/poll', {}, { 'X-Webhook-Secret': secret });
    assert.strictEqual(resPoll503.status, 503);

    let mockServer;
    try {
      const mockCursor = '2026-12-23T12:00:00.001Z';
      mockServer = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          provider: 'Bharat Mart',
          seller_id: allowedSellerId,
          nextCursor: mockCursor,
          enquiries: [
            {
              source: 'Bharat Mart',
              seller_id: allowedSellerId,
              enquiry_id: 'BM-POLL-1',
              name: 'Polled Buyer',
              phone: '+919843200055',
              email: 'polled@example.invalid',
              city: 'Chennai',
              state: 'Tamil Nadu',
              product: 'Semi Automatic Shrink Wrapper',
              requirement: 'Need quotation',
              enquiry_timestamp: '2026-12-23T12:00:00.000Z',
            },
            payload, // duplicate already in DB -> should count as duplicate
          ],
        }));
      });
      await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
      const mockPort = mockServer.address().port;

      const resPollOk = await request('POST', '/api/leads/webhook/bharatmart/poll', {
        poll_url: `http://127.0.0.1:${mockPort}/api/crm-bridge/enquiries/poll`,
        seller_id: allowedSellerId,
      }, { 'X-Webhook-Secret': secret });
      assert.strictEqual(resPollOk.status, 200);
      assert.strictEqual(resPollOk.body.created, 1);
      assert.strictEqual(resPollOk.body.duplicates, 1);
      assert.strictEqual(resPollOk.body.cursor, mockCursor);
      const savedCursor = db.prepare("SELECT value FROM app_settings WHERE key = 'bharatmart_last_cursor'").get();
      assert.ok(savedCursor && savedCursor.value.includes(mockCursor));
    } finally {
      if (mockServer) mockServer.close();
    }

    // 10. Verify integration-health telemetry reflects implemented + verified Bharat Mart delivery
    process.env.LEAD_WEBHOOK_SECRET = secret;
    process.env.BHARAT_MART_ALLOWED_SELLER_IDS = `${allowedSellerId},${secondAllowedSellerId}`;
    const integrationHealth = require('../services/integration-health');
    const bmHealth = integrationHealth.item('bharat_mart');
    assert.strictEqual(bmHealth.implemented, true);
    assert.strictEqual(bmHealth.configured, true);
    assert.strictEqual(bmHealth.can_switch, true);
    assert.strictEqual(bmHealth.status, 'verified', `Expected bharat_mart health verified, got ${bmHealth.status}: ${bmHealth.detail}`);

    console.log('ALL BHARAT MART CRM WEBHOOK INTEGRATION CHECKS PASSED');
  } finally {
    if (server) await server.stop().catch(() => {});
    try { db.close(); } catch (_) {}
  }
}

run().catch(async (err) => {
  console.error(err);
  if (server) await server.stop().catch(() => {});
  process.exit(1);
});
