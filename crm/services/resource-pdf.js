'use strict';
// Product Resource Library — PDF files (19 Dec 2026): machine brochure, basic product catalogue, company brochure.
// One professional standard template (pdfkit, already used for quotations). No template editor.
//
// Rules:
//  - A customer file is made ONLY from approved values of an approved machine. Held values, AI drafts, internal cost and
//    margin are never printed. Selling price only for roles the Super Admin allows (hidden by default).
//  - A preview of an unapproved machine is watermarked "PREVIEW - NOT APPROVED", is not stored and cannot be shared.
//  - The demo company brochure is watermarked "DEMO - NOT APPROVED", is preview only, and is replaced by uploading the
//    real PDF (no code change).
//  - Same input -> same file (content key). A new approval makes a new file; the old one is kept (marked outdated), so
//    what a customer already received stays exactly as it was.
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const db = require('../db');
const rl = require('./resource-library');
const uploads = require('../config/uploads');

const TEMPLATE_VERSION = 'standard-1';
const BRAND = path.join(__dirname, '..', 'data', 'product-library', 'branding');
const LOGO = path.join(BRAND, 'technopac_logo.png');
const ADDRESS = path.join(BRAND, 'technopac_address_bar.png');
const NAVY = '#14213d'; const GREEN = '#1e8e3e'; const GREY = '#5b6472'; const LINE = '#d9dee7'; const ZEBRA = '#f4f6fa';
const MAX_UPLOAD = 20 * 1024 * 1024;

const fail = (msg, status = 400, code) => { const e = new Error(msg); e.status = status; if (code) e.code = code; return e; };
const fmtDate = (ts) => new Date(ts).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
// Helvetica (built into PDF) has no rupee sign; keep the text printable.
const safe = (s) => String(s == null ? '' : s).replace(/₹/g, 'Rs. ').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2022\u2026]/g, '');

// ---- photos: fetched from the website once, then kept in the uploads folder ---------------------------------------
async function photoFile(url) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  const dir = uploads.uploadPath('resource-library', 'media');
  const base = rl.sha(url).slice(0, 24);
  for (const ext of ['.png', '.jpg']) { const p = path.join(dir, base + ext); if (fs.existsSync(p)) return p; }
  if (process.env.RESOURCE_MEDIA_OFFLINE === '1' && !/^https?:\/\/127\.0\.0\.1[:/]/i.test(url)) return null; // tests: no internet
  try {
    const res = await fetch(url.replace(/^http:\/\//i, 'https://'), { redirect: 'follow', signal: AbortSignal.timeout(Number(process.env.RESOURCE_MEDIA_TIMEOUT_MS) || 8000) });
    if (!res.ok) throw new Error(`photo link answered ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 8 * 1024 * 1024) throw new Error('photo larger than 8 MB');
    const ext = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? '.png' : (buf[0] === 0xff && buf[1] === 0xd8 ? '.jpg' : null);
    if (!ext) throw new Error('photo is not a PNG or JPEG');
    fs.mkdirSync(dir, { recursive: true });
    const p = path.join(dir, base + ext); fs.writeFileSync(p, buf);
    rl.noteOk('resource_media');
    return p;
  } catch (e) {
    rl.noteFail('resource_media', new Error(`${url}: ${e.message}`));
    try { db.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (NULL, 'resource_photo_failed', 'resource_media', ?, ?, ?)").run(url.slice(0, 200), JSON.stringify({ error: String(e.message).slice(0, 200) }), Date.now()); } catch (_) { /* optional */ }
    return null;
  }
}

// ---- drawing helpers ---------------------------------------------------------------------------------------------
function newDoc(title) {
  return new PDFDocument({ size: 'A4', margin: 36, bufferPages: true, compress: process.env.RESOURCE_PDF_COMPRESS !== '0', info: { Title: safe(title), Author: 'TECHNOPAC', Creator: 'TECHNOPAC CRM' } });
}
function toBuffer(doc) {
  return new Promise((resolve, reject) => { const parts = []; doc.on('data', (c) => parts.push(c)); doc.on('end', () => resolve(Buffer.concat(parts))); doc.on('error', reject); doc.end(); });
}
function header(doc) {
  const W = doc.page.width; const M = 36;
  if (fs.existsSync(LOGO)) doc.image(LOGO, M, 22, { width: 140 });
  if (fs.existsSync(ADDRESS)) doc.image(ADDRESS, M, 64, { width: W - 2 * M });
  return 64 + ((W - 2 * M) * 332) / 4096 + 10;
}
function finish(doc, { footer, watermark }) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const W = doc.page.width; const H = doc.page.height;
    const keepBottom = doc.page.margins.bottom; doc.page.margins.bottom = 0; // footer below the margin must not open a new page
    if (watermark) {
      doc.save(); doc.rotate(-35, { origin: [W / 2, H / 2] });
      doc.font('Helvetica-Bold').fontSize(50).fillColor('#e53935').opacity(0.13).text(watermark, 20, H / 2 - 30, { width: W - 40, align: 'center', lineBreak: false });
      doc.restore(); doc.opacity(1);
    }
    doc.font('Helvetica').fontSize(7).fillColor(GREY).text(safe(`${footer} · page ${i - range.start + 1} of ${range.count}`), 36, H - 28, { width: W - 72, align: 'center', lineBreak: false });
    doc.page.margins.bottom = keepBottom;
  }
}
const ensureRoom = (doc, y, need) => { if (y + need > doc.page.height - 50) { doc.addPage(); return 40; } return y; };

// ---- machine brochure --------------------------------------------------------------------------------------------
async function renderMachine(m, fields, { watermark, versionLine, fileId }) {
  const doc = newDoc(`${m.name} - TECHNOPAC brochure`);
  const W = doc.page.width; const M = 36; const IW = W - 2 * M;
  const get = (k) => (fields.find((f) => f.key === k) || {}).value;
  const name = get('name') || m.name;
  let y = header(doc);
  doc.rect(M, y, IW, 40).fill(NAVY);
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#ffffff').text(safe(name).toUpperCase(), M + 12, y + 7, { width: IW - 24, height: 22, ellipsis: true });
  doc.font('Helvetica').fontSize(8.5).fillColor('#cfd8ea').text(safe([m.family, m.subfamily && m.subfamily.toLowerCase() !== String(name).toLowerCase() ? m.subfamily : null].filter(Boolean).join(' · ')), M + 12, y + 27, { width: IW - 24, lineBreak: false });
  y += 50;
  const photoUrl = (fields.find((f) => f.kind === 'image') || {}).value;
  const photo = photoUrl ? await photoFile(photoUrl) : null;
  const boxW = 200; const boxH = 170;
  if (photo) {
    try { doc.image(photo, M, y, { fit: [boxW, boxH], align: 'center', valign: 'center' }); } catch (_) { doc.rect(M, y, boxW, boxH).strokeColor(LINE).stroke(); }
  } else {
    doc.rect(M, y, boxW, boxH).lineWidth(1).dash(4, { space: 3 }).strokeColor(LINE).stroke().undash();
    doc.font('Helvetica').fontSize(8.5).fillColor(GREY).text('Photograph available on request', M + 10, y + boxH / 2 - 6, { width: boxW - 20, align: 'center' });
  }
  const desc = get('description');
  doc.font('Helvetica').fontSize(9.2).fillColor('#222').text(safe(desc || ''), M + boxW + 14, y, { width: IW - boxW - 14, align: 'justify', height: boxH + 40, ellipsis: true });
  y = Math.max(y + boxH + 10, doc.y + 8);
  const section = (title, body) => {
    if (!body) return;
    y = ensureRoom(doc, y, 50);
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor(GREEN).text(title, M, y);
    doc.font('Helvetica').fontSize(9).fillColor('#222').text(safe(body), M, doc.y + 2, { width: IW, align: 'justify' });
    y = doc.y + 8;
  };
  section('PURPOSE', get('purpose'));
  section('HOW IT WORKS', get('how_it_works'));
  const specs = fields.filter((f) => f.kind === 'spec');
  if (specs.length) {
    y = ensureRoom(doc, y, 40);
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor(GREEN).text('TECHNICAL SPECIFICATIONS', M, y); y = doc.y + 3;
    specs.forEach((s, i) => {
      const v = safe(s.value); doc.font('Helvetica').fontSize(8.5);
      const h = Math.max(14, doc.heightOfString(v, { width: IW - 176 }) + 5);
      y = ensureRoom(doc, y, h);
      if (i % 2 === 0) doc.rect(M, y, IW, h).fill(ZEBRA);
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(NAVY).text(safe(s.label), M + 6, y + 3, { width: 160 });
      doc.font('Helvetica').fontSize(8.5).fillColor('#222').text(v, M + 170, y + 3, { width: IW - 176 });
      y += h;
    });
    y += 8;
  }
  section('INDUSTRIES', get('industries'));
  const app = get('application');
  section('SUITABLE PRODUCTS', app && app.length > 420 ? `${app.slice(0, 417).replace(/,[^,]*$/, '')} and more.` : app);
  const videos = fields.filter((f) => f.kind === 'video');
  if (videos.length) {
    y = ensureRoom(doc, y, 20 + videos.length * 12);
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor(GREEN).text('DEMONSTRATION VIDEOS', M, y); y = doc.y + 2;
    videos.slice(0, 4).forEach((v, i) => { doc.font('Helvetica').fontSize(8.5).fillColor('#1a56db').text(`Video ${i + 1}: ${safe(v.value)}`, M, y, { width: IW, link: v.value, underline: true, lineBreak: false }); y += 12; });
    y += 6;
  }
  y = ensureRoom(doc, y, 34);
  doc.font('Helvetica').fontSize(7.5).fillColor(GREY).text('Specifications are indicative and are confirmed in our quotation for your product and pack size. Capacity and output depend on the product, pack size and material.', M, y, { width: IW });
  doc.text(safe(versionLine), M, doc.y + 2, { width: IW });
  finish(doc, { footer: `TECHNOPAC · ${safe(name)} · ${fileId || 'preview'}`, watermark });
  return toBuffer(doc);
}

// ---- storing files -------------------------------------------------------------------------------------------------
function storeFile({ kind, title, machineId = null, scope = null, versionLabel, contentKey, buffer, status, isDemo = 0, customerReady = 0, user, note, replacesId = null, id = null, ext = 'pdf' }) {
  const fileId = id || rl.nextFileId();
  const rel = path.join('resource-library', 'files', `${fileId}.${ext}`);
  const abs = uploads.uploadPath(rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, buffer);
  const now = Date.now();
  db.prepare(`INSERT INTO rl_files (id, kind, title, machine_id, scope_json, version_label, template_version, checksum, content_key, file_path, file_size, status, is_demo, customer_ready, created_by, created_at, approved_by, approved_at, replaces_id, note, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(fileId, kind, title, machineId, scope ? JSON.stringify(scope) : null, versionLabel, TEMPLATE_VERSION, rl.sha(buffer), contentKey, rel.replace(/\\/g, '/'), buffer.length, status, isDemo, customerReady,
    user ? user.id : null, now, customerReady && user ? user.id : null, customerReady ? now : null, replacesId, note || null, now);
  return db.prepare('SELECT * FROM rl_files WHERE id = ?').get(fileId);
}
function fileBuffer(f) {
  const p = uploads.readPath(f.file_path);
  if (!fs.existsSync(p)) throw fail('The stored file is missing. Ask IT to regenerate it.', 410, 'FILE_MISSING');
  return fs.readFileSync(p);
}

/** Customer-ready brochure of an approved machine (made once per approved version). */
async function machineBrochure(user, machineId) {
  const m = rl.machine(machineId);
  if (!m) throw fail('Machine not found', 404);
  if (m.status !== 'approved' || !(m.approved_version > 0)) throw fail('This machine is not approved for customers yet. Only an internal preview is possible.', 409, 'NOT_APPROVED');
  const key = rl.sha({ kind: 'machine_brochure', machine: m.id, version: m.approved_version, template: TEMPLATE_VERSION });
  const have = db.prepare("SELECT * FROM rl_files WHERE content_key = ? AND status = 'current'").get(key);
  if (have) return have;
  try {
    const fields = rl.approvedFields(m.id);
    const fileId = rl.nextFileId();
    const buffer = await renderMachine(m, fields, { fileId, versionLine: `Machine brochure ${fileId} · version ${m.approved_version} approved ${fmtDate(m.approved_at)} · template ${TEMPLATE_VERSION} · generated ${fmtDate(Date.now())}` });
    const again = db.prepare("SELECT * FROM rl_files WHERE content_key = ? AND status = 'current'").get(key); // made meanwhile by another request
    if (again) return again;
    const f = storeFile({ id: fileId, kind: 'machine_brochure', title: `${m.name} — brochure v${m.approved_version}`, machineId: m.id, versionLabel: `v${m.approved_version}`, contentKey: key, buffer, status: 'current', customerReady: 1, user, note: 'Made automatically from the approved version' });
    rl.noteOk('resource_pdf');
    rl.audit(user, 'resource_file_generated', 'resource_file', f.id, { kind: f.kind, machine_id: m.id, version: m.approved_version, bytes: buffer.length });
    return f;
  } catch (e) {
    if (e.status) throw e;
    rl.noteFail('resource_pdf', e);
    throw fail('The brochure could not be made just now. IT has been told.', 500, 'PDF_FAILED');
  }
}

/** Internal preview (any machine), watermarked, never stored, never shareable. */
async function machinePreview(user, machineId) {
  const m = rl.machine(machineId); if (!m) throw fail('Machine not found', 404);
  const fields = rl.previewFields(m.id);
  return renderMachine(m, fields, { watermark: 'PREVIEW - NOT APPROVED', versionLine: `INTERNAL PREVIEW for review · not approved · cannot be sent to customers · ${fmtDate(Date.now())}` });
}

// ---- basic product catalogue ---------------------------------------------------------------------------------------
async function catalogue(user, { family = null, machineIds = null } = {}) {
  let rows;
  if (Array.isArray(machineIds) && machineIds.length) {
    const ids = [...new Set(machineIds.map(Number).filter(Boolean))].slice(0, 60);
    rows = db.prepare(`SELECT * FROM rl_machines WHERE id IN (${ids.map(() => '?').join(',')}) AND status = 'approved' AND approved_version > 0 ORDER BY family, name`).all(...ids);
  } else if (family) {
    rows = db.prepare("SELECT * FROM rl_machines WHERE family = ? AND status = 'approved' AND approved_version > 0 ORDER BY name").all(family);
  } else {
    rows = db.prepare("SELECT * FROM rl_machines WHERE status = 'approved' AND approved_version > 0 ORDER BY family, name").all();
  }
  if (!rows.length) throw fail('No approved machines for this catalogue yet.', 409, 'NOTHING_APPROVED');
  const prices = rl.can.seePrice(user);
  const scope = family ? { family } : machineIds ? { machine_ids: rows.map((r) => String(r.id)) } : { all: true };
  const key = rl.sha({ kind: 'catalogue', scope, machines: rows.map((r) => [r.id, r.approved_version]), prices, template: TEMPLATE_VERSION });
  const have = db.prepare("SELECT * FROM rl_files WHERE content_key = ? AND status = 'current'").get(key);
  if (have) return have;
  try {
    const fileId = rl.nextFileId();
    const title = family ? `Product catalogue — ${family}` : machineIds ? 'Product catalogue — selected machines' : 'Product catalogue — all approved machines';
    const doc = newDoc(`TECHNOPAC ${title}`);
    const W = doc.page.width; const M = 36; const IW = W - 2 * M;
    let y = header(doc) + 30;
    doc.font('Helvetica-Bold').fontSize(24).fillColor(NAVY).text('PRODUCT CATALOGUE', M, y, { width: IW });
    doc.font('Helvetica').fontSize(13).fillColor(GREEN).text(safe(family || (machineIds ? 'Selected machines' : 'All approved machines')), M, doc.y + 4, { width: IW });
    doc.font('Helvetica').fontSize(9.5).fillColor(GREY).text(`${rows.length} machine${rows.length === 1 ? '' : 's'} · ${fmtDate(Date.now())} · catalogue ${fileId}`, M, doc.y + 6);
    y = doc.y + 18;
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor(NAVY).text('CONTENTS', M, y); y = doc.y + 4;
    let fam = null;
    rows.forEach((r, i) => {
      y = ensureRoom(doc, y, 14);
      if (r.family !== fam && !family) { fam = r.family; doc.font('Helvetica-Bold').fontSize(9).fillColor(GREEN).text(safe(fam), M, y); y = doc.y + 1; }
      doc.font('Helvetica').fontSize(9).fillColor('#222').text(`${i + 1}. ${safe(r.name)}`, M + 10, y, { width: IW - 10, lineBreak: false }); y += 12;
    });
    doc.addPage(); y = 40;
    for (const r of rows) {
      const f = rl.approvedFields(r.id);
      const get = (k) => (f.find((x) => x.key === k) || {}).value;
      const desc = String(get('description') || '').split(/(?<=\.)\s+/).slice(0, 3).join(' ').slice(0, 520);
      const specs = f.filter((x) => x.kind === 'spec' && !/key features/i.test(x.label)).slice(0, 6);
      const videos = f.filter((x) => x.kind === 'video').length; const photos = f.filter((x) => x.kind === 'image').length;
      doc.font('Helvetica').fontSize(8.8);
      const need = 40 + doc.heightOfString(safe(desc), { width: IW }) + Math.ceil(specs.length / 2) * 13;
      y = ensureRoom(doc, y, need);
      doc.rect(M, y, IW, 20).fill(NAVY);
      doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#ffffff').text(safe(get('name') || r.name), M + 8, y + 5, { width: IW - 140, lineBreak: false, ellipsis: true });
      doc.font('Helvetica').fontSize(8).fillColor('#cfd8ea').text(safe(r.family), M + IW - 135, y + 6, { width: 128, align: 'right', lineBreak: false });
      y += 25;
      doc.font('Helvetica').fontSize(8.8).fillColor('#222').text(safe(desc), M, y, { width: IW, align: 'justify' }); y = doc.y + 4;
      specs.forEach((s, i) => {
        const x = M + (i % 2) * (IW / 2);
        if (i % 2 === 0 && i) y += 13;
        const line = `${safe(s.label)}: ${safe(s.value)}`;
        doc.font('Helvetica').fontSize(8).fillColor('#222').text(line.length > 64 ? `${line.slice(0, 62)}…` : line, x, y, { width: IW / 2 - 8, lineBreak: false });
      });
      if (specs.length) y += 15;
      let extra = `Full brochure${photos ? ' with photograph' : ''} available on request${videos ? ` · ${videos} demonstration video${videos > 1 ? 's' : ''}` : ''}`;
      if (prices && r.price_list_id) { const p = db.prepare('SELECT base_selling_price FROM product_price_list WHERE id = ? AND is_active = 1').get(r.price_list_id); if (p && p.base_selling_price > 0) extra += ` · Price from Rs. ${Number(p.base_selling_price).toLocaleString('en-IN')} + GST`; }
      doc.font('Helvetica-Oblique').fontSize(7.8).fillColor(GREY).text(safe(extra), M, y, { width: IW }); y = doc.y + 12;
    }
    y = ensureRoom(doc, y, 30);
    doc.font('Helvetica').fontSize(7.5).fillColor(GREY).text('Specifications are indicative and are confirmed in our quotation for your product and pack size.', M, y, { width: IW });
    finish(doc, { footer: `TECHNOPAC product catalogue · ${fileId}` });
    const buffer = await toBuffer(doc);
    const again = db.prepare("SELECT * FROM rl_files WHERE content_key = ? AND status = 'current'").get(key);
    if (again) return again;
    const out = storeFile({ id: fileId, kind: 'catalogue', title, scope, versionLabel: rows.map((r) => `${r.id}v${r.approved_version}`).join(' ').slice(0, 200), contentKey: key, buffer, status: 'current', customerReady: 1, user, note: prices ? 'Includes selling prices (allowed for this role)' : 'No prices' });
    rl.noteOk('resource_pdf');
    rl.audit(user, 'resource_file_generated', 'resource_file', out.id, { kind: 'catalogue', scope, machines: rows.length, prices, bytes: buffer.length });
    return out;
  } catch (e) {
    if (e.status) throw e;
    rl.noteFail('resource_pdf', e);
    throw fail('The catalogue could not be made just now. IT has been told.', 500, 'PDF_FAILED');
  }
}

// ---- company brochure ------------------------------------------------------------------------------------------------
async function demoCompanyBrochure(user) {
  const have = db.prepare("SELECT * FROM rl_files WHERE kind = 'company_brochure' AND is_demo = 1 AND status = 'demo' ORDER BY created_at DESC LIMIT 1").get();
  if (have) return have;
  const doc = newDoc('TECHNOPAC company brochure (DEMO)');
  const W = doc.page.width; const M = 36; const IW = W - 2 * M;
  let y = header(doc) + 30;
  doc.font('Helvetica-Bold').fontSize(26).fillColor(NAVY).text('COMPANY BROCHURE', M, y, { width: IW });
  doc.font('Helvetica-Bold').fontSize(12).fillColor('#e53935').text('DEMO - for internal testing and preview only. Not approved for customers.', M, doc.y + 6, { width: IW });
  y = doc.y + 16;
  doc.font('Helvetica').fontSize(10).fillColor('#222').text('This demo page shows where the approved company brochure will appear. The Super Admin or the IT Administrator uploads the real brochure PDF in Company & Product Resources; after the Super Admin approves it, Sales Engineers can preview and share it. No code change is needed.', M, y, { width: IW, align: 'justify' });
  y = doc.y + 16;
  doc.font('Helvetica-Bold').fontSize(11).fillColor(GREEN).text('PRODUCT FAMILIES IN THE PRODUCT LIBRARY', M, y); y = doc.y + 4;
  const fams = db.prepare('SELECT family, COUNT(*) n FROM rl_machines WHERE in_source = 1 GROUP BY family ORDER BY n DESC').all();
  fams.forEach((f, i) => { if (i % 2 === 0) doc.rect(M, y, IW, 15).fill(ZEBRA); doc.font('Helvetica').fontSize(9).fillColor('#222').text(safe(f.family), M + 6, y + 3, { width: IW - 120 }); doc.text(`${f.n} machines`, M + IW - 110, y + 3, { width: 104, align: 'right' }); y += 15; });
  y += 14;
  doc.font('Helvetica-Bold').fontSize(11).fillColor(GREEN).text('TO BE PROVIDED BY THE COMPANY', M, y); y = doc.y + 4;
  doc.font('Helvetica').fontSize(9.5).fillColor('#222').list(['Company profile and history', 'Manufacturing facility and quality process', 'Certifications (only if documented)', 'Customer references (only with their permission)', 'Service and support network'], M, y, { width: IW, bulletRadius: 2 });
  finish(doc, { footer: 'TECHNOPAC company brochure · DEMO - NOT APPROVED', watermark: 'DEMO - NOT APPROVED' });
  const buffer = await toBuffer(doc);
  const f = storeFile({ kind: 'company_brochure', title: 'Company brochure (DEMO - not approved)', versionLabel: 'demo', contentKey: rl.sha({ kind: 'company_brochure_demo', template: TEMPLATE_VERSION }), buffer, status: 'demo', isDemo: 1, customerReady: 0, user, note: 'Demo for testing; preview only' });
  rl.audit(user, 'resource_file_generated', 'resource_file', f.id, { kind: 'company_brochure', demo: true });
  return f;
}

/** The approved company brochure, or the demo (preview only) when none is approved yet. */
async function companyBrochure(user) {
  const cur = db.prepare("SELECT * FROM rl_files WHERE kind = 'company_brochure' AND status = 'current' AND customer_ready = 1 ORDER BY approved_at DESC LIMIT 1").get();
  return cur || demoCompanyBrochure(user);
}

/** Upload (IT or Super Admin). It waits for the content approver unless the uploader may approve and asks to. */
function uploadCompanyBrochure(user, { buffer, originalName, note, approveNow }) {
  if (!rl.can.maintain(user)) throw fail('Only the Super Admin or the IT Administrator can upload the company brochure.', 403);
  if (!buffer || !buffer.length) throw fail('Choose a PDF file.');
  if (buffer.length > MAX_UPLOAD) throw fail('The PDF is larger than 20 MB.');
  if (buffer.slice(0, 5).toString('latin1') !== '%PDF-') throw fail('Only PDF files can be used as the company brochure.');
  const dup = db.prepare("SELECT id, status FROM rl_files WHERE kind = 'company_brochure' AND checksum = ? AND status IN ('current', 'pending_approval')").get(rl.sha(buffer));
  if (dup) throw fail(`This same file is already ${dup.status === 'current' ? 'the current brochure' : 'waiting for approval'} (${dup.id}).`, 409, 'DUPLICATE_FILE');
  const n = db.prepare("SELECT COUNT(*) n FROM rl_files WHERE kind = 'company_brochure' AND is_demo = 0").get().n + 1;
  const f = storeFile({ kind: 'company_brochure', title: `Company brochure v${n}`, versionLabel: `v${n}`, contentKey: rl.sha({ upload: rl.sha(buffer), n }), buffer, status: 'pending_approval', user, note: [String(originalName || '').slice(0, 120), String(note || '').slice(0, 300)].filter(Boolean).join(' — ') });
  rl.audit(user, 'resource_file_uploaded', 'resource_file', f.id, { kind: 'company_brochure', original_name: originalName || null, bytes: buffer.length, note: note || null });
  if (approveNow && rl.can.approve(user)) return approveFile(user, f.id, 'Uploaded and approved by the content approver');
  return f;
}

// ---- owner decision D6 (21 Dec 2026): Marketing uploads -> technical check -> Sales Head approval ------------------------
const ASSET_KINDS = { company_brochure: 'Company brochure', catalogue: 'Product catalogue', machine_brochure: 'Machine brochure', photo: 'Machine photo', video: 'Machine video (link)' };
const IMAGE = { png: [0x89, 0x50, 0x4e, 0x47], jpg: [0xff, 0xd8, 0xff] };
let assetColsReady = false;
function ensureAssetCols() {
  if (assetColsReady) return;
  const f = new Set(db.prepare('PRAGMA table_info(rl_files)').all().map((c) => c.name));
  [['expires_at', 'INTEGER'], ['link_url', 'TEXT'], ['verified_by', 'INTEGER'], ['verified_at', 'INTEGER'], ['verify_note', 'TEXT']].forEach(([c, t]) => { if (!f.has(c)) db.exec(`ALTER TABLE rl_files ADD COLUMN ${c} ${t}`); });
  const s = new Set(db.prepare('PRAGMA table_info(rl_shares)').all().map((c) => c.name));
  [['opened_at', 'INTEGER'], ['open_count', 'INTEGER NOT NULL DEFAULT 0']].forEach(([c, t]) => { if (!s.has(c)) db.exec(`ALTER TABLE rl_shares ADD COLUMN ${c} ${t}`); });
  assetColsReady = true;
}
const isExpired = (f) => Boolean(f && Number(f.expires_at) && Number(f.expires_at) < Date.now());
/** Marketing (or IT / Super Admin) uploads a resource. Machine resources wait for the technical check, then for approval. */
function uploadAsset(user, { kind, machineId = null, buffer = null, originalName = '', linkUrl = '', title = '', note = '', expiresOn = '' } = {}) {
  ensureAssetCols();
  if (!rl.can.upload(user)) throw fail('Only Marketing, IT or the Super Admin can upload product resources.', 403);
  if (!ASSET_KINDS[kind]) throw fail(`Choose the type: ${Object.keys(ASSET_KINDS).join(', ')}`);
  const mId = machineId ? Number(machineId) : null;
  if (['machine_brochure', 'photo', 'video'].includes(kind) && !(mId && rl.machine(mId))) throw fail('Choose the machine this resource belongs to.');
  let exp = null;
  if (expiresOn) { exp = new Date(`${String(expiresOn).slice(0, 10)}T23:59:59+05:30`).getTime(); if (!Number.isFinite(exp) || exp < Date.now()) throw fail('The expiry date must be in the future.'); }
  let ext = 'pdf'; let mime = 'application/pdf'; let link = null; let sum;
  if (kind === 'video') {
    link = String(linkUrl || '').trim();
    if (!/^https:\/\/[^\s]{6,500}$/i.test(link)) throw fail('Give the https link of the video (YouTube, Vimeo or the company site).');
    buffer = Buffer.from(link); sum = rl.sha(link); ext = 'url'; mime = 'text/uri-list';
  } else {
    if (!buffer || !buffer.length) throw fail('Choose a file.');
    if (buffer.length > MAX_UPLOAD) throw fail('The file is larger than 20 MB.');
    if (kind === 'photo') {
      const hit = Object.entries(IMAGE).find(([, sig]) => sig.every((b, i) => buffer[i] === b));
      if (!hit) throw fail('A photo must be a PNG or JPEG file.');
      ext = hit[0]; mime = ext === 'png' ? 'image/png' : 'image/jpeg';
    } else if (buffer.slice(0, 5).toString('latin1') !== '%PDF-') throw fail('Brochures and catalogues must be PDF files.');
    sum = rl.sha(buffer);
  }
  const dup = db.prepare("SELECT id, status FROM rl_files WHERE kind = ? AND checksum = ? AND status IN ('current', 'pending_approval', 'pending_verification')").get(kind, sum);
  if (dup) throw fail(`This same ${kind === 'video' ? 'link' : 'file'} is already ${dup.status.replace(/_/g, ' ')} (${dup.id}).`, 409, 'DUPLICATE_FILE');
  const n = db.prepare('SELECT COUNT(*) n FROM rl_files WHERE kind = ? AND COALESCE(machine_id, 0) = ? AND is_demo = 0').get(kind, mId || 0).n + 1;
  const mName = mId ? (rl.machine(mId) || {}).name || '' : '';
  const t = String(title || '').trim().slice(0, 120) || `${ASSET_KINDS[kind]}${mName ? ` — ${mName}` : ''} v${n}`;
  const status = kind === 'company_brochure' ? 'pending_approval' : 'pending_verification';
  const f = storeFile({ kind, title: t, machineId: mId, versionLabel: `v${n}`, contentKey: rl.sha({ upload: sum, kind, n }), buffer, status, user, ext,
    note: [String(originalName || '').slice(0, 120), String(note || '').slice(0, 300)].filter(Boolean).join(' · ') || null });
  db.prepare('UPDATE rl_files SET mime_type = ?, link_url = ?, expires_at = ?, checksum = ? WHERE id = ?').run(mime, link, exp, sum, f.id);
  rl.audit(user, 'resource_file_uploaded', 'resource_file', f.id, { kind, machine_id: mId, bytes: kind === 'video' ? 0 : buffer.length, expires_at: exp });
  notifyTiers(status === 'pending_verification' ? rl.getSettings().verifier_tiers : rl.getSettings().approver_tiers, `resource_${status}`, f.id,
    status === 'pending_verification' ? `Check the specifications: ${t}` : `Approve for customers: ${t}`, `Uploaded by ${user.name || 'Marketing'}`);
  return fileRow(f.id);
}
function notifyTiers(tiers, type, fileId, title, message) {
  try {
    const { insertNotification } = require('../routes/notifications');
    const ids = (tiers || []).length ? db.prepare(`SELECT id FROM users WHERE is_active = 1 AND tier IN (${tiers.map(() => '?').join(',')})`).all(...tiers).map((u) => u.id) : [];
    ids.forEach((uid) => insertNotification(type, 0, { entity_id: `${fileId}:${type}:${uid}`, user_id: uid, title, message }));
  } catch (_) { /* best effort */ }
}
/** The technical team confirms the specifications (or sends it back to Marketing with a reason). */
function verifyFile(user, id, { decision, note } = {}) {
  ensureAssetCols();
  if (!rl.can.verify(user)) throw fail('Only the technical team checks the specifications.', 403);
  const f = fileRow(id);
  if (f.status !== 'pending_verification') throw fail('This file is not waiting for the technical check.', 409);
  const text = String(note || '').trim().slice(0, 300); const now = Date.now();
  if (decision === 'return') {
    if (text.length < 5) throw fail('Say what is wrong (at least 5 characters).');
    db.prepare("UPDATE rl_files SET status = 'returned', verified_by = ?, verified_at = ?, verify_note = ?, updated_at = ? WHERE id = ? AND status = 'pending_verification'").run(user.id, now, text, now, id);
    rl.audit(user, 'resource_file_returned', 'resource_file', id, { note: text });
    try { require('../routes/notifications').insertNotification('resource_returned', 0, { entity_id: `${id}:returned`, user_id: f.created_by, title: `Sent back: ${f.title}`, message: text }); } catch (_) { /* best effort */ }
    return fileRow(id);
  }
  if (decision !== 'verify') throw fail('decision must be verify or return');
  db.prepare("UPDATE rl_files SET status = 'pending_approval', verified_by = ?, verified_at = ?, verify_note = ?, updated_at = ? WHERE id = ? AND status = 'pending_verification'").run(user.id, now, text || null, now, id);
  rl.audit(user, 'resource_file_verified', 'resource_file', id, { note: text || null });
  notifyTiers(rl.getSettings().approver_tiers, 'resource_pending_approval', id, `Approve for customers: ${f.title}`, `Specifications checked by ${user.name || 'the technical team'}`);
  return fileRow(id);
}

function fileRow(id) { const f = db.prepare('SELECT * FROM rl_files WHERE id = ?').get(id); if (!f) throw fail('File not found', 404); return f; }

/** Content approval of an uploaded file (Super Admin / chosen approver). The previous current brochure is kept as "replaced". */
function approveFile(user, id, note) {
  if (!rl.can.approve(user)) throw fail('Only the content approver can approve a file for customers.', 403);
  const f = fileRow(id);
  if (f.is_demo) throw fail('A demo file can never be approved for customers.', 409, 'DEMO');
  ensureAssetCols();
  if (f.status === 'pending_verification') throw fail('The technical team has not checked the specifications yet.', 409, 'NOT_VERIFIED');
  if (!['pending_approval', 'replaced', 'withdrawn'].includes(f.status) || !ASSET_KINDS[f.kind]) throw fail('This file is not waiting for approval.', 409);
  // Generated brochures / catalogues follow the machine data approval; only an uploaded, technically checked file is approved here.
  if (f.kind !== 'company_brochure' && !f.verified_at) throw fail('Only an uploaded file whose specifications were checked waits for approval here.', 409, 'NOT_VERIFIED');
  if (isExpired(f)) throw fail('This file has expired; upload the current version.', 409, 'EXPIRED');
  const now = Date.now();
  // One current version per resource (company brochure; or kind + machine for uploads). The older one is kept as "replaced".
  const prev = f.kind === 'company_brochure' ? db.prepare("SELECT id FROM rl_files WHERE kind = 'company_brochure' AND status = 'current' AND id != ?").all(id)
    : ['photo', 'video'].includes(f.kind) ? [] // several photos / videos of one machine may be current together
      : db.prepare("SELECT id FROM rl_files WHERE kind = ? AND COALESCE(machine_id, 0) = ? AND status = 'current' AND verified_at IS NOT NULL AND id != ?").all(f.kind, f.machine_id || 0, id);
  db.transaction(() => {
    prev.forEach((p) => db.prepare("UPDATE rl_files SET status = 'replaced', updated_at = ? WHERE id = ?").run(now, p.id));
    db.prepare("UPDATE rl_files SET status = 'current', customer_ready = 1, approved_by = ?, approved_at = ?, replaces_id = COALESCE(replaces_id, ?), updated_at = ? WHERE id = ?").run(user.id, now, prev[0] ? prev[0].id : null, now, id);
  })();
  rl.audit(user, f.status === 'pending_approval' ? 'resource_file_approved' : 'resource_file_restored', 'resource_file', id, { kind: f.kind, replaced: prev.map((p) => p.id), note: note || null });
  return fileRow(id);
}

function withdrawFile(user, id, reason) {
  const f = fileRow(id);
  if (!(rl.can.approve(user) || (rl.can.maintain(user) && f.status === 'pending_approval'))) throw fail('Only the content approver can withdraw a published file.', 403);
  if (!String(reason || '').trim()) throw fail('Say why the file is withdrawn.');
  db.prepare("UPDATE rl_files SET status = 'withdrawn', customer_ready = 0, updated_at = ? WHERE id = ?").run(Date.now(), id);
  rl.audit(user, 'resource_file_withdrawn', 'resource_file', id, { kind: f.kind, old_status: f.status, reason });
  return fileRow(id);
}

/** Regenerate (IT or Super Admin): makes the file again from the same approved version, e.g. a lost or damaged file. */
async function regenerate(user, id) {
  if (!rl.can.maintain(user)) throw fail('Only the Super Admin or the IT Administrator can regenerate files.', 403);
  const f = fileRow(id);
  if (f.kind === 'company_brochure' && !f.is_demo) throw fail('An uploaded brochure cannot be regenerated; upload a new version instead.', 409);
  let buffer;
  try {
    if (f.kind === 'machine_brochure') {
      const m = rl.machine(f.machine_id);
      const v = db.prepare('SELECT * FROM rl_versions WHERE machine_id = ? AND version = ?').get(f.machine_id, Number(String(f.version_label || '').replace(/\D/g, '')));
      if (!v) throw fail('The approved version of this file was not found.', 409);
      buffer = await renderMachine(m, JSON.parse(v.fields_json), { fileId: f.id, versionLine: `Machine brochure ${f.id} · version ${v.version} approved ${fmtDate(v.approved_at)} · template ${TEMPLATE_VERSION} · regenerated ${fmtDate(Date.now())}` });
    } else if (f.kind === 'catalogue' || f.is_demo) {
      // made from current approved data; a catalogue whose machines changed is already outdated and is made fresh
      db.prepare("UPDATE rl_files SET status = 'outdated', updated_at = ? WHERE id = ?").run(Date.now(), f.id);
      const fresh = f.is_demo ? await demoCompanyBrochure(user) : await catalogue(user, JSON.parse(f.scope_json || '{}').family ? { family: JSON.parse(f.scope_json).family } : { machineIds: (JSON.parse(f.scope_json || '{}').machine_ids || []) });
      rl.audit(user, 'resource_file_regenerated', 'resource_file', f.id, { new_file: fresh.id });
      return fresh;
    }
  } catch (e) { if (e.status) throw e; rl.noteFail('resource_pdf', e); throw fail('Regeneration failed. The error was recorded for IT.', 500, 'PDF_FAILED'); }
  const abs = uploads.uploadPath(f.file_path); fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, buffer);
  db.prepare('UPDATE rl_files SET checksum = ?, file_size = ?, updated_at = ? WHERE id = ?').run(rl.sha(buffer), buffer.length, Date.now(), f.id);
  rl.noteOk('resource_pdf');
  rl.audit(user, 'resource_file_regenerated', 'resource_file', f.id, { kind: f.kind, bytes: buffer.length });
  return fileRow(f.id);
}

module.exports = { ASSET_KINDS, uploadAsset, verifyFile, ensureAssetCols, isExpired, TEMPLATE_VERSION, machineBrochure, machinePreview, catalogue, companyBrochure, demoCompanyBrochure, uploadCompanyBrochure, approveFile, withdrawFile, regenerate, fileRow, fileBuffer, photoFile, safe };
