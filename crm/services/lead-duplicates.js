/**
 * B-4 customer identity (decision 15 Oct 2026): a lead may be the same customer as another lead
 * when their normalised phone, email or GST numbers match. Matches are FLAGGED for a
 * human to review; nothing is ever merged automatically.
 *
 *   lead_duplicate_flags(lead_id, matched_lead_id, match_on, status, reviewed_by, reviewed_at, review_note)
 *     status: open -> duplicate | not_duplicate
 *
 * Customer history (SP-18) uses the same identity: other leads with the same phone, email or GST number.
 * Records outside the viewer's scope are summarised ("handled by another branch"), not shown.
 */

const db = require('../db');

let schemaReady = false;
function ensureSchema() {
  if (schemaReady) return;
  const cols = db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
  // Additive and nullable: existing leads simply have no GST number.
  if (!cols.includes('gst_number')) db.exec('ALTER TABLE leads ADD COLUMN gst_number TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS lead_duplicate_flags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id TEXT NOT NULL,
    matched_lead_id TEXT NOT NULL,
    match_on TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    reviewed_by INTEGER,
    reviewed_at INTEGER,
    review_note TEXT,
    created_at INTEGER NOT NULL,
    UNIQUE(lead_id, matched_lead_id)
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_lead_dup_flags_status ON lead_duplicate_flags(status)');
  schemaReady = true;
}

function normalizePhone(raw) {
  if (!raw) return null;
  let digits = String(raw).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits.length >= 6 ? digits : null;
}

function normalizeGst(raw) {
  if (raw === undefined || raw === null) return null;
  const g = String(raw).toUpperCase().replace(/\s+/g, '');
  return g || null;
}

function normalizeEmail(raw) {
  const email = String(raw || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

// GSTIN: 2-digit state code, 10-character PAN, entity number, 'Z', checksum character.
function isValidGstin(g) {
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g);
}

/** Other leads that share this lead's normalised phone or GST number. */
function findMatches(lead) {
  ensureSchema();
  const phone = normalizePhone(lead.phone);
  const email = normalizeEmail(lead.email);
  const gst = normalizeGst(lead.gst_number);
  if (!phone && !email && !gst) return [];
  const byId = new Map();
  if (phone) {
    // Narrow by the last 6 digits in SQL (formatting characters stripped), then compare the normalised numbers exactly.
    const rows = db.prepare(`SELECT id, phone, gst_number FROM leads WHERE id != ?
      AND replace(replace(replace(replace(replace(phone, ' ', ''), '-', ''), '(', ''), ')', ''), '.', '') LIKE ?`).all(lead.id, `%${phone.slice(-6)}`);
    rows.filter((r) => normalizePhone(r.phone) === phone).forEach((r) => byId.set(r.id, new Set(['phone'])));
  }
  if (gst) {
    const rows = db.prepare('SELECT id FROM leads WHERE id != ? AND upper(replace(gst_number, \' \', \'\')) = ?').all(lead.id, gst);
    rows.forEach((r) => { const s = byId.get(r.id) || new Set(); s.add('gst'); byId.set(r.id, s); });
  }
  if (email) {
    const rows = db.prepare('SELECT id FROM leads WHERE id != ? AND lower(trim(email)) = ?').all(lead.id, email);
    rows.forEach((r) => { const s = byId.get(r.id) || new Set(); s.add('email'); byId.set(r.id, s); });
  }
  return [...byId.entries()].map(([id, on]) => ({ lead_id: id, match_on: [...on].sort().join('+') }));
}

/** Flags every match of this lead for review. Idempotent per pair. Returns the flags created. */
function flagPossibleDuplicates(leadId) {
  ensureSchema();
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  if (!lead) return [];
  const created = [];
  const now = Date.now();
  for (const m of findMatches(lead)) {
    const exists = db.prepare(`SELECT id FROM lead_duplicate_flags
      WHERE (lead_id = ? AND matched_lead_id = ?) OR (lead_id = ? AND matched_lead_id = ?)`).get(lead.id, m.lead_id, m.lead_id, lead.id);
    if (exists) {
      // A new identifier matching later (e.g. GST added) widens the reason on the open flag.
      db.prepare("UPDATE lead_duplicate_flags SET match_on = ? WHERE id = ? AND status = 'open'").run(m.match_on, exists.id);
      continue;
    }
    const info = db.prepare(`INSERT INTO lead_duplicate_flags (lead_id, matched_lead_id, match_on, status, created_at)
      VALUES (?, ?, ?, 'open', ?)`).run(lead.id, m.lead_id, m.match_on, now);
    created.push({ id: Number(info.lastInsertRowid), lead_id: lead.id, matched_lead_id: m.lead_id, match_on: m.match_on });
  }
  return created;
}

const REVIEWER_TIERS = ['super_admin', 'crm_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager', 'inside_sales'];
function canReview(user) {
  return !!user && (user.role === 'admin' || REVIEWER_TIERS.includes(user.tier));
}

function leadSummary(lead, visible) {
  if (!visible) {
    // Outside the viewer's scope: existence and owning branch only, no customer details.
    return { id: lead.id, restricted: true, state: lead.state || null, branch: lead.branch || null, status: lead.status };
  }
  const owner = lead.owner_id ? db.prepare('SELECT name FROM users WHERE id = ?').get(lead.owner_id) : null;
  return {
    id: lead.id, restricted: false, name: lead.name, company: lead.company, phone: lead.phone, gst_number: lead.gst_number || null,
    state: lead.state, branch: lead.branch, status: lead.status, owner_name: owner ? owner.name : null, created_at: lead.created_at,
    quotations: db.prepare('SELECT COUNT(*) n FROM quotations WHERE lead_id = ?').get(lead.id).n,
    orders: db.prepare('SELECT COUNT(*) n FROM orders WHERE lead_id = ?').get(lead.id).n,
    service_complaints: db.prepare('SELECT COUNT(*) n FROM service_complaints WHERE lead_id = ?').get(lead.id).n,
  };
}

/** Flags visible to the user: either side of the pair must be a lead the user can see. */
function listFlags(user, isLeadVisible, { status = 'open' } = {}) {
  ensureSchema();
  const rows = db.prepare(`SELECT * FROM lead_duplicate_flags ${status === 'all' ? '' : 'WHERE status = ?'} ORDER BY created_at DESC LIMIT 500`).all(...(status === 'all' ? [] : [status]));
  const out = [];
  for (const f of rows) {
    const a = db.prepare('SELECT * FROM leads WHERE id = ?').get(f.lead_id);
    const b = db.prepare('SELECT * FROM leads WHERE id = ?').get(f.matched_lead_id);
    if (!a || !b) continue;
    const va = isLeadVisible(a, user);
    const vb = isLeadVisible(b, user);
    if (!va && !vb) continue;
    out.push({ ...f, lead: leadSummary(a, va), matched_lead: leadSummary(b, vb) });
  }
  return out;
}

function reviewFlag(flagId, user, decision, note, isLeadVisible) {
  ensureSchema();
  if (!canReview(user)) return { status: 403, error: 'Only inside sales, managers or administrators can review possible duplicates' };
  if (!['duplicate', 'not_duplicate'].includes(decision)) return { status: 400, error: "decision must be 'duplicate' or 'not_duplicate'" };
  const f = db.prepare('SELECT * FROM lead_duplicate_flags WHERE id = ?').get(flagId);
  if (!f) return { status: 404, error: 'Flag not found' };
  const a = db.prepare('SELECT * FROM leads WHERE id = ?').get(f.lead_id);
  if (!a || !isLeadVisible(a, user)) return { status: 404, error: 'Flag not found' };
  if (f.status !== 'open') return { status: 409, error: `Flag already reviewed as ${f.status}` };
  // 11 Dec 2026: a possible duplicate HELD before assignment is resolved through the same rule as the Enquiry Desk
  // (released to the shared assignment, or closed as a duplicate), whichever screen the reviewer used.
  require('./intake-workflow').ensureSchema();
  const held = db.prepare('SELECT duplicate_hold FROM leads WHERE id = ?').get(f.lead_id);
  if (held && Number(held.duplicate_hold) === 1) {
    const r = require('./intake-workflow').resolveDuplicate(f.lead_id, user, decision === 'duplicate' ? 'duplicate' : 'genuine_new',
      (note && String(note).trim().length >= 5) ? note : (decision === 'duplicate' ? 'Reviewed: duplicate of the existing enquiry' : 'Reviewed: not a duplicate'), isLeadVisible);
    if (r.status !== 200) return r;
    return { status: 200, flag: db.prepare('SELECT * FROM lead_duplicate_flags WHERE id = ?').get(f.id), resolution: r };
  }
  db.prepare('UPDATE lead_duplicate_flags SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ? WHERE id = ?')
    .run(decision, user.id, Date.now(), note ? String(note).trim().slice(0, 500) : null, f.id);
  return { status: 200, flag: db.prepare('SELECT * FROM lead_duplicate_flags WHERE id = ?').get(f.id) };
}

/** Other enquiries of the same customer (same phone or GST), scope-aware. */
function customerHistory(lead, user, isLeadVisible) {
  ensureSchema();
  const related = findMatches(lead).map((m) => {
    const other = db.prepare('SELECT * FROM leads WHERE id = ?').get(m.lead_id);
    return { match_on: m.match_on, ...leadSummary(other, isLeadVisible(other, user)) };
  });
  const flags = db.prepare('SELECT * FROM lead_duplicate_flags WHERE lead_id = ? OR matched_lead_id = ? ORDER BY created_at DESC').all(lead.id, lead.id)
    .map((f) => ({ id: f.id, other_lead_id: f.lead_id === lead.id ? f.matched_lead_id : f.lead_id, match_on: f.match_on, status: f.status, reviewed_at: f.reviewed_at, review_note: f.review_note }));
  return { lead_id: lead.id, phone: lead.phone, gst_number: lead.gst_number || null, related, flags, can_review: canReview(user) };
}

module.exports = { ensureSchema, normalizeGst, normalizeEmail, isValidGstin, findMatches, flagPossibleDuplicates, listFlags, reviewFlag, customerHistory, canReview };
