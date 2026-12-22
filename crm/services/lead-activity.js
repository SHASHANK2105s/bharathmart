const db = require('../db');

function recordLeadActivity({ leadId, eventType, userId, channel, notes, metadata, createdAt }) {
  const ts = createdAt || Date.now();
  const info = db.prepare(`INSERT INTO lead_activity_events (lead_id,event_type,user_id,channel,notes,metadata,created_at)
    VALUES (?,?,?,?,?,?,?)`).run(leadId, eventType, userId, channel || null, notes || null, metadata ? JSON.stringify(metadata) : null, ts);
  if (['contact_attempted', 'customer_responded'].includes(eventType)) {
    try {
      db.prepare('UPDATE leads SET first_contacted_at = COALESCE(first_contacted_at, ?) WHERE id = ?').run(ts, leadId);
    } catch (_) {}
  }
  // 13 Dec 2026: only a real customer response stops the first-contact deadline (unanswered attempts do not).
  if (eventType === 'customer_responded' && !(metadata && metadata.disposition === 'wrong_number')) {
    require('./lead-first-contact-sla').markValidContact(leadId, ts);
  }
  return db.prepare('SELECT * FROM lead_activity_events WHERE id = ?').get(info.lastInsertRowid);
}

// A lead/user pair receives at most one meaningful view record per calendar day. Rendering or
// refreshing the UI therefore cannot produce an unbounded event stream.
function recordLeadView(leadId, userId) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const seen = db.prepare("SELECT id FROM lead_activity_events WHERE lead_id = ? AND user_id = ? AND event_type = 'viewed' AND created_at >= ? LIMIT 1")
    .get(leadId, userId, start.getTime());
  return seen ? null : recordLeadActivity({ leadId, eventType: 'viewed', userId });
}

function responseSummary(leadId) {
  const rows = db.prepare('SELECT * FROM lead_activity_events WHERE lead_id = ? ORDER BY created_at ASC').all(leadId);
  const first = (type) => rows.find((r) => r.event_type === type);
  return { first_viewed_at: first('viewed')?.created_at || null, first_contact_attempted_at: first('contact_attempted')?.created_at || null, customer_responded_at: first('customer_responded')?.created_at || null,
    response_status: first('customer_responded') ? 'Customer Responded' : first('contact_attempted') ? 'Contact Attempted' : 'Not Contacted' };
}
module.exports = { recordLeadActivity, recordLeadView, responseSummary };
