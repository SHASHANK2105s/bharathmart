'use strict';
/**
 * Company-wide customer directory for the Super Admin (owner, 30 Oct 2026; Super Admin module 4). There is no separate
 * customer table: a customer is the set of enquiries that share a phone number (last 10 digits) or a GSTIN, so the
 * directory never duplicates records and always matches the enquiries, quotations, orders, payments, service
 * complaints and AMC contracts behind it. Read-only. Possible duplicates come from services/lead-duplicates.js.
 */
const db = require('../db');
const { orderPayable } = require('./order-balance');

const DAY = 86400000;
const PER_PAGE = [25, 50, 100];
const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const phone10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const norm = (s) => String(s || '').trim().toLowerCase();
const money = (v) => { const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.-]/g, '')); return Number.isFinite(n) ? n : 0; };
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const inList = (ids) => ids.map(() => '?').join(',');

/** Groups every enquiry into customers: same phone or same GSTIN = same customer (union-find over both keys). */
function groups() {
  const leads = db.prepare('SELECT * FROM leads').all();
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const union = (a, b) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const keysOf = (l) => {
    const k = [];
    const p = phone10(l.phone); if (p.length === 10) k.push(`p:${p}`);
    const g = String(l.gst_number || '').trim().toUpperCase(); if (g.length === 15) k.push(`g:${g}`);
    if (!k.length) k.push(`l:${l.id}`); // no phone or GSTIN: the enquiry stands alone
    return k;
  };
  for (const l of leads) { const k = keysOf(l); k.forEach((x) => { if (!parent.has(x)) parent.set(x, x); }); for (let i = 1; i < k.length; i += 1) union(k[0], k[i]); }
  const byRoot = new Map();
  for (const l of leads) { const r = find(keysOf(l)[0]); if (!byRoot.has(r)) byRoot.set(r, []); byRoot.get(r).push(l); }
  return [...byRoot.values()];
}

function summarise(leads, idx) {
  const ids = leads.map((l) => l.id);
  const latest = leads.slice().sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0))[0];
  const named = leads.find((l) => l.company) || latest;
  const orders = ids.flatMap((id) => idx.orders.get(id) || []);
  const paid = orders.reduce((s, o) => s + (idx.paid.get(o.id) || 0), 0);
  const value = orders.reduce((s, o) => s + orderPayable(o), 0);
  const complaints = ids.flatMap((id) => idx.complaints.get(id) || []);
  const amc = ids.flatMap((id) => idx.amc.get(id) || []);
  const lastActivity = Math.max(0, ...leads.map((l) => Math.max(Number(l.created_at) || 0, idx.lastAct.get(l.id) || 0)));
  return {
    key: latest.id,
    customer: named.company || named.name || latest.name || latest.id,
    contact: named.company && named.name && named.company !== named.name ? named.name : null,
    phone: latest.phone || null,
    email: (leads.find((l) => l.email) || {}).email || null,
    gst_number: (leads.find((l) => l.gst_number) || {}).gst_number || null,
    city: latest.city || null, state: latest.state || null,
    enquiries: leads.length,
    open_enquiries: leads.filter((l) => !['won', 'lost'].includes(l.status)).length,
    quotations: ids.reduce((s, id) => s + (idx.quotes.get(id) || 0), 0),
    orders: orders.length,
    order_value: round2(value),
    outstanding: round2(Math.max(0, value - paid)),
    complaints_open: complaints.filter((c) => !['resolved', 'closed'].includes(c.status)).length,
    amc_active: amc.filter((a) => a.status === 'active' && Number(a.expiry_date) > Date.now()).length,
    possible_duplicates: ids.reduce((s, id) => s + (idx.dups.get(id) || 0), 0),
    last_activity: lastActivity || null,
    lead_ids: ids,
    phones: leads.map((l) => String(l.phone || '').replace(/\D/g, '')).filter(Boolean),
  };
}

function indexes() {
  const multi = (rows, key) => { const m = new Map(); rows.forEach((r) => { if (!m.has(r[key])) m.set(r[key], []); m.get(r[key]).push(r); }); return m; };
  const count = (rows) => new Map(rows.map((r) => [r.k, Number(r.n) || 0]));
  return {
    orders: multi(db.prepare('SELECT * FROM orders').all(), 'lead_id'),
    paid: new Map(db.prepare('SELECT order_id, COALESCE(SUM(amount), 0) s FROM order_payments GROUP BY order_id').all().map((r) => [r.order_id, Number(r.s) || 0])),
    quotes: count(db.prepare('SELECT lead_id k, COUNT(*) n FROM quotations GROUP BY lead_id').all()),
    complaints: has('service_complaints') ? multi(db.prepare('SELECT id, lead_id, status FROM service_complaints WHERE lead_id IS NOT NULL').all(), 'lead_id') : new Map(),
    amc: has('amc') ? multi(db.prepare('SELECT id, lead_id, status, expiry_date FROM amc').all(), 'lead_id') : new Map(),
    lastAct: new Map(db.prepare('SELECT lead_id, MAX(created_at) at FROM lead_actions GROUP BY lead_id').all().map((r) => [r.lead_id, Number(r.at) || 0])),
    dups: has('lead_duplicate_flags') ? count(db.prepare("SELECT lead_id k, COUNT(*) n FROM lead_duplicate_flags WHERE status = 'open' GROUP BY lead_id").all()) : new Map(),
  };
}

const SORTS = {
  last_activity: (a, b) => (b.last_activity || 0) - (a.last_activity || 0),
  name: (a, b) => a.customer.localeCompare(b.customer),
  order_value: (a, b) => b.order_value - a.order_value,
  outstanding: (a, b) => b.outstanding - a.outstanding,
  enquiries: (a, b) => b.enquiries - a.enquiries,
};

function list(q = {}) {
  const idx = indexes();
  const all = groups().map((g) => summarise(g, idx));
  const s = norm(q.search);
  // A phone search matches on digits only, so "+91 90000 00010" and "9000000010" find the same customer.
  const digits = s.replace(/\D/g, '');
  let items = all.filter((c) => !s || [c.customer, c.contact, c.phone, c.email, c.gst_number, c.city, c.state, ...c.lead_ids].some((v) => norm(v).includes(s))
    || (digits.length >= 4 && c.phones.some((p) => p.includes(digits.slice(-10)))));
  if (q.state) items = items.filter((c) => norm(c.state) === norm(q.state));
  if (q.filter === 'with_orders') items = items.filter((c) => c.orders > 0);
  else if (q.filter === 'outstanding') items = items.filter((c) => c.outstanding > 0);
  else if (q.filter === 'open_complaints') items = items.filter((c) => c.complaints_open > 0);
  else if (q.filter === 'amc') items = items.filter((c) => c.amc_active > 0);
  else if (q.filter === 'duplicates') items = items.filter((c) => c.possible_duplicates > 0);
  items.sort(SORTS[q.sort] || SORTS.last_activity);
  const perPage = PER_PAGE.includes(Number(q.per_page)) ? Number(q.per_page) : 25;
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  const page = Math.min(Math.max(1, parseInt(q.page, 10) || 1), pages);
  return {
    total: items.length, page, pages, per_page: perPage,
    items: items.slice((page - 1) * perPage, page * perPage).map((c) => ({ ...c, lead_ids: undefined, phones: undefined })),
    kpis: {
      customers: all.length,
      with_orders: all.filter((c) => c.orders > 0).length,
      with_outstanding: all.filter((c) => c.outstanding > 0).length,
      with_open_complaints: all.filter((c) => c.complaints_open > 0).length,
      possible_duplicates: all.filter((c) => c.possible_duplicates > 0).length,
    },
    states: [...new Set(all.map((c) => c.state).filter(Boolean))].sort(),
  };
}

/** One customer's consolidated history; `key` is any of the customer's enquiry ids. */
function profile(key) {
  const group = groups().find((g) => g.some((l) => l.id === key));
  if (!group) return null;
  const idx = indexes();
  const head = summarise(group, idx);
  const ids = group.map((l) => l.id);
  const rows = (sql) => db.prepare(sql.replace('@IDS', inList(ids))).all(...ids);
  const users = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
  const orders = rows('SELECT * FROM orders WHERE lead_id IN (@IDS) ORDER BY order_date DESC');
  const orderIds = orders.map((o) => o.id);
  return {
    ...head, lead_ids: undefined, phones: undefined,
    addresses: [...new Set(group.map((l) => [l.address, l.city, l.state].filter(Boolean).join(', ')).filter(Boolean))],
    enquiries: group.slice().sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0)).map((l) => ({
      id: l.id, product: l.product || null, source: l.source || null, status: l.status, owner: users.get(l.owner_id) || null,
      created_at: l.created_at, callback_at: l.callback_at || null, disposition: l.disposition || null,
    })),
    quotations: rows('SELECT id, lead_id, total_amount, amount, status, approval_status, created_at, version_number FROM quotations WHERE lead_id IN (@IDS) ORDER BY created_at DESC')
      .map((q) => ({ id: q.id, lead_id: q.lead_id, value: money(q.total_amount || q.amount), status: q.status, approval_status: q.approval_status, created_at: q.created_at, revision: q.version_number || 1 })),
    orders: orders.map((o) => { const v = orderPayable(o); const p = idx.paid.get(o.id) || 0; return { id: o.id, lead_id: o.lead_id, item: o.item, stage: o.stage, confirmation_status: o.confirmation_status, order_date: o.order_date, value: round2(v), paid: round2(p), balance: round2(Math.max(0, v - p)) }; }),
    payments: orderIds.length ? db.prepare(`SELECT order_id, amount, payment_method, reference_number, COALESCE(payment_date, created_at) at FROM order_payments WHERE order_id IN (${inList(orderIds)}) ORDER BY at DESC`).all(...orderIds)
      .map((p) => ({ order_id: p.order_id, amount: Number(p.amount) || 0, method: p.payment_method || null, reference: p.reference_number || null, at: p.at })) : [],
    complaints: has('service_complaints') ? rows('SELECT id, complaint, status, priority, created_at, resolved_at FROM service_complaints WHERE lead_id IN (@IDS) ORDER BY created_at DESC')
      .map((c) => ({ id: c.id, complaint: String(c.complaint || '').slice(0, 160), status: c.status, priority: c.priority, created_at: c.created_at, resolved_at: c.resolved_at })) : [],
    amc: has('amc') ? rows('SELECT id, item, start_date, expiry_date, status FROM amc WHERE lead_id IN (@IDS) ORDER BY expiry_date DESC') : [],
    duplicate_flags: has('lead_duplicate_flags') ? rows("SELECT lead_id, matched_lead_id, match_on, status FROM lead_duplicate_flags WHERE (lead_id IN (@IDS)) AND status = 'open'") : [],
  };
}

module.exports = { list, profile, groups };
