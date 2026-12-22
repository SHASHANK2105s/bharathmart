'use strict';

/**
 * Super Admin sales analytics (23 Oct 2026). One read-only payload for the Analytics workspace, computed from live
 * data: no stored aggregates, no invented targets. Filters: period (from/to), state, branch, product.
 * Every figure is for enquiries / quotations / orders / payments that fall inside the period and match the filters;
 * receivables are the current balance of matching orders (all dates), aged by order date.
 * Margin figures are confidential and this service is only exposed on the Super Admin route (/api/admin/analytics).
 */

const db = require('../db');
const { orderPayable, paymentsReceived } = require('./order-balance');

const DAY = 86400000;
const IST = 5.5 * 3600000;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const parseAmount = (v) => {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : 0;
  const s = String(v).trim();
  if (s.includes('-')) return 0;
  const c = s.replace(/[^0-9.]/g, '');
  return c ? parseFloat(c) || 0 : 0;
};
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const round1 = (v) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const toMs = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const n = Number(v);
  if (Number.isFinite(n) && n > 1e11) return n;
  const p = Date.parse(v);
  return Number.isNaN(p) ? null : p;
};
const istDate = (ms) => new Date(ms + IST).toISOString().slice(0, 10);

function parseFilters(q = {}) {
  const now = Date.now();
  const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
  let to = isDate(q.to) ? Date.parse(`${q.to}T00:00:00Z`) - IST + DAY - 1 : now;
  let from = isDate(q.from) ? Date.parse(`${q.from}T00:00:00Z`) - IST : to - 90 * DAY + 1;
  if (from > to) { const e = new Error('The start date must be before the end date'); e.status = 400; throw e; }
  if (to - from > 3 * 366 * DAY) { const e = new Error('Choose a period of at most three years'); e.status = 400; throw e; }
  const clean = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : null);
  return { from, to, state: clean(q.state), branch: clean(q.branch), product: clean(q.product) };
}

// Lead filter shared by every query (state / branch / product live on the enquiry).
function leadWhere(f, alias = 'l') {
  const w = []; const a = [];
  if (f.state) { w.push(`${alias}.state = ?`); a.push(f.state); }
  if (f.branch) { w.push(`${alias}.branch = ?`); a.push(f.branch); }
  if (f.product) { w.push(`${alias}.product = ?`); a.push(f.product); }
  return { sql: w.length ? ` AND ${w.join(' AND ')}` : '', args: a };
}

function leadsIn(f, from, to) {
  const lw = leadWhere(f);
  return db.prepare(`SELECT l.id, l.source, l.state, l.branch, l.product, l.status, l.owner_id, l.created_at, l.assigned_at,
      l.first_contacted_at, l.sla_breached FROM leads l WHERE l.created_at BETWEEN ? AND ?${lw.sql}`).all(from, to, ...lw.args);
}
function ordersIn(f, from, to) {
  const lw = leadWhere(f);
  return db.prepare(`SELECT o.*, l.state AS l_state, l.branch AS l_branch, l.product AS l_product, l.source AS l_source, l.owner_id AS l_owner
      FROM orders o JOIN leads l ON l.id = o.lead_id WHERE o.order_date BETWEEN ? AND ?${lw.sql}`).all(from, to, ...lw.args)
    .map((o) => ({ ...o, value: orderPayable(o) }));
}
function paymentsIn(f, from, to) {
  const lw = leadWhere(f);
  return db.prepare(`SELECT p.amount, p.payment_date, p.created_at FROM order_payments p JOIN orders o ON o.id = p.order_id
      JOIN leads l ON l.id = o.lead_id WHERE COALESCE(CASE WHEN typeof(p.payment_date) IN ('integer','real') THEN p.payment_date WHEN p.payment_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*' THEN (CAST(strftime('%s', substr(p.payment_date, 1, 10)) AS INTEGER) + 23400) * 1000 END, p.created_at) BETWEEN ? AND ?${lw.sql}`).all(from, to, ...lw.args)
    .map((p) => ({ amount: parseAmount(p.amount), at: toMs(p.payment_date) || p.created_at }));
}
function quotesIn(f, from, to) {
  const lw = leadWhere(f);
  return db.prepare(`SELECT q.id, q.status, q.amount, q.approval_status, q.loss_reason, q.competitor_name, q.created_at
      FROM quotations q JOIN leads l ON l.id = q.lead_id WHERE q.created_at BETWEEN ? AND ?${lw.sql}`).all(from, to, ...lw.args);
}
function quoteItems(quoteIds) {
  if (!quoteIds.length) return [];
  try {
    return db.prepare(`SELECT quotation_id, gross_amount, discount_amount, net_amount, margin_pct, product_category, item_name
      FROM quotation_items WHERE quotation_id IN (${quoteIds.map(() => '?').join(',')})`).all(...quoteIds);
  } catch (_) { return []; } // table is created by the discount engine on first use
}

const responseHours = (l) => {
  const start = toMs(l.assigned_at) || l.created_at; const first = toMs(l.first_contacted_at);
  return first && start && first >= start ? (first - start) / 3600000 : null;
};

function kpisFor(f, from, to) {
  const leads = leadsIn(f, from, to);
  const orders = ordersIn(f, from, to);
  const pays = paymentsIn(f, from, to);
  const quotes = quotesIn(f, from, to);
  const items = quoteItems(quotes.map((q) => q.id));
  const contacted = leads.filter((l) => l.first_contacted_at);
  const withinSla = contacted.filter((l) => !Number(l.sla_breached)).length;
  const hrs = contacted.map(responseHours).filter((h) => h !== null).sort((a, b) => a - b);
  const decided = leads.filter((l) => l.status === 'won' || l.status === 'lost');
  const gross = items.reduce((s, i) => s + num(i.gross_amount), 0);
  const disc = items.reduce((s, i) => s + num(i.discount_amount), 0);
  const mItems = items.filter((i) => i.margin_pct !== null && i.margin_pct !== undefined && num(i.net_amount) > 0);
  const mNet = mItems.reduce((s, i) => s + num(i.net_amount), 0);
  return {
    enquiries: leads.length,
    response_within_sla_pct: pct(withinSla, contacted.length),
    median_first_response_hours: hrs.length ? round1(hrs[Math.floor((hrs.length - 1) / 2)]) : null,
    quotations: quotes.length,
    quotation_value: quotes.reduce((s, q) => s + parseAmount(q.amount), 0),
    win_rate_pct: pct(decided.filter((l) => l.status === 'won').length, decided.length),
    orders: orders.length,
    order_value: orders.reduce((s, o) => s + o.value, 0),
    collected: pays.reduce((s, p) => s + p.amount, 0),
    avg_discount_pct: gross > 0 ? round1((disc / gross) * 100) : null,
    avg_margin_pct: mNet > 0 ? round1(mItems.reduce((s, i) => s + num(i.margin_pct) * num(i.net_amount), 0) / mNet) : null,
  };
}

function bucketKey(ms, mode) {
  const d = new Date(ms + IST);
  if (mode === 'month') return d.toISOString().slice(0, 7);
  const day = (d.getUTCDay() + 6) % 7; // Monday start
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10);
}
function bucketsBetween(from, to, mode) {
  const keys = []; let t = from;
  while (t <= to && keys.length < 200) {
    const k = bucketKey(t, mode); if (!keys.includes(k)) keys.push(k);
    t += mode === 'month' ? 27 * DAY : 7 * DAY;
  }
  const last = bucketKey(to, mode); if (!keys.includes(last)) keys.push(last);
  return keys;
}

function topN(map, n, keyName) {
  return [...map.entries()].map(([k, v]) => ({ [keyName]: k, ...v })).sort((a, b) => b.value - a.value || b.count - a.count).slice(0, n);
}

function buildAnalytics(query = {}) {
  const f = parseFilters(query);
  const span = f.to - f.from + 1;
  const kpis = kpisFor(f, f.from, f.to);
  const previous = kpisFor(f, f.from - span, f.from - 1);

  const leads = leadsIn(f, f.from, f.to);
  const orders = ordersIn(f, f.from, f.to);
  const pays = paymentsIn(f, f.from, f.to);
  const quotes = quotesIn(f, f.from, f.to);
  const items = quoteItems(quotes.map((q) => q.id));
  const quotedLeadIds = new Set(db.prepare('SELECT DISTINCT lead_id FROM quotations').all().map((r) => r.lead_id));

  // Trend
  const mode = span > 93 * DAY ? 'month' : 'week';
  const keys = bucketsBetween(f.from, f.to, mode);
  const trend = keys.map((k) => ({ period: k, enquiries: 0, won: 0, orders: 0, order_value: 0, collected: 0 }));
  const at = (ms) => trend[keys.indexOf(bucketKey(ms, mode))];
  for (const l of leads) { const b = at(l.created_at); if (b) { b.enquiries += 1; if (l.status === 'won') b.won += 1; } }
  for (const o of orders) { const b = at(toMs(o.order_date)); if (b) { b.orders += 1; b.order_value += o.value; } }
  for (const p of pays) { const b = at(p.at); if (b) b.collected += p.amount; }

  // Funnel (enquiries created in the period, by how far they got)
  const funnel = [
    { stage: 'Enquiries', count: leads.length },
    { stage: 'Contacted', count: leads.filter((l) => l.first_contacted_at || ['contacted', 'quoted', 'won'].includes(l.status)).length },
    { stage: 'Quoted', count: leads.filter((l) => quotedLeadIds.has(l.id) || ['quoted', 'won'].includes(l.status)).length },
    { stage: 'Won', count: leads.filter((l) => l.status === 'won').length },
  ];

  // Sources
  const src = new Map();
  for (const l of leads) {
    const k = l.source || 'Not recorded'; const s = src.get(k) || { count: 0, won: 0, decided: 0, value: 0 };
    s.count += 1; if (l.status === 'won') s.won += 1; if (['won', 'lost'].includes(l.status)) s.decided += 1; src.set(k, s);
  }
  for (const o of orders) { const s = src.get(o.l_source || 'Not recorded'); if (s) s.value += o.value; }
  const sources = [...src.entries()].map(([source, s]) => ({ source, enquiries: s.count, won: s.won, win_rate_pct: pct(s.won, s.decided), order_value: s.value }))
    .sort((a, b) => b.enquiries - a.enquiries);

  // Geography (state, or branch when a state is chosen)
  const geoKey = f.state ? 'branch' : 'state';
  const geo = new Map();
  const g = (k) => { const key = k || 'Not recorded'; if (!geo.has(key)) geo.set(key, { enquiries: 0, won: 0, decided: 0, orders: 0, value: 0 }); return geo.get(key); };
  for (const l of leads) { const s = g(l[geoKey]); s.enquiries += 1; if (l.status === 'won') s.won += 1; if (['won', 'lost'].includes(l.status)) s.decided += 1; }
  for (const o of orders) { const s = g(o[`l_${geoKey}`]); s.orders += 1; s.value += o.value; }
  const geography = { level: geoKey, rows: [...geo.entries()].map(([name, s]) => ({ name, enquiries: s.enquiries, orders: s.orders, order_value: s.value, win_rate_pct: pct(s.won, s.decided) }))
    .sort((a, b) => b.order_value - a.order_value || b.enquiries - a.enquiries) };

  // People (enquiry owners)
  const people = new Map();
  const p = (id) => { if (!people.has(id)) people.set(id, { enquiries: 0, won: 0, decided: 0, value: 0, hrs: [], breaches: 0 }); return people.get(id); };
  for (const l of leads) {
    if (!l.owner_id) continue; const s = p(l.owner_id); s.enquiries += 1;
    if (l.status === 'won') s.won += 1; if (['won', 'lost'].includes(l.status)) s.decided += 1;
    const h = responseHours(l); if (h !== null) s.hrs.push(h); if (Number(l.sla_breached)) s.breaches += 1;
  }
  for (const o of orders) { if (o.l_owner) p(o.l_owner).value += o.value; }
  const names = new Map(db.prepare('SELECT id, name, branch, state, tier FROM users').all().map((u) => [u.id, u]));
  const leaderboard = [...people.entries()].map(([id, s]) => {
    const u = names.get(id) || {}; const sorted = s.hrs.sort((a, b) => a - b);
    return { user_id: id, name: u.name || `User ${id}`, branch: u.branch || u.state || '', enquiries: s.enquiries, won: s.won,
      win_rate_pct: pct(s.won, s.decided), order_value: s.value, sla_breaches: s.breaches,
      median_response_hours: sorted.length ? round1(sorted[Math.floor((sorted.length - 1) / 2)]) : null };
  }).sort((a, b) => b.order_value - a.order_value || b.won - a.won || b.enquiries - a.enquiries).slice(0, 10);

  // Response / SLA by bucket
  const sla = keys.map((k) => ({ period: k, contacted: 0, within: 0 }));
  for (const l of leads) {
    if (!l.first_contacted_at) continue; const b = sla[keys.indexOf(bucketKey(l.created_at, mode))];
    if (b) { b.contacted += 1; if (!Number(l.sla_breached)) b.within += 1; }
  }
  const slaTrend = sla.map((b) => ({ period: b.period, contacted: b.contacted, within_pct: pct(b.within, b.contacted) }));
  const notContacted = leads.filter((l) => !l.first_contacted_at && !['won', 'lost'].includes(l.status)).length;

  // Lost quotations
  const lossMap = new Map(); const compMap = new Map();
  for (const q of quotes) {
    if (!['lost', 'rejected'].includes(q.status) && !q.loss_reason) continue;
    const r = (q.loss_reason || 'Reason not recorded').trim(); lossMap.set(r, (lossMap.get(r) || 0) + 1);
    if (q.competitor_name) { const c = q.competitor_name.trim(); compMap.set(c, (compMap.get(c) || 0) + 1); }
  }
  const losses = { reasons: [...lossMap.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count).slice(0, 8),
    competitors: [...compMap.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 5) };

  // Discounts & approvals
  const appr = { pending: 0, approved: 0, rejected: 0, not_required: 0 };
  for (const q of quotes) { const s = q.approval_status || 'not_required'; if (appr[s] !== undefined) appr[s] += 1; else appr.not_required += 1; }
  const discountBands = [{ band: 'No discount', count: 0 }, { band: 'Up to 5%', count: 0 }, { band: '5-10%', count: 0 }, { band: 'Over 10%', count: 0 }];
  const byQuote = new Map();
  for (const i of items) { const s = byQuote.get(i.quotation_id) || { g: 0, d: 0 }; s.g += num(i.gross_amount); s.d += num(i.discount_amount); byQuote.set(i.quotation_id, s); }
  for (const s of byQuote.values()) { const d = s.g > 0 ? (s.d / s.g) * 100 : 0; discountBands[d <= 0 ? 0 : d <= 5 ? 1 : d <= 10 ? 2 : 3].count += 1; }

  // Products (orders booked)
  const prod = new Map();
  for (const o of orders) { const k = o.l_product || o.item || 'Not recorded'; const s = prod.get(k) || { count: 0, value: 0 }; s.count += 1; s.value += o.value; prod.set(k, s); }
  const products = topN(prod, 8, 'product').map((r) => ({ product: r.product, orders: r.count, order_value: r.value }));
  const mByCat = new Map();
  for (const i of items) {
    if (i.margin_pct === null || i.margin_pct === undefined || num(i.net_amount) <= 0) continue;
    const k = i.product_category || i.item_name || 'Other'; const s = mByCat.get(k) || { w: 0, n: 0 };
    s.w += num(i.margin_pct) * num(i.net_amount); s.n += num(i.net_amount); mByCat.set(k, s);
  }
  const margins = [...mByCat.entries()].map(([category, s]) => ({ category, avg_margin_pct: round1(s.w / s.n), quoted_value: s.n }))
    .sort((a, b) => b.quoted_value - a.quoted_value).slice(0, 8);

  // Receivables (current balance of matching orders, any date), aged by order date
  const lw = leadWhere(f);
  const allOrders = db.prepare(`SELECT o.* FROM orders o JOIN leads l ON l.id = o.lead_id WHERE 1=1${lw.sql}`).all(...lw.args);
  const aging = [{ bucket: '0-30 days', amount: 0, orders: 0 }, { bucket: '31-60 days', amount: 0, orders: 0 }, { bucket: '61-90 days', amount: 0, orders: 0 }, { bucket: 'Over 90 days', amount: 0, orders: 0 }];
  let outstanding = 0; let outstandingOrders = 0;
  for (const o of allOrders) {
    const due = orderPayable(o) - paymentsReceived(o.id);
    if (due <= 1) continue;
    const age = (Date.now() - (toMs(o.order_date) || Date.now())) / DAY;
    const b = aging[age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3];
    b.amount += due; b.orders += 1; outstanding += due; outstandingOrders += 1;
  }

  // Service & AMC
  const sw = []; const sa = [];
  if (f.state) { sw.push('state = ?'); sa.push(f.state); }
  if (f.branch) { sw.push('branch = ?'); sa.push(f.branch); }
  const sc = db.prepare(`SELECT status, resolved_at, sla_breached_at FROM service_complaints WHERE created_at BETWEEN ? AND ?${sw.length ? ` AND ${sw.join(' AND ')}` : ''}`).all(f.from, f.to, ...sa);
  let amcDue = 0;
  try {
    // amc.expiry_date is epoch ms; "expiring" is time-derived, so count active contracts ending in the next 30 days.
    amcDue = db.prepare("SELECT COUNT(*) AS n FROM amc WHERE status = 'active' AND expiry_date BETWEEN ? AND ?").get(Date.now(), Date.now() + 30 * DAY).n;
  } catch (_) { amcDue = null; }
  const service = { complaints: sc.length, resolved: sc.filter((c) => c.resolved_at).length, sla_breached: sc.filter((c) => c.sla_breached_at).length, amc_expiring_30d: amcDue };

  // Filter options
  const options = {
    states: db.prepare("SELECT DISTINCT state FROM branches WHERE is_active = 1 AND state IS NOT NULL ORDER BY state").all().map((r) => r.state),
    branches: db.prepare(`SELECT DISTINCT branch_name AS b FROM branches WHERE is_active = 1${f.state ? ' AND state = ?' : ''} ORDER BY branch_name`).all(...(f.state ? [f.state] : [])).map((r) => r.b),
    products: db.prepare("SELECT DISTINCT product FROM leads WHERE product IS NOT NULL AND TRIM(product) != '' ORDER BY product LIMIT 60").all().map((r) => r.product),
  };

  return {
    generated_at: Date.now(),
    filters: { from: istDate(f.from), to: istDate(f.to), state: f.state, branch: f.branch, product: f.product, bucket: mode },
    kpis: { ...kpis, outstanding, outstanding_orders: outstandingOrders, not_contacted: notContacted },
    previous,
    trend, funnel, sources, geography, leaderboard, sla: slaTrend, losses,
    approvals: appr, discount_bands: discountBands, products, margins, receivables: aging, service, options,
  };
}

module.exports = { buildAnalytics, parseFilters };
