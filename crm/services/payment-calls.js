'use strict';
/**
 * Payment-due calls (owner request, 29 Oct 2026): when an instalment of an order's payment plan falls due, the Sales
 * Engineer who owns the enquiry gets a "Payment follow-up call" on My Day at 10:00 on the due date (straight away when
 * it is already overdue). When that instalment is paid the call closes itself, and the next instalment gets its own
 * call on its due date, so every instalment is called without anyone scheduling it.
 *
 * Instalment status (paid / due / overdue) comes from services/collections.js (verified money applied oldest first).
 * One task per instalment, found again by the marker [PAY:<instalment id>] in its notes. Safe to run repeatedly.
 */
const db = require('../db');
const collections = require('./collections');

const TASK_TYPE = 'Payment Follow-up Call';
const marker = (instId) => `[PAY:${instId}]`;
const IST = 5.5 * 3600 * 1000;
function istDate(ts) { return new Date(Number(ts) + IST).toISOString().slice(0, 10); }
// 10:00 IST on the instalment's due day.
function tenAm(dueTs) { const d = istDate(dueTs); return Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)), 10, 0) - IST; }

function runPaymentCallSweep(now = Date.now()) {
  collections.ensureSchema();
  const out = { scheduled: 0, closed: 0 };
  const [y, m, d] = istDate(now).split('-').map(Number);
  const endOfToday = Date.UTC(y, m - 1, d, 23, 59, 59) - IST;
  const orders = db.prepare('SELECT DISTINCT o.* FROM orders o JOIN order_payment_plan p ON p.order_id = o.id').all();
  const findTask = db.prepare("SELECT id, status FROM tasks WHERE lead_id = ? AND type = ? AND instr(COALESCE(notes, ''), ?) > 0 ORDER BY created_at DESC LIMIT 1");
  for (const o of orders) {
    const lead = db.prepare('SELECT id, name, owner_id FROM leads WHERE id = ?').get(o.lead_id);
    if (!lead || !lead.owner_id) continue;
    for (const inst of collections.getPlan(o, now)) {
      const existing = findTask.get(lead.id, TASK_TYPE, marker(inst.id));
      if (inst.status === 'paid') {
        if (existing && ['open', 'scheduled', 'overdue'].includes(existing.status)) {
          db.prepare("UPDATE tasks SET status = 'completed', updated_at = ? WHERE id = ?").run(now, existing.id);
          out.closed += 1;
        }
        continue;
      }
      // A date the customer promised (today or later) replaces the due date for the call.
      const callOn = inst.promise_date && inst.promise_date >= endOfToday - 86399000 ? inst.promise_date : inst.effective_due;
      if (!callOn || callOn > endOfToday || existing) continue;
      // 10:00 on that day; when that time has passed (overdue, or swept later in the day), straight away.
      const dueAt = Math.max(now, tenAm(callOn));
      const amount = `Rs ${Number(inst.remaining).toLocaleString('en-IN')}`;
      const notes = `Payment follow-up: call ${lead.name} for ${inst.label} ${amount} on order ${o.id} (due ${istDate(inst.effective_due)}) ${marker(inst.id)}`;
      const id = db.nextSequentialId('tasks', 'TSK-');
      db.prepare(`INSERT INTO tasks (id, lead_id, type, owner_id, due_date, due_at, notes, status, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?, 'scheduled', ?, ?)`).run(id, lead.id, TASK_TYPE, lead.owner_id, istDate(dueAt), dueAt, notes, now, now);
      out.scheduled += 1;
    }
  }
  return out;
}

module.exports = { TASK_TYPE, runPaymentCallSweep };
