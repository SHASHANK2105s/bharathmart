/**
 * services/client-reminders.js
 *
 * Automated Customer Reminders & Response Tracking Engine:
 * 1. Outbound message log across WhatsApp & Email with delivery/read/reply tracking.
 * 2. Automated reminders for:
 *    - new_quotation
 *    - follow_up
 *    - quotation_expiry
 *    - amc_renewal
 *    - service_due
 *    - installation_due
 *    - pending_payment
 * 3. Configurable ladder cadences per reminder type (default: Day 1/3/7/15/30).
 * 4. Stop-on-response: Halts reminder ladder the moment a customer replies, views, or contacts.
 * 5. Quiet hours enforcement (e.g. 21:00 to 09:00 IST) — no automated messaging during rest hours.
 * 6. STOP / opt-out handling — respects DND / unsubscribe requests.
 * 7. Master switch (default OFF) & dry-run simulation mode.
 * 8. Per-lead pause capability for sales reps.
 * 9. Tokenized quotation links for viewed / opened tracking.
 */

const crypto = require('crypto');
const db = require('../db');
const { sendEmail, sendWhatsApp } = require('./notify');
const { recordLeadActivity } = require('./lead-activity');
const { audit } = require('../routes/audit-log');

const SETTINGS_KEY = 'customer_reminders';

const DEFAULT_CONFIG = {
  enabled: false, // Master switch: default OFF
  dry_run: true,  // Dry-run mode: shows what would be sent without delivering
  quiet_hours: {
    enabled: true,
    start: '21:00', // 9:00 PM
    end: '09:00',   // 9:00 AM
    timezone: 'Asia/Kolkata',
  },
  max_attempts: 5,
  ladders: {
    new_quotation: [1, 3, 7],           // Days after send without customer opening/replying
    follow_up: [1, 3, 7, 15, 30],       // Days after assignment/first contact without response
    quotation_expiry: [7, 3, 1],        // Days before quotation expiration
    amc_renewal: [30, 15, 7],           // Days before AMC contract expiry
    service_due: [7, 3, 1],             // Days before scheduled maintenance visit
    installation_due: [3, 1],           // Days before scheduled installation
    pending_payment: [1, 3, 7, 15],     // Days after order/milestone invoice date
    amc_payment: [1, 7, 15],            // 21 Dec 2026 (2.11): days after an AMC instalment's due date, until Accounts confirms it
  },
  channels: {
    whatsapp: true,
    email: true,
  },
};

/**
 * Retrieves the current customer reminder configuration from app_settings
 */
function getRemindersConfig() {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(SETTINGS_KEY);
  if (!row) return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  try {
    const saved = JSON.parse(row.value);
    return {
      ...DEFAULT_CONFIG,
      ...saved,
      quiet_hours: { ...DEFAULT_CONFIG.quiet_hours, ...(saved.quiet_hours || {}) },
      ladders: { ...DEFAULT_CONFIG.ladders, ...(saved.ladders || {}) },
      channels: { ...DEFAULT_CONFIG.channels, ...(saved.channels || {}) },
    };
  } catch (_) {
    return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  }
}

/**
 * Updates customer reminder configuration in app_settings with audit log
 */
function setRemindersConfig(config, updatedBy = 1) {
  const current = getRemindersConfig();
  const next = {
    ...current,
    ...config,
    quiet_hours: { ...current.quiet_hours, ...(config.quiet_hours || {}) },
    ladders: { ...current.ladders, ...(config.ladders || {}) },
    channels: { ...current.channels, ...(config.channels || {}) },
  };

  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at) 
    VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at
  `).run(SETTINGS_KEY, JSON.stringify(next), updatedBy, Date.now());

  audit(updatedBy, 'reminders_config_updated', 'app_settings', SETTINGS_KEY, {
    enabled: next.enabled,
    dry_run: next.dry_run,
  });

  return next;
}

/**
 * Checks whether the current timestamp falls within the configured quiet hours
 */
function isQuietHours(config, date = new Date()) {
  if (!config.quiet_hours || !config.quiet_hours.enabled) return false;
  const startStr = config.quiet_hours.start || '21:00';
  const endStr = config.quiet_hours.end || '09:00';

  const [startH, startM] = startStr.split(':').map(Number);
  const [endH, endM] = endStr.split(':').map(Number);

  const hours = date.getHours();
  const minutes = date.getMinutes();
  const currentMinutes = hours * 60 + minutes;
  const startMinutes = startH * 60 + startM;
  const endMinutes = endH * 60 + endM;

  if (startMinutes > endMinutes) {
    // Overnight quiet hours (e.g. 21:00 to 09:00)
    return currentMinutes >= startMinutes || currentMinutes < endMinutes;
  }
  return currentMinutes >= startMinutes && currentMinutes < endMinutes;
}

/**
 * Generates and associates a unique 32-char hex tracking token for a quotation
 */
function ensureQuotationToken(quotationId) {
  const q = db.prepare('SELECT id, view_token FROM quotations WHERE id = ?').get(quotationId);
  if (!q) return null;
  if (q.view_token) return q.view_token;

  const token = crypto.randomBytes(16).toString('hex');
  db.prepare('UPDATE quotations SET view_token = ?, updated_at = ? WHERE id = ?').run(token, Date.now(), quotationId);
  return token;
}

/**
 * Generates an ID for an outbound message record
 */
function nextMessageId() {
  const row = db.prepare("SELECT id FROM outbound_messages ORDER BY created_at DESC, id DESC LIMIT 1").get();
  const maxNum = row && row.id && row.id.startsWith('MSG-') ? parseInt(row.id.slice(4), 10) || 0 : 0;
  return 'MSG-' + String(maxNum + 1).padStart(4, '0');
}

/**
 * Inserts an outbound message log record
 */
function logOutboundMessage(data) {
  const id = data.id || nextMessageId();
  const now = Date.now();
  db.prepare(`
    INSERT INTO outbound_messages (
      id, channel, recipient, template, subject, body, entity_type, entity_id, lead_id,
      status, delivery_mode, step_number, error_message, external_id, token,
      sent_at, delivered_at, read_at, replied_at, created_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?
    )
  `).run(
    id,
    data.channel,
    data.recipient,
    data.template,
    data.subject || null,
    data.body,
    data.entity_type || null,
    data.entity_id || null,
    data.lead_id || null,
    data.status || 'queued',
    data.delivery_mode || 'log',
    data.step_number || 1,
    data.error_message || null,
    data.external_id || null,
    data.token || null,
    data.sent_at || (data.status === 'sent' ? now : null),
    data.delivered_at || null,
    data.read_at || null,
    data.replied_at || null,
    now
  );
  return id;
}

/**
 * Updates message delivery status from Meta or email provider webhooks
 */
function updateMessageDeliveryStatus({ external_id, recipient, status, error }) {
  if (!external_id && !recipient) return false;
  const now = Date.now();

  let msg = null;
  if (external_id) {
    msg = db.prepare('SELECT * FROM outbound_messages WHERE external_id = ?').get(external_id);
  }
  if (!msg && recipient) {
    msg = db.prepare(`
      SELECT * FROM outbound_messages 
      WHERE recipient LIKE ? OR recipient = ?
      ORDER BY created_at DESC LIMIT 1
    `).get('%' + recipient, recipient);
  }

  if (!msg) return false;

  if (status === 'delivered') {
    db.prepare("UPDATE outbound_messages SET status = 'delivered', delivered_at = COALESCE(delivered_at, ?) WHERE id = ? AND status IN ('queued', 'sent')")
      .run(now, msg.id);
  } else if (status === 'read' || status === 'opened') {
    db.prepare("UPDATE outbound_messages SET status = 'read', read_at = COALESCE(read_at, ?) WHERE id = ? AND status IN ('queued', 'sent', 'delivered')")
      .run(now, msg.id);
    // If associated with a quotation, mark quotation as viewed
    if (msg.entity_type === 'quotation' && msg.entity_id) {
      db.prepare("UPDATE quotations SET status = 'viewed', viewed_at = COALESCE(viewed_at, ?), view_count = view_count + 1 WHERE id = ? AND status = 'sent'")
        .run(now, msg.entity_id);
    }
  } else if (status === 'failed') {
    db.prepare("UPDATE outbound_messages SET status = 'failed', error_message = ? WHERE id = ?").run(error || 'Delivery failed', msg.id);
  }

  return true;
}

/**
 * Records that a customer has responded to messages or interactions.
 * Halts future reminder steps for that entity/lead.
 */
function recordCustomerResponse({ lead_id, message_id, text, channel = 'WhatsApp', quotation_id = null }) {
  const now = Date.now();
  if (lead_id) {
    db.prepare('UPDATE leads SET last_customer_response_at = ? WHERE id = ?').run(now, lead_id);
    // Update most recent outbound message to replied
    db.prepare(`
      UPDATE outbound_messages 
      SET status = 'replied', replied_at = COALESCE(replied_at, ?) 
      WHERE lead_id = ? AND status IN ('queued', 'sent', 'delivered', 'read')
    `).run(now, lead_id);
  }
  if (quotation_id) {
    db.prepare("UPDATE quotations SET customer_response_at = ? WHERE id = ?").run(now, quotation_id);
  }
  return true;
}

/**
 * Sets customer opt-out status (e.g. from STOP reply or manual flag)
 */
function setCustomerOptOut(lead_id, opted_out = true, reason = 'Customer requested STOP') {
  const now = Date.now();
  db.prepare('UPDATE leads SET opted_out = ?, opted_out_at = ? WHERE id = ?').run(opted_out ? 1 : 0, opted_out ? now : null, lead_id);
  recordLeadActivity({
    leadId: lead_id,
    eventType: opted_out ? 'customer_opt_out' : 'customer_opt_in',
    userId: 1,
    channel: 'System',
    notes: opted_out ? `Customer opted out of automated reminders (${reason})` : 'Customer opted back in to communications',
  });
  return true;
}

/**
 * Generates customized plain-language message templates for each reminder type
 */
// Branded e-mail (services/email-layout.js) for each reminder: [icon kind, title, subtitle].
const REMINDER_EMAIL_LOOK = {
  new_quotation: ['info', 'Your Quotation', 'A quick reminder about the proposal we shared.'],
  follow_up: ['call', 'Following Up on Your Enquiry', 'We are here to help with your requirement.'],
  quotation_expiry: ['notice', 'Your Quotation Is Expiring', 'Please confirm before the validity date.'],
  amc_renewal: ['notice', 'AMC Renewal Reminder', 'Keep your machine covered.'],
  service_due: ['calendar', 'Service Visit Scheduled', 'Your preventive maintenance visit is coming up.'],
  installation_due: ['calendar', 'Installation Scheduled', 'Please keep your site ready.'],
  pending_payment: ['notice', 'Payment Reminder', 'A friendly reminder about your order.'],
  amc_payment: ['notice', 'AMC Payment Reminder', 'A friendly reminder about your maintenance contract.'],
};

function buildReminderMessage(template, ctx) {
  const company = ctx.lead_company || ctx.customer_name || 'Customer';
  // 25 Nov 2026: a link in an e-mail must be absolute. It was "/q/<token>" (no site address), which cannot open from a
  // mail app; now APP_BASE_URL + /q/<token>, and the sentence is left out when APP_BASE_URL is not set.
  const base = String(process.env.APP_BASE_URL || '').replace(/\/+$/, '');
  const trackingUrl = ctx.token && base ? `${base}/q/${ctx.token}` : '';

  switch (template) {
    case 'new_quotation':
      return {
        subject: `Quotation ${ctx.quotation_id} for ${ctx.item || 'Packaging Line'} — Technopac Automation`,
        body: `Dear ${company},\n\nWe recently shared Quotation ${ctx.quotation_id} for ${ctx.item || 'your packaging requirement'} (₹${ctx.amount}).\n\n${trackingUrl ? `You can review your proposal specifications and pricing directly here:\n${trackingUrl}\n\n` : ''}Please reply to this message if you have any technical questions or would like to discuss delivery schedules.\n\nTechnopac Automation`,
      };

    case 'follow_up':
      return {
        subject: `Follow-up regarding your packaging equipment inquiry — Technopac`,
        body: `Hello ${company},\n\nOur engineering team is following up on your inquiry for ${ctx.product || 'packaging machinery'}. Would you like to schedule a brief technical consultation or review sample packaging trials?\n\nPlease reply directly to this message.\n\nTechnopac Automation`,
      };

    case 'quotation_expiry':
      return {
        subject: `Quotation ${ctx.quotation_id} expiring on ${ctx.valid_till} — Technopac`,
        body: `Dear ${company},\n\nThis is a courtesy notice that Quotation ${ctx.quotation_id} for ${ctx.item} is valid till ${ctx.valid_till}.\n\n${trackingUrl ? `View proposal: ${trackingUrl}\n\n` : ''}To lock in this pricing and production timeline, please let us know how you would like to proceed.\n\nTechnopac Automation`,
      };

    case 'amc_renewal':
      return {
        subject: `AMC Contract ${ctx.amc_id} Renewal Reminder — Technopac`,
        body: `Dear ${company},\n\nYour Annual Maintenance Contract (${ctx.amc_id}) for ${ctx.item || 'your Technopac machinery'} will expire on ${ctx.expiry_date}.\n\nRenewing your AMC ensures continued scheduled preventive maintenance visits, priority emergency breakdown response, and genuine spare parts discounts.\n\nPlease reply to initiate contract renewal.\n\nTechnopac Service Support`,
      };

    case 'service_due':
      return {
        subject: `Upcoming Preventive Service Visit: ${ctx.visit_id} — Technopac`,
        body: `Dear ${company},\n\nYour quarterly preventive maintenance service visit (${ctx.visit_id}) for ${ctx.item || 'your packaging machine'} is scheduled for ${ctx.scheduled_date}.\n\nOur service engineer will contact your plant maintenance team prior to arrival.\n\nTechnopac Service Team`,
      };

    case 'installation_due':
      return {
        subject: `Machine Installation Scheduling: Order ${ctx.order_id} — Technopac`,
        body: `Dear ${company},\n\nMachine installation for Order ${ctx.order_id} (${ctx.item}) is scheduled for ${ctx.scheduled_date}.\n\nPlease ensure electrical supply, pneumatic air connections, and trial materials are ready at your site.\n\nTechnopac Engineering Installation Team`,
      };

    case 'amc_payment':
      return {
        subject: `AMC ${ctx.amc_id}: instalment due on ${ctx.due_date} — Technopac`,
        body: `Dear ${company},\n\nThis is a friendly reminder that instalment ${ctx.instalment} of your Annual Maintenance Contract ${ctx.amc_id} (₹${ctx.amount}) was due on ${ctx.due_date}.${ctx.invoice_no ? ` Invoice: ${ctx.invoice_no}.` : ''}\n\nIf you have already paid, please reply with the payment reference so our Accounts team can match it. Thank you.\n\nTechnopac Service Accounts`,
      };

    case 'pending_payment':
      return {
        subject: `Payment Milestone Reminder: Order ${ctx.order_id} — Technopac`,
        body: `Dear ${company},\n\nThis is a friendly reminder regarding the commercial milestone payment for Order ${ctx.order_id} (${ctx.item || 'Machinery'}).\n\nTotal Order Value: ₹${ctx.amount}\n\nPlease reply with payment reference details once disbursed so production can proceed without delay.\n\nTechnopac Commercial Accounts`,
      };

    default:
      return {
        subject: `Update from Technopac Automation`,
        body: `Hello ${company}, following up on your machinery requirement with Technopac Automation.`,
      };
  }
}

/**
 * Main Reminder Sweep Engine.
 * Evaluates candidate items across all 7 reminder types, checking:
 * - Master switch (default OFF)
 * - Quiet hours
 * - Per-lead pause & opt-out
 * - Customer response status (halts on response)
 * - Cadence ladder step due
 * - Idempotency (no double-sends for same step)
 */
async function runCustomerRemindersSweep(options = {}) {
  const now = options.now || Date.now();
  const config = getRemindersConfig();

  const isDryRun = options.dry_run !== undefined ? !!options.dry_run : (!config.enabled || config.dry_run);
  const force = !!options.force;

  // 1. Master Switch Gate: if disabled and not running in explicit dry-run mode, do nothing
  if (!config.enabled && !options.dry_run && !force) {
    return {
      status: 'disabled',
      message: 'Customer reminders master switch is OFF. No messages sent.',
      is_dry_run: true,
      evaluated_count: 0,
      sent_count: 0,
      items: [],
    };
  }

  // 2. Quiet Hours Gate: halt sending outside operating hours unless forced or dry-run
  if (config.quiet_hours?.enabled && isQuietHours(config, new Date(now)) && !force && !isDryRun) {
    return {
      status: 'quiet_hours',
      message: 'Quiet hours active (21:00 to 09:00 IST). Automated sends paused.',
      is_dry_run: isDryRun,
      evaluated_count: 0,
      sent_count: 0,
      items: [],
    };
  }

  const items = [];
  const oneDayMs = 24 * 60 * 60 * 1000;

  // -------------------------------------------------------------
  // TYPE 1: new_quotation (Quotations sent, waiting for customer view/response)
  // -------------------------------------------------------------
  const quoteLadder = config.ladders?.new_quotation || [1, 3, 7];
  const pendingQuotes = db.prepare(`
    SELECT q.*, l.name as customer_name, l.phone as customer_phone, l.email as customer_email,
           l.company as lead_company, l.reminders_paused, l.opted_out, l.last_customer_response_at
    FROM quotations q
    JOIN leads l ON l.id = q.lead_id
    WHERE q.status IN ('sent') 
      AND (q.customer_response IS NULL OR q.customer_response = '')
      AND l.status NOT IN ('won', 'lost')
  `).all();

  for (const q of pendingQuotes) {
    if (q.opted_out || q.reminders_paused) continue;
    // If customer responded after quotation send, halt reminders
    if (q.last_customer_response_at && q.last_customer_response_at >= q.created_at) continue;

    const token = ensureQuotationToken(q.id);
    const elapsedDays = Math.floor((now - q.created_at) / oneDayMs);

    for (let stepIdx = 0; stepIdx < quoteLadder.length; stepIdx++) {
      const stepDay = quoteLadder[stepIdx];
      const stepNumber = stepIdx + 1;
      if (stepNumber > config.max_attempts) break;

      if (elapsedDays >= stepDay) {
        // Check idempotency: has this step already been sent?
        const alreadySent = db.prepare(`
          SELECT id FROM outbound_messages 
          WHERE entity_type = 'quotation' AND entity_id = ? AND template = 'new_quotation' AND step_number = ?
        `).get(q.id, stepNumber);

        if (!alreadySent) {
          items.push({
            template: 'new_quotation',
            entity_type: 'quotation',
            entity_id: q.id,
            lead_id: q.lead_id,
            step_number: stepNumber,
            step_day: stepDay,
            recipient_phone: q.customer_phone,
            recipient_email: q.customer_email,
            context: {
              quotation_id: q.id,
              item: q.item,
              amount: q.amount,
              token,
              lead_company: q.lead_company,
              customer_name: q.customer_name,
            },
          });
          break; // Process one step per sweep
        }
      }
    }
  }

  // -------------------------------------------------------------
  // TYPE 2: follow_up (Uncontacted or assigned open leads)
  // -------------------------------------------------------------
  const followUpLadder = config.ladders?.follow_up || [1, 3, 7, 15, 30];
  const pendingLeads = db.prepare(`
    SELECT l.*, l.company as lead_company, l.name as customer_name, l.phone as customer_phone, l.email as customer_email
    FROM leads l
    WHERE l.status IN ('assigned', 'contacted')
      AND (l.disposition IS NULL OR l.disposition != 'not_interested')
      AND l.status NOT IN ('won', 'lost')
  `).all();

  for (const l of pendingLeads) {
    if (l.opted_out || l.reminders_paused) continue;
    const baseTime = l.first_contacted_at || l.assigned_at || l.created_at;
    if (l.last_customer_response_at && l.last_customer_response_at >= baseTime) continue;

    const elapsedDays = Math.floor((now - baseTime) / oneDayMs);

    for (let stepIdx = 0; stepIdx < followUpLadder.length; stepIdx++) {
      const stepDay = followUpLadder[stepIdx];
      const stepNumber = stepIdx + 1;
      if (stepNumber > config.max_attempts) break;

      if (elapsedDays >= stepDay) {
        const alreadySent = db.prepare(`
          SELECT id FROM outbound_messages 
          WHERE entity_type = 'lead' AND entity_id = ? AND template = 'follow_up' AND step_number = ?
        `).get(l.id, stepNumber);

        if (!alreadySent) {
          items.push({
            template: 'follow_up',
            entity_type: 'lead',
            entity_id: l.id,
            lead_id: l.id,
            step_number: stepNumber,
            step_day: stepDay,
            recipient_phone: l.customer_phone,
            recipient_email: l.customer_email,
            context: {
              product: l.product,
              lead_company: l.lead_company,
              customer_name: l.customer_name,
            },
          });
          break;
        }
      }
    }
  }

  // -------------------------------------------------------------
  // TYPE 3: quotation_expiry (Sent quotations approaching valid_till)
  // -------------------------------------------------------------
  const expiryLadder = config.ladders?.quotation_expiry || [7, 3, 1];
  const expiringQuotes = db.prepare(`
    SELECT q.*, l.name as customer_name, l.phone as customer_phone, l.email as customer_email,
           l.company as lead_company, l.reminders_paused, l.opted_out
    FROM quotations q
    JOIN leads l ON l.id = q.lead_id
    WHERE q.status IN ('sent', 'viewed') AND q.valid_till IS NOT NULL
  `).all();

  for (const q of expiringQuotes) {
    if (q.opted_out || q.reminders_paused) continue;
    const expiryTime = new Date(q.valid_till).getTime();
    if (!Number.isFinite(expiryTime) || expiryTime <= now) continue;

    const daysRemaining = Math.ceil((expiryTime - now) / oneDayMs);
    const token = ensureQuotationToken(q.id);

    for (let stepIdx = 0; stepIdx < expiryLadder.length; stepIdx++) {
      const thresholdDays = expiryLadder[stepIdx];
      const stepNumber = stepIdx + 1;
      if (stepNumber > config.max_attempts) break;

      if (daysRemaining <= thresholdDays) {
        const alreadySent = db.prepare(`
          SELECT id FROM outbound_messages 
          WHERE entity_type = 'quotation' AND entity_id = ? AND template = 'quotation_expiry' AND step_number = ?
        `).get(q.id, stepNumber);

        if (!alreadySent) {
          items.push({
            template: 'quotation_expiry',
            entity_type: 'quotation',
            entity_id: q.id,
            lead_id: q.lead_id,
            step_number: stepNumber,
            step_day: thresholdDays,
            recipient_phone: q.customer_phone,
            recipient_email: q.customer_email,
            context: {
              quotation_id: q.id,
              item: q.item,
              valid_till: q.valid_till,
              token,
              lead_company: q.lead_company,
              customer_name: q.customer_name,
            },
          });
          break;
        }
      }
    }
  }

  // -------------------------------------------------------------
  // TYPE 4: amc_renewal (Active AMC contracts approaching expiry)
  // -------------------------------------------------------------
  const amcLadder = config.ladders?.amc_renewal || [30, 15, 7];
  const expiringAmc = db.prepare(`
    SELECT a.*, l.name as customer_name, l.phone as customer_phone, l.email as customer_email,
           l.company as lead_company, l.reminders_paused, l.opted_out
    FROM amc a
    JOIN leads l ON l.id = a.lead_id
    WHERE a.status = 'active' AND a.expiry_date > ?
  `).all(now);

  for (const a of expiringAmc) {
    if (a.opted_out || a.reminders_paused) continue;
    const daysRemaining = Math.ceil((a.expiry_date - now) / oneDayMs);

    for (let stepIdx = 0; stepIdx < amcLadder.length; stepIdx++) {
      const thresholdDays = amcLadder[stepIdx];
      const stepNumber = stepIdx + 1;
      if (stepNumber > config.max_attempts) break;

      if (daysRemaining <= thresholdDays) {
        const alreadySent = db.prepare(`
          SELECT id FROM outbound_messages 
          WHERE entity_type = 'amc' AND entity_id = ? AND template = 'amc_renewal' AND step_number = ?
        `).get(a.id, stepNumber);

        if (!alreadySent) {
          items.push({
            template: 'amc_renewal',
            entity_type: 'amc',
            entity_id: a.id,
            lead_id: a.lead_id,
            step_number: stepNumber,
            step_day: thresholdDays,
            recipient_phone: a.customer_phone,
            recipient_email: a.customer_email,
            context: {
              amc_id: a.id,
              item: a.machine_type || 'Packaging Machine',
              expiry_date: new Date(a.expiry_date).toLocaleDateString('en-IN'),
              lead_company: a.lead_company,
              customer_name: a.customer_name,
            },
          });
          break;
        }
      }
    }
  }

  // -------------------------------------------------------------
  // TYPE 4b (21 Dec 2026, AMC 2.11 decision 3): amc_payment - an AMC instalment past its due date that Accounts has not
  // confirmed. Steps are days after the due date; each step goes once (outbound_messages), and nothing goes once paid.
  // -------------------------------------------------------------
  try {
    require('./amc-payments').sync();
    const payLadder = (config.ladders?.amc_payment || [1, 7, 15]).filter((n) => Number(n) > 0).sort((x, y) => x - y);
    const todayIst = new Date(now + 5.5 * 3600000).toISOString().slice(0, 10);
    const duePays = db.prepare(`
      SELECT p.*, a.lead_id, l.name as customer_name, l.phone as customer_phone, l.email as customer_email,
             l.company as lead_company, l.reminders_paused, l.opted_out
      FROM amc_payments p JOIN amc a ON a.id = p.amc_id JOIN leads l ON l.id = a.lead_id
      WHERE p.status != 'received' AND p.due_date < ? AND a.status IN ('active','expired')
    `).all(todayIst);
    for (const p of duePays) {
      if (p.opted_out || p.reminders_paused) continue;
      const daysLate = Math.round((Date.parse(`${todayIst}T00:00:00Z`) - Date.parse(`${p.due_date}T00:00:00Z`)) / oneDayMs);
      // The latest step reached and not sent yet (so a late start does not send every missed step at once).
      for (let stepIdx = payLadder.length - 1; stepIdx >= 0; stepIdx--) {
        const stepNumber = stepIdx + 1;
        if (stepNumber > config.max_attempts || daysLate < payLadder[stepIdx]) continue;
        const sent = db.prepare(`SELECT id FROM outbound_messages WHERE entity_type = 'amc_payment' AND entity_id = ? AND template = 'amc_payment' AND step_number >= ?`).get(String(p.id), stepNumber);
        if (!sent) {
          const inv = db.prepare("SELECT invoice_no FROM invoices WHERE source = ? AND status = 'issued'").get(`amc:${p.id}`);
          items.push({ template: 'amc_payment', entity_type: 'amc_payment', entity_id: String(p.id), lead_id: p.lead_id, step_number: stepNumber, step_day: payLadder[stepIdx],
            recipient_phone: p.customer_phone, recipient_email: p.customer_email,
            context: { amc_id: p.amc_id, instalment: `${p.period_no} of ${p.periods}`, amount: Math.round(Number(p.amount) || 0).toLocaleString('en-IN'), due_date: p.due_date, invoice_no: inv ? inv.invoice_no : null, lead_company: p.lead_company, customer_name: p.customer_name } });
        }
        break;
      }
    }
  } catch (e) { console.error('[customer reminders] amc_payment:', e.message); }

  // -------------------------------------------------------------
  // TYPE 5: service_due (Upcoming scheduled quarterly maintenance)
  // -------------------------------------------------------------
  const serviceLadder = config.ladders?.service_due || [7, 3, 1];
  const upcomingVisits = db.prepare(`
    SELECT sv.*, a.lead_id, l.name as customer_name, l.phone as customer_phone, l.email as customer_email,
           l.company as lead_company, l.reminders_paused, l.opted_out
    FROM service_visits sv
    JOIN amc a ON a.id = sv.amc_id
    JOIN leads l ON l.id = a.lead_id
    WHERE sv.status IN ('upcoming', 'rescheduled') AND sv.scheduled_date IS NOT NULL
  `).all();

  for (const sv of upcomingVisits) {
    if (sv.opted_out || sv.reminders_paused) continue;
    const schedTime = new Date(sv.scheduled_date).getTime();
    if (!Number.isFinite(schedTime) || schedTime <= now) continue;

    const daysRemaining = Math.ceil((schedTime - now) / oneDayMs);

    for (let stepIdx = 0; stepIdx < serviceLadder.length; stepIdx++) {
      const thresholdDays = serviceLadder[stepIdx];
      const stepNumber = stepIdx + 1;
      if (stepNumber > config.max_attempts) break;

      if (daysRemaining <= thresholdDays) {
        const alreadySent = db.prepare(`
          SELECT id FROM outbound_messages 
          WHERE entity_type = 'service_visit' AND entity_id = ? AND template = 'service_due' AND step_number = ?
        `).get(sv.id, stepNumber);

        if (!alreadySent) {
          items.push({
            template: 'service_due',
            entity_type: 'service_visit',
            entity_id: sv.id,
            lead_id: sv.lead_id,
            step_number: stepNumber,
            step_day: thresholdDays,
            recipient_phone: sv.customer_phone,
            recipient_email: sv.customer_email,
            context: {
              visit_id: sv.id,
              item: sv.item || 'Packaging Machine',
              scheduled_date: sv.scheduled_date,
              lead_company: sv.lead_company,
              customer_name: sv.customer_name,
            },
          });
          break;
        }
      }
    }
  }

  // -------------------------------------------------------------
  // TYPE 6: installation_due (Orders with upcoming installation date)
  // -------------------------------------------------------------
  const installLadder = config.ladders?.installation_due || [3, 1];
  const upcomingInstalls = db.prepare(`
    SELECT o.*, l.name as customer_name, l.phone as customer_phone, l.email as customer_email,
           l.company as lead_company, l.reminders_paused, l.opted_out
    FROM orders o
    JOIN leads l ON l.id = o.lead_id
    WHERE o.installation_status IN ('pending', 'scheduled') AND o.installation_scheduled_date IS NOT NULL
  `).all();

  for (const o of upcomingInstalls) {
    if (o.opted_out || o.reminders_paused) continue;
    const instTime = Number(o.installation_scheduled_date);
    if (!Number.isFinite(instTime) || instTime <= now) continue;

    const daysRemaining = Math.ceil((instTime - now) / oneDayMs);

    for (let stepIdx = 0; stepIdx < installLadder.length; stepIdx++) {
      const thresholdDays = installLadder[stepIdx];
      const stepNumber = stepIdx + 1;
      if (stepNumber > config.max_attempts) break;

      if (daysRemaining <= thresholdDays) {
        const alreadySent = db.prepare(`
          SELECT id FROM outbound_messages 
          WHERE entity_type = 'order' AND entity_id = ? AND template = 'installation_due' AND step_number = ?
        `).get(o.id, stepNumber);

        if (!alreadySent) {
          items.push({
            template: 'installation_due',
            entity_type: 'order',
            entity_id: o.id,
            lead_id: o.lead_id,
            step_number: stepNumber,
            step_day: thresholdDays,
            recipient_phone: o.customer_phone,
            recipient_email: o.customer_email,
            context: {
              order_id: o.id,
              item: o.item || 'Machinery',
              scheduled_date: new Date(instTime).toLocaleDateString('en-IN'),
              lead_company: o.lead_company,
              customer_name: o.customer_name,
            },
          });
          break;
        }
      }
    }
  }

  // -------------------------------------------------------------
  // TYPE 7: pending_payment (Orders with payment_status != 'paid')
  // -------------------------------------------------------------
  const paymentLadder = config.ladders?.pending_payment || [1, 3, 7, 15];
  const pendingOrders = db.prepare(`
    SELECT o.*, l.name as customer_name, l.phone as customer_phone, l.email as customer_email,
           l.company as lead_company, l.reminders_paused, l.opted_out
    FROM orders o
    JOIN leads l ON l.id = o.lead_id
    WHERE o.payment_status IN ('pending', 'partial') AND o.order_date IS NOT NULL
  `).all();

  for (const o of pendingOrders) {
    if (o.opted_out || o.reminders_paused) continue;
    const baseTime = Number(o.payment_due_date || o.order_date);
    const elapsedDays = Math.floor((now - baseTime) / oneDayMs);

    for (let stepIdx = 0; stepIdx < paymentLadder.length; stepIdx++) {
      const stepDay = paymentLadder[stepIdx];
      const stepNumber = stepIdx + 1;
      if (stepNumber > config.max_attempts) break;

      if (elapsedDays >= stepDay) {
        const alreadySent = db.prepare(`
          SELECT id FROM outbound_messages 
          WHERE entity_type = 'order' AND entity_id = ? AND template = 'pending_payment' AND step_number = ?
        `).get(o.id, stepNumber);

        if (!alreadySent) {
          items.push({
            template: 'pending_payment',
            entity_type: 'order',
            entity_id: o.id,
            lead_id: o.lead_id,
            step_number: stepNumber,
            step_day: stepDay,
            recipient_phone: o.customer_phone,
            recipient_email: o.customer_email,
            context: {
              order_id: o.id,
              item: o.item || 'Machinery',
              amount: o.amount,
              lead_company: o.lead_company,
              customer_name: o.customer_name,
            },
          });
          break;
        }
      }
    }
  }

  // -------------------------------------------------------------
  // Execute Sending or Record Dry-Run
  // -------------------------------------------------------------
  let sentCount = 0;
  const processedItems = [];

  for (const item of items) {
    const { subject, body } = buildReminderMessage(item.template, item.context);
    const preferredChannel = item.recipient_phone ? 'WhatsApp' : 'Email';
    const recipient = item.recipient_phone || item.recipient_email;

    if (!recipient) continue;

    if (isDryRun) {
      processedItems.push({
        ...item,
        channel: preferredChannel,
        recipient,
        subject,
        body,
        action: 'simulated_dry_run',
        delivery_mode: 'dry_run',
      });
      sentCount++;
    } else {
      let deliveryRes;
      if (preferredChannel === 'WhatsApp') {
        deliveryRes = await sendWhatsApp({ to: recipient, message: body, template: require('./notify').waTemplateFor('update', [item.context && (item.context.customer_name || item.context.lead_company) || 'Customer', body.replace(/^(Dear|Hello)[^\n]*\n+/, '')]) });
      } else {
        const look = REMINDER_EMAIL_LOOK[item.template] || ['info', 'An Update for You', ''];
        // Unsubscribe link and one-click header (7 Nov 2026, services/unsubscribe.js); only with APP_BASE_URL set.
        let unsubscribeUrl = null;
        try { unsubscribeUrl = item.lead_id ? require('./unsubscribe').urlFor(item.lead_id) : null; } catch (_) { unsubscribeUrl = null; }
        const mail = require('./email-layout').wrapPlain({ kind: look[0], title: look[1], subtitle: look[2], text: body, unsubscribeUrl });
        // Replies go to the enquiry's salesperson (5 Nov 2026).
        let owner = null;
        try { owner = item.lead_id ? db.prepare('SELECT u.name, u.email FROM leads l JOIN users u ON u.id = l.owner_id WHERE l.id = ?').get(item.lead_id) : null; } catch (_) { owner = null; }
        deliveryRes = await sendEmail({ to: recipient, subject, text: unsubscribeUrl ? `${body}\n\nDo not want these reminders? Unsubscribe: ${unsubscribeUrl}` : body, html: mail.html, attachments: mail.attachments, headers: require('./unsubscribe').headersFor(unsubscribeUrl), ...require('./notify').replyToFor(owner) });
      }

      const msgId = logOutboundMessage({
        channel: preferredChannel,
        recipient,
        template: item.template,
        subject,
        body,
        entity_type: item.entity_type,
        entity_id: item.entity_id,
        lead_id: item.lead_id,
        status: deliveryRes.sent ? 'sent' : 'queued',
        delivery_mode: deliveryRes.mode || 'log',
        step_number: item.step_number,
        token: item.context.token || null,
        sent_at: Date.now(),
      });

      recordLeadActivity({
        leadId: item.lead_id,
        eventType: 'reminder_sent',
        userId: 1,
        channel: preferredChannel,
        notes: `Automated reminder sent (${item.template}, step ${item.step_number})`,
        metadata: { message_id: msgId, template: item.template, step: item.step_number },
      });

      processedItems.push({
        ...item,
        message_id: msgId,
        channel: preferredChannel,
        recipient,
        delivery_mode: deliveryRes.mode,
        action: 'sent',
      });
      sentCount++;
    }
  }

  return {
    status: 'completed',
    is_dry_run: isDryRun,
    evaluated_count: items.length,
    sent_count: sentCount,
    items: processedItems,
  };
}

module.exports = {
  DEFAULT_CONFIG,
  getRemindersConfig,
  setRemindersConfig,
  isQuietHours,
  ensureQuotationToken,
  logOutboundMessage,
  updateMessageDeliveryStatus,
  recordCustomerResponse,
  setCustomerOptOut,
  buildReminderMessage,
  runCustomerRemindersSweep,
};
