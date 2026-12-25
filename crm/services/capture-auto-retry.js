'use strict';
// Automatic retry of failed enquiry captures (17 Dec 2026, automation-first standard): an enquiry that failed because
// of a TEMPORARY problem (network timeout, database busy, Meta not ready to give the lead yet) is retried by the system
// on a back-off, so Inside Sales does not have to press Retry. Anything that needs a human decision (wrong or missing
// state, invalid phone, unsupported location, unparseable e-mail) is never retried automatically and stays in the
// Failed captures queue with its reason. Each capture gets at most MAX_ATTEMPTS automatic attempts within MAX_AGE_MS.
// E-mail captures are skipped: the mailbox poller already retries unread mail itself.
const db = require('../db');
const failures = require('./enquiry-capture-failures');

const MAX_ATTEMPTS = 4;
const MAX_AGE_MS = 48 * 60 * 60 * 1000;
const MIN = 60 * 1000;
// wait before attempt n+1, by attempts already made (0 = never retried yet)
const BACKOFF_MS = [5 * MIN, 15 * MIN, 60 * MIN, 4 * 60 * MIN];
const TRANSIENT = /time[d ]?out|timeout|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|socket hang up|fetch failed|network|SQLITE_BUSY|database is locked|temporar|try again|unavailable|responded 5\d\d|status 5\d\d|\b50[0234]\b|rate limit|429|Previous retry timed out|Internal server error/i;

function isTransient(row) {
  if (!row || row.source === 'Email') return false;
  if (row.payload && row.payload.meta_fetch_pending && row.payload.leadgen_id) return true;
  return TRANSIENT.test(String(row.failure_reason || ''));
}

function due(row, now) {
  if (Number(row.attempts || 0) >= MAX_ATTEMPTS) return false;
  if (now - Number(row.created_at) > MAX_AGE_MS) return false;
  const since = Number(row.last_attempt_at || row.created_at);
  const wait = BACKOFF_MS[Math.min(Number(row.attempts || 0), BACKOFF_MS.length - 1)];
  if (row.status === 'retrying') return now - since >= 10 * MIN; // a retry cut off by a restart (retry() reclaims it)
  return now - since >= wait;
}

function exhausted(row, now) {
  return Number(row.attempts || 0) >= MAX_ATTEMPTS || now - Number(row.created_at) > MAX_AGE_MS;
}

function ingest(row) {
  return (payload) => require('../routes/webhook').ingestWithAttribution(payload); // DEF-IS-28: keeps attribution
}

/** One sweep. Returns { checked, retried, resolved, still_failing, gave_up }. */
async function runSweep(now = Date.now()) {
  const rows = db.prepare("SELECT * FROM enquiry_capture_failures WHERE status IN ('pending','failed','retrying') AND source <> 'Email' ORDER BY created_at LIMIT 200").all()
    .map((r) => { let payload = {}; try { payload = JSON.parse(r.payload_json); } catch (_) { payload = {}; } return { ...r, payload }; });
  const out = { checked: rows.length, retried: 0, resolved: 0, still_failing: 0, gave_up: 0 };
  for (const row of rows) {
    // 23 Dec 2026: a temporary failure whose automatic retries are used up (or that is too old) is closed as 'failed' with
    // a clear reason, once, so it never sits as "pending" / "retrying" for ever (a Meta lead that could not be read, or a
    // retry cut off by a restart on its last attempt). It stays in Failed captures for a person to retry or dismiss.
    if (isTransient(row) && exhausted(row, now) && (row.status === 'pending' || (row.status === 'retrying' && Number(row.last_attempt_at || 0) < now - 10 * MIN))) {
      const closed = db.prepare("UPDATE enquiry_capture_failures SET status='failed', failure_reason=?, resolution_note=?, updated_at=? WHERE id=? AND status=?")
        .run(`Automatic retries used up (${Math.min(Number(row.attempts || 0), MAX_ATTEMPTS)} of ${MAX_ATTEMPTS}). Last error: ${String(row.failure_reason || 'unknown').slice(0, 900)}`,
          'Automatic retries used up. Check the reason, correct it and press Retry, or dismiss it.', now, row.id, row.status);
      if (closed.changes) out.gave_up += 1;
      continue;
    }
    if (!isTransient(row) || !due(row, now)) continue;
    let override = null;
    if (row.payload.meta_fetch_pending && row.payload.leadgen_id) {
      const adLeads = require('./ad-lead-connectors');
      let fetched;
      try { fetched = await adLeads.fetchMetaLead(row.payload.leadgen_id); } catch (e) { fetched = { ok: false, error: e.message }; }
      if (!fetched.ok) {
        // the lead still cannot be read from Meta: count the attempt so the back-off and the limit apply
        const last = Number(row.attempts || 0) + 1 >= MAX_ATTEMPTS;
        db.prepare("UPDATE enquiry_capture_failures SET status='failed', attempts=attempts+1, last_attempt_at=?, failure_reason=?, resolution_note=?, updated_at=? WHERE id=? AND status IN ('pending','failed')")
          .run(now, String(fetched.error || 'Meta lead not available yet').slice(0, 1000),
            last ? 'Automatic retries used up: the Meta lead could not be read. Check the Meta connection, then press Retry, or dismiss it.' : 'Automatic retry: Meta lead could not be read yet; the system will try again later.', now, row.id);
        out.retried += 1; out.still_failing += 1;
        if (Number(row.attempts || 0) + 1 >= MAX_ATTEMPTS) out.gave_up += 1;
        continue;
      }
      override = { ...adLeads.metaLeadToPayload(fetched.lead, row.payload), meta_fetch_pending: false };
    }
    const r = failures.retry(row.id, null, override, ingest(row));
    out.retried += 1;
    if (r.resolved) {
      out.resolved += 1;
      db.prepare("UPDATE enquiry_capture_failures SET resolution_note=? WHERE id=?").run(`${r.duplicate ? 'Matched an already captured enquiry' : 'Captured'} by automatic retry (attempt ${Number(row.attempts || 0) + 1}).`, row.id);
      try { require('../routes/audit-log').audit(null, 'capture_auto_retried', 'enquiry_capture_failure', String(row.id), { source: row.source, lead_id: r.lead_id || null, duplicate: Boolean(r.duplicate) }); } catch (_) { /* optional */ }
    } else if (r.status !== 409) {
      out.still_failing += 1;
      if (Number(row.attempts || 0) + 1 >= MAX_ATTEMPTS) out.gave_up += 1;
      db.prepare("UPDATE enquiry_capture_failures SET resolution_note=? WHERE id=? AND status='failed'")
        .run(Number(row.attempts || 0) + 1 >= MAX_ATTEMPTS ? 'Automatic retries used up. Check the reason, correct it and press Retry, or dismiss it.' : 'Automatic retry failed; the system will try again later.', row.id);
    }
  }
  return out;
}

module.exports = { runSweep, isTransient, due, exhausted, MAX_ATTEMPTS, BACKOFF_MS, TRANSIENT };
