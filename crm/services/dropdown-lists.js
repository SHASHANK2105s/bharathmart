'use strict';
/**
 * Dropdown lists (17 Dec 2026, owner: "add the drop down in IT Administrator and keep all the possible options").
 *
 * One place where the IT Administrator (crm_admin, feature it.technical_modules: E) and the Super Admin change the
 * options staff pick from in the CRM's dropdowns. The same lists feed every form, filter and server check.
 *
 * Rules (same as the older Super Admin editors for sources / lost reasons / call outcomes):
 *   - nothing is deleted: an option is switched off, so old enquiries, reports and filters keep their value;
 *   - a "name" option (sources, products, languages, reasons) cannot be renamed, because records store the name:
 *     add the new name and switch the old one off;
 *   - a "coded" option (invalid reasons, correction sources, call outcomes) keeps its code, so its label can be renamed;
 *   - at least one option stays on (call outcomes: one connected and one not-connected outcome);
 *   - every change needs a reason and is written to the audit log with the previous and the new list.
 * Business rules attached to an option (response hours, automatic/typed-in entry, source detail) stay with the
 * Super Admin's own editors and are kept unchanged by a change made here.
 */
const db = require('../db');
const { audit } = require('../routes/audit-log');

const DEFAULT_PRODUCTS = ['Auto Pouch Packing Machine', 'Filling Machine', 'Labeling Machine', 'Capping Machine', 'Carton Sealer',
  'Shrink Wrap Machine', 'Spare Parts', 'AMC / Service Only'];
const DEFAULT_SERVICE_SOURCES = ['WhatsApp', 'Website / Service Form', 'Email', 'Phone Call', 'Existing Customer', 'AMC / Complaint',
  'Referral', 'Walk-in / Others'];
const DEFAULT_LANGUAGES = ['English', 'Hindi', 'Kannada', 'Tamil', 'Telugu', 'Malayalam', 'Marathi', 'Gujarati', 'Bengali',
  'Punjabi', 'Odia', 'Urdu', 'Assamese', 'Konkani', 'Tulu'];
const DEFAULT_INVALID_REASONS = [
  { value: 'incorrect_contact', label: 'Contact information is incorrect or unusable' },
  { value: 'spam_or_promotion', label: 'Spam or promotional message' },
  { value: 'unrelated', label: 'Not a product enquiry' },
  { value: 'duplicate_after_review', label: 'Duplicate confirmed by a reviewer', note: 'Needs a duplicate confirmed first (built-in rule).' },
  { value: 'other', label: 'Other' },
];
const DEFAULT_CORRECTION_SOURCES = [
  { value: 'email', label: 'E-mail from the customer' },
  { value: 'whatsapp', label: 'WhatsApp message' },
  { value: 'customer_form', label: 'Customer form / enquiry source' },
  { value: 'inside_sales_desk', label: 'Enquiry desk records' },
  { value: 'phone', label: 'Customer phone call (customer called in)', note: 'Not offered for Confirm number: Inside Sales does not call.' },
  { value: 'other', label: 'Other' },
];

// kind: names (value = label, add + on/off, no rename) | coded (fixed codes, rename + add + on/off) | labels (fixed codes, rename + on/off, no add)
const LISTS = [
  { key: 'enquiry_sources', title: 'Enquiry sources', kind: 'names', max: 60, len: 60, store: 'enquiry_sources', owner: 'super_admin',
    used_in: 'New Enquiry form, Enquiries and Inside Sales filters, reports. Response hours and how a source is recorded stay in Super Admin > Inside Sales > Sources.' },
  { key: 'product_categories', title: 'Product / machine categories', kind: 'names', max: 60, len: 80, defaults: DEFAULT_PRODUCTS,
    used_in: 'New Enquiry form, Log service complaint form, Enquiries product filter, machine-type check.' },
  { key: 'service_sources', title: 'Service complaint sources', kind: 'names', max: 40, len: 60, defaults: DEFAULT_SERVICE_SOURCES,
    used_in: 'Log service complaint form.' },
  { key: 'lost_reasons', title: 'Lost / not-interested reasons', kind: 'names', max: 50, len: 80, store: 'lost_reasons', owner: 'super_admin',
    used_in: 'Call card (Not interested / Lost), Sales report reasons.' },
  { key: 'call_outcomes', title: 'Call outcomes', kind: 'labels', len: 40, store: 'call_outcomes', owner: 'super_admin',
    used_in: 'Sales Engineer call card. Outcomes have built-in rules, so none can be added; names can be changed and outcomes switched off.' },
  { key: 'languages', title: 'Languages', kind: 'names', max: 40, len: 30, defaults: DEFAULT_LANGUAGES,
    used_in: 'Employee languages (Team & users), language hand-over to a Sales Engineer who speaks the customer\'s language.' },
  { key: 'invalid_reasons', title: 'Invalid enquiry reasons', kind: 'coded', max: 30, len: 80, defaults: DEFAULT_INVALID_REASONS,
    used_in: 'Inside Sales > Mark enquiry invalid.' },
  { key: 'correction_sources', title: 'Where corrected details came from', kind: 'coded', max: 30, len: 80, defaults: DEFAULT_CORRECTION_SOURCES,
    used_in: 'Inside Sales > Correct customer details and Confirm number.' },
];
const BY_KEY = new Map(LISTS.map((l) => [l.key, l]));

function readSetting(key, fallback) {
  try { const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key); return row ? JSON.parse(row.value) : fallback; } catch (_) { return fallback; }
}
function writeSetting(key, value, userId) {
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at`).run(key, JSON.stringify(value), userId, Date.now());
}
const settingsRoute = () => require('../routes/settings');
const storeKey = (def) => def.store || `dropdown:${def.key}`;

/** Every option of a list, in order: [{value, label, active, group?, note?}]. */
function getItems(key) {
  const def = BY_KEY.get(key); if (!def) return [];
  if (key === 'enquiry_sources') return settingsRoute().getEnquirySources().map((s) => ({ value: s.name, label: s.name, active: s.active }));
  if (key === 'lost_reasons') return settingsRoute().getLostReasons().map((r) => ({ value: r.name, label: r.name, active: r.active }));
  if (key === 'call_outcomes') return settingsRoute().getCallOutcomes().map((o) => ({ value: o.key, label: o.label, active: o.active, group: o.group, default_label: o.default_label }));
  const saved = readSetting(storeKey(def), null);
  const defaults = (def.defaults || []).map((d) => (typeof d === 'string' ? { value: d, label: d } : d));
  if (!Array.isArray(saved)) return defaults.map((d) => ({ ...d, active: true }));
  const notes = new Map(defaults.map((d) => [d.value, d.note]));
  return saved.map((s) => ({ value: s.value, label: s.label || s.value, active: s.active !== false, ...(notes.get(s.value) ? { note: notes.get(s.value) } : {}) }));
}
const allValues = (key) => getItems(key).map((i) => i.value);
const activeValues = (key) => getItems(key).filter((i) => i.active).map((i) => i.value);
function labelFor(key, value) { const i = getItems(key).find((x) => x.value === value); return i ? i.label : value; }

const canEdit = (user) => !!user && (user.role === 'admin' || ['super_admin', 'crm_admin'].includes(user.tier));
// 23 Dec 2026 (DEF-IS-04): lists marked owner 'super_admin' are Super Admin business rules (they also have their own
// Super Admin-only screens). The IT Administrator reads them but cannot change them; technical lists stay IT-editable.
const isSuperAdmin = (user) => !!user && (user.role === 'admin' || user.tier === 'super_admin');
const canEditList = (user, def) => canEdit(user) && (def.owner !== 'super_admin' || isSuperAdmin(user));
function describe(user) {
  return LISTS.map((def) => ({ key: def.key, title: def.title, kind: def.kind, used_in: def.used_in, can_add: def.kind !== 'labels', can_rename: def.kind !== 'names',
    max: def.max || null, owner: def.owner || 'it_or_super_admin', can_edit: canEditList(user, def), items: getItems(def.key) }));
}

const bad = (error) => ({ status: 400, body: { error } });
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'option';

/** Replace a list. input = {items:[{value?, label, active}], reason}. Returns {status, body}. */
function save(key, input, user) {
  const def = BY_KEY.get(key); if (!def) return { status: 404, body: { error: 'Unknown dropdown list' } };
  if (!canEdit(user)) return { status: 403, body: { error: 'Only the IT Administrator or the Super Admin can change dropdown lists.' } };
  if (!canEditList(user, def)) return { status: 403, body: { error: `${def.title} is a Super Admin business list. Only the Super Admin can change it.`, code: 'SUPER_ADMIN_LIST' } };
  const reason = String((input && input.reason) || '').trim();
  if (reason.length < 5) return bad('Write why you are changing this list (at least 5 characters).');
  if (reason.length > 500) return bad('Keep the reason under 500 characters.');
  const list = input && input.items;
  if (!Array.isArray(list) || !list.length) return bad('Send the options of the list.');
  if (def.max && list.length > def.max) return bad(`${def.title} can have at most ${def.max} options.`);
  const before = getItems(key); const known = new Map(before.map((i) => [i.value, i]));
  const seenValues = new Set(); const seenLabels = new Set(); const clean = [];
  for (const raw of list) {
    const label = String((raw && (raw.label != null ? raw.label : raw.name)) || '').trim().replace(/\s+/g, ' ');
    if (!label) return bad('Every option needs a name.');
    if (label.length > def.len) return bad(`"${label.slice(0, 30)}…" is too long: at most ${def.len} characters.`);
    if (/[<>]/.test(label)) return bad(`Option names cannot contain < or > (${label}).`);
    let value = raw && raw.value != null && String(raw.value) !== '' ? String(raw.value) : null;
    if (def.kind === 'names') {
      if (value != null && known.has(value) && value !== label) return bad(`"${value}" cannot be renamed: enquiries already use this name. Add "${label}" as a new option and switch "${value}" off.`);
      value = value != null && known.has(value) ? value : label;
    } else if (value == null || !known.has(value)) {
      if (def.kind === 'labels') return bad(`${def.title} cannot be added; only renamed or switched off.`);
      if (value != null) return bad(`Unknown option code: ${value}.`);
      let v = `custom_${slug(label)}`; let n = 2; while (known.has(v) || seenValues.has(v)) v = `custom_${slug(label)}_${n++}`;
      value = v;
    }
    if (seenValues.has(value)) return bad(`"${label}" is listed twice.`);
    const group = known.has(value) ? known.get(value).group : undefined;
    const lk = `${group || ''}:${label.toLowerCase()}`;
    if (seenLabels.has(lk) || (def.kind === 'names' && [...seenValues].some((v) => v.toLowerCase() === value.toLowerCase()))) return bad(`"${label}" is listed twice.`);
    seenValues.add(value); seenLabels.add(lk);
    clean.push({ value, label, active: !(raw && raw.active === false), ...(group ? { group } : {}) });
  }
  const missing = before.filter((i) => !seenValues.has(i.value)).map((i) => i.label);
  if (missing.length) return bad(`Options cannot be removed, only switched off: ${missing.join(', ')}.`);
  if (key === 'call_outcomes') {
    for (const [g, name] of [['connected', 'Connected'], ['not_connected', 'Not connected']]) {
      if (!clean.some((o) => o.group === g && o.active)) return bad(`Keep at least one "${name}" call outcome switched on.`);
    }
  } else if (!clean.some((o) => o.active)) return bad('Keep at least one option switched on.');

  const changed = JSON.stringify(before.map(({ value, label, active }) => ({ value, label, active }))) !== JSON.stringify(clean.map(({ value, label, active }) => ({ value, label, active })));
  if (!changed) return bad('There are no changes to save.');

  db.transaction(() => {
    if (key === 'enquiry_sources') {
      const rules = new Map(settingsRoute().getEnquirySources().map((s) => [s.name, s]));
      // Response hours, entry and source-detail rules are kept; a new source starts as "typed in or automatic".
      writeSetting('enquiry_sources', clean.map((c) => { const r = rules.get(c.value); return { name: c.value, active: c.active, entry: r ? r.entry : 'both', detail_required: r ? r.detail_required : false }; }), user.id);
    } else if (key === 'lost_reasons') {
      writeSetting('lost_reasons', clean.map((c) => ({ name: c.value, active: c.active })), user.id);
    } else if (key === 'call_outcomes') {
      writeSetting('call_outcomes', clean.map((c) => ({ key: c.value, label: c.label, active: c.active })), user.id);
    } else {
      writeSetting(storeKey(def), clean.map(({ value, label, active }) => ({ value, label, active })), user.id);
    }
  })();
  const added = clean.filter((c) => !known.has(c.value)).map((c) => c.label);
  const switchedOff = clean.filter((c) => known.has(c.value) && known.get(c.value).active && !c.active).map((c) => c.label);
  const switchedOn = clean.filter((c) => known.has(c.value) && !known.get(c.value).active && c.active).map((c) => c.label);
  const renamed = clean.filter((c) => known.has(c.value) && known.get(c.value).label !== c.label).map((c) => ({ from: known.get(c.value).label, to: c.label }));
  audit(user.id, 'dropdown_list_changed', 'dropdown_list', key, {
    list: def.title, reason, added, switched_off: switchedOff, switched_on: switchedOn, renamed,
    previous_value: before.map(({ value, label, active }) => ({ value, label, active })), new_value: clean.map(({ value, label, active }) => ({ value, label, active })),
  });
  const parts = [added.length && `${added.length} added`, renamed.length && `${renamed.length} renamed`, switchedOff.length && `${switchedOff.length} switched off`, switchedOn.length && `${switchedOn.length} switched on`].filter(Boolean);
  return { status: 200, body: { ok: true, key, items: getItems(key), message: `${def.title} saved${parts.length ? ` (${parts.join(', ')})` : ''}. Staff see the change the next time they open the page.` } };
}

/**
 * 23 Dec 2026 (Inside Sales audit DEF-IS-15): put a list back the way it was before one saved change (audit row `changeId`).
 * - Only someone who may edit that list (save() rules), with a reason; audited as 'dropdown_list_restored'.
 * - Nothing is overwritten silently: when the list changed again after that change, the restore is refused (409, the
 *   later changes are listed) unless the caller confirms the overwrite; the overwritten changes are then named in the audit.
 * - Options that change added are switched off, not deleted (records may already use them); renames and on/off go back.
 */
function restore(changeId, input, user) {
  const row = db.prepare("SELECT id, entity_id, details, created_at FROM audit_logs WHERE id = ? AND action = 'dropdown_list_changed'").get(Number(changeId));
  if (!row) return { status: 404, body: { error: 'That change was not found' } };
  const def = BY_KEY.get(row.entity_id); if (!def) return { status: 404, body: { error: 'Unknown dropdown list' } };
  if (!canEditList(user, def)) return { status: 403, body: { error: `${def.title} can be restored only by someone who may change it.`, code: def.owner === 'super_admin' ? 'SUPER_ADMIN_LIST' : 'NOT_ALLOWED' } };
  let d = {}; try { d = JSON.parse(row.details || '{}'); } catch (_) { d = {}; }
  if (!Array.isArray(d.previous_value) || !d.previous_value.length) return { status: 409, body: { error: 'This change has no saved "before" list, so it cannot be restored.' } };
  const reason = String((input && input.reason) || '').trim();
  if (reason.length < 5) return bad('Write why you are restoring this list (at least 5 characters).');
  const later = db.prepare("SELECT id, created_at, details FROM audit_logs WHERE action = 'dropdown_list_changed' AND entity_id = ? AND id > ? ORDER BY id").all(row.entity_id, row.id);
  if (later.length && !(input && input.confirm_overwrite === true)) {
    return { status: 409, body: { error: `${def.title} was changed again after this change (${later.length} later change${later.length === 1 ? '' : 's'}). Restoring would also undo ${later.length === 1 ? 'it' : 'them'}: confirm to go ahead.`,
      code: 'LATER_CHANGES', later_changes: later.map((l) => { let x = {}; try { x = JSON.parse(l.details || '{}'); } catch (_) { x = {}; } return { id: l.id, at: l.created_at, reason: x.reason || '' }; }) } };
  }
  const prev = new Map(d.previous_value.map((i) => [i.value, i]));
  const now = getItems(row.entity_id);
  const target = [...d.previous_value.map(({ value, label, active }) => ({ value, label, active: active !== false })),
    ...now.filter((i) => !prev.has(i.value)).map((i) => ({ value: i.value, label: i.label, active: false }))];
  const out = save(row.entity_id, { items: target, reason: `Restored to before change #${row.id}: ${reason}`.slice(0, 500) }, user);
  if (out.status !== 200) return out;
  audit(user.id, 'dropdown_list_restored', 'dropdown_list', row.entity_id, { list: def.title, restored_change_id: row.id, reason, overwritten_changes: later.map((l) => l.id) });
  return { status: 200, body: { ...out.body, restored_change_id: row.id, overwritten_changes: later.map((l) => l.id), message: `${def.title} restored to how it was before that change.` } };
}

/** Recent changes to the dropdown lists, newest first (for the screen's history box). */
function history(limit = 30) {
  try {
    return db.prepare(`SELECT a.id, a.created_at, a.entity_id AS list_key, a.details, u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
      WHERE a.action = 'dropdown_list_changed' ORDER BY a.created_at DESC, a.id DESC LIMIT ?`).all(Math.min(Math.max(Number(limit) || 30, 1), 200))
      .map((r) => { let d = {}; try { d = JSON.parse(r.details || '{}'); } catch (_) { d = {}; }
        return { id: r.id, at: r.created_at, list_key: r.list_key, list: d.list || r.list_key, by: r.actor_name || 'Unknown', reason: d.reason || '', previous_value: d.previous_value || null, new_value: d.new_value || null, can_restore: Array.isArray(d.previous_value) && d.previous_value.length > 0, added: d.added || [], switched_off: d.switched_off || [], switched_on: d.switched_on || [], renamed: d.renamed || [] }; });
  } catch (_) { return []; }
}

module.exports = { LISTS, getItems, allValues, activeValues, labelFor, describe, save, restore, history, canEdit, canEditList,
  DEFAULT_PRODUCTS, DEFAULT_SERVICE_SOURCES, DEFAULT_LANGUAGES, DEFAULT_INVALID_REASONS, DEFAULT_CORRECTION_SOURCES };
