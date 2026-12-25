/* Batch 1 (11 Dec 2026): New Enquiry for the Sales Engineer.
 * The form is shared by several roles (public/index.html #modalEnquiry, saved in app.js). For a Sales Engineer the
 * server gives a typed-in enquiry to that engineer only when its state, VERIFIED city and product are inside their
 * coverage and they are checked in (routes/leads.js POST /api/leads + selfCreateRefusal). The form used to let them
 * type any city and only learn the reason after pressing Save. This layer, for Sales Engineers only:
 *  - marks what is required (*), what is optional, and how phone / e-mail are used;
 *  - offers the verified city list of the chosen state (GET /api/leads/location-options);
 *  - checks state / city / PIN / product against the same server rules while typing (POST /api/leads/self-assign-check,
 *    read-only) and shows the result under the field it concerns;
 *  - stops Save with the reason next to the field when the check already says it will be refused;
 *  - switches off sources that only arrive automatically (IndiaMART, JustDial ...): the server refuses them too.
 * Entered values are never cleared on an error (app.js clears the form only after a successful save) and the existing
 * one-save-at-a-time guard in app.js stays. Nothing here changes who gets an enquiry.
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const isSE = () => { const u = typeof window.getCurrentUser === 'function' ? window.getCurrentUser() : null; return !!u && u.tier === 'sales_engineer'; };
  // Same list as routes/leads.js PROVIDER_ONLY_SOURCES; applied at once on open (replaced by the server's list when it loads).
  const DEFAULT_PROVIDER = ['IndiaMART', 'JustDial', 'Alibaba', 'Website / Forms', 'Website Chatbot', 'Meta Ads', 'Google Ads', 'LinkedIn'];
  let options = null; let check = null; let timer = null; let seq = 0; let pending = false;

  function labelFor(id) { return document.querySelector(`#modalEnquiry label[for="${id}"]`) || ($(id) && $(id).closest('.field') && $(id).closest('.field').querySelector('label')); }
  function hintEl(id) {
    let h = $(`${id}_se_hint`);
    if (!h && $(id)) {
      h = document.createElement('small'); h.id = `${id}_se_hint`; h.className = 'sub se-enq-hint'; h.setAttribute('aria-live', 'polite');
      $(id).closest('.field').appendChild(h);
      const d = ($(id).getAttribute('aria-describedby') || '').split(' ').filter(Boolean); if (!d.includes(h.id)) { d.push(h.id); $(id).setAttribute('aria-describedby', d.join(' ')); }
    }
    return h;
  }
  function setHint(id, text, kind) {
    const h = hintEl(id); if (!h) return;
    h.textContent = text || ''; h.dataset.kind = kind || '';
    const f = $(id); if (f) f.setAttribute('aria-invalid', kind === 'error' ? 'true' : 'false');
  }
  // 18 Dec 2026 (Batch 1, B16): every missing box is marked at once, not only the first one.
  function markMissing() {
    const v = (id) => (($(id) || {}).value || '').trim(); const miss = [];
    const need = (id, text, bad) => { if (bad) { setHint(id, text, 'error'); miss.push(id); } else if (($(`${id}_se_hint`) || {}).dataset && $(`${id}_se_hint`).dataset.kind === 'error') setHint(id, '', ''); };
    need('f_name', 'Enter the customer name.', !v('f_name'));
    need('f_phone', 'Enter the phone number, or an e-mail address.', !v('f_phone') && !v('f_email'));
    need('f_source', 'Choose how the customer reached you.', !v('f_source'));
    // A blank product is allowed: the server saves it as "Not Sure / Need Guidance" (unchanged by Batch 1).
    if (v('f_source') !== 'Phone Call') { need('f_state', 'Choose the state.', !v('f_state')); need('f_city', 'Pick the city from the list.', !v('f_city')); }
    return miss;
  }
  function clearHints() { ['f_state', 'f_city', 'f_pincode', 'f_product', 'f_source', 'f_phone'].forEach((id) => setHint(id, '', '')); }

  function decorate() {
    const mark = (id, text) => { const l = labelFor(id); if (!l || l.querySelector('.se-enq-req')) return;
      if (l.querySelector('.enq-req')) text = text.replace(/<span aria-hidden="true">\*<\/span>/, ''); // 18 Dec 2026 (B19): one star only
      l.insertAdjacentHTML('beforeend', ` <span class="se-enq-req">${text}</span>`); };
    const st = labelFor('f_state'); if (st) { const s = st.querySelector('.sub'); if (s) s.hidden = true; }
    mark('f_state', '<span aria-hidden="true">*</span><span class="sr-only">(required)</span>');
    mark('f_city', '<span aria-hidden="true">*</span><span class="sr-only">(required)</span> <span class="sub">pick from the verified list</span>');
    mark('f_source', '<span aria-hidden="true">*</span><span class="sr-only">(required)</span> <span class="sub">how the customer reached you</span>');
    const ph = labelFor('f_phone'); if (ph && !ph.querySelector('.se-enq-req')) ph.insertAdjacentHTML('beforeend', ' <span class="se-enq-req sub">(phone or e-mail required)</span>');
    const em = labelFor('f_email'); if (em && !em.querySelector('.se-enq-req')) em.insertAdjacentHTML('beforeend', ' <span class="se-enq-req sub">(phone or e-mail required)</span>');
    const pr = labelFor('f_product'); if (pr && !pr.querySelector('.se-enq-req')) pr.insertAdjacentHTML('beforeend', ' <span class="se-enq-req sub">(must be in your product coverage)</span>');
    if (!$('seEnqLegend')) { const g = document.querySelector('#modalEnquiry .form-grid'); if (g) g.insertAdjacentHTML('beforebegin', '<p id="seEnqLegend" class="se-enq-legend"><span aria-hidden="true">*</span> required. The enquiry is given to you when its state, city and product are in your coverage and you are checked in.</p>'); }
    const city = $('f_city');
    if (city && !city.getAttribute('list')) { city.setAttribute('list', 'f_city_verified'); city.setAttribute('autocomplete', 'off'); city.insertAdjacentHTML('afterend', '<datalist id="f_city_verified"></datalist>'); }
    if (city) city.placeholder = 'Start typing, then pick the city';
  }
  // Decision 3.1 (11 Dec 2026): outside the engineer's territory or product coverage the enquiry can be sent to the
  // central Enquiry Desk (POST /api/leads with send_to_desk). The server applies the normal duplicate, location,
  // request-type and assignment rules and gives it to an eligible engineer, or Inside Sales keeps it.
  function deskOffer(show, reason) {
    let box = $('seEnqDesk');
    if (!show) { if (box) box.hidden = true; return; }
    if (!box) {
      const foot = $('saveEnquiryBtn') && $('saveEnquiryBtn').parentElement;
      if (!foot) return;
      foot.insertAdjacentHTML('beforebegin', '<div id="seEnqDesk" class="se-enq-desk" role="group" aria-labelledby="seEnqDeskText"><p id="seEnqDeskText"></p><button type="button" class="btn btn-secondary" id="seEnqSendDesk">Send to Enquiry Desk</button></div>');
      box = $('seEnqDesk');
      $('seEnqSendDesk').addEventListener('click', () => {
        const b = $('seEnqSendDesk'); if (b.disabled) return;
        const src = ($('f_source') || {}).value || '';
        if (!src) { setHint('f_source', 'Choose how the customer reached you.', 'error'); $('f_source').focus(); return; }
        window.seEnquirySendToDesk = true; b.disabled = true; b.textContent = 'Sending…';
        $('saveEnquiryBtn').click();
        // Save did not start (a field check stopped it): give the button back at once. Otherwise app.js resets it.
        if (!$('saveEnquiryBtn').disabled) { window.seEnquirySendToDesk = false; b.disabled = false; b.textContent = 'Send to Enquiry Desk'; }
      });
    }
    box.hidden = false;
    $('seEnqDeskText').textContent = `${reason ? reason + ' ' : ''}If this is a genuine enquiry, send it to the Enquiry Desk: it goes to the engineer who covers it, or Inside Sales assigns it. You will not see it afterwards.`;
  }
  function undecorate() {
    deskOffer(false);
    document.querySelectorAll('#modalEnquiry .se-enq-req, #seEnqLegend, #modalEnquiry .se-enq-hint').forEach((el) => el.remove());
    const st = labelFor('f_state'); if (st) { const s = st.querySelector('.sub'); if (s) s.hidden = false; }
    const city = $('f_city'); if (city && city.getAttribute('list') === 'f_city_verified') { city.removeAttribute('list'); const dl = $('f_city_verified'); if (dl) dl.remove(); city.placeholder = 'e.g. Mysuru'; }
    document.querySelectorAll('#f_source option[data-se-provider]').forEach((o) => { o.disabled = false; o.textContent = o.value; delete o.dataset.seProvider; });
  }
  function fillCities() {
    const dl = $('f_city_verified'); if (!dl || !options) return;
    const state = ($('f_state') || {}).value || '';
    const list = (options.cities_by_state && options.cities_by_state[state]) || [];
    dl.innerHTML = list.map((c) => `<option value="${String(c).replace(/"/g, '&quot;')}"></option>`).join('');
  }
  function lockProviderSources() {
    const prov = new Set((options && options.provider_only_sources) || DEFAULT_PROVIDER);
    document.querySelectorAll('#f_source option').forEach((o) => {
      if (prov.has(o.value) && !o.dataset.seProvider) { o.disabled = true; o.dataset.seProvider = '1'; o.textContent = `${o.value} (arrives automatically)`; }
    });
    const src = $('f_source'); if (src && prov.has(src.value)) { setHint('f_source', `${src.value} enquiries arrive automatically. Choose how this customer reached you.`, 'error'); src.value = ''; }
  }

  async function runCheck() {
    if (!isSE()) return null;
    const src = ($('f_source') || {}).value || '';
    const rt = ($('f_request_type') || {}).value || 'sales';
    if (src === 'Phone Call' || rt !== 'sales') {
      check = null; pending = false; deskOffer(false); ['f_state', 'f_city', 'f_pincode', 'f_product'].forEach((id) => setHint(id, '', ''));
      // Existing server rule: a Sales Engineer's "Phone Call" enquiry is not self-assigned; the system gives it to the
      // engineer who covers the customer's city (or the Enquiry Desk holds it).
      if (src === 'Phone Call' && rt === 'sales') setHint('f_source', 'Phone Call enquiries are assigned by the system to the engineer who covers the customer’s city. It may not be you.', 'info');
      return null;
    }
    const body = { state: ($('f_state') || {}).value || '', city: (($('f_city') || {}).value || '').trim(), pincode: (($('f_pincode') || {}).value || '').trim(), product: ($('f_product') || {}).value || '' };
    if (!body.state && !body.city && !body.pincode) { check = null; pending = false; return null; }
    const my = ++seq;
    let r = null;
    try { r = await api('/leads/self-assign-check', { method: 'POST', body }); } catch (_) { r = null; } // a failed check never blocks Save; the server decides
    if (my !== seq) return check;
    pending = false;
    check = r && r.applies ? r : null;
    deskOffer(!!(check && !check.eligible && check.can_send_to_desk), check && check.reason);
    ['f_state', 'f_city', 'f_pincode', 'f_product'].forEach((id) => setHint(id, '', ''));
    if (!check) return null;
    const loc = check.location || {};
    if (loc.suggested && loc.suggested.city && !loc.verified && check.field === 'city') setHint('f_city', `${check.reason} Did you mean ${loc.suggested.city}, ${loc.suggested.state}?`, 'error');
    else if (check.eligible) setHint('f_city', `✓ ${loc.city || body.city}, ${loc.state || body.state}: this enquiry will be yours.`, 'ok');
    else {
      const id = { state: 'f_state', city: 'f_city', pincode: 'f_pincode', product: 'f_product' }[check.field] || 'f_city';
      setHint(id, check.reason, 'error');
    }
    return check;
  }
  const schedule = () => { pending = true; clearTimeout(timer); timer = setTimeout(runCheck, 350); };

  async function onOpen() {
    if (!isSE()) { undecorate(); return; }
    decorate(); clearHints(); lockProviderSources(); deskOffer(false); window.seEnquirySendToDesk = false;
    if (!options) { try { options = await api('/leads/location-options'); } catch (_) { options = null; } }
    fillCities(); lockProviderSources(); runCheck();
  }

  // Save: when the check already says the server will refuse, show the reason next to the field and do not send.
  document.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest && e.target.closest('#saveEnquiryBtn');
    if (!btn || !isSE()) return;
    if (window.seEnquirySendToDesk === true) return; // the Send to Enquiry Desk button: the server routes it centrally
    const src = ($('f_source') || {}).value || '';
    const miss = markMissing();
    if (miss.length) {
      e.stopPropagation(); e.preventDefault(); $(miss[0]).focus();
      const names = { f_name: 'customer name', f_phone: 'phone or e-mail', f_source: 'enquiry source', f_state: 'state', f_city: 'city' };
      if (typeof showEnquirySaveMessage === 'function') (origShow || showEnquirySaveMessage)(`Fill the marked boxes: ${miss.map((id) => names[id]).join(', ')}.`);
      return;
    }
    if (!pending && check && check.applies && !check.eligible) {
      e.stopPropagation(); e.preventDefault();
      const id = { state: 'f_state', city: 'f_city', pincode: 'f_pincode', product: 'f_product' }[check.field] || 'f_city';
      const f = $(id); if (f) f.focus();
      if (typeof showEnquirySaveMessage === 'function') showEnquirySaveMessage(check.reason);
    }
  }, true);

  // Map a server refusal to the field it concerns (the message itself stays above the buttons as before).
  const origShow = window.showEnquirySaveMessage;
  if (typeof origShow === 'function') {
    window.showEnquirySaveMessage = function (text) {
      origShow(text);
      if (!isSE() || !text) return;
      const t = String(text);
      if (/automatically/i.test(t)) setHint('f_source', t, 'error');
      else if (/PIN code/i.test(t)) setHint('f_pincode', t, 'error');
      else if (/product/i.test(t)) setHint('f_product', t, 'error');
      else if (/city/i.test(t)) setHint('f_city', t, 'error');
      else if (/state/i.test(t)) setHint('f_state', t, 'error');
    };
  }

  function wire() {
    const modal = $('modalEnquiry'); if (!modal) { setTimeout(wire, 500); return; }
    new MutationObserver(() => { if (modal.classList.contains('active')) onOpen(); }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    ['f_name', 'f_phone', 'f_email', 'f_product', 'f_state', 'f_city'].forEach((id) => { const el = $(id); if (el) el.addEventListener('input', () => { if (!isSE()) return; const t = id === 'f_email' ? 'f_phone' : id; const h = $(`${t}_se_hint`); if (h && h.dataset.kind === 'error' && String(el.value).trim()) setHint(t, '', ''); }); });
    ['f_state', 'f_product', 'f_source', 'f_request_type'].forEach((id) => { const el = $(id); if (el) el.addEventListener('change', () => { if (!isSE()) return; if (id === 'f_state') fillCities(); if (id === 'f_source') setHint('f_source', '', ''); schedule(); }); });
    ['f_city', 'f_pincode'].forEach((id) => { const el = $(id); if (el) { el.addEventListener('change', () => isSE() && schedule()); el.addEventListener('input', () => { if (!isSE()) return; if (id === 'f_pincode' && String(el.value).replace(/\D/g, '').length === 6) setTimeout(() => { fillCities(); schedule(); }, 600); else if (id === 'f_city') schedule(); }); } });
  }
  wire();
})();
