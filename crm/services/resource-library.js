'use strict';
// Product Resource Library — data, review and approval (19 Dec 2026). One common module for every panel.
//
// Source: data/product-library/snapshot.json, built read-only from the chatbot (scripts/product-library/build-snapshot.js).
// Every value carries a status. Only APPROVED values reach a customer:
//   needs_review  copied from the website / chatbot, waiting for the content approver
//   approved      approved by the content approver (Super Admin by default)
//   held          kept back on purpose (several capacity figures, placeholders, form fields, broken characters)
//   ai_draft      written by the chatbot's AI (spare parts, FAQs): internal only, can never be approved as it is
//   changed       a refresh brought a different value; the approved value stays in use until it is reviewed
//   removed       the source no longer has it; the approved value stays in use until it is reviewed
// "Refresh product data" never overwrites an approved value, a manual correction, a version or a share record.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../db');

const SNAPSHOT = path.join(__dirname, '..', 'data', 'product-library', 'snapshot.json');
const SETTINGS_KEY = 'resource_library_settings';
const DEFAULTS = {
  approver_tiers: ['super_admin', 'sales_head'],   // approve customer-facing content (owner decision D6, 21 Dec 2026: the authorised Sales Head publishes)
  uploader_tiers: ['marketing_manager', 'marketing_executive'], // D6: Marketing uploads brochures, photos, catalogues and video links
  verifier_tiers: ['production'],                  // D6: the technical team checks the specifications before approval
  maintainer_tiers: ['super_admin', 'crm_admin'],  // upload / replace / regenerate / refresh / monitor
  use_tiers: ['sales_engineer'],                   // preview, download and share with customers (Super Admin always can)
  price_visible_tiers: [],                         // selling price in catalogues: hidden for everyone by default
  repeat_warn_days: 7,                             // same resource to the same customer inside this window -> confirm first
  follow_up_days: 2,                               // default follow-up after a share (the employee can change it)
};

// ---- settings and permissions ----------------------------------------------------------------------------------
function getSettings() {
  let saved = {};
  try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(SETTINGS_KEY); if (r) saved = JSON.parse(r.value) || {}; } catch (_) { saved = {}; }
  const out = { ...DEFAULTS, ...saved };
  ['approver_tiers', 'maintainer_tiers', 'use_tiers', 'price_visible_tiers', 'uploader_tiers', 'verifier_tiers'].forEach((k) => { if (!Array.isArray(out[k])) out[k] = DEFAULTS[k]; });
  out.repeat_warn_days = Math.max(0, Math.min(90, Number(out.repeat_warn_days) || 0));
  out.follow_up_days = Math.max(0, Math.min(30, Number(out.follow_up_days) || 0));
  return out;
}
const isSuper = (u) => Boolean(u && (u.role === 'admin' || u.tier === 'super_admin'));
const can = {
  approve: (u) => isSuper(u) || Boolean(u && getSettings().approver_tiers.includes(u.tier)),
  maintain: (u) => isSuper(u) || Boolean(u && getSettings().maintainer_tiers.includes(u.tier)),
  use: (u) => isSuper(u) || Boolean(u && getSettings().use_tiers.includes(u.tier)),
  seePrice: (u) => Boolean(u && getSettings().price_visible_tiers.includes(u.tier)),
  upload: (u) => isSuper(u) || Boolean(u && (getSettings().maintainer_tiers.includes(u.tier) || getSettings().uploader_tiers.includes(u.tier))),
  verify: (u) => isSuper(u) || Boolean(u && getSettings().verifier_tiers.includes(u.tier)),
  settings: (u) => isSuper(u), // permissions are business decisions: Super Admin only
};
function saveSettings(user, input) {
  if (!can.settings(user)) { const e = new Error('Only the Super Admin can change resource permissions.'); e.status = 403; throw e; }
  const before = getSettings();
  const next = { ...before };
  const TIER = /^[a-z_]{2,40}$/;
  ['approver_tiers', 'maintainer_tiers', 'use_tiers', 'price_visible_tiers', 'uploader_tiers', 'verifier_tiers'].forEach((k) => {
    if (Array.isArray(input[k])) next[k] = [...new Set(input[k].map(String).filter((t) => TIER.test(t)))];
  });
  if (input.repeat_warn_days != null) next.repeat_warn_days = Number(input.repeat_warn_days);
  if (input.follow_up_days != null) next.follow_up_days = Number(input.follow_up_days);
  // IT can never be given content approval here; content approval and technical maintenance stay separate.
  next.approver_tiers = next.approver_tiers.filter((t) => t !== 'crm_admin');
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(SETTINGS_KEY, JSON.stringify(next), user.id, Date.now());
  audit(user, 'resource_settings_changed', 'resource_settings', SETTINGS_KEY, { before, after: getSettings() });
  return getSettings();
}

function audit(user, action, type, id, details) {
  try { require('../routes/audit-log').audit(user ? user.id : null, action, type, String(id), details); } catch (_) { /* never block */ }
}

// ---- review rules (applied on import) ----------------------------------------------------------------------------
const FORM_FIELDS = new Set(['select machine', 'name of the project line required', 'capacity required / day']);
const INDUSTRY_LABELS = new Set(['industries served', 'application']);
const PLACEHOLDER = /^(other \(specify\)|custom capacity|n\.?a\.?|-+|nil|none|tbd|to be decided|as per requirement)$/i;
const CAPACITY = /capacity|speed|output|throughput/i;
const RENAME = { 'other specification': 'Key features', size: 'Pack size range', 'size (other)': 'Pack size range (other)' };
const short = (s, n = 120) => (String(s || '').length > n ? `${String(s).slice(0, n - 1)}…` : String(s || ''));

/** The fields one snapshot machine gives, each with its starting status. */
function fieldsFor(m) {
  const out = [];
  const add = (key, label, kind, value, extra = {}) => { if (value == null || value === '' || (Array.isArray(value) && !value.length)) return; out.push({ key, label, kind, sort: out.length, value: typeof value === 'string' ? value : JSON.stringify(value), source: 'website', status: 'needs_review', held_reason: null, ...extra }); };
  add('name', 'Machine name', 'text', m.name);
  add('description', 'Description', 'text', m.description);
  add('purpose', 'Purpose', 'text', m.purpose);
  add('how_it_works', 'How it works', 'text', m.how_it_works);
  const specs = (m.specs || []).filter((s) => s.label && s.value);
  const industries = specs.find((s) => INDUSTRY_LABELS.has(s.label.toLowerCase()));
  add('industries', 'Industries', 'text', industries ? industries.value : null);
  add('application', 'Suitable products', 'text', m.application);
  const capacity = specs.filter((s) => CAPACITY.test(s.label) && !PLACEHOLDER.test(s.value) && !FORM_FIELDS.has(s.label.toLowerCase()));
  const severalCapacities = new Set(capacity.map((s) => s.value.toLowerCase())).size > 1;
  const seen = new Set();
  specs.forEach((s) => {
    const low = s.label.toLowerCase();
    if (INDUSTRY_LABELS.has(low)) return;
    let key = `spec:${s.label}`; if (seen.has(key)) return; seen.add(key);
    const label = RENAME[low] || s.label;
    let held = null;
    if (FORM_FIELDS.has(low)) held = 'A website enquiry-form field, not a machine specification';
    else if (PLACEHOLDER.test(s.value)) held = 'Placeholder text, not a value';
    else if (/\uFFFD/.test(s.value)) held = 'Broken characters in the source';
    else if (CAPACITY.test(s.label) && severalCapacities) held = 'Several different capacity / speed figures for this machine: approve one';
    add(key, label, 'spec', s.value, held ? { status: 'held', held_reason: held } : {});
  });
  (m.images || []).filter((u) => /^https?:\/\//i.test(u)).forEach((u, i) => add(`image:${i + 1}`, `Photo ${i + 1}`, 'image', u));
  (m.videos || []).filter((u) => /^https?:\/\//i.test(u)).forEach((u, i) => add(`video:${i + 1}`, `Demo video ${i + 1}`, 'video', u));
  if ((m.end_products || []).length) add('end_products', 'End products (for suggestions)', 'list', (m.end_products || []).map((e) => e.name));
  if ((m.ai_spare_parts || []).length) add('ai_spare_parts', 'Spare parts (AI draft)', 'ai_draft', m.ai_spare_parts, { source: 'ai_draft', status: 'ai_draft', held_reason: 'Written by the chatbot AI; never shown to customers' });
  if ((m.ai_faqs || []).length) add('ai_faqs', 'FAQs (AI draft)', 'ai_draft', m.ai_faqs, { source: 'ai_draft', status: 'ai_draft', held_reason: 'Written by the chatbot AI; never shown to customers' });
  return out;
}

// ---- import / refresh ------------------------------------------------------------------------------------------
function loadSnapshot(file = SNAPSHOT) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!raw || raw.kind !== 'technopac_product_snapshot' || !Array.isArray(raw.machines)) throw new Error('Not a product snapshot file');
  return raw;
}
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Imports or refreshes from a snapshot. Safe to run again: approvals, manual corrections, versions and shares are kept. */
function importSnapshot(user, snapshot = null) {
  const now = Date.now();
  const run = db.prepare('INSERT INTO rl_imports (started_at, run_by, status) VALUES (?, ?, ?)').run(now, user ? user.id : null, 'running').lastInsertRowid;
  try {
    const snap = snapshot || loadSnapshot();
    const counts = { machines_new: 0, machines_changed: 0, fields_changed: 0, machines_gone: 0, fields_new: 0 };
    const priceByName = new Map();
    try { db.prepare('SELECT id, product_name FROM product_price_list WHERE is_active = 1').all().forEach((p) => { if (!priceByName.has(norm(p.product_name))) priceByName.set(norm(p.product_name), p.id); }); } catch (_) { /* price list optional */ }
    const tx = db.transaction(() => {
      const seenKeys = new Set();
      for (const m of snap.machines) {
        const sourceKey = `chatbot:${m.chatbot_id}`; seenKeys.add(sourceKey);
        let row = db.prepare('SELECT * FROM rl_machines WHERE source_key = ?').get(sourceKey);
        if (!row) {
          const id = db.prepare(`INSERT INTO rl_machines (source_key, chatbot_id, website_id, name, slug, family, subfamily, status, price_list_id, website_updated_at, created_at, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(sourceKey, m.chatbot_id, m.website_id, m.name, m.slug, m.family, m.subfamily, 'needs_review', priceByName.get(norm(m.name)) || null, m.website_updated_at, now, now).lastInsertRowid;
          row = db.prepare('SELECT * FROM rl_machines WHERE id = ?').get(id); counts.machines_new++;
        } else {
          db.prepare(`UPDATE rl_machines SET website_id = ?, slug = ?, family = ?, subfamily = ?, in_source = 1, website_updated_at = ?,
            price_list_id = COALESCE(price_list_id, ?), updated_at = ? WHERE id = ?`).run(m.website_id, m.slug, m.family, m.subfamily, m.website_updated_at, priceByName.get(norm(m.name)) || null, now, row.id);
        }
        const existing = new Map(db.prepare('SELECT * FROM rl_fields WHERE machine_id = ?').all(row.id).map((f) => [f.field_key, f]));
        let changedHere = 0;
        const wanted = fieldsFor(m);
        for (const f of wanted) {
          const old = existing.get(f.key);
          if (!old) {
            db.prepare(`INSERT INTO rl_fields (machine_id, field_key, label, kind, sort, value, source, status, held_reason, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
              .run(row.id, f.key, f.label, f.kind, f.sort, f.value, f.source, f.status, f.held_reason, now);
            counts.fields_new++; if (row.approved_version > 0) changedHere++;
            continue;
          }
          db.prepare('UPDATE rl_fields SET sort = ? WHERE id = ?').run(f.sort, old.id);
          if (old.source === 'manual') continue;              // a person's correction is never overwritten by a refresh
          if (old.value === f.value && old.status !== 'removed') continue;
          if (old.approved_value != null) {                   // keep the approved value in use; ask for a review of the new one
            const status = old.approved_value === f.value ? 'approved' : 'changed';
            db.prepare('UPDATE rl_fields SET value = ?, status = ?, held_reason = ?, updated_at = ? WHERE id = ?').run(f.value, status, status === 'changed' ? (f.held_reason || 'Changed in the source; the approved value is used until reviewed') : null, now, old.id);
            if (status === 'changed') { counts.fields_changed++; changedHere++; }
          } else if (old.status !== 'held' || f.status === 'held') {
            db.prepare('UPDATE rl_fields SET value = ?, status = ?, held_reason = ?, updated_at = ? WHERE id = ?').run(f.value, f.status, f.held_reason, now, old.id);
            counts.fields_changed++;
          } else {                                            // held by a person: keep it held, take the new value for review
            db.prepare('UPDATE rl_fields SET value = ?, updated_at = ? WHERE id = ?').run(f.value, now, old.id);
            counts.fields_changed++;
          }
        }
        const wantedKeys = new Set(wanted.map((f) => f.key));
        for (const [key, old] of existing) {
          if (wantedKeys.has(key) || old.source === 'manual' || ['removed', 'gone'].includes(old.status)) continue;
          if (old.approved_value != null) { db.prepare("UPDATE rl_fields SET status = 'removed', held_reason = ?, updated_at = ? WHERE id = ?").run('No longer in the source; the approved value is used until reviewed', now, old.id); changedHere++; counts.fields_changed++; }
          else db.prepare("UPDATE rl_fields SET status = 'gone', updated_at = ? WHERE id = ?").run(now, old.id);
        }
        if (changedHere) counts.machines_changed++;
        refreshPending(row.id);
      }
      const gone = db.prepare('SELECT id, source_key FROM rl_machines WHERE in_source = 1').all().filter((r) => !seenKeys.has(r.source_key));
      gone.forEach((r) => db.prepare('UPDATE rl_machines SET in_source = 0, updated_at = ? WHERE id = ?').run(now, r.id));
      counts.machines_gone = gone.length;
    });
    tx();
    db.prepare(`UPDATE rl_imports SET finished_at = ?, snapshot_checksum = ?, snapshot_built_at = ?, machines_new = ?, machines_changed = ?, fields_changed = ?, machines_gone = ?, status = 'success' WHERE id = ?`)
      .run(Date.now(), snap.checksum || null, snap.built_at || null, counts.machines_new, counts.machines_changed, counts.fields_changed, counts.machines_gone, run);
    audit(user, 'resource_import', 'resource_import', run, { ...counts, snapshot_built_at: snap.built_at, machines_in_snapshot: snap.machines.length });
    noteOk('resource_import');
    return { import_id: run, ...counts, machines_in_snapshot: snap.machines.length };
  } catch (e) {
    db.prepare("UPDATE rl_imports SET finished_at = ?, status = 'failed', error = ? WHERE id = ?").run(Date.now(), String(e.message || e).slice(0, 300), run);
    noteFail('resource_import', e);
    throw e;
  }
}

function refreshPending(machineId) {
  const n = db.prepare("SELECT COUNT(*) n FROM rl_fields WHERE machine_id = ? AND status IN ('changed', 'removed')").get(machineId).n
    + db.prepare("SELECT COUNT(*) n FROM rl_fields f JOIN rl_machines m ON m.id = f.machine_id WHERE f.machine_id = ? AND m.approved_version > 0 AND f.status = 'needs_review'").get(machineId).n;
  db.prepare('UPDATE rl_machines SET pending_changes = ? WHERE id = ?').run(n, machineId);
  return n;
}

const noteFail = (src, e) => { try { require('./system-failure-alerts').noteFailure(src, e); } catch (_) { /* optional */ } };
const noteOk = (src) => { try { require('./system-failure-alerts').noteSuccess(src); } catch (_) { /* optional */ } };

// ---- reading --------------------------------------------------------------------------------------------------
const parseVal = (f, v) => (['list', 'ai_draft'].includes(f.kind) ? (() => { try { return JSON.parse(v); } catch (_) { return v; } })() : v);

/** Approved fields of a machine: what a customer may see. Held fields are never included. */
function approvedFields(machineId) {
  return db.prepare("SELECT * FROM rl_fields WHERE machine_id = ? AND approved_value IS NOT NULL AND status NOT IN ('held', 'gone', 'ai_draft') ORDER BY sort").all(machineId)
    .map((f) => ({ key: f.field_key, label: f.label, kind: f.kind, value: parseVal(f, f.approved_value) }));
}
/** What the brochure WOULD show if approved now (internal preview only, never shared). */
function previewFields(machineId) {
  return db.prepare("SELECT * FROM rl_fields WHERE machine_id = ? AND status IN ('needs_review', 'approved', 'changed') AND kind != 'ai_draft' ORDER BY sort").all(machineId)
    .map((f) => ({ key: f.field_key, label: f.label, kind: f.kind, value: parseVal(f, f.value) }));
}

function machine(id) { return db.prepare('SELECT * FROM rl_machines WHERE id = ?').get(id); }

function machineDetail(user, id) {
  const m = machine(id); if (!m) return null;
  const admin = can.maintain(user) || can.approve(user);
  const fields = db.prepare("SELECT * FROM rl_fields WHERE machine_id = ? AND status != 'gone' ORDER BY sort").all(id);
  const out = { ...publicMachine(m, user), fields: admin ? fields.map((f) => ({ key: f.field_key, label: f.label, kind: f.kind, source: f.source, status: f.status, held_reason: f.held_reason, value: parseVal(f, f.value), approved_value: f.approved_value == null ? null : parseVal(f, f.approved_value), approved_at: f.approved_at })) : approvedFields(id) };
  if (admin) out.versions = db.prepare('SELECT version, approved_by, approved_at, note, (SELECT name FROM users u WHERE u.id = v.approved_by) AS approved_by_name FROM rl_versions v WHERE machine_id = ? ORDER BY version DESC').all(id);
  return out;
}

function publicMachine(m, user) {
  const photo = db.prepare("SELECT approved_value FROM rl_fields WHERE machine_id = ? AND kind = 'image' AND approved_value IS NOT NULL AND status NOT IN ('held', 'gone') ORDER BY sort LIMIT 1").get(m.id);
  const counts = db.prepare(`SELECT SUM(kind = 'image' AND approved_value IS NOT NULL AND status NOT IN ('held','gone')) photos, SUM(kind = 'video' AND approved_value IS NOT NULL AND status NOT IN ('held','gone')) videos,
    SUM(status = 'needs_review') to_review, SUM(status = 'held') held, SUM(status = 'ai_draft') ai_drafts, SUM(status IN ('changed','removed')) changed FROM rl_fields WHERE machine_id = ?`).get(m.id);
  const out = { id: m.id, name: m.name, family: m.family, subfamily: m.subfamily, status: m.status, approved_version: m.approved_version, approved_at: m.approved_at,
    customer_ready: m.status === 'approved' && m.approved_version > 0, pending_changes: m.pending_changes, in_source: m.in_source,
    photo: photo ? photo.approved_value : null, photos: counts.photos || 0, videos: counts.videos || 0 };
  if (can.maintain(user) || can.approve(user)) Object.assign(out, { to_review: counts.to_review || 0, held: counts.held || 0, ai_drafts: counts.ai_drafts || 0, changed: counts.changed || 0, price_list_id: m.price_list_id, chatbot_id: m.chatbot_id });
  if (can.seePrice(user) && m.price_list_id) { const p = db.prepare('SELECT base_selling_price FROM product_price_list WHERE id = ?').get(m.price_list_id); out.selling_price = p ? p.base_selling_price : null; }
  return out;
}

function listMachines(user, { family, status, q, limit = 400 } = {}) {
  const where = []; const args = [];
  if (family) { where.push('family = ?'); args.push(family); }
  if (status === 'approved') where.push("status = 'approved' AND approved_version > 0");
  else if (status === 'needs_review') where.push("status = 'needs_review'");
  else if (status === 'changed') where.push('pending_changes > 0');
  else if (status === 'withdrawn') where.push("status = 'withdrawn'");
  if (!(can.maintain(user) || can.approve(user))) where.push("status = 'approved' AND approved_version > 0");
  if (q) { where.push('(name LIKE ? OR family LIKE ? OR subfamily LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const rows = db.prepare(`SELECT * FROM rl_machines ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY family, name LIMIT ?`).all(...args, Math.min(1000, Number(limit) || 400));
  return rows.map((m) => publicMachine(m, user));
}

function families(user) {
  const admin = can.maintain(user) || can.approve(user);
  return db.prepare(`SELECT family, COUNT(*) machines, SUM(status = 'approved' AND approved_version > 0) approved, SUM(status = 'needs_review') to_review, SUM(pending_changes > 0) changed
    FROM rl_machines WHERE in_source = 1 OR status = 'approved' GROUP BY family ORDER BY family`).all()
    .filter((f) => admin || f.approved > 0).map((f) => (admin ? f : { family: f.family, machines: f.approved, approved: f.approved }));
}

// ---- approval --------------------------------------------------------------------------------------------------
const APPROVABLE = new Set(['needs_review', 'changed', 'removed']);

/** What approving would do, per machine (shown to the approver before they confirm). */
function approvalPreview({ machineIds = [], family = null } = {}) {
  const ids = family ? db.prepare("SELECT id FROM rl_machines WHERE family = ? AND status != 'withdrawn' ORDER BY name").all(family).map((r) => r.id) : machineIds.map(Number);
  return ids.map((id) => {
    const m = machine(id); if (!m) return null;
    const fields = db.prepare("SELECT * FROM rl_fields WHERE machine_id = ? AND status != 'gone' ORDER BY sort").all(id);
    const will = fields.filter((f) => APPROVABLE.has(f.status)).map((f) => ({ key: f.field_key, label: f.label, kind: f.kind, change: f.status === 'removed' ? 'remove' : (f.approved_value == null ? 'new' : 'update'), old: f.approved_value == null ? null : short(f.approved_value), new: f.status === 'removed' ? null : short(f.value) }));
    const skipped = fields.filter((f) => ['held', 'ai_draft'].includes(f.status)).map((f) => ({ key: f.field_key, label: f.label, status: f.status, reason: f.held_reason, value: short(f.value, 80) }));
    const hasName = fields.some((f) => f.field_key === 'name' && (APPROVABLE.has(f.status) || f.approved_value != null));
    const hasBody = fields.some((f) => ['description', 'purpose'].includes(f.field_key) && (APPROVABLE.has(f.status) || f.approved_value != null));
    return { machine_id: id, name: m.name, family: m.family, current_version: m.approved_version, will_approve: will, skipped, blocked: !hasName || !hasBody ? 'This machine has no name or description to approve' : null,
      files_affected: db.prepare("SELECT COUNT(*) n FROM rl_files WHERE (machine_id = ? OR (kind = 'catalogue' AND scope_json LIKE ?)) AND status = 'current'").get(id, `%"${id}"%`).n };
  }).filter(Boolean);
}

function snapshotVersion(machineId, user, note) {
  const m = machine(machineId);
  const version = Number(m.approved_version || 0) + 1;
  const now = Date.now();
  db.prepare('INSERT INTO rl_versions (machine_id, version, fields_json, approved_by, approved_at, note) VALUES (?,?,?,?,?,?)').run(machineId, version, JSON.stringify(approvedFields(machineId)), user.id, now, note || null);
  db.prepare("UPDATE rl_machines SET status = CASE WHEN status = 'withdrawn' THEN status ELSE 'approved' END, approved_version = ?, approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?").run(version, user.id, now, now, machineId);
  // Files made from the old version are kept (anything already shared stays as it was) but marked outdated.
  db.prepare("UPDATE rl_files SET status = 'outdated', updated_at = ? WHERE status = 'current' AND (machine_id = ? OR (kind = 'catalogue' AND scope_json LIKE ?))").run(now, machineId, `%"${machineId}"%`);
  return version;
}

function forbid(msg) { const e = new Error(msg); e.status = 403; return e; }
function bad(msg, status = 400) { const e = new Error(msg); e.status = status; return e; }

/** Approves every reviewable field of one machine. Held and AI-draft fields are never approved here. */
function approveMachine(user, machineId, note) {
  if (!can.approve(user)) throw forbid('Only the content approver can approve customer-facing content.');
  const [p] = approvalPreview({ machineIds: [machineId] });
  if (!p) throw bad('Machine not found', 404);
  if (p.blocked) throw bad(p.blocked, 409);
  const now = Date.now();
  db.transaction(() => {
    db.prepare("UPDATE rl_fields SET approved_value = value, status = 'approved', held_reason = NULL, approved_by = ?, approved_at = ?, updated_at = ? WHERE machine_id = ? AND status IN ('needs_review', 'changed')").run(user.id, now, now, machineId);
    db.prepare("UPDATE rl_fields SET approved_value = NULL, status = 'gone', approved_by = ?, approved_at = ?, updated_at = ? WHERE machine_id = ? AND status = 'removed'").run(user.id, now, now, machineId);
    snapshotVersion(machineId, user, note);
    refreshPending(machineId);
  })();
  audit(user, 'resource_machine_approved', 'resource_machine', machineId, { name: p.name, version: machine(machineId).approved_version, fields_approved: p.will_approve.length, skipped: p.skipped.map((s) => `${s.label} (${s.status})`), note: note || null });
  return { machine_id: machineId, version: machine(machineId).approved_version, approved: p.will_approve.length, skipped: p.skipped.length };
}

function approveFamily(user, family, note) {
  if (!can.approve(user)) throw forbid('Only the content approver can approve customer-facing content.');
  const pre = approvalPreview({ family });
  if (!pre.length) throw bad('No machines in this family', 404);
  const done = []; const blocked = []; const nothing = [];
  pre.forEach((p) => {
    if (p.blocked) { blocked.push({ machine_id: p.machine_id, name: p.name, reason: p.blocked }); return; }
    if (!p.will_approve.length) { nothing.push(p.machine_id); return; }
    done.push(approveMachine(user, p.machine_id, note || `Family approval: ${family}`));
  });
  audit(user, 'resource_family_approved', 'resource_family', family, { approved: done.length, blocked: blocked.length, unchanged: nothing.length, note: note || null });
  return { family, approved: done.length, fields_approved: done.reduce((n, d) => n + d.approved, 0), blocked, unchanged: nothing.length };
}

function fieldRow(machineId, key) {
  const f = db.prepare('SELECT * FROM rl_fields WHERE machine_id = ? AND field_key = ?').get(machineId, key);
  if (!f) throw bad('Field not found', 404);
  return f;
}

/** One field. A held value (for example one of several capacity figures) needs this individual, recorded decision. */
function approveField(user, machineId, key, note) {
  if (!can.approve(user)) throw forbid('Only the content approver can approve customer-facing content.');
  const f = fieldRow(machineId, key);
  if (f.status === 'ai_draft') throw bad('AI-written text cannot be approved as it is. Correct it first (it then becomes a manual entry) and approve that.', 409);
  if (f.status === 'held' && !String(note || '').trim()) throw bad('A held value needs a short reason to approve it (for example "capacity checked with production").', 400);
  if (f.status === 'approved' && f.approved_value === f.value) return { unchanged: true };
  const now = Date.now();
  db.transaction(() => {
    if (f.status === 'removed') db.prepare("UPDATE rl_fields SET approved_value = NULL, status = 'gone', approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?").run(user.id, now, now, f.id);
    else db.prepare("UPDATE rl_fields SET approved_value = value, status = 'approved', held_reason = NULL, approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?").run(user.id, now, now, f.id);
    if (machine(machineId).approved_version > 0) snapshotVersion(machineId, user, note || `Field approved: ${f.label}`);
    refreshPending(machineId);
  })();
  audit(user, 'resource_field_approved', 'resource_machine', machineId, { field: key, label: f.label, old_value: f.approved_value, new_value: f.status === 'removed' ? null : f.value, was: f.status, note: note || null });
  return { machine_id: machineId, field: key, version: machine(machineId).approved_version };
}

function holdField(user, machineId, key, reason) {
  if (!can.approve(user)) throw forbid('Only the content approver can hold customer-facing content.');
  const f = fieldRow(machineId, key);
  if (!String(reason || '').trim()) throw bad('Say why the value is held.');
  const wasPublished = f.approved_value != null;
  db.transaction(() => {
    db.prepare("UPDATE rl_fields SET status = 'held', held_reason = ?, updated_at = ? WHERE id = ?").run(String(reason).trim().slice(0, 200), Date.now(), f.id);
    if (wasPublished && machine(machineId).approved_version > 0) snapshotVersion(machineId, user, `Held: ${f.label}`);
    refreshPending(machineId);
  })();
  audit(user, 'resource_field_held', 'resource_machine', machineId, { field: key, label: f.label, old_status: f.status, reason });
  return { machine_id: machineId, field: key };
}

/** A person's correction. It becomes a manual value that a refresh never overwrites, and waits for approval. */
function editField(user, machineId, key, value, note) {
  if (!can.approve(user)) throw forbid('Only the content approver can change customer-facing content.');
  const f = fieldRow(machineId, key);
  const v = f.kind === 'list' || f.kind === 'ai_draft' ? JSON.stringify(Array.isArray(value) ? value : String(value || '').split('\n').map((s) => s.trim()).filter(Boolean)) : String(value || '').trim();
  if (!v || v === '[]') throw bad('Enter a value, or hold the field instead.');
  if (v.length > 4000) throw bad('That value is too long (4,000 characters at most).');
  db.prepare("UPDATE rl_fields SET value = ?, source = 'manual', kind = CASE WHEN kind = 'ai_draft' THEN 'list' ELSE kind END, label = REPLACE(label, ' (AI draft)', ''), status = 'needs_review', held_reason = 'Corrected by hand; approve to publish', updated_at = ? WHERE id = ?").run(v, Date.now(), f.id);
  refreshPending(machineId);
  audit(user, 'resource_field_edited', 'resource_machine', machineId, { field: key, label: f.label, old_value: f.value, new_value: v, note: note || null });
  return { machine_id: machineId, field: key, status: 'needs_review' };
}

function withdrawMachine(user, machineId, reason) {
  if (!can.approve(user)) throw forbid('Only the content approver can withdraw a machine.');
  if (!String(reason || '').trim()) throw bad('Say why the machine is withdrawn.');
  const m = machine(machineId); if (!m) throw bad('Machine not found', 404);
  db.prepare("UPDATE rl_machines SET status = 'withdrawn', updated_at = ? WHERE id = ?").run(Date.now(), machineId);
  db.prepare("UPDATE rl_files SET status = 'withdrawn', customer_ready = 0, updated_at = ? WHERE machine_id = ? AND status IN ('current', 'outdated')").run(Date.now(), machineId);
  audit(user, 'resource_machine_withdrawn', 'resource_machine', machineId, { name: m.name, reason });
  return { machine_id: machineId, status: 'withdrawn' };
}
function restoreMachine(user, machineId) {
  if (!can.approve(user)) throw forbid('Only the content approver can restore a machine.');
  const m = machine(machineId); if (!m) throw bad('Machine not found', 404);
  db.prepare("UPDATE rl_machines SET status = ?, updated_at = ? WHERE id = ?").run(m.approved_version > 0 ? 'approved' : 'needs_review', Date.now(), machineId);
  audit(user, 'resource_machine_restored', 'resource_machine', machineId, { name: m.name });
  return { machine_id: machineId, status: machine(machineId).status };
}

// ---- suggestions for a customer's requirement --------------------------------------------------------------------
const STOP = new Set(['machine', 'machines', 'automatic', 'semi', 'fully', 'packing', 'packaging', 'the', 'and', 'for', 'with', 'of', 'a', 'an', 'in', 'to', 'kg', 'gm', 'g', 'ml', 'ltr', 'litre', 'need', 'want', 'required', 'requirement', 'type', 'unit', 'plant', 'line', 'per', 'hour', 'day', 'pack', 'packs', 'pouch', 'pouches']);
const words = (s) => norm(s).split(' ').filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));

/** Suggested machines for a free-text requirement. Always "Suggested — please check", never a guaranteed match. */
function suggest(text, { limit = 6, includeUnapproved = false } = {}) {
  const t = norm(text); const tw = new Set(words(text));
  if (!t) return [];
  const rows = db.prepare(`SELECT m.*, (SELECT value FROM rl_fields f WHERE f.machine_id = m.id AND f.field_key = 'end_products') AS ends,
    (SELECT value FROM rl_fields f WHERE f.machine_id = m.id AND f.field_key = 'application') AS app FROM rl_machines m WHERE m.status != 'withdrawn' AND (m.in_source = 1 OR m.approved_version > 0)`).all();
  const scored = [];
  for (const m of rows) {
    const ready = m.status === 'approved' && m.approved_version > 0;
    if (!ready && !includeUnapproved) continue;
    let score = 0; const why = [];
    let ends = []; try { ends = JSON.parse(m.ends || '[]'); } catch (_) { ends = []; }
    const hitEnds = ends.filter((e) => { const n = norm(e); return n.length > 2 && (` ${t} `).includes(` ${n} `); });
    if (hitEnds.length) { score += 6 + Math.min(4, hitEnds.length); why.push(`packs ${hitEnds.slice(0, 3).join(', ')}`); }
    const nameWords = words(m.name);
    const hitName = nameWords.filter((w) => tw.has(w));
    if (hitName.length) { score += 3 * hitName.length; why.push(`name matches "${hitName.join(' ')}"`); }
    const sub = words(`${m.subfamily} ${m.family}`).filter((w) => tw.has(w) && !hitName.includes(w));
    if (sub.length) { score += sub.length; why.push(`family ${m.family}`); }
    if (!hitEnds.length && !hitName.length) {
      const appHits = words(m.app || '').filter((w) => tw.has(w));
      if (appHits.length) { score += Math.min(3, appHits.length); why.push(`suitable for ${[...new Set(appHits)].slice(0, 2).join(', ')}`); }
    }
    if (score > 0) scored.push({ machine_id: m.id, name: m.name, family: m.family, score, reason: why.join('; '), customer_ready: ready, label: 'Suggested — please check' });
  }
  return scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit);
}

function suggestForLead(lead, opts) {
  const text = [lead.product, lead.machine_requirement, lead.machine_description, lead.machine_type].filter(Boolean).join(' ');
  return { text, suggestions: suggest(text, opts) };
}

function nextFileId() {
  const r = db.prepare("SELECT id FROM rl_files WHERE id LIKE 'RES-%' ORDER BY CAST(SUBSTR(id, 5) AS INTEGER) DESC LIMIT 1").get();
  return `RES-${String((r ? Number(r.id.slice(4)) : 0) + 1).padStart(4, '0')}`;
}
const sha = (x) => crypto.createHash('sha256').update(typeof x === 'string' || Buffer.isBuffer(x) ? x : JSON.stringify(x)).digest('hex');

module.exports = {
  SNAPSHOT, DEFAULTS, getSettings, saveSettings, can, isSuper, audit,
  fieldsFor, loadSnapshot, importSnapshot,
  approvedFields, previewFields, machine, machineDetail, listMachines, families,
  approvalPreview, approveMachine, approveFamily, approveField, holdField, editField, withdrawMachine, restoreMachine,
  suggest, suggestForLead, nextFileId, sha, noteFail, noteOk,
};
