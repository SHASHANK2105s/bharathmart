/* Customer messages after each step (owner, 3 Nov 2026).
 * 1. After a call, a quotation sent, a visit booked, an order confirmed or a payment verified, the server returns
 *    `customer_message`. A bar at the bottom says whether the e-mail went and offers "Send on WhatsApp": one tap opens
 *    WhatsApp with the message typed (free; nothing is sent until the engineer presses send).
 * 2. Setup > Customer messages: the Super Admin switches each message on or off and edits its wording. */
(function () {
  'use strict';
  const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s));
  let hideTimer = null;

  function emailLine(e) {
    if (!e || e.status === 'off') return '';
    // 18 Dec 2026 (Batch 1, B5): "sent" only after the mail server accepted it; until then it is being sent.
    if (e.status === 'sent') return `E-mail sent to ${esc(e.to)}`;
    if (e.status === 'sending') return `E-mail to ${esc(e.to)} is being sent (not confirmed yet)`;
    if (e.status === 'not_sent') return `E-mail not sent: ${esc(e.reason || 'the e-mail account is not connected')}`;
    if (e.status === 'skipped') return `E-mail not sent: ${esc(e.reason || '')}`;
    return `E-mail could not be sent${e.reason ? `: ${esc(e.reason)}` : ''}`;
  }

  window.showCustomerMessage = function (cm) {
    if (!cm || (!cm.email && !cm.whatsapp)) return;
    const wa = cm.whatsapp || {};
    const parts = [emailLine(cm.email)];
    if (wa.status === 'sent') parts.push('WhatsApp sent');
    else if (wa.status === 'sending') parts.push('WhatsApp is being sent (not confirmed yet)');
    else if (wa.status === 'skipped' && wa.reason) parts.push(`WhatsApp: ${esc(wa.reason)}`);
    const text = parts.filter(Boolean).join(' · ');
    if (!text && wa.status !== 'ready') return;
    let bar = document.getElementById('custMsgBar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'custMsgBar'; bar.className = 'cmsg-bar'; bar.setAttribute('role', 'status'); document.body.appendChild(bar); }
    bar.innerHTML = `<div class="cmsg-text"><b>Message to the customer</b>${text ? `<span>${text}</span>` : ''}</div>
      ${wa.status === 'ready' && wa.link ? `<a class="cmsg-wa" href="${esc(wa.link)}" target="_blank" rel="noopener" title="${esc(cm.message || '')}">Send on WhatsApp</a>` : ''}
      <button type="button" class="cmsg-x" aria-label="Close">×</button>`;
    bar.hidden = false;
    bar.querySelector('.cmsg-x').onclick = () => { bar.hidden = true; };
    const a = bar.querySelector('.cmsg-wa'); if (a) a.addEventListener('click', () => { setTimeout(() => { bar.hidden = true; }, 300); });
    clearTimeout(hideTimer); hideTimer = setTimeout(() => { bar.hidden = true; }, 25000);
  };

  // ---------------------------------------------------------------- Setup > Customer messages
  async function loadSettings() {
    const root = document.getElementById('cmsgRoot'); if (!root) return;
    let c;
    try { c = await api('/settings/customer-messages'); } catch (e) { root.innerHTML = `<p class="cmsg-note">${esc(e.message || 'Only the Super Admin can change customer messages.')}</p>`; return; }
    const ev = Object.keys(c.events);
    root.innerHTML = `<h2 class="cmsg-h">Customer messages after each step</h2>
      <p class="cmsg-note">After each step the customer gets a short thank-you or update.
        E-mail: ${c.email_configured ? 'sent automatically from the company mailbox' : '<b>not configured on this server</b> (messages are only logged)'}.
        WhatsApp: ${c.whatsapp_mode === 'automatic' ? 'sent automatically (WhatsApp Business API)' : 'free mode, the engineer taps "Send on WhatsApp" and it opens with the message typed'}.
        Placeholders: {customer} {engineer} {engineer_phone} {company} {next_step} {quotation} {link} {follow_up} {visit_date} {purpose} {order} {amount}. A sentence whose placeholder has no value is left out.</p>
      <label class="cmsg-row"><input type="checkbox" id="cmsgOn" ${c.enabled ? 'checked' : ''}> Send customer messages</label>
      <label class="cmsg-row"><input type="checkbox" id="cmsgEmail" ${c.channels.email ? 'checked' : ''}> E-mail</label>
      <label class="cmsg-row"><input type="checkbox" id="cmsgWa" ${c.channels.whatsapp ? 'checked' : ''}> WhatsApp</label>
      <label class="cmsg-row"><input type="checkbox" id="cmsgReplyTo" ${c.channels.reply_to_salesperson !== false ? 'checked' : ''}> Replies go to the salesperson's own inbox (e-mails still go out from the company account; the sender shows as the salesperson's name)</label>
      ${ev.map((k) => `<fieldset class="cmsg-ev" data-ev="${k}"><legend><label><input type="checkbox" data-f="enabled" ${c.events[k].enabled ? 'checked' : ''}> ${esc(c.labels[k])}</label></legend>
        <label>E-mail subject<input type="text" data-f="subject" value="${esc(c.events[k].subject)}" maxlength="200"></label>
        <label>Message<textarea data-f="text" rows="5" maxlength="1500">${esc(c.events[k].text)}</textarea></label>
        <button type="button" class="btn-secondary cmsg-reset" data-ev="${k}">Use the standard wording</button></fieldset>`).join('')}
      <div class="cmsg-actions"><button type="button" class="btn-primary" id="cmsgSave">Save</button><span id="cmsgMsg" class="cmsg-note"></span></div>`;
    root.querySelectorAll('.cmsg-reset').forEach((b) => { b.onclick = () => {
      const f = root.querySelector(`fieldset[data-ev="${b.dataset.ev}"]`); const d = c.defaults.events[b.dataset.ev];
      f.querySelector('[data-f="subject"]').value = d.subject; f.querySelector('[data-f="text"]').value = d.text; }; });
    document.getElementById('cmsgSave').onclick = async () => {
      const events = {};
      root.querySelectorAll('fieldset.cmsg-ev').forEach((f) => { events[f.dataset.ev] = { enabled: f.querySelector('[data-f="enabled"]').checked,
        subject: f.querySelector('[data-f="subject"]').value, text: f.querySelector('[data-f="text"]').value }; });
      const msg = document.getElementById('cmsgMsg');
      try {
        await api('/settings/customer-messages', { method: 'PUT', body: { enabled: document.getElementById('cmsgOn').checked,
          channels: { email: document.getElementById('cmsgEmail').checked, whatsapp: document.getElementById('cmsgWa').checked, reply_to_salesperson: document.getElementById('cmsgReplyTo').checked }, events } });
        msg.textContent = 'Saved.'; if (typeof toast === 'function') toast('Customer messages saved');
      } catch (e) { msg.textContent = e.message || 'Could not save.'; }
    };
    loadVisitReminders(root);
  }

  // Visit reminders (5 Nov 2026): the day before and on the day, to the customer, the engineer and the Super Admin.
  async function loadVisitReminders(root) {
    let v; try { v = await api('/settings/visit-reminders'); } catch (_) { return; }
    const box = document.createElement('fieldset'); box.className = 'cmsg-ev'; box.id = 'vremBox';
    const row = (k, t) => `<label class="cmsg-row"><input type="checkbox" data-vr="${k}" ${v[k] ? 'checked' : ''}> ${esc(t)}</label>`;
    box.innerHTML = `<legend><label><input type="checkbox" data-vr="enabled" ${v.enabled ? 'checked' : ''}> Visit reminder e-mails</label></legend>
      <p class="cmsg-note">For every booked visit: the day before (from 10 am) and on the morning of the visit (from 8 am, before the visit time).
        The customer gets a reminder with the engineer's name and number (not within 3 hours of booking, and only while customer e-mails are on above);
        the engineer gets the customer's details and map link; the Super Admin gets one summary of the day's visits.</p>
      ${row('day_before', 'The day before')}${row('same_day', 'On the day')}
      ${row('customer', 'To the customer')}${row('engineer', 'To the assigned engineer')}${row('super_admin', 'Daily summary to the Super Admin')}
      <div class="cmsg-actions"><button type="button" class="btn-primary" id="vremSave">Save visit reminders</button><span id="vremMsg" class="cmsg-note"></span></div>`;
    const old = document.getElementById('vremBox'); if (old) old.remove();
    root.appendChild(box);
    document.getElementById('vremSave').onclick = async () => {
      const body = {}; box.querySelectorAll('[data-vr]').forEach((c) => { body[c.dataset.vr] = c.checked; });
      const msg = document.getElementById('vremMsg');
      try { await api('/settings/visit-reminders', { method: 'PUT', body }); msg.textContent = 'Saved.'; if (typeof toast === 'function') toast('Visit reminders saved'); }
      catch (e) { msg.textContent = e.message || 'Could not save.'; }
    };
  }

  const original = window.switchSetupPanel;
  if (typeof original === 'function' && !original.__cmsg) {
    window.switchSetupPanel = function (panelId) { const r = original.apply(this, arguments); if (panelId === 'setup-panel-custmsg') loadSettings(); return r; };
    window.switchSetupPanel.__cmsg = true;
    Object.keys(original).forEach((k) => { if (k.startsWith('__')) window.switchSetupPanel[k] = original[k]; });
  }
  window.loadCustomerMessageSettings = loadSettings;
})();
