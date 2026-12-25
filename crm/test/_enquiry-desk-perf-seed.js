'use strict';
/**
 * Fictional performance seed (Inside Sales desk benchmark, 24 Dec 2026). Same shape as the acceptance-audit perf probe:
 * N enquiries over 5 states, 60 Sales Engineers, 10 Inside Sales (all India), N/2 telephony calls, N/2 assignment
 * history rows, 300 failed captures. Deterministic: record i always gets the same values (relative to `now`).
 */
function seed(db, n, now = Date.now()) {
  const H = 3600000;
  ['../services/intake-workflow', '../services/lead-duplicates', '../services/lead-first-contact-sla', '../services/enquiry-capture-failures', '../services/sales-engineer-coverage', '../services/language-reassignment', '../services/inside-sales-corrections']
    .forEach((m) => { try { const x = require(m); if (x.ensureSchema) x.ensureSchema(); } catch (_) { /* optional */ } });
  const STATES = [['Karnataka', ['Bengaluru', 'Mysuru', 'Hubballi']], ['Tamil Nadu', ['Chennai', 'Coimbatore']], ['Maharashtra', ['Mumbai', 'Pune']], ['Gujarat', ['Ahmedabad', 'Surat']], ['Telangana', ['Hyderabad']]];
  const mk = db.prepare("INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at,availability_status) VALUES (?,?,'x','staff',?,?,?,?,1,0,?,'Active')");
  const ses = []; const iss = [];
  db.transaction(() => {
    for (let i = 0; i < 60; i++) { const [st] = STATES[i % STATES.length]; ses.push(Number(mk.run(`Perf SE ${i}`, `perf.se${i}@probe.test`, 'sales_engineer', 'self_leads_only', st, st, now).lastInsertRowid)); }
    for (let i = 0; i < 10; i++) iss.push(Number(mk.run(`Perf IS ${i}`, `perf.is${i}@probe.test`, 'inside_sales', 'all_india', null, null, now).lastInsertRowid));
  })();
  const isKA = Number(mk.run('Perf IS Karnataka', 'perf.iska@probe.test', 'inside_sales', 'state_wise', 'Karnataka', 'Karnataka', now).lastInsertRowid);
  const it = Number(mk.run('Perf IT', 'perf.it@probe.test', 'crm_admin', 'all_india', null, null, now).lastInsertRowid);
  const cols = new Set(db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name));
  const SRC = ['Website', 'IndiaMART', 'Google Ads', 'Meta Ads', 'JustDial', 'WhatsApp', 'Phone', 'Exhibition'];
  const PROD = ['VFFS machine', 'Pouch packing machine', 'Cup sealing machine', 'Filling machine', 'AMC / Service Only'];
  const STATUS = ['new', 'assigned', 'contacted', 'qualified', 'quotation_sent', 'won', 'lost'];
  const fc = cols.has('first_contacted_at');
  const insL = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at,assigned_at,sla_hours,sla_deadline,request_type${fc ? ',first_contacted_at' : ''}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?${fc ? ',?' : ''})`);
  const id = (i) => `ENQ-PERF-${String(i).padStart(6, '0')}`;
  const phone = (i) => `9${String(100000000 + i).slice(-9)}`;
  db.transaction(() => {
    for (let i = 0; i < n; i++) {
      const [st, cities] = STATES[i % STATES.length]; const city = cities[i % cities.length];
      const status = STATUS[i % STATUS.length]; const owner = status === 'new' && i % 3 === 0 ? null : ses[i % ses.length];
      const created = now - (i % 180) * 24 * H - (i % 24) * H;
      const rt = i % 41 === 0 ? 'service' : i % 53 === 0 ? 'amc' : i % 67 === 0 ? 'review' : 'sales';
      const args = [id(i), `Perf Buyer ${i}`, `Perf Foods ${i} (fictional)`, phone(i), st, city, st, SRC[i % SRC.length], PROD[i % PROD.length], status, owner, created, owner ? created + H : null, owner ? 4 : null, owner ? created + 5 * H : null, rt];
      if (fc) args.push(owner && i % 4 ? created + 2 * H : null);
      insL.run(...args);
    }
  })();
  // Calls: a third inbound (some from unknown numbers), the rest outbound call-backs with mixed outcomes.
  const insC = db.prepare('INSERT INTO telephony_calls (id,lead_id,salesperson_id,direction,caller_number,recipient_number,status,started_at,duration_seconds,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  const calls = Math.round(n / 2);
  db.transaction(() => {
    for (let i = 0; i < calls; i++) {
      const inbound = i % 3 === 0; const unknown = inbound && i % 30 === 0; const ph = unknown ? `7${String(200000000 + i).slice(-9)}` : phone(i % n);
      const at = now - (i % 90) * 24 * H - (i % 17) * 60000;
      insC.run(`CALL-PERF-${i}`, unknown ? null : id(i % n), ses[i % ses.length], inbound ? 'inbound' : 'outbound', inbound ? ph : '8000000000', inbound ? '8000000000' : phone((i - 1 + n) % n),
        ['completed', 'no_answer', 'busy', 'missed', 'failed'][i % 5], at, i % 5 === 0 ? 120 : 0, at, at);
    }
  })();
  const insH = db.prepare('INSERT INTO assignment_history (lead_id, previous_owner_id, new_owner_id, state, reason, method, actor_id, created_at) VALUES (?,?,?,?,?,?,?,?)');
  db.transaction(() => { for (let i = 0; i < n; i += 2) insH.run(id(i), null, ses[i % ses.length], STATES[i % STATES.length][0], 'initial_assign', i % 5 ? 'auto' : 'manual', null, now - (i % 180) * 24 * H); })();
  const cap = require('../services/enquiry-capture-failures');
  for (let i = 0; i < Math.min(300, Math.max(5, Math.round(n / 60))); i++) {
    try { cap.recordFailure({ source: SRC[i % SRC.length], payload: { name: `Fail ${i}`, external_lead_id: `PF-${i}`, state: i % 7 ? 'Karnataka' : null, city: 'Bengaluru' }, reason: 'The phone number has too few digits' }); } catch (_) { break; }
  }
  // Possible duplicates: a flag on every 97th enquiry (exercises the duplicates queue).
  try {
    const dupCols = new Set(db.prepare('PRAGMA table_info(lead_duplicate_flags)').all().map((c) => c.name));
    if (dupCols.size) {
      const insD = db.prepare(`INSERT INTO lead_duplicate_flags (lead_id, matched_lead_id, match_on, status, created_at) VALUES (?,?,?,?,?)`);
      db.transaction(() => { for (let i = 97; i < n; i += 97) insD.run(id(i), id(i - 1), 'phone', 'open', now - (i % 30) * 24 * H); })();
    }
  } catch (_) { /* optional table */ }
  return { ses, iss, isKA, it, calls };
}
module.exports = { seed };
