/**
 * Setup > Lead scoring (7 Nov 2026, routes/settings.js lead-scoring, services/lead-scoring.js). The Super Admin
 * writes the rules ("when the source is IndiaMART, +10"), the Hot and Warm scores and switches scoring on. Nothing is
 * filled in for them: the rules are the owner's decision.
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TEXT = ['source', 'product', 'state', 'city', 'category'];
  let fields = []; let rules = [];

  function ruleRow(r, i) {
    const f = r.field || 'source';
    const opCell = TEXT.includes(f)
      ? `<select data-k="op" aria-label="How to match"><option value="is" ${r.op !== 'contains' ? 'selected' : ''}>is</option><option value="contains" ${r.op === 'contains' ? 'selected' : ''}>contains</option></select>`
      : `<span class="lsc-fixed">${f === 'quotation_value' ? 'at least ₹' : 'yes'}</span>`;
    const valueCell = TEXT.includes(f) ? `<input data-k="value" maxlength="80" value="${esc(r.value || '')}" placeholder="e.g. IndiaMART" aria-label="Value">`
      : f === 'quotation_value' ? `<input data-k="value" type="number" min="1" step="1" value="${esc(r.value || '')}" placeholder="e.g. 1000000" aria-label="Rupees">` : '<span></span>';
    return `<tr data-i="${i}">
      <td><select data-k="field" aria-label="What to check">${fields.map((x) => `<option value="${x.key}" ${x.key === f ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></td>
      <td>${opCell}</td><td>${valueCell}</td>
      <td><input data-k="points" type="number" step="1" min="-100" max="100" value="${esc(r.points == null ? '' : r.points)}" aria-label="Points" style="width:80px"></td>
      <td><button type="button" class="btn-secondary" data-rm="${i}" aria-label="Remove rule">Remove</button></td></tr>`;
  }
  function read() {
    document.querySelectorAll('#lscRules tr[data-i]').forEach((tr) => {
      const r = rules[Number(tr.dataset.i)];
      tr.querySelectorAll('[data-k]').forEach((el) => { r[el.dataset.k] = el.value; });
      if (r.points !== '' && r.points != null) r.points = Number(r.points);
    });
  }
  function draw(root, cfg) {
    root.innerHTML = `<div class="setup-card-header"><div><h3 class="setup-card-title">Lead scoring</h3>
        <p class="setup-card-sub">Give each enquiry a Hot / Warm / Cold label from rules you choose. Salespeople see the label and the reasons on the enquiry. Nothing is filled in for you: add the rules that fit Technopac.</p></div></div>
      <label class="cmsg-row"><input type="checkbox" id="lscEnabled" ${cfg.enabled ? 'checked' : ''}> Lead scoring is on</label>
      <table class="lsc-table"><thead><tr><th>When</th><th></th><th>Value</th><th>Points</th><th></th></tr></thead><tbody id="lscRules">${rules.map(ruleRow).join('')}</tbody></table>
      ${rules.length ? '' : '<p class="cmsg-note">No rules yet.</p>'}
      <button type="button" class="btn-secondary" id="lscAdd">+ Add rule</button>
      <div class="lsc-bands"><label>Hot from score <input type="number" step="1" id="lscHot" value="${esc(cfg.hot_at == null ? '' : cfg.hot_at)}"></label>
        <label>Warm from score <input type="number" step="1" id="lscWarm" value="${esc(cfg.warm_at == null ? '' : cfg.warm_at)}"></label>
        <span class="cmsg-note">Below the Warm score is Cold.</span></div>
      <div class="cmsg-actions"><button type="button" class="btn-primary" id="lscSave">Save lead scoring</button><span id="lscMsg" class="cmsg-note" role="status"></span></div>`;
    $('lscAdd').onclick = () => { read(); rules.push({ field: 'source', op: 'is', value: '', points: '' }); draw(root, collect()); };
    root.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { read(); rules.splice(Number(b.dataset.rm), 1); draw(root, collect()); }; });
    root.querySelectorAll('#lscRules [data-k="field"]').forEach((s) => { s.onchange = () => { read(); const r = rules[Number(s.closest('tr').dataset.i)]; r.value = ''; r.op = 'is'; draw(root, collect()); }; });
    $('lscSave').onclick = async () => {
      read();
      const body = collect();
      try { const saved = await api('/settings/lead-scoring', { method: 'PUT', body }); rules = saved.rules.map((r) => ({ ...r })); draw(root, saved); $('lscMsg').textContent = 'Saved.'; if (typeof toast === 'function') toast('Lead scoring saved'); }
      catch (e) { $('lscMsg').textContent = e.message || 'Could not save.'; }
    };
  }
  function collect() {
    const v = (id) => { const el = $(id); return el && el.value !== '' ? Number(el.value) : null; };
    return { enabled: Boolean($('lscEnabled') && $('lscEnabled').checked), rules: rules.map((r) => ({ ...r })), hot_at: v('lscHot'), warm_at: v('lscWarm') };
  }
  async function load() {
    const root = $('lscRoot'); if (!root) return;
    let cfg; try { cfg = await api('/settings/lead-scoring'); } catch (e) { root.textContent = e.message || 'Could not load.'; return; }
    fields = cfg.fields || []; rules = (cfg.rules || []).map((r) => ({ ...r }));
    draw(root, cfg);
  }

  const original = window.switchSetupPanel;
  if (typeof original === 'function' && !original.__lsc) {
    window.switchSetupPanel = function (panelId) { const r = original.apply(this, arguments); if (panelId === 'setup-panel-leadscore') load(); return r; };
    Object.keys(original).forEach((k) => { if (k.startsWith('__')) window.switchSetupPanel[k] = original[k]; });
    window.switchSetupPanel.__lsc = true;
  }
  window.loadLeadScoringSettings = load;
})();
