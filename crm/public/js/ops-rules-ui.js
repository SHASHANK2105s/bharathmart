/* Operations rules card (25 Nov 2026), Super Admin Setup → Operations rules.
 * GET / PUT /api/settings/ops-rules (services/ops-rules.js). Loads when the card comes into view. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let loaded = false;
  async function load() {
    try {
      const r = (await api('/settings/ops-rules')).rules;
      $('orPunch').checked = !!r.service_require_punch_in; $('orTarget').checked = !!r.production_require_target; $('orPoLimit').value = r.purchase_po_limit; $('orBudgetPct').value = r.marketing_budget_warn_pct; $('orDealer').checked = !!r.dealer_enforce_agreement;
      loaded = true;
    } catch (e) { $('orMsg').textContent = (e && e.message) || 'Could not load the rules.'; }
  }
  async function save() {
    const msg = $('orMsg'); msg.style.color = ''; msg.textContent = 'Saving…';
    try {
      await api('/settings/ops-rules', { method: 'PUT', body: { service_require_punch_in: $('orPunch').checked, production_require_target: $('orTarget').checked, purchase_po_limit: Number($('orPoLimit').value || 0), marketing_budget_warn_pct: Number($('orBudgetPct').value || 80), dealer_enforce_agreement: $('orDealer').checked } });
      msg.style.color = '#067647'; msg.textContent = 'Saved. The new rules apply from the next action.';
      if (typeof toast === 'function') toast('Operations rules saved', 'ok');
    } catch (e) { msg.style.color = '#b42318'; msg.textContent = (e && e.message) || 'Could not save.'; }
  }
  function start() {
    const card = $('opsRulesCard'); if (!card) return;
    $('orSave').addEventListener('click', save);
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && !loaded) load(); });
    io.observe(card);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
