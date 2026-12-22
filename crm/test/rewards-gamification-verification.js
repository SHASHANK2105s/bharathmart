/**
 * Technopac CRM — Rewards, Gamification & Recognition Verification Suite
 *
 * Verifies:
 * 1. Monthly Targets: Set by managers within scope, RBAC protection, progress calculation
 * 2. Auto-Awarded Achievements: first_deal, target_hit, idempotency
 * 3. Incentive Rules: Accrued points to INR tracking, clean redemption hook (locked pending management decision)
 * 4. Employee Recognition (Kudos): Managers post kudos within scope, bonus points awarded, audit logs
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

// Use a unique scratch root so database migration backups satisfy the same isolation guard as
// the other verification suites. Nothing in this test points at the shared CRM database.
const testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'technopac-test-rewards-gamification-'));
const backupDir = path.join(testRoot, 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const scratchDbPath = path.join(testRoot, 'crm.sqlite');
process.env.TEST_DB_PATH = scratchDbPath;
process.env.TEST_TEMP_ROOT = testRoot;
process.env.TEST_BACKUP_DIR = backupDir;
process.env.TEST_SESSION_ID = `rewards_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
fs.writeFileSync(path.join(testRoot, '.technopac-test-root'), process.env.TEST_SESSION_ID, { flag: 'wx' });
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-rewards-verification';

const db = require('../db');

// Seed required schema from schema.sql
const seedScript = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
db.exec(seedScript);

const rewardsRouter = require('../routes/rewards');

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/api/rewards', rewardsRouter);
app.use('/api/settings', require('../routes/settings'));

let server;
let port;
let baseUrl;

function makeToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, name: user.name, role: user.role, tier: user.tier, state: user.state, access_scope: user.access_scope },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

async function request(method, endpoint, { body, token } = {}) {
  const url = `${baseUrl}${endpoint}`;
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Cookie'] = `tp_token=${token}`;

  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const contentType = res.headers.get('content-type') || '';
  let data;
  if (contentType.includes('application/json')) {
    data = await res.json();
  } else {
    data = await res.text();
  }

  return { status: res.status, data };
}

let passed = 0;
let failed = 0;

function assert(condition, message, expected, actual) {
  if (condition) {
    console.log(`PASS: ${message}`);
    passed++;
  } else {
    console.error(`FAIL: ${message} - Expected: ${expected} | Actual: ${JSON.stringify(actual)}`);
    failed++;
  }
}

async function runTests() {
  console.log('=== STARTING REWARDS, TARGETS & RECOGNITION VERIFICATION ===\n');

  // 1. Seed users for multi-role, state-isolated testing
  const superAdmin = { id: 101, email: 'superadmin@technopac.in', name: 'Super Admin User', role: 'admin', tier: 'super_admin', state: 'Karnataka', access_scope: 'all_india' };
  const stateHeadKa = { id: 102, email: 'head.ka@technopac.in', name: 'KA State Head', role: 'manager', tier: 'state_head', state: 'Karnataka', access_scope: 'state_wise' };
  const salesRepKa = { id: 103, email: 'rep.ka@technopac.in', name: 'KA Sales Rep', role: 'staff', tier: 'sales_engineer', state: 'Karnataka', access_scope: 'self_leads_only' };
  const serviceEngKa = { id: 104, email: 'service.ka@technopac.in', name: 'KA Service Engineer', role: 'staff', tier: 'service_engineer', state: 'Karnataka', access_scope: 'self_leads_only' };

  // TN Team
  const stateHeadTn = { id: 105, email: 'head.tn@technopac.in', name: 'TN State Head', role: 'manager', tier: 'state_head', state: 'Tamil Nadu', access_scope: 'state_wise' };
  const salesRepTn = { id: 106, email: 'rep.tn@technopac.in', name: 'TN Sales Rep', role: 'staff', tier: 'sales_engineer', state: 'Tamil Nadu', access_scope: 'self_leads_only' };

  const insertUser = db.prepare(`
    INSERT INTO users (id, email, password_hash, name, role, tier, state, access_scope, is_active, created_at)
    VALUES (?, ?, 'hash', ?, ?, ?, ?, ?, 1, ?)
  `);
  const now = Date.now();
  insertUser.run(superAdmin.id, superAdmin.email, superAdmin.name, superAdmin.role, superAdmin.tier, superAdmin.state, superAdmin.access_scope, now);
  insertUser.run(stateHeadKa.id, stateHeadKa.email, stateHeadKa.name, stateHeadKa.role, stateHeadKa.tier, stateHeadKa.state, stateHeadKa.access_scope, now);
  insertUser.run(salesRepKa.id, salesRepKa.email, salesRepKa.name, salesRepKa.role, salesRepKa.tier, salesRepKa.state, salesRepKa.access_scope, now);
  insertUser.run(serviceEngKa.id, serviceEngKa.email, serviceEngKa.name, serviceEngKa.role, serviceEngKa.tier, serviceEngKa.state, serviceEngKa.access_scope, now);
  insertUser.run(stateHeadTn.id, stateHeadTn.email, stateHeadTn.name, stateHeadTn.role, stateHeadTn.tier, stateHeadTn.state, stateHeadTn.access_scope, now);
  insertUser.run(salesRepTn.id, salesRepTn.email, salesRepTn.name, salesRepTn.role, salesRepTn.tier, salesRepTn.state, salesRepTn.access_scope, now);

  const tokenSuper = makeToken(superAdmin);
  const tokenHeadKa = makeToken(stateHeadKa);
  const tokenRepKa = makeToken(salesRepKa);
  const tokenHeadTn = makeToken(stateHeadTn);
  const tokenRepTn = makeToken(salesRepTn);

  const monthParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit'
  }).formatToParts(new Date());
  const currentMonth = `${monthParts.find(part => part.type === 'year').value}-${monthParts.find(part => part.type === 'month').value}`;

  // --- SECTION 1: Monthly Targets & RBAC Protection ---
  console.log('--- Section 1: Monthly Targets & RBAC Scope Protection ---');

  // KA State Head sets targets for KA Sales Rep -> 200 OK
  const res1 = await request('POST', '/api/rewards/targets', {
    token: tokenHeadKa,
    body: {
      user_id: salesRepKa.id,
      month: currentMonth,
      target_won_deals: 3,
      target_calls: 20,
      target_service_sla: 5,
    },
  });
  assert(res1.status === 200, 'State Head sets monthly targets for rep in same state (200)', 200, res1.status);
  assert(res1.data.ok === true, 'Response reports ok: true', true, res1.data.ok);
  assert(res1.data.progress.target_won_deals === 3, 'Target won deals recorded', 3, res1.data.progress.target_won_deals);
  assert(res1.data.progress.target_calls === 20, 'Target calls recorded', 20, res1.data.progress.target_calls);

  // TN State Head attempts to set targets for KA Sales Rep -> 403 Forbidden
  const res2 = await request('POST', '/api/rewards/targets', {
    token: tokenHeadTn,
    body: {
      user_id: salesRepKa.id,
      month: currentMonth,
      target_won_deals: 10,
    },
  });
  assert(res2.status === 403, 'Cross-state target setting blocked with 403 Forbidden', 403, res2.status);

  // Sales Rep attempts to set targets for himself -> 403 Forbidden (requires management tier)
  const res3 = await request('POST', '/api/rewards/targets', {
    token: tokenRepKa,
    body: {
      user_id: salesRepKa.id,
      month: currentMonth,
      target_won_deals: 1,
    },
  });
  assert(res3.status === 403, 'Non-manager rep setting target blocked with 403 Forbidden', 403, res3.status);

  // Super Admin sets targets company-wide (e.g. TN rep) -> 200 OK
  const res4 = await request('POST', '/api/rewards/targets', {
    token: tokenSuper,
    body: {
      user_id: salesRepTn.id,
      month: currentMonth,
      target_won_deals: 4,
      target_calls: 30,
      target_service_sla: 0,
    },
  });
  assert(res4.status === 200, 'Super Admin sets target company-wide (200)', 200, res4.status);

  // --- SECTION 2: Rep Target Progress Calculation ---
  console.log('\n--- Section 2: Rep Target Progress Calculation ---');

  // Rep checks own targets
  const resProgress1 = await request('GET', `/api/rewards/targets?month=${currentMonth}`, { token: tokenRepKa });
  assert(resProgress1.status === 200, 'Rep views own targets (200)', 200, resProgress1.status);
  assert(resProgress1.data.actual_won_deals === 0, 'Initial actual won deals is 0', 0, resProgress1.data.actual_won_deals);
  assert(resProgress1.data.won_deals_pct === 0, 'Initial won deals pct is 0%', 0, resProgress1.data.won_deals_pct);
  assert(resProgress1.data.is_target_met === false, 'Target is not yet met', false, resProgress1.data.is_target_met);

  // Rep attempts to view colleague's targets -> 403 Forbidden
  const resProgressColleague = await request('GET', `/api/rewards/targets?user_id=${salesRepTn.id}`, { token: tokenRepKa });
  assert(resProgressColleague.status === 403, 'Rep forbidden from viewing colleague targets (403)', 403, resProgressColleague.status);

  // Simulate Rep making calls in telephony_calls
  db.prepare(`
    INSERT INTO telephony_calls (id, salesperson_id, caller_number, recipient_number, started_at, status, created_at, updated_at)
    VALUES ('CALL-T1', ?, '+919988776655', '+919876543210', ?, 'completed', ?, ?),
           ('CALL-T2', ?, '+919988776655', '+919876543211', ?, 'completed', ?, ?)
  `).run(salesRepKa.id, now, now, now, salesRepKa.id, now, now, now);

  // Simulate Rep winning a lead
  db.prepare(`
    INSERT INTO leads (id, name, phone, state, status, owner_id, disposition, disposition_updated_at, created_at)
    VALUES ('ENQ-T001', 'Test Client', '+919988776655', 'Karnataka', 'won', ?, 'won', ?, ?)
  `).run(salesRepKa.id, now, now);

  // Re-check progress
  const resProgress2 = await request('GET', `/api/rewards/targets?month=${currentMonth}`, { token: tokenRepKa });
  assert(resProgress2.data.actual_calls === 2, 'Calls made reflects in actual_calls (2)', 2, resProgress2.data.actual_calls);
  assert(resProgress2.data.calls_pct === 10, 'Calls progress bar is 10% (2/20)', 10, resProgress2.data.calls_pct);
  assert(resProgress2.data.actual_won_deals === 1, 'Won deals reflects in actual_won_deals (1)', 1, resProgress2.data.actual_won_deals);
  assert(resProgress2.data.won_deals_pct === 33, 'Won deals progress bar is 33% (1/3)', 33, resProgress2.data.won_deals_pct);

  // The target query's reporting month must begin at midnight Asia/Kolkata, not UTC midnight.
  // The boundary is the end of the CURRENT month in India time (written in Oct 2026 with October / November fixed; made
  // relative on 2 Nov 2026 so the same two checks hold whatever today's date is): the last second of this month counts
  // in this month, IST midnight starts the next month.
  const [cmY, cmM] = currentMonth.split('-').map(Number);
  const nextMonth = `${cmM === 12 ? cmY + 1 : cmY}-${String(cmM === 12 ? 1 : cmM + 1).padStart(2, '0')}`;
  const atIstNovember = Date.UTC(cmM === 12 ? cmY + 1 : cmY, cmM === 12 ? 0 : cmM, 1) - 5.5 * 3600 * 1000;
  const beforeIstNovember = atIstNovember - 1000;
  db.prepare(`
    INSERT INTO leads (id, name, phone, state, status, owner_id, disposition, disposition_updated_at, created_at)
    VALUES ('ENQ-IST-BEFORE', 'Before IST Month', '+919800000001', 'Karnataka', 'won', ?, 'won', ?, ?),
           ('ENQ-IST-AT', 'At IST Month', '+919800000002', 'Karnataka', 'won', ?, 'won', ?, ?)
  `).run(salesRepKa.id, beforeIstNovember, beforeIstNovember, salesRepKa.id, atIstNovember, atIstNovember);
  const setBoundaryMonthTarget = await request('POST', '/api/rewards/targets', {
    token: tokenHeadKa,
    body: { user_id: salesRepKa.id, month: nextMonth, target_won_deals: 5, target_calls: 0, target_service_sla: 0 },
  });
  const istNovemberProgress = await request('GET', `/api/rewards/targets?month=${nextMonth}`, { token: tokenRepKa });
  assert(setBoundaryMonthTarget.status === 200, 'IST boundary target fixture is authorized and saved', 200, setBoundaryMonthTarget.status);
  assert(istNovemberProgress.status === 200 && istNovemberProgress.data.actual_won_deals === 1,
    'Target progress excludes the lead one second before the next IST month and includes the lead at IST midnight',
    1, istNovemberProgress.data?.actual_won_deals);

  // --- SECTION 3: Auto-Awarded Achievements ---
  console.log('\n--- Section 3: Auto-Awarded Achievements ---');

  // Trigger achievement evaluation
  const resAchCheck = await request('POST', '/api/rewards/achievements/check', { token: tokenRepKa });
  assert(resAchCheck.status === 200, 'Achievement check returns 200', 200, resAchCheck.status);

  // The rep closed their first deal ('ENQ-T001'), so 'first_deal' badge should be auto-awarded!
  const resAchList = await request('GET', '/api/rewards/achievements', { token: tokenRepKa });
  assert(resAchList.status === 200, 'Get achievements returns 200', 200, resAchList.status);
  const firstDealBadge = resAchList.data.unlocked.find(b => b.badge_key === 'first_deal');
  assert(Boolean(firstDealBadge), 'Achievement "first_deal" was auto-awarded', true, Boolean(firstDealBadge));
  assert(firstDealBadge?.points_awarded === 50, 'Achievement awarded 50 points', 50, firstDealBadge?.points_awarded);

  // Verify points were credited to reward_points
  const pointsRow = db.prepare("SELECT SUM(points) as total FROM reward_points WHERE user_id = ? AND reason = 'achievement_first_deal'").get(salesRepKa.id);
  assert(pointsRow && pointsRow.total === 50, 'Achievement points credited to user ledger', 50, pointsRow?.total);

  // Verify internal notification was created
  const notif = db.prepare("SELECT * FROM notifications WHERE user_id = ? AND type = 'reward' AND entity_type = 'achievement'").get(salesRepKa.id);
  assert(Boolean(notif), 'Achievement unlocked notification created for rep', true, Boolean(notif));

  // Verify Idempotency: checking achievements again must NOT award duplicate points
  await request('POST', '/api/rewards/achievements/check', { token: tokenRepKa });
  const pointsCount = db.prepare("SELECT count(*) as c FROM user_achievements WHERE user_id = ? AND badge_key = 'first_deal'").get(salesRepKa.id).c;
  assert(pointsCount === 1, 'Achievement is idempotent: exactly 1 database row exists', 1, pointsCount);

  // Now simulate meeting the full target:
  // Add 2 more won leads (total 3/3 won deals)
  db.prepare(`
    INSERT INTO leads (id, name, phone, state, status, owner_id, disposition, disposition_updated_at, created_at)
    VALUES ('ENQ-T002', 'Client 2', '+919988776656', 'Karnataka', 'won', ?, 'won', ?, ?),
           ('ENQ-T003', 'Client 3', '+919988776657', 'Karnataka', 'won', ?, 'won', ?, ?)
  `).run(salesRepKa.id, now, now, salesRepKa.id, now, now);

  // Add 18 more calls (total 20/20 calls)
  for (let i = 3; i <= 20; i++) {
    db.prepare(`INSERT INTO telephony_calls (id, salesperson_id, caller_number, recipient_number, started_at, status, created_at, updated_at) VALUES (?, ?, '+919988776655', '+919876543210', ?, 'completed', ?, ?)`).run(`CALL-T${i}`, salesRepKa.id, now, now, now);
  }

  // Add 5 service complaints completed on time (total 5/5 service SLA)
  for (let i = 1; i <= 5; i++) {
    db.prepare(`INSERT INTO service_complaints (id, name, phone, state, status, owner_id, resolved_at, sla_due_at, complaint, logged_by, created_at) VALUES (?, 'Customer', '+919988776655', 'Karnataka', 'resolved', ?, ?, ?, 'Issue resolved', ?, ?)`).run(`SC-T00${i}`, salesRepKa.id, now, now + 3600000, salesRepKa.id, now);
  }

  // Trigger evaluation
  await request('POST', '/api/rewards/achievements/check', { token: tokenRepKa });
  const resAchList2 = await request('GET', '/api/rewards/achievements', { token: tokenRepKa });
  const targetHitBadge = resAchList2.data.unlocked.find(b => b.badge_key === 'target_hit');
  assert(Boolean(targetHitBadge), 'Achievement "target_hit" was auto-awarded when monthly target hit', true, Boolean(targetHitBadge));
  assert(targetHitBadge?.points_awarded === 100, '"target_hit" awarded 100 points', 100, targetHitBadge?.points_awarded);

  // --- SECTION 4: Incentive Rates default to 0 (safe default), then management sets them ---
  console.log('\n--- Section 4: Incentive Rates (Default 0) and Redemption Hook ---');

  // SAFE DEFAULT: with no rates configured, nothing accrues and staff see no rupee amount.
  const resIncDefault = await request('GET', `/api/rewards/incentives?user_id=${salesRepKa.id}&month=${currentMonth}`, { token: tokenRepKa });
  assert(resIncDefault.status === 200, 'GET /api/rewards/incentives returns 200 (defaults)', 200, resIncDefault.status);
  assert(resIncDefault.data.estimated_incentive_inr === null, 'Staff are shown NO amount while every rate is 0', null, resIncDefault.data.estimated_incentive_inr);
  assert(resIncDefault.data.amounts_hidden === true, 'Amounts are hidden from staff while rates are 0', true, resIncDefault.data.amounts_hidden);
  assert(resIncDefault.data.redemption_enabled === false, 'Redemption is disabled by default', false, resIncDefault.data.redemption_enabled);

  // Management can see the (zero) figure, so the number is auditable — staff simply cannot.
  const resIncDefaultAdmin = await request('GET', `/api/rewards/incentives?user_id=${salesRepKa.id}&month=${currentMonth}`, { token: tokenSuper });
  assert(resIncDefaultAdmin.data.estimated_incentive_inr === 0, 'Nothing accrues while every rate is 0', 0, resIncDefaultAdmin.data.estimated_incentive_inr);

  // Management cannot switch the scheme on with no rate behind it.
  const resEnableNoRate = await request('PATCH', '/api/settings/incentives', {
    token: tokenSuper,
    body: { enabled: true },
  });
  assert(resEnableNoRate.status === 400, 'Enabling incentives with no rate set is rejected with 400', 400, resEnableNoRate.status);

  // Staff cannot set rates.
  const resRepSetsRate = await request('PATCH', '/api/settings/incentives', {
    token: tokenRepKa,
    body: { enabled: true, per_point: 50 },
  });
  assert(resRepSetsRate.status === 403, 'Staff cannot set incentive rates (403)', 403, resRepSetsRate.status);

  // Redemption while rates are 0: still a clean no-op, and it reports no balance.
  const resRedeemHidden = await request('POST', '/api/rewards/incentives/redeem', { token: tokenRepKa });
  assert(resRedeemHidden.status === 200, 'Redeem while rates are 0 responds safely', 200, resRedeemHidden.status);
  assert(resRedeemHidden.data.success === false, 'Redeem while rates are 0 does not pay out', false, resRedeemHidden.data.success);
  assert(resRedeemHidden.data.accrued_incentive_inr === null, 'Redeem while rates are 0 reports no balance', null, resRedeemHidden.data.accrued_incentive_inr);

  // Management sets real rates.
  const resSetRates = await request('PATCH', '/api/settings/incentives', {
    token: tokenSuper,
    body: { enabled: true, per_won_deal: 500, per_point: 10, target_bonus: 2500, redemption_enabled: false },
  });
  assert(resSetRates.status === 200, 'Super Admin sets incentive rates (200)', 200, resSetRates.status);
  assert(resSetRates.data.amounts_hidden === false, 'Amounts become visible once a rate is configured', false, resSetRates.data.amounts_hidden);

  // Partial rates: a scheme that pays ONLY per point (or only a target bonus) is still a money
  // scheme. Hiding the amount unless per_won_deal is set would silently hide real accrued money.
  await request('PATCH', '/api/settings/incentives', {
    token: tokenSuper,
    body: { enabled: true, per_won_deal: 0, per_point: 10, target_bonus: 0, redemption_enabled: false },
  });
  const resIncPointOnly = await request('GET', `/api/settings/incentives`, { token: tokenRepKa });
  assert(resIncPointOnly.status === 200, 'GET /api/settings/incentives returns 200', 200, resIncPointOnly.status);
  assert(resIncPointOnly.data.amounts_hidden === false, 'Amounts stay visible when only per_point is set (per_won_deal 0 is not a reason to hide)', false, resIncPointOnly.data.amounts_hidden);

  await request('PATCH', '/api/settings/incentives', {
    token: tokenSuper,
    body: { enabled: true, per_won_deal: 0, per_point: 0, target_bonus: 2500, redemption_enabled: false },
  });
  const resIncBonusOnly = await request('GET', `/api/settings/incentives`, { token: tokenRepKa });
  assert(resIncBonusOnly.data.amounts_hidden === false, 'Amounts stay visible when only target_bonus is set', false, resIncBonusOnly.data.amounts_hidden);

  // Restore the full rate set used by the remaining assertions in this suite.
  await request('PATCH', '/api/settings/incentives', {
    token: tokenSuper,
    body: { enabled: true, per_won_deal: 500, per_point: 10, target_bonus: 2500, redemption_enabled: false },
  });

  // Enabling with every rate at 0 is refused: the switch would visibly do nothing.
  const resEnableNoRates = await request('PATCH', '/api/settings/incentives', {
    token: tokenSuper,
    body: { enabled: true, per_won_deal: 0, per_point: 0, target_bonus: 0 },
  });
  assert(resEnableNoRates.status === 400, 'Enabling with every rate at 0 is refused (400)', 400, resEnableNoRates.status);

  const resInc = await request('GET', `/api/rewards/incentives?user_id=${salesRepKa.id}&month=${currentMonth}`, { token: tokenSuper });
  assert(resInc.status === 200, 'GET /api/rewards/incentives returns 200', 200, resInc.status);
  assert(resInc.data.target_met === true, 'Incentives recognize target_met is true', true, resInc.data.target_met);
  assert(resInc.data.estimated_incentive_inr > 0, 'Estimated incentive accrues once rates are set', true, resInc.data.estimated_incentive_inr > 0);
  assert(resInc.data.status === 'accrued', 'Incentive status is accrued', 'accrued', resInc.data.status);
  // The amount must come from the Settings rates, not a hard-coded rupee figure.
  const expectedFromRates = (resInc.data.deals_won * 500) + (resInc.data.points_earned * 10) + 2500;
  assert(resInc.data.estimated_incentive_inr === expectedFromRates, 'Incentive is computed from the configured rates', expectedFromRates, resInc.data.estimated_incentive_inr);

  // Staff now see the amount, because management has actually set a rate.
  const resIncStaff = await request('GET', `/api/rewards/incentives?user_id=${salesRepKa.id}&month=${currentMonth}`, { token: tokenRepKa });
  assert(resIncStaff.data.estimated_incentive_inr === expectedFromRates, 'Staff see the amount once rates are configured', expectedFromRates, resIncStaff.data.estimated_incentive_inr);

  // Clean Redemption Hook: must NOT redeem, must cleanly report locked pending management decision
  const resRedeem = await request('POST', '/api/rewards/incentives/redeem', { token: tokenRepKa });
  assert(resRedeem.status === 200, 'POST /api/rewards/incentives/redeem responds safely', 200, resRedeem.status);
  assert(resRedeem.data.success === false, 'Redemption does not execute (success = false)', false, resRedeem.data.success);
  assert(resRedeem.data.status === 'pending_management_decision', 'Status is pending_management_decision', 'pending_management_decision', resRedeem.data.status);
  assert(resRedeem.data.hook_available === true, 'Clean hook is exposed for future policy', true, resRedeem.data.hook_available);
  assert(resRedeem.data.accrued_incentive_inr === expectedFromRates, 'Redeem reports the accrued balance once rates exist', expectedFromRates, resRedeem.data.accrued_incentive_inr);

  // Verify audit log captured the redemption attempt
  const auditRow = db.prepare("SELECT * FROM audit_logs WHERE action = 'incentive_redemption_attempted'").get();
  assert(Boolean(auditRow), 'Audit log records incentive redemption attempt', true, Boolean(auditRow));
  assert(!JSON.stringify(auditRow).includes('INR'), 'Audit log does not record a rupee amount', false, JSON.stringify(auditRow).includes('INR'));

  // --- SECTION 5: Employee Recognition / Kudos ---
  console.log('\n--- Section 5: Employee Recognition (Kudos) ---');

  // KA State Head posts kudos for KA Sales Rep -> 201 Created
  const resKudos1 = await request('POST', '/api/rewards/kudos', {
    token: tokenHeadKa,
    body: {
      to_user_id: salesRepKa.id,
      message: 'Phenomenal effort closing 3 machinery deals this month!',
      badge_icon: '🚀',
    },
  });
  assert(resKudos1.status === 201, 'State Head posts kudos for team member (201)', 201, resKudos1.status);
  assert(resKudos1.data.ok === true, 'Kudos response ok: true', true, resKudos1.data.ok);

  // Verify points were credited to recipient
  const kudosPoints = db.prepare("SELECT points FROM reward_points WHERE user_id = ? AND reason = 'kudos_received'").get(salesRepKa.id);
  assert(kudosPoints && kudosPoints.points === 5, 'Kudos awards 5 points to recognized rep', 5, kudosPoints?.points);

  // Verify notification was sent to recipient
  const kudosNotif = db.prepare("SELECT * FROM notifications WHERE user_id = ? AND entity_type = 'kudos'").get(salesRepKa.id);
  assert(Boolean(kudosNotif), 'Notification dispatched to recognized employee', true, Boolean(kudosNotif));
  assert(kudosNotif.title.includes('KA State Head'), 'Notification title contains manager name', true, kudosNotif.title.includes('KA State Head'));

  // TN State Head attempts to post kudos for KA Sales Rep -> 403 Forbidden
  const resKudosCrossState = await request('POST', '/api/rewards/kudos', {
    token: tokenHeadTn,
    body: {
      to_user_id: salesRepKa.id,
      message: 'Great job!',
    },
  });
  assert(resKudosCrossState.status === 403, 'Cross-state kudos blocked with 403 Forbidden', 403, resKudosCrossState.status);

  // Non-manager rep attempts to post kudos -> 403 Forbidden
  const resKudosRep = await request('POST', '/api/rewards/kudos', {
    token: tokenRepKa,
    body: {
      to_user_id: serviceEngKa.id,
      message: 'Thanks for the help!',
    },
  });
  assert(resKudosRep.status === 403, 'Non-manager kudos blocked with 403 Forbidden', 403, resKudosRep.status);

  // Empty message rejected -> 400
  const resKudosEmpty = await request('POST', '/api/rewards/kudos', {
    token: tokenHeadKa,
    body: {
      to_user_id: salesRepKa.id,
      message: '   ',
    },
  });
  assert(resKudosEmpty.status === 400, 'Empty kudos message rejected with 400', 400, resKudosEmpty.status);

  // Verify Kudos Feed GET
  const resKudosFeed = await request('GET', '/api/rewards/kudos', { token: tokenRepKa });
  assert(resKudosFeed.status === 200, 'GET /api/rewards/kudos returns 200', 200, resKudosFeed.status);
  assert(Array.isArray(resKudosFeed.data) && resKudosFeed.data.length >= 1, 'Kudos feed contains posted recognition', true, resKudosFeed.data.length >= 1);
  const entry = resKudosFeed.data[0];
  assert(entry.from_user_name === 'KA State Head', 'Feed contains sender name', 'KA State Head', entry.from_user_name);
  assert(entry.to_user_name === 'KA Sales Rep', 'Feed contains recipient name', 'KA Sales Rep', entry.to_user_name);
  assert(entry.badge_icon === '🚀', 'Feed contains badge icon', '🚀', entry.badge_icon);

  // --- SECTION 6: GET /api/rewards/me Overview ---
  console.log('\n--- Section 6: Rewards /me Overview ---');

  const resMe = await request('GET', '/api/rewards/me', { token: tokenRepKa });
  assert(resMe.status === 200, 'GET /api/rewards/me returns 200', 200, resMe.status);
  assert(resMe.data.targets.actual_won_deals === 4, 'Overview includes IST-month won deals, including the final second before the next month starts (IST)', 4, resMe.data.targets.actual_won_deals);
  assert(resMe.data.achievements.length >= 2, 'Overview includes unlocked achievements (>= 2)', true, resMe.data.achievements.length >= 2);
  // Recomputed from this response's own figures: earlier sections (kudos, achievements) award
  // more points, so the total legitimately moves during the run.
  const expectedNow = (resMe.data.incentives.deals_won * 500) + (resMe.data.incentives.points_earned * 10) + 2500;
  assert(resMe.data.incentives.estimated_incentive_inr === expectedNow, 'Overview includes the accrued incentive, computed from the configured rates', expectedNow, resMe.data.incentives.estimated_incentive_inr);

  // --- SECTION 6B: Point values come from the one named config (config/points.js) ---
  console.log('\n--- Section 6B: Achievement & Kudos point values come from one named config ---');
  const { REWARDS_POINT_CONFIG, ACHIEVEMENT_CATALOG, KUDOS_POINTS } = require('../config/points');
  const firstDeal = ACHIEVEMENT_CATALOG.find((b) => b.badge_key === 'first_deal');
  const targetHit = ACHIEVEMENT_CATALOG.find((b) => b.badge_key === 'target_hit');
  assert(firstDeal.points === 50, 'config/points.js: first_deal is worth 50', 50, firstDeal.points);
  assert(targetHit.points === 100, 'config/points.js: target_hit is worth 100', 100, targetHit.points);
  assert(KUDOS_POINTS === 5, 'config/points.js: kudos is worth 5', 5, KUDOS_POINTS);
  assert(REWARDS_POINT_CONFIG.kudosPoints === KUDOS_POINTS, 'Named config exposes the kudos value', KUDOS_POINTS, REWARDS_POINT_CONFIG.kudosPoints);
  // The rewards router must not carry its own duplicate copy of these numbers.
  const rewardsSource = fs.readFileSync(path.join(__dirname, '..', 'routes', 'rewards.js'), 'utf8');
  assert(!/points:\s*50,/.test(rewardsSource), 'routes/rewards.js has no hard-coded first_deal point value', false, /points:\s*50,/.test(rewardsSource));
  assert(!/const points = 5/.test(rewardsSource), 'routes/rewards.js has no hard-coded kudos point value', false, /const points = 5/.test(rewardsSource));

  // The redeem button is hidden for BOTH reasons it can be unavailable. A button that is only
  // hidden when no money is configured stays visible when management has turned redemption off,
  // and the only thing clicking it does is return a "pending" message.
  const appSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  const redeemBlock = (appSource.match(/const redeemBtn = document\.getElementById\('redeemIncentiveBtn'\);[\s\S]{0,400}?redeemBtn\.style\.display = [^;]+;/) || [''])[0];
  assert(redeemBlock.length > 0, 'The redeem button visibility rule exists in public/js/app.js', true, redeemBlock.length > 0);
  assert(/redemption_enabled === true/.test(redeemBlock), 'The redeem button is also hidden when redemption_enabled is false', true, /redemption_enabled === true/.test(redeemBlock));
  assert(/incHidden/.test(redeemBlock), 'The redeem button is hidden when no money rates are configured', true, /incHidden/.test(redeemBlock));

  // Summary
  console.log('\n==================================================');
  console.log(`REWARDS & GAMIFICATION VERIFICATION: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
  console.log('==================================================\n');

  // Teardown
  server.close();
  try {
    if (fs.existsSync(scratchDbPath)) fs.unlinkSync(scratchDbPath);
    const wal = `${scratchDbPath}-wal`;
    const shm = `${scratchDbPath}-shm`;
    if (fs.existsSync(wal)) fs.unlinkSync(wal);
    if (fs.existsSync(shm)) fs.unlinkSync(shm);
  } catch (_) {}

  process.exit(failed > 0 ? 1 : 0);
}

server = http.createServer(app);
server.listen(0, '127.0.0.1', () => {
  port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;
  runTests().catch(err => {
    console.error('Test harness crashed:', err);
    if (server) server.close();
    process.exit(1);
  });
});
