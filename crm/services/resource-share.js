'use strict';
// Product Resource Library — sharing with a customer (19 Dec 2026). Same status words as every other share
// (services/share-status.js): "Sent" only when the provider accepted it or the employee confirms they sent it.
//
//  - Only customer-ready files (approved machine / approved company brochure) can be shared. Demo and preview never.
//  - Same resource to the same customer inside the repeat window -> a warning; the employee may confirm and send again.
//  - Every share (and every failed try) goes to the enquiry's History; a follow-up call is booked when it was sent,
//    unless an earlier call-back is already booked (that one is kept).
const crypto = require('crypto');
const db = require('../db');
const rl = require('./resource-library');
const pdf = require('./resource-pdf');
const shareStatus = require('./share-status');

const DAY = 24 * 60 * 60 * 1000;
const fail = (msg, status = 400, code, extra) => { const e = new Error(msg); e.status = status; if (code) e.code = code; if (extra) e.extra = extra; return e; };
const KIND_LABEL = { machine_brochure: 'Machine brochure', catalogue: 'Product catalogue', company_brochure: 'Company brochure', photo: 'Machine photo', video: 'Machine video' };
const CHANNEL_LABEL = { email: 'E-mail', whatsapp: 'WhatsApp', whatsapp_app: 'WhatsApp (opened on this device)', email_app: 'E-mail app (opened on this device)', download: 'Download' };

function leadsApi() { return require('../routes/leads'); }
function leadFor(user, leadId) {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  if (!lead) throw fail('Enquiry not found', 404);
  if (!leadsApi().isLeadVisible(lead, user)) throw fail('This enquiry is outside your access scope', 403);
  return lead;
}

async function resolveFile(user, body) {
  const kind = String(body.resource || '');
  if (body.file_id) { const f = pdf.fileRow(String(body.file_id)); return f; }
  if (kind === 'machine_brochure') return pdf.machineBrochure(user, Number(body.machine_id));
  if (kind === 'catalogue') return pdf.catalogue(user, { family: body.family || null, machineIds: Array.isArray(body.machine_ids) ? body.machine_ids : null });
  if (kind === 'company_brochure') return pdf.companyBrochure(user);
  throw fail('Choose what to share: machine brochure, catalogue or company brochure.');
}

function lastShare(leadId, f) {
  return db.prepare(`SELECT s.*, u.name AS by_name FROM rl_shares s LEFT JOIN users u ON u.id = s.shared_by
    WHERE s.lead_id = ? AND s.status IN ('sent', 'sent_confirmed', 'delivered', 'opened_by_customer', 'sharing_initiated')
      AND (s.file_id = ? OR (s.resource_kind = ? AND s.machine_id IS NOT NULL AND s.machine_id = ?) OR (s.resource_kind = 'company_brochure' AND ? = 'company_brochure'))
    ORDER BY s.created_at DESC LIMIT 1`).get(leadId, f.id, f.kind, f.machine_id || -1, f.kind);
}

function bookFollowUp(user, lead, title, wantedAt) {
  if (!lead.owner_id || ['won', 'lost'].includes(lead.status)) return { booked: false, reason: 'No follow-up for a closed or unassigned enquiry' };
  const settings = rl.getSettings();
  const ts = Number(wantedAt) > Date.now() ? Number(wantedAt) : (settings.follow_up_days > 0 ? Date.now() + settings.follow_up_days * DAY : null);
  if (!ts) return { booked: false, reason: 'Follow-up after sharing is switched off' };
  const open = db.prepare("SELECT id, due_at FROM tasks WHERE lead_id = ? AND status IN ('open', 'scheduled', 'overdue') AND type != 'Payment Call' ORDER BY due_at ASC LIMIT 1").get(lead.id);
  if (open && Number(open.due_at) && Number(open.due_at) <= ts) return { booked: false, kept: open.id, at: Number(open.due_at), reason: 'An earlier call-back is already booked; it is kept' };
  leadsApi().upsertFollowUpTask(lead.id, lead.owner_id, ts, `${title} shared - call ${lead.name || 'the customer'} to check they received it and answer questions`, 'Follow-up Call');
  return { booked: true, at: ts };
}

function historyNote(user, lead, text) {
  try {
    const now = Date.now();
    db.prepare("INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at, direction, communication_at) VALUES (?,?,?,?,?,?,?)").run(lead.id, user.id, 'resource_shared', text.slice(0, 1000), now, 'outgoing', now);
  } catch (e) { console.warn('[resource-share] history note failed', e.message); }
}

function publicLink(token) {
  const base = String(process.env.APP_BASE_URL || '').replace(/\/+$/, '');
  return { path: `/r/${token}`, url: base ? `${base}/r/${token}` : null };
}

/** Share one resource with the customer of an enquiry. */
async function share(user, leadId, body = {}) {
  if (!rl.can.use(user)) throw fail('Your role cannot share product resources. The Super Admin decides who can.', 403);
  const lead = leadFor(user, leadId);
  const channel = String(body.channel || '');
  if (!CHANNEL_LABEL[channel]) throw fail('Choose how to share: e-mail, WhatsApp or download.');
  const f = await resolveFile(user, body);
  if (f.is_demo) throw fail('The demo company brochure is for internal preview only. It is shared once the real brochure is uploaded and approved.', 409, 'DEMO');
  if (!f.customer_ready || f.status !== 'current') throw fail('This file is not approved for customers (or was replaced). Open the current version.', 409, 'NOT_CUSTOMER_READY');
  pdf.ensureAssetCols();
  if (pdf.isExpired(f)) throw fail('This file has expired. Ask Marketing for the current version.', 409, 'EXPIRED');
  // 21 Dec 2026 (D6): photos and video links go as a link the customer opens (so the CRM knows when it was opened).
  if (['photo', 'video'].includes(f.kind) && ['email', 'whatsapp'].includes(channel)) throw fail('Share photos and videos as a link: WhatsApp or e-mail opened on this device.', 400, 'LINK_ONLY');
  if (channel !== 'download' && lead.opted_out) throw fail('This customer asked not to receive messages. Share only if they ask again, and record that in History.', 409, 'OPTED_OUT');
  const title = `${KIND_LABEL[f.kind]}${f.kind === 'machine_brochure' ? `: ${(rl.machine(f.machine_id) || {}).name || ''} (${f.version_label})` : f.kind === 'catalogue' ? `: ${f.title.replace(/^Product catalogue — /, '')}` : ` ${f.version_label || ''}`}`.trim();
  const settings = rl.getSettings();
  if (channel !== 'download' && settings.repeat_warn_days > 0) {
    const last = lastShare(lead.id, f);
    if (last && Date.now() - Number(last.created_at) < settings.repeat_warn_days * DAY && !body.confirm_repeat) {
      throw fail(`Already shared on ${new Date(Number(last.created_at)).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} by ${last.by_name || 'a colleague'} (${shareStatus.label(last.status)}). Send it again only if the customer asked.`, 409, 'REPEAT',
        { last: { id: last.id, at: Number(last.created_at), status: last.status, status_label: shareStatus.label(last.status), channel: last.channel, by: last.by_name } });
    }
  }
  const now = Date.now();
  const filename = `TECHNOPAC_${f.title.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 70)}.pdf`;
  let status; let result = null; let recipient = null; let token = null; let openUrl = null;
  const sender = db.prepare('SELECT name, email FROM users WHERE id = ?').get(user.id) || {};
  const notify = require('./notify');
  const text = `Dear ${lead.name || 'Sir / Madam'},\nAs discussed, please find our ${f.kind === 'machine_brochure' ? `brochure for the ${(rl.machine(f.machine_id) || {}).name || 'machine'}` : f.kind === 'catalogue' ? 'product catalogue' : 'company brochure'} from TECHNOPAC.\nFor any questions, reply to this message or call ${sender.name || 'us'}.\nRegards,\n${sender.name || 'TECHNOPAC'}`;
  if (channel === 'download') {
    status = 'downloaded';
  } else if (channel === 'email') {
    recipient = String(lead.email || '').trim();
    if (!recipient) throw fail('This enquiry has no e-mail address. Add it in the Customer tab, or share by WhatsApp.', 400, 'NO_EMAIL');
    result = await notify.sendEmail({ to: recipient, subject: `TECHNOPAC — ${title}`, text, attachments: [{ filename, content: pdf.fileBuffer(f) }], ...notify.replyToFor(sender) });
    status = shareStatus.fromProvider(result);
  } else if (channel === 'whatsapp') {
    recipient = String(lead.phone || '').trim();
    if (!recipient) throw fail('This enquiry has no phone number.', 400, 'NO_PHONE');
    result = await notify.sendWhatsApp({ to: recipient, message: text, document: { buffer: pdf.fileBuffer(f), filename, caption: `${title} — TECHNOPAC` } });
    status = shareStatus.fromProvider(result);
  } else {
    // Opened on this device: we only know the app was opened. The employee confirms afterwards.
    token = crypto.randomBytes(18).toString('hex');
    const link = publicLink(token);
    recipient = channel === 'whatsapp_app' ? String(lead.phone || '').trim() : String(lead.email || '').trim();
    if (!recipient) throw fail(channel === 'whatsapp_app' ? 'This enquiry has no phone number.' : 'This enquiry has no e-mail address.', 400);
    const msg = `${text.split('\n').slice(0, 2).join('\n')}\n${link.url || '(link: ask IT to set the public CRM address)'}\n${text.split('\n').slice(2).join('\n')}`;
    if (channel === 'whatsapp_app') { const d = recipient.replace(/\D/g, '').replace(/^0+/, ''); openUrl = `https://wa.me/${d.length === 10 ? `91${d}` : d}?text=${encodeURIComponent(msg)}`; }
    else openUrl = `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(`TECHNOPAC — ${title}`)}&body=${encodeURIComponent(msg)}`;
    status = 'sharing_initiated';
    result = { link_absolute: Boolean(link.url) };
  }
  const info = db.prepare(`INSERT INTO rl_shares (lead_id, file_id, resource_kind, machine_id, channel, status, provider_mode, error, recipient, shared_by, created_at, updated_at, repeat_confirmed, share_token)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(lead.id, f.id, f.kind, f.machine_id || null, channel, status, result && result.mode ? result.mode : null, result && result.error ? String(result.error).slice(0, 200) : null,
    recipient ? recipient.replace(/(.{3}).*(.{3})/, '$1***$2') : null, user.id, now, now, body.confirm_repeat ? 1 : 0, token);
  const shareId = Number(info.lastInsertRowid);
  let followUp = null;
  if (channel !== 'download') {
    historyNote(user, lead, `${title} — ${CHANNEL_LABEL[channel]}: ${shareStatus.label(status)}${result && result.error ? ` (${String(result.error).slice(0, 120)})` : ''}${body.confirm_repeat ? ' · sent again on purpose' : ''}`);
    if (shareStatus.isSuccess(status) && body.follow_up !== false) {
      followUp = bookFollowUp(user, lead, title, body.follow_up_at);
      if (followUp.booked) db.prepare('UPDATE rl_shares SET follow_up_at = ? WHERE id = ?').run(followUp.at, shareId);
    }
  }
  rl.audit(user, 'resource_shared', 'resource_share', shareId, { lead_id: lead.id, file_id: f.id, kind: f.kind, channel, status, repeat_confirmed: Boolean(body.confirm_repeat), provider_mode: result && result.mode, error: result && result.error ? String(result.error).slice(0, 200) : null });
  return { id: shareId, file_id: f.id, title, channel, status, status_label: shareStatus.label(status), success: shareStatus.isSuccess(status), open_url: openUrl, download_url: `/api/resources/files/${encodeURIComponent(f.id)}/download?lead=${encodeURIComponent(lead.id)}`, follow_up: followUp, link_absolute: result ? result.link_absolute : undefined };
}

/** After "opened on this device": the employee says whether they really sent it. */
function confirm(user, shareId, sent, followUpAt) {
  const s = db.prepare('SELECT * FROM rl_shares WHERE id = ?').get(shareId);
  if (!s) throw fail('Share not found', 404);
  if (Number(s.shared_by) !== Number(user.id) && !rl.isSuper(user)) throw fail('Only the person who shared it can confirm it.', 403);
  // The customer may open the link before the employee confirms: the confirmation is still recorded and the follow-up booked,
  // and the better status (opened by the customer) stays.
  const opened = s.status === 'opened_by_customer' && !s.confirmed_at;
  if (s.status !== 'sharing_initiated' && !(opened && sent)) throw fail(`This share is already "${shareStatus.label(s.status)}".`, 409);
  const lead = leadFor(user, s.lead_id);
  const status = opened ? 'opened_by_customer' : sent ? 'sent_confirmed' : 'not_sent_by_employee';
  const now = Date.now();
  db.prepare('UPDATE rl_shares SET status = ?, confirmed_by = ?, confirmed_at = ?, updated_at = ? WHERE id = ?').run(status, user.id, now, now, s.id);
  const f = pdf.fileRow(s.file_id);
  const title = `${KIND_LABEL[f.kind]}${f.kind === 'machine_brochure' ? `: ${(rl.machine(f.machine_id) || {}).name || ''} (${f.version_label})` : ''}`;
  historyNote(user, lead, `${title} — ${CHANNEL_LABEL[s.channel]}: ${shareStatus.label(status)}`);
  let followUp = null;
  if (sent) { followUp = bookFollowUp(user, lead, title, followUpAt); if (followUp.booked) db.prepare('UPDATE rl_shares SET follow_up_at = ? WHERE id = ?').run(followUp.at, s.id); }
  rl.audit(user, 'resource_share_confirmed', 'resource_share', s.id, { lead_id: s.lead_id, status });
  return { id: s.id, status, status_label: shareStatus.label(status), follow_up: followUp };
}

function sharesForLead(user, leadId) {
  leadFor(user, leadId);
  return db.prepare(`SELECT s.id, s.file_id, s.resource_kind, s.machine_id, s.channel, s.status, s.error, s.created_at, s.confirmed_at, s.follow_up_at, s.repeat_confirmed, s.shared_by,
      u.name AS by_name, f.title, f.version_label, f.status AS file_status FROM rl_shares s LEFT JOIN users u ON u.id = s.shared_by LEFT JOIN rl_files f ON f.id = s.file_id
    WHERE s.lead_id = ? ORDER BY s.created_at DESC LIMIT 100`).all(leadId)
    .map((s) => ({ ...s, status_label: shareStatus.label(s.status), channel_label: CHANNEL_LABEL[s.channel] || s.channel, mine: Number(s.shared_by) === Number(user.id) }));
}

/** Public link the customer opens. Only files that were customer-ready; a withdrawn file is no longer served. */
function fileForToken(token) {
  if (!/^[a-f0-9]{36}$/.test(String(token || ''))) return null;
  const s = db.prepare('SELECT * FROM rl_shares WHERE share_token = ?').get(token);
  if (!s) return null;
  const f = db.prepare('SELECT * FROM rl_files WHERE id = ?').get(s.file_id);
  if (!f || f.is_demo || f.status === 'withdrawn' || !(f.approved_at || f.customer_ready) || pdf.isExpired(f)) return { gone: true };
  return { share: s, file: f };
}

module.exports = { share, confirm, sharesForLead, fileForToken, KIND_LABEL, CHANNEL_LABEL };
