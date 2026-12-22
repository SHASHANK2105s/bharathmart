/* Payment follow-up rules card (24 Nov 2026), Super Admin Setup → Price list, discounts & payments.
 * GET / PUT /api/settings/payment-rules (services/payment-rules.js). Loads when the card comes into view. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let loaded = false;
  async function load() {
    try {
      const d = await api('/settings/payment-rules'); const r = d.rules;
      $('prOverdueDays').value = r.overdue_after_days; $('prReminderDays').value = r.reminder_days_before;
      $('prEscManager').value = r.escalation_days[0]; $('prEscAdmin').value = r.escalation_days[1];
      loaded = true;
    } catch (e) { $('prMsg').textContent = (e && e.message) || 'Could not load the rules.'; }
  }
  async function save() {
    const msg = $('prMsg'); msg.style.color = ''; msg.textContent = 'Saving…';
    try {
      await api('/settings/payment-rules', { method: 'PUT', body: {
        overdue_after_days: Number($('prOverdueDays').value), reminder_days_before: Number($('prReminderDays').value),
        escalation_days: [Number($('prEscManager').value), Number($('prEscAdmin').value)] } });
      msg.style.color = '#067647'; msg.textContent = 'Saved. Every screen uses the new rules from now on.';
      if (typeof toast === 'function') toast('Payment follow-up rules saved', 'ok');
    } catch (e) { msg.style.color = '#b42318'; msg.textContent = (e && e.message) || 'Could not save.'; }
  }
  function start() {
    const card = $('paymentRulesCard'); if (!card) return;
    $('prSave').addEventListener('click', save);
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && !loaded) load(); });
    io.observe(card);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
