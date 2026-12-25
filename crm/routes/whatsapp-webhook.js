/**
 * Inbound WhatsApp Interactive Reply Webhook & Customer Self-Service Engine
 * Handles incoming Meta WhatsApp Cloud API webhooks for:
 * 1. Quotation Interactive Responses (Accepted / Rejected)
 * 2. Service Complaint Status Queries (SC-xxxx ticket lookups)
 * 3. Customer 5-Star Feedback Submissions & Staff Reward Points
 * 4. General Customer Enquiry Fallbacks
 *
 * Implements:
 * - Meta hub.challenge verification handshake
 * - Idempotent deduplication on wamid message IDs
 * - Lead phone normalization and resolution
 * - Activity logging, notifications, and automated outbound WhatsApp replies
 */

const express = require('express');
const db = require('../db');
const { normalizePhone } = require('./leads');
const { recordLeadActivity } = require('../services/lead-activity');
const { notifyQuotationEvent } = require('./notifications');
const { sendWhatsApp } = require('../services/notify');
const { awardPoints } = require('./rewards');
const { getPointValue } = require('./settings');
const { audit } = require('./audit-log');
const { updateMessageDeliveryStatus, recordCustomerResponse, setCustomerOptOut } = require('../services/client-reminders');
const { requireWhatsAppSignature } = require('../services/whatsapp-signature');
const { ingestWithAttribution } = require('./webhook');
const { classifyEnquiry } = require('../services/lead-classifier');
const { requireAuth, requirePasswordChanged, requireTier } = require('../middleware/auth');

const router = express.Router();

// 23 Dec 2026 (DEF-IS-18): no built-in verify token on a real server. Without WA_VERIFY_TOKEN the Meta handshake is
// refused (a known default would let anyone subscribe a webhook); only the automated test server keeps the old value.
const WA_VERIFY_TOKEN = process.env.WA_VERIFY_TOKEN || (process.env.NODE_ENV === 'test' ? 'technopac-wa-verify-token' : '');
const { safeEqual } = require('../services/secret-compare');

/**
 * Extracts incoming messages from either standard Meta Cloud API payload
 * or simplified direct test payloads.
 */
function extractInboundMessages(body) {
  const results = [];
  if (!body) return results;

  // Standard Meta WhatsApp Cloud API envelope
  if (body.entry && Array.isArray(body.entry)) {
    for (const entry of body.entry) {
      for (const change of (entry.changes || [])) {
        const val = change.value || {};
        const messages = val.messages || [];
        for (const m of messages) {
          const textBody = m.text?.body || m.button?.text || m.interactive?.button_reply?.title || '';
          results.push({
            id: m.id || `wamid.SIM.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`,
            from: m.from,
            text: textBody,
            timestamp: m.timestamp ? Number(m.timestamp) * 1000 : Date.now(),
          });
        }
      }
    }
  }

  // Direct simplified testing payload
  if (!results.length && (body.from || body.phone) && (body.text || body.message || body.body)) {
    results.push({
      id: body.id || body.message_id || `wamid.SIM.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`,
      from: body.from || body.phone,
      text: body.text || body.message || body.body || '',
      timestamp: body.timestamp || Date.now(),
    });
  }

  return results;
}

/**
 * Extracts delivery/read/failed status updates from Meta WhatsApp Cloud API webhooks
 */
function extractStatusUpdates(body) {
  const updates = [];
  if (!body) return updates;

  if (body.entry && Array.isArray(body.entry)) {
    for (const entry of body.entry) {
      for (const change of (entry.changes || [])) {
        const statuses = change.value?.statuses || [];
        for (const s of statuses) {
          updates.push({
            id: s.id,
            status: s.status, // sent, delivered, read, failed
            recipient_id: s.recipient_id,
            timestamp: s.timestamp ? Number(s.timestamp) * 1000 : Date.now(),
            error: s.errors && s.errors[0] ? s.errors[0].message : null,
          });
        }
      }
    }
  }

  // Direct testing status payload
  if (body.status && (body.id || body.message_id || body.external_id || body.recipient || body.phone)) {
    updates.push({
      id: body.id || body.message_id || body.external_id,
      status: body.status,
      recipient_id: body.recipient || body.recipient_id || body.phone,
      timestamp: Date.now(),
      error: body.error || null,
    });
  }

  return updates;
}

/**
 * GET /api/webhook/whatsapp
 * Meta WhatsApp Webhook Verification Handshake
 */
router.get('/', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (!WA_VERIFY_TOKEN) {
    console.warn('[whatsapp-webhook] Verification refused: WA_VERIFY_TOKEN is not configured');
    return res.status(503).send('WhatsApp verify token is not configured');
  }
  if (mode === 'subscribe' && safeEqual(token, WA_VERIFY_TOKEN)) {
    console.log('[whatsapp-webhook] Meta webhook verified successfully');
    return res.status(200).send(challenge);
  }

  console.warn('[whatsapp-webhook] Verification failed: token mismatch');
  return res.status(403).send('Verification token mismatch');
});

/**
 * POST /api/webhook/whatsapp
 * Handles incoming customer messages & delivery status receipts
 *
 * requireWhatsAppSignature runs BEFORE anything else: when a WhatsApp app secret is configured
 * in Settings, an unsigned or badly-signed POST is rejected with 403 without creating a lead,
 * accepting a quotation, or awarding reward points. When no secret is configured the route
 * behaves exactly as it did before (and the server logs a one-time warning).
 */
router.post('/', requireWhatsAppSignature, async (req, res) => {
  // 23 Dec 2026 (Inside Sales Batch D): a delivery that passed Meta's signature check proves the connection; an unsigned
  // delivery (signature check off on a test server) proves nothing.
  try { if (require('../services/whatsapp-signature').getSignatureCheckStatus().signature_check) require('../services/integration-health').record('whatsapp', true, 'signed event received from WhatsApp'); } catch (_) { /* optional */ }
  // 1. Process delivery / read status updates from Meta
  const statusUpdates = extractStatusUpdates(req.body);
  if (statusUpdates.length > 0) {
    for (const update of statusUpdates) {
      updateMessageDeliveryStatus({
        external_id: update.id,
        recipient: update.recipient_id,
        status: update.status,
        error: update.error,
      });
    }
  }

  const messages = extractInboundMessages(req.body);

  if (!messages.length) {
    return res.status(200).json({ status: 'status_updates_processed', count: statusUpdates.length });
  }

  const processed = [];

  for (const msg of messages) {
    const msgId = String(msg.id);
    const rawFrom = String(msg.from || '');
    const text = String(msg.text || '').trim();
    const lower = text.toLowerCase();

    // 1. Idempotency Check: prevent processing duplicate webhook retries
    const existing = db.prepare('SELECT id, action_taken FROM whatsapp_inbound_messages WHERE id = ?').get(msgId);
    if (existing) {
      processed.push({ id: msgId, status: 'already_processed', action: existing.action_taken });
      continue;
    }

    // 2. Customer Phone Normalization & Lead Match
    const normPhone = normalizePhone(rawFrom);
    let lead = null;
    if (normPhone) {
      lead = db.prepare(`
        SELECT * FROM leads 
        WHERE phone LIKE ? OR phone = ?
        ORDER BY created_at DESC LIMIT 1
      `).get('%' + normPhone, normPhone);
    }

    let actionTaken = 'general_inquiry';
    let replyText = '';

    // Record response to halt reminders for this lead
    if (lead) {
      recordCustomerResponse({ lead_id: lead.id, message_id: msgId, text, channel: 'WhatsApp' });
    }

    let matchedLeadId = lead ? lead.id : null;

    // 3. Intent Classification
    // Intent 0: STOP / Opt-Out & START / Opt-In Handling
    const isOptOut = /\b(stop|unsubscribe|optout|opt-out|cancel reminders|do not message|dnd)\b/i.test(lower);
    const isOptIn = /\b(start|unstop)\b/i.test(lower);

    if (lead && isOptOut) {
      actionTaken = 'customer_opt_out';
      setCustomerOptOut(lead.id, true, 'Requested STOP via WhatsApp');
      replyText = 'You have successfully opted out of automated reminders from Technopac Automation. A sales engineer will only contact you if you request assistance. Reply START to resume updates.';
    } else if (!lead && isOptOut) {
      // Standing rule: A STOP, UNSUBSCRIBE or START message from an unknown number must NOT create a lead.
      actionTaken = 'unknown_opt_out';
      replyText = 'You have opted out of automated reminders. Your number is not registered for active communications from Technopac Automation.';
    } else if (lead && isOptIn) {
      actionTaken = 'customer_opt_in';
      setCustomerOptOut(lead.id, false);
      replyText = 'Thank you! You have re-subscribed to automated updates from Technopac Automation.';
    } else if (!lead && isOptIn) {
      // Standing rule: A STOP, UNSUBSCRIBE or START message from an unknown number must NOT create a lead.
      actionTaken = 'unknown_opt_in';
      replyText = 'Thank you for contacting Technopac Automation. If you would like to submit an enquiry, please reply with your company name, city, and machinery requirements.';
    } else if (lead && (/\b(accept|accepted|approve|approved|proceed|confirm quotation|yes, proceed)\b/i.test(lower) || /\b(reject|rejected|decline|declined|not interested|cancel quotation)\b/i.test(lower))) {
      const isQuoteAccept = /\b(accept|accepted|approve|approved|proceed|confirm quotation|yes, proceed)\b/i.test(lower);
      const isQuoteReject = !isQuoteAccept;

      const q = db.prepare(`
        SELECT * FROM quotations 
        WHERE lead_id = ? 
        ORDER BY created_at DESC LIMIT 1
      `).get(lead.id);

      if (q) {
        const now = Date.now();
        if (isQuoteAccept) {
          actionTaken = 'quote_accepted';
          db.prepare(`
            UPDATE quotations 
            SET customer_response = 'Accepted', customer_response_at = ?, status = 'accepted', updated_at = ? 
            WHERE id = ?
          `).run(now, now, q.id);

          recordLeadActivity({
            leadId: lead.id,
            eventType: 'customer_responded',
            userId: lead.owner_id || 1,
            channel: 'WhatsApp',
            notes: `Customer accepted quotation via WhatsApp: "${text}"`,
            metadata: { quotation_id: q.id, outcome: 'Accepted', raw_text: text },
          });

          if (lead.owner_id) {
            notifyQuotationEvent({ ...q, customer_response: 'Accepted' }, 'customer_response', lead.owner_id);
          }

          replyText = `Thank you! Your acceptance of Quotation ${q.id} (₹${q.amount}) from Technopac Automation has been recorded. Our team will contact you with the order confirmation.`;
        } else {
          actionTaken = 'quote_rejected';
          db.prepare(`
            UPDATE quotations 
            SET customer_response = 'Rejected', customer_response_at = ?, status = 'rejected', updated_at = ? 
            WHERE id = ?
          `).run(now, now, q.id);

          recordLeadActivity({
            leadId: lead.id,
            eventType: 'customer_responded',
            userId: lead.owner_id || 1,
            channel: 'WhatsApp',
            notes: `Customer declined quotation via WhatsApp: "${text}"`,
            metadata: { quotation_id: q.id, outcome: 'Rejected', raw_text: text },
          });

          if (lead.owner_id) {
            notifyQuotationEvent({ ...q, customer_response: 'Rejected' }, 'customer_response', lead.owner_id);
          }

          replyText = `Thank you for the update. Quotation ${q.id} has been marked as declined. Please let us know if your requirements change in the future.`;
        }
      }
    }

    // Intent B: Service Complaint Ticket Status Query
    if (actionTaken === 'general_inquiry' && /\b(status|complaint|service|ticket|sc-[a-z0-9-]+)\b/i.test(lower)) {
      const matchSc = text.match(/(SC-[A-Za-z0-9-]+)/i);
      let sc = null;
      if (matchSc) {
        sc = db.prepare(`
          SELECT sc.*, u.name as engineer_name 
          FROM service_complaints sc
          LEFT JOIN users u ON u.id = sc.owner_id
          WHERE sc.id = ?
        `).get(matchSc[1].toUpperCase());
        // 20 Dec 2026 (privacy): only the customer of that ticket gets its status - the sender's number must be the ticket's
        // number or the number of the enquiry the ticket belongs to. Anyone else gets the same answer as an unknown ticket.
        const from10 = rawFrom.replace(/\D/g, '').slice(-10);
        const ticket10 = sc ? String(sc.phone || '').replace(/\D/g, '').slice(-10) : '';
        const own = !!sc && from10.length === 10 && (ticket10 === from10 || (!!sc.lead_id && db.prepare('SELECT phone FROM leads WHERE id = ?').all(sc.lead_id)
          .some((l) => String(l.phone || '').replace(/\D/g, '').slice(-10) === from10)));
        if (!own) {
          sc = null;
          actionTaken = 'service_status_refused';
          replyText = 'No service request was found with this ticket number for your WhatsApp number. Please write from the number used for the request, or call our service desk.';
        }
      } else if (lead) {
        sc = db.prepare(`
          SELECT sc.*, u.name as engineer_name 
          FROM service_complaints sc
          LEFT JOIN users u ON u.id = sc.owner_id
          WHERE sc.lead_id = ? OR sc.phone LIKE ?
          ORDER BY sc.created_at DESC LIMIT 1
        `).get(lead.id, '%' + (normPhone || rawFrom));
      }

      if (sc) {
        actionTaken = 'service_status';
        const dateStr = sc.visit_scheduled_date || 'Visit scheduling in progress';
        const engineerStr = sc.engineer_name || 'Technopac Service Support Desk';
        replyText = `Technopac Service Status for Ticket ${sc.id}:\n- Status: ${sc.status.toUpperCase()}\n- Issue: ${sc.complaint || sc.product || 'Packaging Machine'}\n- Assigned Engineer: ${engineerStr}\n- Scheduled Date: ${dateStr}`;
      }
    }

    // Intent C: Customer 5-Star Feedback / Rating Response
    if (actionTaken === 'general_inquiry' && (/\b([1-5])\s*(star|stars|\/5)\b/i.test(lower) || /^([1-5])$/.test(lower.trim()) || lower.includes('rating') || lower.includes('star'))) {
      const matchRating = lower.match(/\b([1-5])\b/);
      if (matchRating) {
        const score = parseInt(matchRating[1], 10);
        const fbRequest = db.prepare(`
          SELECT * FROM feedback_requests 
          WHERE lead_id = ? AND (status = 'pending' OR status IS NULL)
          ORDER BY requested_at DESC LIMIT 1
        `).get(lead ? lead.id : null);

        if (fbRequest) {
          actionTaken = 'feedback_submitted';
          const now = Date.now();
          db.prepare(`
            UPDATE feedback_requests 
            SET rating = ?, comment = ?, status = 'submitted', submitted_at = ? 
            WHERE id = ?
          `).run(score, text, now, fbRequest.id);
          require('../services/service-support').onFeedback(fbRequest, score, text);

          // Award reward points for positive 4 or 5 star ratings
          if (score >= 4) {
            let pointOwner = null;
            if (fbRequest.entity_type === 'service_complaint') {
              const comp = db.prepare('SELECT owner_id FROM service_complaints WHERE id = ?').get(fbRequest.entity_id);
              if (comp && comp.owner_id) pointOwner = comp.owner_id;
            } else if (lead && lead.owner_id) {
              pointOwner = lead.owner_id;
            }
            if (pointOwner) {
              awardPoints(pointOwner, getPointValue('positive_feedback') || 15, 'positive_feedback', 'feedback_request', String(fbRequest.id));
            }
          }

          replyText = `Thank you for rating Technopac Automation ${score}/5 stars! Your feedback is deeply appreciated and helps our engineering team maintain the highest quality standards.`;
        }
      }
    }

    // Intent D: General Customer Fallback
    if (actionTaken === 'general_inquiry') {
      if (lead) {
        db.prepare("UPDATE leads SET notes = COALESCE(notes, '') || '\n\n[Follow-up ' || datetime('now') || ']\n' || ? WHERE id = ?").run(text, lead.id);
        recordLeadActivity({
          leadId: lead.id,
          eventType: 'customer_responded',
          userId: lead.owner_id || 1,
          channel: 'WhatsApp',
          notes: `Customer WhatsApp message: "${text}"`,
          metadata: { raw_text: text },
        });
        replyText = `Hello from Technopac Automation! We have received your message: "${text}". Our customer support representative will follow up with you shortly.`;
      } else {
        actionTaken = 'unknown_lead';
        replyText = `Hello! Thank you for contacting Technopac Automation. For product enquiries or technical service, please reply with your company name, city, and machinery requirements.`;

        // Inbound message from unknown number creates a lead via the existing ingestion engine
        const classified = classifyEnquiry({ text });
        const leadPayload = {
          name: `WhatsApp Contact ${rawFrom.slice(-4) || ''}`.trim(),
          phone: rawFrom,
          source: 'WhatsApp',
          source_detail: 'WhatsApp Inbound Message',
          external_lead_id: msgId ? `whatsapp:${msgId}` : undefined,
          state: classified.extractedState || null,
          city: classified.extractedCity || null,
          product: classified.product || null,
          category: classified.category,
          // DEF-IS-28: a click-to-WhatsApp ad sends its referral (ad id, ad URL, click id); kept as attribution evidence.
          ...(msg.referral && typeof msg.referral === 'object' ? {
            ad_id: msg.referral.source_type === 'ad' ? (msg.referral.source_id || undefined) : undefined,
            landing_page: msg.referral.source_url || undefined,
            fbclid: msg.referral.ctwa_clid || undefined,
          } : {}),
          notes: `[Inbound WhatsApp Message]\nFrom: ${rawFrom}\nMessage: ${text}\nClassification: ${classified.intent} (${classified.confidence} confidence)\nReason: ${classified.reason}`,
        };

        const ingestion = ingestWithAttribution(leadPayload);
        if (ingestion && ingestion.lead_id) {
          matchedLeadId = ingestion.lead_id;
        } else if (ingestion && !ingestion.ok) {
          try { require('../services/enquiry-capture-failures').recordFailure({ source: 'WhatsApp', payload: leadPayload, reason: ingestion.error || 'WhatsApp enquiry could not be added' }); }
          catch (captureErr) { console.error('[whatsapp-webhook] failed capture could not be persisted:', captureErr.message); }
        }
      }
    }

    // 4. Record inbound message log
    const now = Date.now();
    db.prepare(`
      INSERT INTO whatsapp_inbound_messages 
        (id, phone, message_text, matched_lead_id, action_taken, reply_sent, created_at)
      VALUES 
        (?, ?, ?, ?, ?, ?, ?)
    `).run(msgId, rawFrom, text, matchedLeadId, actionTaken, replyText, now);

    // 5. Send automated reply back to customer
    if (replyText) {
      await sendWhatsApp({ to: rawFrom, message: replyText });
    }

    // 6. Audit Trail
    audit(lead ? lead.owner_id : 1, 'whatsapp_inbound_processed', 'whatsapp', msgId, {
      phone: rawFrom,
      action_taken: actionTaken,
      matched_lead_id: matchedLeadId,
      message: text,
    });

    processed.push({ id: msgId, action: actionTaken, matched_lead_id: matchedLeadId });
  }

  res.status(200).json({ ok: true, processed });
});

/**
 * GET /api/webhook/whatsapp/history — Audit history of inbound WhatsApp interactions
 */
// 20 Dec 2026 (privacy): this router is mounted before the login check (Meta calls it), so the history needs its own.
router.get('/history', requireAuth, requirePasswordChanged, requireTier('super_admin'), (req, res) => {
  const rows = db.prepare(`
    SELECT w.*, l.name as lead_name, l.company as lead_company 
    FROM whatsapp_inbound_messages w
    LEFT JOIN leads l ON l.id = w.matched_lead_id
    ORDER BY w.created_at DESC LIMIT 100
  `).all();
  res.json(rows);
});

module.exports = router;
