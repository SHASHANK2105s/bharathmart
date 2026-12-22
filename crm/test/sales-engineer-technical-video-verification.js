'use strict';

const cookieParser = require('cookie-parser');
const express = require('express');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const tb = require('./_bootstrap');

tb.setup({ name: 'sales-engineer-technical-video', isolate: true });
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const leads = require('../routes/leads');

const results = [];
let server;
let baseUrl;

function check(name, passed, detail = '') {
  results.push(Boolean(passed));
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
}

function token(userId) {
  const user = db.prepare(`
    SELECT id, name, email, role, tier, access_scope, state, branch, branch_id
    FROM users WHERE id = ?
  `).get(userId);
  return jwt.sign(user, SECRET, { expiresIn: '1h' });
}

function createLead(id, ownerId) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO leads (id, name, phone, source, product, state, branch, status, owner_id, sla_hours, assigned_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, `Video Test ${id}`, '9000000011', 'Website', 'Processing Machine', 'Karnataka', 'Karnataka', 'assigned', ownerId, 1, now, now);
}

async function upload(userId, leadId, fieldName, filename, bytes, mimeType) {
  const form = new FormData();
  form.append('field_name', fieldName);
  form.append('file', new Blob([bytes], { type: mimeType }), filename);
  const response = await fetch(`${baseUrl}/api/leads/${encodeURIComponent(leadId)}/technical-data/files`, {
    method: 'POST',
    headers: { Cookie: `tp_token=${token(userId)}` },
    body: form,
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

async function request(userId, method, route) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: { Cookie: `tp_token=${token(userId)}` },
  });
  return { status: response.status, body: await response.arrayBuffer(), headers: response.headers };
}

function mp4Sample() {
  return Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(32)]);
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  createLead('SE-TECH-VIDEO-OWN', users.seKA);
  createLead('SE-TECH-VIDEO-OTHER', users.seTN);

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/leads', leads);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  tb.onCleanup(() => new Promise((resolve) => server.close(resolve)));

  const mp4 = mp4Sample();
  const accepted = await upload(users.seKA, 'SE-TECH-VIDEO-OWN', 'document', 'customer-demo.mp4', mp4, 'video/mp4');
  check('Sales Engineer can upload a valid MP4 to the technical documents field',
    accepted.status === 201 && accepted.body.field_name === 'document' && accepted.body.original_name === 'customer-demo.mp4',
    `HTTP ${accepted.status}; ${JSON.stringify(accepted.body)}`);

  const list = await fetch(`${baseUrl}/api/leads/SE-TECH-VIDEO-OWN/technical-data/files`, {
    headers: { Cookie: `tp_token=${token(users.seKA)}` },
  });
  const listed = await list.json();
  check('Uploaded video is listed on its lead', list.status === 200 && listed.some((row) => row.id === accepted.body.id),
    `HTTP ${list.status}; rows=${listed.length}`);

  const download = await request(users.seKA, 'GET', `/api/leads/SE-TECH-VIDEO-OWN/technical-data/files/${accepted.body.id}/download`);
  check('Video download remains lead-scoped and attachment-only',
    download.status === 200 && download.headers.get('content-disposition')?.startsWith('attachment;')
      && Buffer.from(download.body).equals(mp4),
    `HTTP ${download.status}; disposition=${download.headers.get('content-disposition')}`);

  const outsiderList = await fetch(`${baseUrl}/api/leads/SE-TECH-VIDEO-OWN/technical-data/files`, {
    headers: { Cookie: `tp_token=${token(users.seTN)}` },
  });
  check('Another Sales Engineer cannot list the video on an unassigned lead', outsiderList.status === 403, `HTTP ${outsiderList.status}`);
  const outsiderDownload = await request(users.seTN, 'GET', `/api/leads/SE-TECH-VIDEO-OWN/technical-data/files/${accepted.body.id}/download`);
  check('Another Sales Engineer cannot download the video', outsiderDownload.status === 404, `HTTP ${outsiderDownload.status}`);

  const misplaced = await upload(users.seKA, 'SE-TECH-VIDEO-OWN', 'plant_layout', 'layout.mp4', mp4, 'video/mp4');
  check('Video files are not accepted as plant-layout drawings', misplaced.status === 400 && /Invalid file type/.test(misplaced.body.error || ''),
    `HTTP ${misplaced.status}; ${misplaced.body.error}`);

  const spoofed = await upload(users.seKA, 'SE-TECH-VIDEO-OWN', 'document', 'spoofed.mp4', Buffer.from('not a video'), 'video/mp4');
  check('Video extension alone cannot bypass the content-signature check', spoofed.status === 400 && /content does not match/.test(spoofed.body.error || ''),
    `HTTP ${spoofed.status}; ${spoofed.body.error}`);

  const forbidden = await upload(users.seKA, 'SE-TECH-VIDEO-OWN', 'document', 'script.exe', Buffer.from('bad'), 'application/octet-stream');
  check('Unsupported file extensions remain rejected', forbidden.status === 400 && /Invalid file type/.test(forbidden.body.error || ''),
    `HTTP ${forbidden.status}; ${forbidden.body.error}`);

  const crossLead = await upload(users.seKA, 'SE-TECH-VIDEO-OTHER', 'document', 'other.mp4', mp4, 'video/mp4');
  check('Sales Engineer cannot upload to another engineer’s lead', crossLead.status === 403, `HTTP ${crossLead.status}`);

  const tooLarge = await upload(users.seKA, 'SE-TECH-VIDEO-OWN', 'document', 'large.mp4',
    Buffer.concat([mp4, Buffer.alloc(10 * 1024 * 1024)]), 'video/mp4');
  check('Existing 10 MB upload limit still applies to video files', tooLarge.status === 400, `HTTP ${tooLarge.status}`);

  const stored = db.prepare('SELECT COUNT(*) AS count FROM technical_data_files WHERE lead_id = ?').get('SE-TECH-VIDEO-OWN').count;
  check('Rejected uploads do not create technical file records', stored === 1, `rows=${stored}`);
}

run().catch((error) => check('Suite completed', false, error.stack || error.message)).finally(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  await tb.runCleanups();
  const passed = results.filter(Boolean).length;
  console.log(`RESULT: ${passed} passed, ${results.length - passed} failed`);
  process.exitCode = results.length > 0 && passed === results.length ? 0 : 1;
});
