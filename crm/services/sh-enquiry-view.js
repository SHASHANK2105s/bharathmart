'use strict';
/**
 * Enquiry view for managers (4 Dec 2026, owner's testing sheet, State Head Pipeline: "add an option to reassign the sales
 * engineer, a remark option for site visit, and a view option with the final quotation, the technical details of the
 * machine told by the client and an option to add a customer site"; the same for the Branch Head).
 *
 *   view(user, leadId)            enquiry, owner, final quotation, technical details, sites, site-visit remarks, visits,
 *                                 reassign candidates (Sales Engineers in the viewer's state / branch) and can_reassign
 *   addSite(user, leadId, body)   a customer site (plant / factory / godown address) - kept on the enquiry's customer
 *   addRemark(user, leadId, body) a site-visit (or general) remark; the enquiry owner and the Branch Head(s) are told
 * Reassignment itself uses POST /api/leads/:id/assign (lead_assignment Edit, scope-checked there).
 * Nothing here changes the enquiry, its stage or a quotation.
 */
const db = require('../db');
const { checkModulePermission } = require('./rbac-discount-engine');

const VIEW_TIERS = ['state_head', 'branch_head', 'sales_manager', 'sales_head', 'sales_director', 'super_admin'];
const SITE_TYPES = { plant: 'Plant / factory', office: 'Office', warehouse: 'Warehouse / godown', project: 'New project site', other: 'Other' };
const REMARK_KINDS = { site_visit: 'Site visit remark', general: 'Manager remark' };
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const isSA = (u) => u.tier === 'super_admin' || u.role === 'admin';
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const clean = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

let ready = false;
function ensure() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS customer_sites (
      id INTEGER PRIMARY KEY AUTOINCREMENT, lead_id TEXT NOT NULL, customer_key TEXT, site_type TEXT NOT NULL, label TEXT NOT NULL,
      address TEXT NOT NULL, city TEXT, pincode TEXT, state TEXT, contact_name TEXT, contact_phone TEXT, maps_link TEXT, notes TEXT,
      created_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_customer_sites_lead ON customer_sites(lead_id);
    CREATE INDEX IF NOT EXISTS idx_customer_sites_key ON customer_sites(customer_key);
    CREATE TABLE IF NOT EXISTS enquiry_manager_remarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, lead_id TEXT NOT NULL, kind TEXT NOT NULL, remark TEXT NOT NULL, visit_date TEXT,
      author_id INTEGER NOT NULL, author_tier TEXT, told TEXT, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_enquiry_manager_remarks_lead ON enquiry_manager_remarks(lead_id);`);
  ready = true;
}

function leadFor(user, id) {
  if (!VIEW_TIERS.includes(user.tier) && !isSA(user)) fail(403, 'This view is for State Heads, Branch Heads and senior management');
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
  if (!lead) fail(404, 'Enquiry not found');
  const { visibleLeadsFilter } = require('../routes/leads');
  if (!isSA(user) && !visibleLeadsFilter([lead], user).length) fail(403, 'This enquiry is outside your area');
  return lead;
}
// The customer across enquiries: GST number, else the phone number (sites follow the customer, not one enquiry).
const customerKey = (l) => (l.gst_number ? `gst:${String(l.gst_number).trim().toUpperCase()}` : (l.phone ? `ph:${String(l.phone).replace(/\D/g, '').slice(-10)}` : `lead:${l.id}`));
const names = () => new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));

function technical(leadId) {
  const t = db.prepare('SELECT * FROM technical_data WHERE lead_id = ? ORDER BY COALESCE(updated_at, created_at) DESC LIMIT 1').get(leadId);
  if (!t) return { fields: [], requirement: [] };
  const LABEL = { requirement_form: 'Requirement', technical_input: 'Technical input', capacity_requirement: 'Capacity', pouch_type: 'Pouch / pack type', filling_range: 'Filling range',
    speed_ppm: 'Speed (packs per minute)', sealing_type: 'Sealing', product_sample_details: 'Product sample', utility_requirement: 'Utilities', electrical_spec: 'Electrical',
    compressed_air: 'Compressed air', nitrogen_flushing: 'Nitrogen flushing', plant_layout_note: 'Plant layout', application_study: 'Application study', budget_timeline: 'Budget / timeline' };
  const fields = Object.entries(LABEL).filter(([k]) => t[k] != null && String(t[k]).trim()).map(([k, label]) => ({ label, value: String(t[k]).slice(0, 1500) }));
  let requirement = [];
  try {
    const mr = t.machine_requirement ? JSON.parse(t.machine_requirement) : null;
    if (mr && typeof mr === 'object') requirement = Object.entries(mr).filter(([, v]) => v != null && v !== '' && typeof v !== 'object').map(([k, v]) => ({ label: k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), value: String(v).slice(0, 300) }));
  } catch (_) { requirement = []; }
  return { fields, requirement, status: t.status || null, updated_at: t.updated_at || t.created_at || null };
}

function candidates(user, lead) {
  const { visibleLeadsFilter } = require('../routes/leads');
  const people = db.prepare("SELECT id, name, state, branch, branch_id, city, availability_status FROM users WHERE is_active = 1 AND tier = 'sales_engineer'").all()
    .filter((u) => same(u.state, lead.state));
  // A Branch Head reassigns only within the branch: the same rule that decides which enquiries they see.
  const scoped = user.tier === 'branch_head' ? people.filter((u) => require('../routes/branch-scope').rowInScope(user, { branch_id: u.branch_id, branch: u.branch, state: u.state, city: u.city })) : people;
  const open = db.prepare("SELECT COUNT(*) AS n FROM leads WHERE owner_id = ? AND LOWER(COALESCE(status, '')) NOT IN ('won', 'lost')");
  void visibleLeadsFilter;
  return scoped.map((u) => ({ id: u.id, name: u.name, branch: u.branch || '', open: open.get(u.id).n, current: Number(u.id) === Number(lead.owner_id) })).sort((a, b) => a.open - b.open || a.name.localeCompare(b.name));
}

function view(user, id) {
  ensure();
  require('./quotation-manager-revision').ensureColumns(); // manager_revised_* exist even before the first revision
  const lead = leadFor(user, id);
  const nm = names();
  const quotes = db.prepare('SELECT id, item, total_amount, amount, status, approval_status, version_number, created_at, updated_at, manager_revised_tier, manager_revised_version FROM quotations WHERE lead_id = ? ORDER BY COALESCE(updated_at, created_at) DESC').all(lead.id);
  // Final quotation: the won one, else the latest that is not lost / expired.
  const finalQ = quotes.find((q) => q.status === 'won') || quotes.find((q) => !['lost', 'expired', 'cancelled', 'rejected'].includes(String(q.status || '').toLowerCase())) || quotes[0] || null;
  const key = customerKey(lead);
  const sites = db.prepare('SELECT * FROM customer_sites WHERE lead_id = ? OR customer_key = ? ORDER BY created_at DESC').all(lead.id, key)
    .map((s) => ({ ...s, site_type_label: SITE_TYPES[s.site_type] || s.site_type, created_by_name: nm.get(s.created_by) || '' }));
  const remarks = db.prepare('SELECT * FROM enquiry_manager_remarks WHERE lead_id = ? ORDER BY created_at DESC LIMIT 50').all(lead.id)
    .map((r) => ({ ...r, kind_label: REMARK_KINDS[r.kind] || r.kind, author_name: nm.get(r.author_id) || '' }));
  let visits = [];
  try {
    visits = db.prepare("SELECT id, type, due_date, status, outcome, completed_at, owner_id FROM tasks WHERE lead_id = ? AND LOWER(type) LIKE '%visit%' ORDER BY COALESCE(due_date, '') DESC LIMIT 20").all(lead.id)
      .map((t) => ({ id: t.id, type: t.type, date: t.due_date, status: t.status, outcome: t.outcome, by: nm.get(t.owner_id) || '' }));
    const logged = db.prepare("SELECT id, notes, created_at, user_id FROM lead_actions WHERE lead_id = ? AND type = 'visit' ORDER BY created_at DESC LIMIT 20").all(lead.id)
      .map((a) => ({ id: `LA-${a.id}`, type: 'Visit logged', date: new Date(Number(a.created_at) + 19800000).toISOString().slice(0, 10), status: 'done', outcome: a.notes, by: nm.get(a.user_id) || '' }));
    visits = visits.concat(logged);
  } catch (_) { visits = []; }
  const canAssign = isSA(user) || checkModulePermission(user, 'lead_assignment', 'E') || checkModulePermission(user, 'lead_assignment', 'A');
  return {
    lead: { id: lead.id, customer: lead.company || lead.name || lead.id, contact: lead.name, phone: lead.phone, email: lead.email, city: lead.city, state: lead.state, pincode: lead.pincode,
      product: lead.product, source: lead.source, status: lead.status, stage: lead.pipeline_stage || lead.status, owner_id: lead.owner_id || null, owner: lead.owner_id ? (nm.get(lead.owner_id) || '') : 'Unassigned', created_at: lead.created_at },
    final_quotation: finalQ ? { id: finalQ.id, item: finalQ.item, total: Number(finalQ.total_amount) || Number(String(finalQ.amount || '').replace(/[^0-9.]/g, '')) || 0, status: finalQ.status,
      approval_status: finalQ.approval_status, version: finalQ.version_number || 1, revised: !!(finalQ.manager_revised_tier && Number(finalQ.manager_revised_version) === Number(finalQ.version_number)) } : null,
    quotations: quotes.map((q) => ({ id: q.id, item: q.item, total: Number(q.total_amount) || 0, status: q.status, approval_status: q.approval_status, version: q.version_number || 1 })),
    technical: technical(lead.id), sites, site_types: SITE_TYPES, remarks, remark_kinds: REMARK_KINDS, visits,
    can_reassign: canAssign && !['won', 'lost'].includes(String(lead.status || '').toLowerCase()), candidates: canAssign ? candidates(user, lead) : [],
  };
}

function addSite(user, id, b = {}) {
  ensure();
  const lead = leadFor(user, id);
  const type = SITE_TYPES[b.site_type] ? b.site_type : 'plant';
  const label = clean(b.label, 120); const address = clean(b.address, 600);
  if (label.length < 2) fail(400, 'Give the site a name (e.g. "Hosur plant")');
  if (address.length < 8) fail(400, 'Write the site address (at least a street and town)');
  const pin = clean(b.pincode, 10).replace(/\D/g, '');
  if (pin && !/^[1-9]\d{5}$/.test(pin)) fail(400, 'The PIN code must have 6 digits');
  const phone = clean(b.contact_phone, 20).replace(/[^\d+]/g, '');
  if (phone && phone.replace(/\D/g, '').length < 10) fail(400, 'The contact phone must have 10 digits');
  const link = clean(b.maps_link, 400);
  if (link && !/^https:\/\/(www\.)?(google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(link)) fail(400, 'The map link must be a Google Maps link');
  const now = Date.now();
  const r = db.prepare(`INSERT INTO customer_sites (lead_id, customer_key, site_type, label, address, city, pincode, state, contact_name, contact_phone, maps_link, notes, created_by, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(lead.id, customerKey(lead), type, label, address, clean(b.city, 80) || null, pin || null, clean(b.state, 60) || lead.state || null,
    clean(b.contact_name, 80) || null, phone || null, link || null, clean(b.notes, 500) || null, user.id, now);
  db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?,?,?,?,?,?)').run(user.id, 'customer_site_added', 'lead', lead.id, JSON.stringify({ site_id: r.lastInsertRowid, label, type }), now);
  if (lead.owner_id && Number(lead.owner_id) !== Number(user.id)) {
    try { require('../routes/notifications').insertNotification('customer_site_added', 0, { entity_id: `site:${r.lastInsertRowid}`, user_id: lead.owner_id, lead_id: lead.id, title: `New customer site on ${lead.id}: ${label}`, message: `${user.name || 'Your manager'} added ${SITE_TYPES[type].toLowerCase()} "${label}": ${address}` }); } catch (_) { /* optional */ }
  }
  return { ok: true, id: r.lastInsertRowid };
}

function branchHeadsOf(lead) {
  const heads = db.prepare("SELECT id, branch, branch_id, state, city FROM users WHERE is_active = 1 AND tier = 'branch_head'").all().filter((u) => same(u.state, lead.state));
  const { rowInScope } = require('../routes/branch-scope');
  return heads.filter((h) => { try { return rowInScope({ ...h, tier: 'branch_head', access_scope: 'branch_wise' }, lead); } catch (_) { return false; } }).map((h) => h.id);
}

function addRemark(user, id, b = {}) {
  ensure();
  const lead = leadFor(user, id);
  const kind = REMARK_KINDS[b.kind] ? b.kind : 'site_visit';
  const remark = clean(b.remark, 1500);
  if (remark.length < 5) fail(400, 'Write the remark (at least a few words)');
  const visitDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.visit_date || '')) ? b.visit_date : null;
  const to = [...new Set([lead.owner_id, ...(user.tier === 'branch_head' ? [] : branchHeadsOf(lead))].filter(Boolean).map(Number))].filter((x) => x !== Number(user.id));
  const now = Date.now();
  const r = db.prepare('INSERT INTO enquiry_manager_remarks (lead_id, kind, remark, visit_date, author_id, author_tier, told, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(lead.id, kind, remark, visitDate, user.id, user.tier, JSON.stringify(to), now);
  db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?,?,?,?,?,?)').run(user.id, `enquiry_${kind}_remark`, 'lead', lead.id, JSON.stringify({ remark, visit_date: visitDate, told: to }), now);
  const { insertNotification } = require('../routes/notifications');
  to.forEach((uid) => { try { insertNotification('manager_remark', 0, { entity_id: `rmk:${r.lastInsertRowid}:${uid}`, user_id: uid, lead_id: lead.id, title: `${REMARK_KINDS[kind]} on ${lead.id} from ${user.name || 'your manager'}`, message: `${visitDate ? `Visit ${visitDate}: ` : ''}${remark.slice(0, 240)}` }); } catch (_) { /* optional */ } });
  return { ok: true, id: r.lastInsertRowid, told: to.length };
}

module.exports = { view, addSite, addRemark, SITE_TYPES, REMARK_KINDS, VIEW_TIERS };
