/**
 * routes/reminders.js
 *
 * Client Reminders & Outbound Message Log Endpoints:
 * - GET /api/reminders/messages (filterable by lead_id, entity_type, entity_id, status)
 * - GET /api/reminders/summary (status counts: queued/sent/delivered/read/replied/failed)
 * - POST /api/reminders/sweep (manual trigger for sweep in dry-run or live)
 * - POST /api/reminders/opt-out (manage customer opt-out / DND)
 */

const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { visibleLeadsFilter } = require('./leads');
const {
  getRemindersConfig,
  setRemindersConfig,
  runCustomerRemindersSweep,
  setCustomerOptOut,
} = require('../services/client-reminders');

const router = express.Router();
router.use(requireAuth);

// GET /api/reminders/messages — list outbound message logs with optional filters
router.get('/messages', (req, res) => {
  const { lead_id, entity_type, entity_id, status, channel, limit = 50, offset = 0 } = req.query;

  const conditions = [];
  const params = [];

  if (lead_id) {
    conditions.push('m.lead_id = ?');
    params.push(lead_id);
  }
  if (entity_type) {
    conditions.push('m.entity_type = ?');
    params.push(entity_type);
  }
  if (entity_id) {
    conditions.push('m.entity_id = ?');
    params.push(entity_id);
  }
  if (status) {
    conditions.push('m.status = ?');
    params.push(status);
  }
  if (channel) {
    conditions.push('m.channel = ?');
    params.push(channel);
  }

  // Scoping: non-admin users only see messages for leads within their visibility scope
  if (req.user.role !== 'admin' && req.user.tier !== 'super_admin') {
    const visibleLeadIds = new Set(
      visibleLeadsFilter(db.prepare('SELECT * FROM leads').all(), req.user).map((l) => l.id)
    );
    if (lead_id && !visibleLeadIds.has(lead_id)) {
      return res.status(403).json({ error: 'This lead is outside your access scope' });
    }
  }

  const whereClause = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const sql = `
    SELECT m.*, l.name as lead_name, l.company as lead_company 
    FROM outbound_messages m
    LEFT JOIN leads l ON l.id = m.lead_id
    ${whereClause}
    ORDER BY m.created_at DESC
    LIMIT ? OFFSET ?
  `;
  params.push(Math.min(parseInt(limit, 10) || 50, 200), parseInt(offset, 10) || 0);

  const messages = db.prepare(sql).all(...params);
  res.json(messages);
});

// GET /api/reminders/summary — counts grouped by delivery/read/response status
router.get('/summary', (req, res) => {
  const counts = db.prepare(`
    SELECT status, COUNT(*) as count 
    FROM outbound_messages 
    GROUP BY status
  `).all();

  const total = db.prepare('SELECT COUNT(*) as total FROM outbound_messages').get()?.total || 0;
  const dryRunCount = db.prepare("SELECT COUNT(*) as count FROM outbound_messages WHERE delivery_mode = 'dry_run'").get()?.count || 0;

  const summary = {
    total,
    dry_run: dryRunCount,
    queued: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    replied: 0,
    failed: 0,
  };

  for (const c of counts) {
    if (summary[c.status] !== undefined) {
      summary[c.status] = c.count;
    }
  }

  res.json(summary);
});

// POST /api/reminders/sweep — trigger a sweep manually
router.post('/sweep', async (req, res) => {
  const isSuperAdmin = req.user.role === 'admin' || req.user.tier === 'super_admin';
  const isManagement = ['branch_head', 'state_head', 'sales_manager', 'service_manager'].includes(req.user.tier);
  if (!isSuperAdmin && !isManagement) {
    return res.status(403).json({ error: 'Only administrators or sales management can trigger reminder sweeps' });
  }

  const force = !!req.body.force;
  const dryRun = req.body.dry_run !== undefined ? !!req.body.dry_run : undefined;

  try {
    const result = await runCustomerRemindersSweep({ force, dryRun });
    res.json(result);
  } catch (err) {
    console.error('[reminders-route] Sweep error:', err);
    res.status(500).json({ error: err.message || 'Error running reminders sweep' });
  }
});

// POST /api/reminders/opt-out — mark customer opt-out / DND
router.post('/opt-out', (req, res) => {
  const { lead_id, opted_out = true, reason } = req.body;
  if (!lead_id) return res.status(400).json({ error: 'lead_id is required' });

  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(lead_id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });

  setCustomerOptOut(lead.id, !!opted_out, reason || 'Requested via CRM');
  res.json({ success: true, lead_id: lead.id, opted_out: !!opted_out });
});

module.exports = router;
