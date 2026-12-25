'use strict';
// Product Resource Library (19 Dec 2026): builds a READ-ONLY snapshot of the chatbot's product data for the CRM.
//
//   node scripts/product-library/build-snapshot.js [--chatbot-db <app.db>] [--website <technopac_machines.json>] [--out <file>]
//
// Sources (both opened read-only; nothing in the chatbot project is changed):
//   - the chatbot database (machines + end-product links): names, family, text, specs, photos, videos, end products,
//     and the AI-written spare parts / FAQs (kept, but marked AI draft so they never reach a customer);
//   - the company website export (technopac_machines.json): cleaner spec labels and the website update time.
// Only product data is copied. Chatbot leads, users, tickets and prices are NOT copied (prices come from the CRM price list).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');

const arg = (name, def) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : def; };
const CHATBOT = 'C:/Users/91944/technopac-chatbot/backend';
const DB_PATH = arg('--chatbot-db', path.join(CHATBOT, 'app.db'));
const WEB_PATH = arg('--website', path.join(CHATBOT, 'technopac_machines.json'));
const ASSETS = arg('--assets', path.join(CHATBOT, 'backend_assets'));
const OUT = arg('--out', path.join(__dirname, '..', '..', 'data', 'product-library', 'snapshot.json'));

const j = (s, d) => { if (s == null || s === '') return d; try { return JSON.parse(s); } catch (_) { return d; } };
const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const flat = (v) => {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(flat).filter(Boolean).join(', ');
  if (typeof v === 'object') return Object.values(v).map(flat).filter(Boolean).join(' ');
  return clean(v);
};

const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
const web = JSON.parse(fs.readFileSync(WEB_PATH, 'utf8'));
const webById = new Map(web.map((w) => [String(w.id), w]));

const endLinks = new Map();
for (const r of db.prepare(`SELECT mep.machine_id, ep.name, mep.priority, mep.source FROM machine_end_products mep
  JOIN end_products ep ON ep.id = mep.end_product_id ORDER BY mep.machine_id, mep.priority, ep.name`).all()) {
  if (!endLinks.has(r.machine_id)) endLinks.set(r.machine_id, []);
  endLinks.get(r.machine_id).push({ name: clean(r.name), priority: r.priority, source: r.source || null });
}

const machines = db.prepare('SELECT * FROM machines ORDER BY id').all().map((m) => {
  const w = m.source_id != null ? webById.get(String(m.source_id)) : null;
  // specs: the website object keeps each label separate; the chatbot copy sometimes merges two labels into one value.
  let specs = [];
  if (w && w.specs && typeof w.specs === 'object') specs = Object.entries(w.specs).map(([label, value]) => ({ label: clean(label), value: flat(value) }));
  else specs = (j(m.specs_json, []) || []).map((s) => ({ label: clean(s.label), value: flat(s.value) }));
  specs = specs.filter((s) => s.label && s.value);
  const images = [...new Set([...(j(m.image_urls_json, []) || []), ...((w && w.media) || []).filter((x) => x.type === 'IMAGE').map((x) => x.url)].filter(Boolean))];
  const videos = [...new Set([...(j(m.video_urls_json, []) || []), ...((w && w.media) || []).filter((x) => x.type === 'VIDEO').map((x) => x.url), m.video_id ? `https://www.youtube.com/watch?v=${m.video_id}` : null].filter(Boolean))];
  return {
    chatbot_id: m.id,
    website_id: m.source_id != null ? Number(m.source_id) : null,
    name: clean((w && w.title) || m.name),
    slug: clean(m.slug || (w && w.slug) || ''),
    family: clean(m.category || (w && w.subCategory && w.subCategory.category && w.subCategory.category.name) || 'Other'),
    subfamily: clean(m.subcategory || ''),
    description: clean(m.description || (w && w.description)),
    purpose: clean(m.purpose || (w && w.purpose)),
    how_it_works: clean(m.how_it_works || (w && w.howItWorks)),
    application: clean(m.application || (w && w.application)),
    keywords: clean(m.keywords || (w && w.keywords)),
    tags: j(m.tags_json, []) || [],
    industries: j(m.wizard_industries_json, []) || [],
    specs,
    images,
    videos,
    end_products: endLinks.get(m.id) || (j(m.end_products_json, []) || []).map((n) => ({ name: clean(n), priority: null, source: 'machine list' })),
    ai_spare_parts: j(m.spare_parts_json, []) || [],
    ai_faqs: (j(m.faqs_json, []) || []).map((f) => ({ question: clean(f.question), answer: clean(f.answer) })),
    website_updated_at: (w && w.updatedAt) || null,
    chatbot_updated_at: m.updated_at || null,
  };
});
db.close();

const body = { machines };
const checksum = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
const out = {
  kind: 'technopac_product_snapshot',
  built_at: new Date().toISOString(),
  sources: { chatbot_db: path.basename(DB_PATH), website_export: path.basename(WEB_PATH), website_records: web.length },
  checksum,
  counts: { machines: machines.length, families: new Set(machines.map((m) => m.family)).size, images: machines.reduce((n, m) => n + m.images.length, 0), videos: machines.reduce((n, m) => n + m.videos.length, 0) },
  ...body,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out));
const brand = path.join(path.dirname(OUT), 'branding');
fs.mkdirSync(brand, { recursive: true });
for (const f of ['technopac_logo.png', 'technopac_address_bar.png']) { if (fs.existsSync(path.join(ASSETS, f))) fs.copyFileSync(path.join(ASSETS, f), path.join(brand, f)); }
console.log(JSON.stringify({ out: OUT, bytes: fs.statSync(OUT).size, ...out.counts, checksum: checksum.slice(0, 12) }));
