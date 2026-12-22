'use strict';
/**
 * E-mail unsubscribe for customer reminders (7 Nov 2026). Customers could stop reminders on WhatsApp (STOP) but the
 * reminder e-mails offered no way out (DPDP Act 2023 consent withdrawal; Gmail / Yahoo bulk-sender rules expect a
 * visible link and one-click List-Unsubscribe). Each enquiry gets a random token (leads.unsubscribe_token, additive);
 * /u/<token> asks the customer to confirm, then marks the enquiry opted out, the same flag the WhatsApp STOP sets,
 * which every automated customer message already respects. The link is only added when APP_BASE_URL is set (a link
 * in an e-mail must be absolute).
 */
const crypto = require('crypto');
const db = require('../db');

let ready = false;
function ensureColumn() {
  if (ready) return;
  const cols = db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
  if (!cols.includes('unsubscribe_token')) db.exec('ALTER TABLE leads ADD COLUMN unsubscribe_token TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_unsubscribe_token ON leads(unsubscribe_token) WHERE unsubscribe_token IS NOT NULL');
  ready = true;
}

function tokenFor(leadId) {
  if (!leadId) return null;
  ensureColumn();
  const row = db.prepare('SELECT unsubscribe_token FROM leads WHERE id = ?').get(leadId);
  if (!row) return null;
  if (row.unsubscribe_token) return row.unsubscribe_token;
  const token = crypto.randomBytes(18).toString('base64url');
  db.prepare('UPDATE leads SET unsubscribe_token = ? WHERE id = ? AND unsubscribe_token IS NULL').run(token, leadId);
  return db.prepare('SELECT unsubscribe_token FROM leads WHERE id = ?').get(leadId).unsubscribe_token;
}

function baseUrl(env = process.env) { return String(env.APP_BASE_URL || '').replace(/\/+$/, ''); }

/** Absolute unsubscribe link for the enquiry, or null when APP_BASE_URL is not set. */
function urlFor(leadId) {
  const base = baseUrl();
  if (!base || !/^https?:\/\//i.test(base)) return null;
  const token = tokenFor(leadId);
  return token ? `${base}/u/${token}` : null;
}

/** Mail headers for one-click unsubscribe (RFC 8058), or {} without a link. */
function headersFor(url) {
  return url ? { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : {};
}

function leadByToken(token) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(String(token || ''))) return null;
  ensureColumn();
  return db.prepare('SELECT id, name, company, opted_out FROM leads WHERE unsubscribe_token = ?').get(token) || null;
}

function unsubscribe(token) {
  const lead = leadByToken(token);
  if (!lead) return null;
  if (!Number(lead.opted_out)) require('./client-reminders').setCustomerOptOut(lead.id, true, 'Unsubscribe link in a reminder e-mail');
  return lead;
}

module.exports = { tokenFor, urlFor, headersFor, leadByToken, unsubscribe };
