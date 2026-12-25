'use strict';
// 19 Dec 2026 - Product Resource Library, Milestone 1: product data from the chatbot snapshot, review statuses,
// approval (one machine, one field, a whole family), versions, safe refresh, permissions and suggestions.
// ISOLATED disposable database. The snapshot file is only read.
const tb = require('./_bootstrap');
tb.setup({ name: 'resource-library-data', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const { db, users } = tb.initIsolatedDb();

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${!ok && detail ? ` - ${String(detail).slice(0, 600)}` : ''}`); }
const throwsStatus = (fn) => { try { fn(); return null; } catch (e) { return e.status || 500; } };

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const rl = require('../services/resource-library');
  const u = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  const SA = u(users.admin); const SE = u(users.seKA);
  const itId = Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,is_active,must_change_password,availability_status,created_at)
    VALUES('RL IT Admin','rl-it@technopac.test','x','staff','crm_admin','all_india',1,0,'Active',?)`).run(Date.now()).lastInsertRowid);
  const IT = u(itId);

  // ---- import ----
  const snap = rl.loadSnapshot();
  const r1 = rl.importSnapshot(IT, snap);
  check('import: all 313 snapshot machines are added', r1.machines_new === 313 && db.prepare('SELECT COUNT(*) n FROM rl_machines').get().n === 313, JSON.stringify(r1));
  check('import: nothing is approved by the import', db.prepare("SELECT COUNT(*) n FROM rl_fields WHERE status = 'approved' OR approved_value IS NOT NULL").get().n === 0);
  check('import: every machine starts "needs review"', db.prepare("SELECT COUNT(*) n FROM rl_machines WHERE status != 'needs_review'").get().n === 0);
  const ai = db.prepare("SELECT COUNT(*) n FROM rl_fields WHERE kind = 'ai_draft' AND status = 'ai_draft'").get().n;
  check('import: AI spare parts and FAQs are kept as AI drafts', ai >= 600, String(ai));
  const honey = db.prepare("SELECT * FROM rl_machines WHERE name LIKE 'Honey stick pouch%'").get();
  const hf = (k) => db.prepare('SELECT * FROM rl_fields WHERE machine_id = ? AND field_key = ?').get(honey.id, k);
  check('import: honey stick machine has its photo and text', hf('image:1') && /^http/.test(hf('image:1').value) && hf('description').status === 'needs_review');
  const held = db.prepare("SELECT field_key, held_reason FROM rl_fields WHERE machine_id = ? AND status = 'held'").all(honey.id);
  check('import: several capacity figures are held for one approved figure', held.some((h) => /capacity/i.test(h.held_reason)), JSON.stringify(held));
  check('import: placeholder "Other (Specify)" is held', held.some((h) => /Placeholder/.test(h.held_reason)), JSON.stringify(held));
  const machinesWithHeldCapacity = db.prepare("SELECT COUNT(DISTINCT machine_id) n FROM rl_fields WHERE status = 'held' AND held_reason LIKE 'Several%'").get().n;
  check('import: machines with disagreeing capacity figures are found', machinesWithHeldCapacity > 100, String(machinesWithHeldCapacity));
  check('import: run recorded for monitoring', db.prepare("SELECT status FROM rl_imports ORDER BY id DESC LIMIT 1").get().status === 'success');
  check('import: audit entry written', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'resource_import'").get().n === 1);

  // ---- permissions ----
  check('permissions: Sales Engineer cannot approve', throwsStatus(() => rl.approveMachine(SE, honey.id)) === 403);
  check('permissions: IT Administrator cannot approve customer content', throwsStatus(() => rl.approveMachine(IT, honey.id)) === 403);
  check('permissions: IT Administrator can maintain', rl.can.maintain(IT) && !rl.can.approve(IT));
  check('permissions: IT cannot change resource permissions', throwsStatus(() => rl.saveSettings(IT, { use_tiers: ['sales_engineer', 'inside_sales'] })) === 403);
  const s = rl.saveSettings(SA, { approver_tiers: ['super_admin', 'crm_admin'], repeat_warn_days: 7 });
  check('permissions: IT can never be made a content approver', !s.approver_tiers.includes('crm_admin'), JSON.stringify(s.approver_tiers));
  check('permissions: prices hidden for every role by default', rl.getSettings().price_visible_tiers.length === 0 && !rl.can.seePrice(SE));
  check('permissions: Sales Engineer sees no unapproved machine', rl.listMachines(SE, {}).length === 0);

  // ---- preview and approval ----
  const [pv] = rl.approvalPreview({ machineIds: [honey.id] });
  check('preview: lists what will be approved and what is skipped', pv.will_approve.length > 5 && pv.skipped.some((x) => x.status === 'ai_draft') && pv.skipped.some((x) => x.status === 'held'), JSON.stringify(pv).slice(0, 300));
  const a1 = rl.approveMachine(SA, honey.id, 'Checked with the product team');
  check('approve machine: version 1 created', a1.version === 1 && db.prepare('SELECT COUNT(*) n FROM rl_versions WHERE machine_id = ?').get(honey.id).n === 1);
  const appr = rl.approvedFields(honey.id);
  check('approve machine: held and AI-draft values are NOT approved', !appr.some((f) => f.kind === 'ai_draft') && !appr.some((f) => held.map((h) => h.field_key).includes(f.key)));
  check('approve machine: customer-ready for the Sales Engineer', rl.listMachines(SE, {}).some((m) => m.id === honey.id && m.customer_ready));
  check('approve field: AI draft refused as it is', throwsStatus(() => rl.approveField(SA, honey.id, 'ai_spare_parts', 'ok')) === 409);
  const capKey = held.find((h) => /capacity/i.test(h.held_reason)).field_key;
  check('approve field: a held capacity needs a reason', throwsStatus(() => rl.approveField(SA, honey.id, capKey, '')) === 400);
  const af = rl.approveField(SA, honey.id, capKey, 'Capacity confirmed by production');
  check('approve field: held capacity approved with a reason -> version 2', af.version === 2 && rl.approvedFields(honey.id).some((f) => f.key === capKey));
  rl.editField(SA, honey.id, 'purpose', 'Packs honey into single-serve stick pouches (corrected by hand).', 'wording');
  check('edit: a correction waits for approval, old approved text stays in use', rl.approvedFields(honey.id).find((f) => f.key === 'purpose').value !== 'Packs honey into single-serve stick pouches (corrected by hand).' && hf('purpose').source === 'manual');
  rl.approveField(SA, honey.id, 'purpose', 'wording ok');
  check('edit: approved correction is used', rl.approvedFields(honey.id).find((f) => f.key === 'purpose').value.startsWith('Packs honey'));

  // ---- family approval ----
  const fam = 'Turnkey';
  const fp = rl.approvalPreview({ family: fam });
  const fr = rl.approveFamily(SA, fam, 'Turnkey family checked');
  check('family approval: every machine of the family approved in one step', fr.approved === fp.filter((p) => !p.blocked && p.will_approve.length).length && fr.approved > 0, JSON.stringify(fr));
  check('family approval: audited', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'resource_family_approved'").get().n === 1);

  // ---- safe refresh ----
  const snap2 = JSON.parse(JSON.stringify(snap));
  const hm = snap2.machines.find((m) => m.chatbot_id === honey.chatbot_id);
  hm.description = `${hm.description} NEW WEBSITE SENTENCE.`;
  hm.purpose = 'Website changed the purpose too.';
  hm.specs = hm.specs.filter((x) => x.label !== 'Drive System');
  snap2.machines.push({ ...JSON.parse(JSON.stringify(hm)), chatbot_id: 999999, name: 'Demo New Machine From Refresh', slug: 'demo-new' });
  snap2.machines = snap2.machines.filter((m) => m.chatbot_id !== snap.machines.find((x) => x.family === 'Design solutions').chatbot_id);
  const r2 = rl.importSnapshot(IT, snap2);
  check('refresh: new machine added, missing machine kept (not deleted)', r2.machines_new === 1 && r2.machines_gone === 1 && db.prepare('SELECT COUNT(*) n FROM rl_machines').get().n === 314, JSON.stringify(r2));
  check('refresh: changed description waits for review; approved text still used', hf('description').status === 'changed' && !rl.approvedFields(honey.id).find((f) => f.key === 'description').value.includes('NEW WEBSITE SENTENCE'));
  check('refresh: a removed spec keeps its approved value until reviewed', hf('spec:Drive System').status === 'removed' && rl.approvedFields(honey.id).some((f) => f.key === 'spec:Drive System'));
  check('refresh: the hand correction is not overwritten', hf('purpose').source === 'manual' && hf('purpose').value.startsWith('Packs honey'));
  check('refresh: machine shows pending changes, versions kept', rl.machine(honey.id).pending_changes >= 2 && db.prepare('SELECT COUNT(*) n FROM rl_versions WHERE machine_id = ?').get(honey.id).n === 3);
  const r3 = rl.importSnapshot(IT, snap2);
  check('refresh: running the same refresh again changes nothing', r3.machines_new === 0 && r3.fields_changed === 0, JSON.stringify(r3));
  rl.approveMachine(SA, honey.id, 'Website change reviewed');
  check('refresh: after review the new text is used and the removed spec is gone', rl.approvedFields(honey.id).find((f) => f.key === 'description').value.includes('NEW WEBSITE SENTENCE') && !rl.approvedFields(honey.id).some((f) => f.key === 'spec:Drive System') && rl.machine(honey.id).pending_changes === 0);

  // ---- suggestions ----
  const sg = rl.suggest('Need machine to pack honey in 10 g stick pouches');
  check('suggestions: honey stick machine suggested first, labelled "please check"', sg[0] && sg[0].machine_id === honey.id && sg[0].label === 'Suggested — please check', JSON.stringify(sg.slice(0, 3)));
  check('suggestions: unapproved machines are not offered to the engineer', sg.every((x) => x.customer_ready));
  check('suggestions: internal list may include unapproved machines when asked', rl.suggest('honey', { includeUnapproved: true }).length >= sg.length);
  rl.withdrawMachine(SA, honey.id, 'Model discontinued (test)');
  check('withdraw: withdrawn machine is no longer offered', !rl.suggest('honey stick').some((x) => x.machine_id === honey.id) && !rl.listMachines(SE, {}).some((m) => m.id === honey.id));
  rl.restoreMachine(SA, honey.id);
  check('restore: machine is back', rl.listMachines(SE, {}).some((m) => m.id === honey.id));
}

run().then(() => { const failed = results.filter((x) => !x).length; console.log(`RESULT: ${results.length - failed}/${results.length} passed`); process.exitCode = failed ? 1 : 0; })
  .catch((e) => { console.error(e); process.exitCode = 1; });
