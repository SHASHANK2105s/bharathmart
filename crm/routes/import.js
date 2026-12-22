const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const XLSX = require('xlsx');
const db = require('../db');
const { requireAuth, requireTier } = require('../middleware/auth');
const { nextId, computeSlaHours, pickLeastLoadedStaff, findRecentDuplicateByPhone, stateSalesStaffIds, markAssigned, recordAssignment, MANAGEMENT_TIERS } = require('./leads');
const { canonicalState, branchForState } = require('./settings');
const { audit } = require('./audit-log');
const { requireControlCentreContext, requireModulePermission } = require('../services/rbac-discount-engine');

const router = express.Router();
router.use(requireAuth);
router.use(requireControlCentreContext({ enquiries_leads: 'sales.enquiries' }));
// Bulk lead creation is a management action (same tier list dealers.js/spares.js already
// restrict their own bulk/inventory actions to) — previously any authenticated tier could
// mass-import leads with auto-assignment across every state.
router.use(requireTier(...MANAGEMENT_TIERS));

const UPLOAD_DIR = require('../config/uploads').uploadPath('imports');
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      cb(null, UPLOAD_DIR);
    },
    filename: (req, file, cb) => {
      cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// Sheet name (case-insensitive, trimmed) -> the `source` value stamped on leads from it.
const SHEET_SOURCES = { 'meta ads leads': 'Meta Ads', 'google ads leads': 'Google Ads' };

// Column mapping is case-insensitive by header text; each field tries its candidate headers in order.
function pickField(rowLower, ...candidateHeaders) {
  for (const header of candidateHeaders) {
    const value = rowLower[header.toLowerCase()];
    if (value !== undefined && value !== null && String(value).trim() !== '') return String(value).trim();
  }
  return '';
}

// POST /api/leads/import — bulk-create leads from a Meta Ads / Google Ads Excel export.
router.post('/', requireModulePermission('enquiries_leads', 'C'), upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const filePath = req.file.path;
  const cleanup = () => fs.unlink(filePath, () => {});

  let workbook;
  try {
    workbook = XLSX.readFile(filePath);
  } catch (e) {
    cleanup();
    return res.status(400).json({ error: 'Could not read the uploaded file as an Excel workbook' });
  }

  const matchedSheets = workbook.SheetNames
    .map((name) => ({ name, source: SHEET_SOURCES[name.trim().toLowerCase()] }))
    .filter((s) => s.source);

  if (!matchedSheets.length) {
    cleanup();
    return res.status(400).json({
      error: 'No "Meta Ads Leads" or "Google Ads Leads" sheet found in the uploaded file',
      sheets_found: workbook.SheetNames,
    });
  }


  let imported = 0;
  let duplicates_skipped = 0;
  let skipped_invalid = 0;
  let unassigned_no_match = 0;
  let total_rows = 0;
  let skipped_out_of_scope = 0;
  // Row-level report (owner, 2 Nov 2026): every row not imported says which row and why, and every imported enquiry
  // that could not be assigned says why, so the file can be corrected and re-imported. Excel row = data index + 2.
  const rejected_rows = []; const unassigned_rows = [];
  const MAX_REPORT_ROWS = 500;
  const reject = (sheet, rowNo, nameV, phoneV, reason) => { if (rejected_rows.length < MAX_REPORT_ROWS) rejected_rows.push({ sheet, row: rowNo, name: nameV || '', phone: phoneV || '', reason }); };
  const seenInFile = new Map();
  const { normalizePhone } = require('./leads');

  matchedSheets.forEach(({ name, source }) => {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[name], { defval: '' });

    rows.forEach((row, idx) => {
      total_rows++;
      const rowNo = idx + 2;
      const rowLower = {};
      Object.keys(row).forEach((key) => { rowLower[key.trim().toLowerCase()] = row[key]; });

      const name_ = pickField(rowLower, 'Full Name', 'Name');
      const rawPhone = pickField(rowLower, 'Phone Number', 'Phone');
      if (!name_ || !rawPhone) { skipped_invalid++; reject(name, rowNo, name_, rawPhone, !name_ && !rawPhone ? 'Name and phone are missing' : (!name_ ? 'Name is missing' : 'Phone is missing')); return; }
      // "+91 98765 43210", "098765 43210" and "9876543210" are the same number (routes/leads.js normalizePhone).
      const phone = normalizePhone(rawPhone);
      if (!/^\d{10}$/.test(phone || '')) { skipped_invalid++; reject(name, rowNo, name_, rawPhone, 'Phone must have 10 digits (a +91 or 0 in front is fine)'); return; }
      if (seenInFile.has(phone)) { duplicates_skipped++; reject(name, rowNo, name_, rawPhone, `Same phone as row ${seenInFile.get(phone)} of this file`); return; }
      // 11 Dec 2026 (owner-approved): an earlier enquiry from the same phone is no longer a silent reject. The same
      // submission imported again (replay) is skipped and reported; a new submission from a known customer is imported
      // and, when it matches an open enquiry for the same machine, held for duplicate review before assignment.
      seenInFile.set(phone, `${rowNo}${matchedSheets.length > 1 ? ` (${name})` : ''}`);

      const email = pickField(rowLower, 'Email', 'Email Address');
      const rawState = pickField(rowLower, 'State', 'State/Region');
      let state = canonicalState(rawState);
      // A State Head imports only into their own state: a blank state is theirs, another state is skipped.
      if (req.user.tier === 'state_head') {
        if (!state) state = canonicalState(req.user.state);
        else if (String(state).trim().toLowerCase() !== String(canonicalState(req.user.state) || '').trim().toLowerCase()) { skipped_out_of_scope++; reject(name, rowNo, name_, rawPhone, `State ${state} is outside your state`); return; }
      }
      // PIN code column (20 Nov 2026): fills a missing city and gives the nearest salesman.
      const places = require('../services/india-places');
      const pincode = places.cleanPin(pickField(rowLower, 'Pincode', 'PIN Code', 'PIN', 'Pin', 'Postal Code', 'Zip'));
      const pinInfo = places.pinInfo(pincode);
      const city = pickField(rowLower, 'City') || (pinInfo && pinInfo.city) || null;
      const product = pickField(rowLower, 'Product Interest', 'Product');
      const campaign = pickField(rowLower, 'Campaign Name', 'Form ID');

      // 11 Dec 2026: the same request-type rule as every intake path (Service -> Service Desk, AMC -> AMC desk, unclear -> review).
      const intake = require('../services/intake-workflow'); intake.ensureSchema();
      const noteText = String(pickField(rowLower, 'Notes', 'Message', 'Requirement') || '').trim().slice(0, 4000);
      const fp = intake.fingerprint({ source, phone, email, product, text: noteText });
      const replayOf = intake.findReplay(fp);
      if (replayOf) { duplicates_skipped++; reject(name, rowNo, name_, rawPhone, `Already imported: the same submission is enquiry ${replayOf.id}`); return; }
      const kind = intake.classify({ request_type: pickField(rowLower, 'Request Type', 'Type'), product, text: noteText });
      if (kind.type === 'service') {
        const routed = state ? intake.routeService({ name: name_, phone, email: email || null, source, product, state, city, text: pickField(rowLower, 'Notes', 'Message', 'Requirement') || 'Service request (import)', reference: `import:${name}:${rowNo}`, idempotency_key: `import:${phone}:${product || ''}:${name}` }, req.user) : { ok: false, reason: 'Service request without a state' };
        if (routed.ok) { imported++; return; }
        skipped_invalid++; reject(name, rowNo, name_, rawPhone, routed.reason); return;
      }
      // D1: no product or no city -> held for inside sales, not auto-assigned.
      const holdDetails = kind.type === 'sales' && require('../services/lead-details-intake').shouldHold({ product, city });

      // 13 Dec 2026 (startup automation brief): same machine classification and verified location identification as
      // every other intake path (services/assignment-policy).
      const policy = require('../services/assignment-policy'); policy.ensureSchema();
      const machine = kind.type === 'sales' ? policy.classifyMachine(product, null) : null;
      const locResolved = policy.resolveLocation({ city, state, pincode });
      const leadState = locResolved.ok ? locResolved.state : state;
      const leadCity = locResolved.ok ? (locResolved.city || null) : (city || null);
      const now = Date.now();
      const lead = {
        id: nextId(), name: name_, phone, email: email || null,
        source, source_detail: campaign || null, product: machine ? machine.product : (product || null), state: leadState, city: leadCity, pincode: pincode || null, branch: branchForState(leadState),
        notes: noteText,
        status: 'new', owner_id: null, sla_hours: null, assigned_at: null,
        created_at: now,
      };
      let chosen = null;
      const assignmentService = require('../services/lead-assignment');
      const createResult = assignmentService.withAssignmentLock(() => {
        lead.id = nextId();
        db.prepare(`INSERT INTO leads
          (id, name, phone, email, source, source_detail, product, state, city, pincode, branch, notes, status, owner_id, sla_hours, assigned_at, created_at)
          VALUES (@id,@name,@phone,@email,@source,@source_detail,@product,@state,@city,@pincode,@branch,@notes,@status,@owner_id,@sla_hours,@assigned_at,@created_at)`)
          .run(lead);
        db.prepare('UPDATE leads SET intake_fingerprint = ? WHERE id = ?').run(fp, lead.id);
        if (kind.type !== 'sales') { db.prepare("UPDATE leads SET request_type = ?, status = 'request_pending' WHERE id = ?").run(kind.type, lead.id); return { created: true, routed: kind.type }; }
        db.prepare("UPDATE leads SET request_type = 'sales' WHERE id = ?").run(lead.id);
        db.prepare('UPDATE leads SET machine_requirement=?, machine_description=?, location_basis=?, original_location=? WHERE id=?').run(machine ? machine.kind : null, machine ? machine.description : null,
          locResolved.ok ? locResolved.basis : null, locResolved.ok && locResolved.changed ? JSON.stringify({ city: city || null, state: state || null, pincode: pincode || null }) : null, lead.id);
        const dupTarget = intake.duplicateTarget(db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id));
        if (dupTarget) { intake.holdForDuplicate(lead.id, dupTarget, req.user.id); return { created: true, held: dupTarget.lead.id }; }
        if (!locResolved.ok) { assignmentService.setFailureInTransaction(lead.id, `Location needs verification: ${locResolved.reason}`); return { created: true }; }
        if (!holdDetails) chosen = assignmentService.choose(lead);
        if (chosen) {
          const applied = assignmentService.applyInTransaction(lead, chosen, { now, status: 'assigned', method: 'auto', actorId: req.user.id,
            historyReason: 'initial_assign', reassignmentType: 'AUTO', detail: chosen.assign_reason || null });
          if (!applied.assigned) throw new Error('Imported enquiry changed while assignment was being saved');
          Object.assign(lead, applied.lead);
          db.prepare('UPDATE leads SET assignment_failure_reason=NULL WHERE id=?').run(lead.id);
        } else if (!holdDetails) {
          assignmentService.setFailureInTransaction(lead.id, assignmentService.noEligibleReason(lead));
        }
        return { created: true };
      });
      if (createResult.held) {
        imported++; unassigned_no_match++;
        if (unassigned_rows.length < MAX_REPORT_ROWS) unassigned_rows.push({ sheet: name, row: rowNo, id: lead.id, name: name_, reason: `Held for duplicate review: same customer as open enquiry ${createResult.held}` });
        return;
      }
      if (createResult.routed === 'amc') { intake.markAmc(lead.id, req.user.id); imported++; return; }
      if (createResult.routed === 'review') { intake.markReview(lead.id, kind.reason); imported++; return; }
      if (!chosen && holdDetails) {
        require('../services/lead-details-intake').holdForDetails(lead.id, { actorId: req.user.id });
      }
      if (chosen) {
        try { require('./notifications').notifyNewEnquiryOwner(lead, chosen.id); } catch (_) { /* import committed; notification can be repaired */ }
      } else if (!holdDetails) {
        try { require('./notifications').notifyNoEligibleSalesEngineer(lead); } catch (_) { /* unassigned queue remains authoritative */ }
      }

      imported++;
      if (!chosen) {
        unassigned_no_match++;
        if (unassigned_rows.length < MAX_REPORT_ROWS) unassigned_rows.push({ sheet: name, row: rowNo, id: lead.id, name: name_,
          reason: holdDetails ? `Held for inside sales: ${!product ? 'product' : 'city'} missing` : (!state ? (rawState ? `State "${rawState}" is not one of the states set up in the CRM` : 'State is missing') : `No active Sales Engineer covers ${state}${product ? ` / ${product}` : ''}`) });
      }
    });
  });

  cleanup();
  if (imported > 0) audit(req.user.id, 'leads_imported', 'lead', 'bulk-import', { imported, duplicates_skipped, skipped_invalid, unassigned_no_match, skipped_out_of_scope, total_rows });
  res.json({ imported, duplicates_skipped, skipped_invalid, unassigned_no_match, skipped_out_of_scope, total_rows, rejected_rows, unassigned_rows,
    report_truncated: rejected_rows.length >= MAX_REPORT_ROWS || unassigned_rows.length >= MAX_REPORT_ROWS });
});

module.exports = router;
