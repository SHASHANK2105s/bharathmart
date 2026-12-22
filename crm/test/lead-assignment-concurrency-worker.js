'use strict';
const { parentPort, workerData } = require('worker_threads');

const db = require('../db');
async function run() {
  try {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  require('../services/sales-engineer-coverage').ensureSchema();
  const service = require('../services/lead-assignment');
  if (workerData.mode === 'assign') {
    const results = workerData.leadIds.map((id) => service.assignExisting(id, {
      requireUnassigned: true, method: 'auto', historyReason: 'initial_assign',
      reassignmentType: 'AUTO', alert: false, notify: workerData.sendNotification === true, audit: false,
    }));
    parentPort.postMessage({ ok: true, results: results.map((r) => ({ assigned: !!r.assigned, conflict: !!r.conflict, noEligible: !!r.noEligible, leadId: r.lead && r.lead.id, ownerId: r.employee && r.employee.id })) });
  } else if (workerData.mode === 'manual') {
    const result = service.assignExisting(workerData.leadId, { targetId: workerData.targetId, requireUnassigned: true, method: 'manual',
      historyReason: 'initial_assign', reassignmentType: 'MANUAL', reason: 'Concurrent assignment verification', alert: false, notify: false, audit: false });
    parentPort.postMessage({ ok: true, results: [{ assigned: !!result.assigned, conflict: !!result.conflict, noEligible: !!result.noEligible, ownerId: result.employee && result.employee.id }] });
  } else if (workerData.mode === 'capture') {
    const webhook = require('../routes/webhook');
    parentPort.postMessage({ ok: true, results: workerData.payloads.map((payload) => webhook.ingestLeadRecord(payload)) });
  } else {
    throw new Error('Unknown worker mode');
  }
} catch (error) {
  parentPort.postMessage({ ok: false, error: error.stack || error.message });
  } finally {
    try { db.close(); } catch (_) {}
  }
}
run();
