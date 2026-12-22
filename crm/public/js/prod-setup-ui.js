/* Production stages and dispatch readiness (spec 2.12, 3 Dec 2026), Super Admin Setup → Operations rules.
 * GET /api/production-panel/config, PUT /config/stages and /config/dispatch (services/production-plan.js). The stages that
 * the completion and dispatch rules need can be renamed and moved, never removed. Loads when the card comes into view. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let cfg = null; let rows = [];
  const say = (t, tone) => { const m = $('psMsg'); if (!m) return; m.style.color = tone === 'ok' ? '#067647' : tone === 'bad' ? '#b42318' : ''; m.textContent = t || ''; };
  function render() {
    const gates = cfg.gates;
    $('psStages').innerHTML = rows.map((s, i) => `<tr data-i="${i}" style="${s.active ? '' : 'opacity:.55'}">
      <td style="white-space:nowrap;">${i + 1}. <button type="button" class="btn btn-ghost btn-sm" data-up="${i}" aria-label="Move ${esc(s.label)} up" ${i ? '' : 'disabled'}>↑</button><button type="button" class="btn btn-ghost btn-sm" data-down="${i}" aria-label="Move ${esc(s.label)} down" ${i < rows.length - 1 ? '' : 'disabled'}>↓</button></td>
      <td><input type="text" data-label="${i}" value="${esc(s.label)}" maxlength="80" aria-label="Stage name" style="width:100%;min-width:180px;"></td>
      <td>${s.locked ? `<span class="sub" style="font-size:12px;">${esc(gates[s.gate] || s.gate)}</span>` : `<select data-gate="${i}" aria-label="Rule for ${esc(s.label)}"><option value="none" ${s.gate === 'none' ? 'selected' : ''}>${esc(gates.none)}</option><option value="materials" ${s.gate === 'materials' ? 'selected' : ''}>${esc(gates.materials)}</option></select>`}</td>
      <td>${s.locked ? '<span class="sub" style="font-size:12px;">Required</span>' : `<label class="chk"><input type="checkbox" data-opt="${i}" ${s.optional ? 'checked' : ''}> Can be skipped</label>`}</td>
      <td>${s.locked ? '<span class="sub" style="font-size:12px;">Always on</span>' : `<label class="chk"><input type="checkbox" data-act="${i}" ${s.active ? 'checked' : ''}> In use</label>`}</td></tr>`).join('');
    $('psStages').querySelectorAll('[data-up]').forEach((b) => b.onclick = () => { const i = +b.dataset.up; [rows[i - 1], rows[i]] = [rows[i], rows[i - 1]]; render(); });
    $('psStages').querySelectorAll('[data-down]').forEach((b) => b.onclick = () => { const i = +b.dataset.down; [rows[i + 1], rows[i]] = [rows[i], rows[i + 1]]; render(); });
    $('psStages').querySelectorAll('[data-label]').forEach((x) => x.oninput = () => { rows[+x.dataset.label].label = x.value; });
    $('psStages').querySelectorAll('[data-gate]').forEach((x) => x.onchange = () => { rows[+x.dataset.gate].gate = x.value; });
    $('psStages').querySelectorAll('[data-opt]').forEach((x) => x.onchange = () => { rows[+x.dataset.opt].optional = x.checked; });
    $('psStages').querySelectorAll('[data-act]').forEach((x) => x.onchange = () => { rows[+x.dataset.act].active = x.checked; render(); });
    const d = cfg.dispatch;
    $('psChecks').innerHTML = Object.entries(cfg.dispatch_checks).map(([k, l]) => `<label class="chk" style="display:block;"><input type="checkbox" data-chk="${esc(k)}" ${d.checks[k] ? 'checked' : ''}> ${esc(l)}</label>`).join('');
    $('psDocs').innerHTML = Object.entries(cfg.doc_types).filter(([k]) => !['other', 'stage_file'].includes(k)).map(([k, l]) => `<label class="chk" style="display:inline-block;margin-right:14px;"><input type="checkbox" data-doc="${esc(k)}" ${d.documents.includes(k) ? 'checked' : ''}> ${esc(l)}</label>`).join('');
  }
  async function load() {
    try { cfg = await api('/production-panel/config'); rows = cfg.stages.map((s) => ({ ...s })); render(); say(''); }
    catch (e) { say((e && e.message) || 'Could not load the production settings.', 'bad'); }
  }
  async function saveStages() {
    say('Saving…');
    try {
      cfg = await api('/production-panel/config/stages', { method: 'PUT', body: { stages: rows.map((s) => ({ key: s.key, label: s.label.trim(), gate: s.gate, optional: s.optional, active: s.active })) } });
      rows = cfg.stages.map((s) => ({ ...s })); render(); say('Stages saved. Jobs use the new list from now on.', 'ok');
      if (typeof toast === 'function') toast('Production stages saved', 'ok');
    } catch (e) { say((e && e.message) || 'Could not save.', 'bad'); }
  }
  async function saveChecks() {
    say('Saving…');
    const checks = {}; document.querySelectorAll('#psChecks [data-chk]').forEach((x) => { checks[x.dataset.chk] = x.checked; });
    const documents = [...document.querySelectorAll('#psDocs [data-doc]:checked')].map((x) => x.dataset.doc);
    try { cfg = await api('/production-panel/config/dispatch', { method: 'PUT', body: { checks, documents } }); render(); say('Dispatch-readiness checks saved.', 'ok'); if (typeof toast === 'function') toast('Dispatch readiness saved', 'ok'); }
    catch (e) { say((e && e.message) || 'Could not save.', 'bad'); }
  }
  function start() {
    const card = $('prodSetupCard'); if (!card) return;
    $('psAdd').onclick = () => { const name = ($('psNew').value || '').trim(); if (name.length < 2) { say('Enter the new stage name.', 'bad'); return; } const at = Math.max(rows.findIndex((s) => s.key === 'qc'), 0); rows.splice(at, 0, { key: '', label: name, gate: 'none', optional: true, active: true, locked: false }); $('psNew').value = ''; render(); say('Added. Press Save stages to keep it.'); };
    $('psSave').onclick = saveStages; $('psSaveChecks').onclick = saveChecks; $('psReload').onclick = load;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && !cfg) load(); });
    io.observe(card);
  }
  // Purchase / Stores rules (spec 2.13, 3 Dec 2026): GET / PUT /api/purchase-panel/config (PUT: Super Admin only).
  function startStores() {
    const card = $('storesRulesCard'); if (!card) return;
    const sm = (t, tone) => { const m = $('srMsg'); if (!m) return; m.style.color = tone === 'ok' ? '#067647' : tone === 'bad' ? '#b42318' : ''; m.textContent = t || ''; };
    let loaded = false;
    const fill = (r) => { $('srLocs').value = (r.locations || []).join(String.fromCharCode(10)); $('srSelf').checked = !!r.self_approval_exception; };
    const loadRules = async () => { try { fill((await api('/purchase-panel/config')).rules); loaded = true; sm(''); } catch (e) { sm((e && e.message) || 'Could not load the rules.', 'bad'); } };
    $('srSave').onclick = async () => {
      sm('Saving…');
      const locations = $('srLocs').value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      try { fill((await api('/purchase-panel/config', { method: 'PUT', body: { locations, self_approval_exception: $('srSelf').checked } })).rules); sm('Purchase / Stores rules saved.', 'ok'); if (typeof toast === 'function') toast('Purchase / Stores rules saved', 'ok'); }
      catch (e) { sm((e && e.message) || 'Could not save.', 'bad'); }
    };
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && !loaded) loadRules(); });
    io.observe(card);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { start(); startStores(); }); else { start(); startStores(); }
})();
