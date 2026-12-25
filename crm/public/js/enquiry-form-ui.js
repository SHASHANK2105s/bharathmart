/**
 * New Enquiry (Manual Entry) page, 13 Dec 2026. Works on the shared form #modalEnquiry (saved by app.js):
 *  - shown as a page beside the sidebar (not a small pop-up), with a step list that jumps to each section and
 *    shows which sections are complete;
 *  - Assignment panel (roles that may assign: Inside Sales, Super Admin, sales management, with the lead_assignment
 *    right): automatic (default, the normal rule) or a chosen eligible Sales Engineer with a required reason. The
 *    eligible list comes from GET /api/leads/eligible-engineers-preview (same rule as the Assign window); the server
 *    checks the engineer again when the enquiry is saved;
 *  - Save as Draft keeps the typed values on this computer only (localStorage, per user) until the enquiry is created
 *    or the draft is discarded. Nothing is sent to the server for a draft;
 *  - country code in front of the phone number, character counters, verified city suggestions for the chosen state.
 * app.js calls window.enqAssignChoice(), window.enqPhoneValue() and window.enqFormReset().
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const me = () => (typeof window.getCurrentUser === 'function' ? window.getCurrentUser() : null) || (typeof currentUser !== 'undefined' ? currentUser : null); // eslint-disable-line no-undef
  const ASSIGN_TIERS = ['inside_sales', 'super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager'];
  const DRAFT_FIELDS = ['f_name', 'f_company', 'f_phone_cc', 'f_phone', 'f_email', 'f_gst', 'f_source', 'f_source_detail', 'f_request_type', 'f_product', 'f_machine_desc', 'f_notes', 'f_pincode', 'f_state', 'f_city', 'f_area', 'f_assign_reason'];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tell = (m, k) => { if (typeof toast === 'function') toast(m, k || 'ok'); }; // eslint-disable-line no-undef
  let engineers = []; let loadSeq = 0; let loadTimer = null; let locOptions = null;

  function canAssign() {
    const u = me(); if (!u) return false;
    if (!(u.role === 'admin' || ASSIGN_TIERS.includes(u.tier))) return false;
    if (typeof window.tpCan === 'function' && window.tpCan('lead_assignment', 'E', 'A') === false) return false;
    return true;
  }
  const isSalesRequest = () => { const t = ($('f_request_type') || {}).value || 'sales'; return t === 'sales'; };
  const mode = () => { const r = document.querySelector('input[name="enqAssignMode"]:checked'); return r ? r.value : 'auto'; };
  const assignShown = () => { const a = $('enqSecAssign'); return !!a && !a.hidden; };

  // ---------- layout: a page beside the sidebar, under the header
  function place() {
    const ov = $('modalEnquiry'); if (!ov) return;
    const header = document.querySelector('.slds-global-header, header.topbar, .app-header');
    const top = header ? Math.max(0, Math.round(header.getBoundingClientRect().bottom)) : 0;
    // The sidebar differs by panel: take the widest element at the left edge (mid-height) that is narrower than 420 px.
    let left = 0;
    if (window.innerWidth > 900) {
      const prev = ov.style.display; ov.style.visibility = 'hidden'; ov.style.pointerEvents = 'none';
      let el = document.elementFromPoint(6, Math.round(window.innerHeight / 2));
      ov.style.visibility = ''; ov.style.pointerEvents = ''; ov.style.display = prev;
      while (el && el !== document.body) {
        const r = el.getBoundingClientRect();
        if (r.left <= 2 && r.width >= 60 && r.width <= 420 && r.height >= window.innerHeight * 0.5) left = Math.max(left, Math.round(r.right));
        el = el.parentElement;
      }
    }
    ov.style.setProperty('--enq-top', `${top}px`); ov.style.setProperty('--enq-left', `${left}px`);
  }

  // ---------- assignment panel
  function note(text, kind) {
    const n = $('enqAssignNote'); const t = $('enqAssignNoteText'); if (!n || !t) return;
    t.textContent = text; n.dataset.kind = kind || 'ok';
  }
  function paintAssign() {
    const manual = mode() === 'manual'; const sales = isSalesRequest();
    document.querySelectorAll('#enqSecAssign .enq-choice').forEach((c) => c.classList.toggle('is-on', c.querySelector('input').checked));
    const man = document.querySelector('#enqSecAssign input[value="manual"]'); if (man) { man.disabled = !sales; man.closest('.enq-choice').classList.toggle('is-disabled', !sales); }
    if (!sales && manual) { const a = document.querySelector('#enqSecAssign input[value="auto"]'); if (a) a.checked = true; return paintAssign(); }
    const sel = $('f_assign_engineer'); const rs = $('f_assign_reason');
    [sel, rs].forEach((el) => { if (el) { el.disabled = !manual; el.closest('.field').classList.toggle('is-off', !manual); } });
    const sq = $('f_assign_search'); if (sq) sq.disabled = !manual;
    paintRoster();
    const create = $('saveEnquiryBtn');
    if (create && !create.disabled) { create.dataset.label = assignShown() && sales ? 'Create Enquiry & Assign' : 'Create Enquiry'; create.textContent = create.dataset.label; }
    if (!sales) {
      const t = ($('f_request_type') || {}).value;
      note(t === 'service' ? 'Service requests go to the Support / Service Coordinator desk, not to a Sales Engineer.'
        : t === 'amc' ? 'AMC requests go to the AMC Coordinator desk, not to a Sales Engineer.'
          : 'The request type will be confirmed on the Enquiry Desk before it is assigned.', 'info');
    } else if (!manual) note('This enquiry will be auto-assigned when created.', 'ok');
    else {
      const e = engineers.find((x) => String(x.id) === String((sel || {}).value));
      if (e) note(`This enquiry will be assigned to ${e.name} when created.`, 'ok');
      else note('Choose an eligible Sales Engineer and give the reason.', 'info');
    }
    steps();
  }
  // 13 Dec 2026 (owner feedback): searchable engineer list. Every Sales Engineer who covers the state is shown; only
  // eligible, available ones can be picked, the others say why (not checked in, does not cover the city, ...).
  let roster = [];
  function paintRoster() {
    const box = $('enqEngList'); if (!box) return;
    const sel = $('f_assign_engineer'); const chosen = String((sel || {}).value || '');
    const manual = mode() === 'manual';
    const q = String(($('f_assign_search') || {}).value || '').trim().toLowerCase();
    const rows = roster.filter((e) => !q || String(e.name).toLowerCase().includes(q));
    box.classList.toggle('is-off', !manual);
    if (!roster.length) { box.innerHTML = ''; return; }
    box.innerHTML = rows.length ? rows.map((e) => {
      const on = String(e.id) === chosen;
      return `<button type="button" role="option" class="enq-eng-row${on ? ' is-on' : ''}${e.selectable ? '' : ' is-na'}" data-eng-id="${esc(e.id)}" aria-selected="${on}"${e.selectable && manual ? '' : ' disabled'}>
        <span class="enq-eng-name">${esc(e.name)}</span><span class="enq-eng-open">${Number(e.open_leads_count) || 0} open</span>
        <span class="enq-eng-st">${e.selectable ? (on ? 'Selected' : 'Available') : esc(e.why_not || 'Not available')}</span></button>`;
    }).join('') : '<p class="enq-eng-none">No engineer matches this name.</p>';
  }
  function pickEngineer(id) {
    const sel = $('f_assign_engineer'); if (!sel) return;
    sel.value = String(id); sel.dispatchEvent(new Event('change', { bubbles: true }));
    paintAssign();
  }
  async function loadEngineers() {
    const sel = $('f_assign_engineer'); const hint = $('f_assign_engineer_hint'); if (!sel || !assignShown()) return;
    const state = ($('f_state') || {}).value || ''; const city = (($('f_city') || {}).value || '').trim(); const product = ($('f_product') || {}).value || '';
    const keep = sel.value; const my = ++loadSeq;
    if (!state) { engineers = []; roster = []; sel.innerHTML = '<option value="">Select Sales Engineer</option>'; if (hint) hint.textContent = 'Choose the state first: only engineers who cover it are listed.'; paintAssign(); return; }
    if (hint) hint.textContent = 'Loading eligible engineers…';
    try {
      const r = await api(`/leads/eligible-engineers-preview?${new URLSearchParams({ state, city, product })}`); // eslint-disable-line no-undef
      if (my !== loadSeq) return; // a newer state / city / product choice is already loading
      engineers = (r && r.engineers) || []; roster = (r && r.roster) || engineers.map((e) => ({ ...e, selectable: true }));
      const chosenNow = sel.value || keep; // a choice made while the list was loading is kept
      sel.innerHTML = '<option value="">Select Sales Engineer</option>' + engineers.map((e) => `<option value="${esc(e.id)}">${esc(e.name)} (${Number(e.open_leads_count) || 0} open)</option>`).join('');
      sel.value = engineers.some((e) => String(e.id) === chosenNow) ? chosenNow : '';
      if (hint) hint.textContent = engineers.length ? `${engineers.length} of ${roster.length} engineer${roster.length === 1 ? '' : 's'} in ${state} can take it now${city ? ` (${city})` : ' (city not provided)'}. Fewest open enquiries first; greyed ones show why not.` : (r && r.reason) || 'No eligible engineer right now.';
    } catch (e) {
      if (my !== loadSeq) return;
      engineers = []; roster = []; sel.innerHTML = '<option value="">Select Sales Engineer</option>';
      if (hint) hint.textContent = e && e.message ? e.message : 'Could not load the engineers. Try again.';
    }
    paintAssign();
  }
  const queueLoad = () => { clearTimeout(loadTimer); loadTimer = setTimeout(loadEngineers, 250); };

  window.enqAssignChoice = function () {
    if (!assignShown() || !isSalesRequest() || mode() !== 'manual') return {};
    const id = ($('f_assign_engineer') || {}).value || '';
    const reason = (($('f_assign_reason') || {}).value || '').trim();
    if (!id) return { error: 'Choose the Sales Engineer, or switch to Automatic Assignment.', focus: 'f_assign_engineer' };
    if (reason.length < 5) return { error: 'Give the reason for choosing this Sales Engineer (at least 5 characters).', focus: 'f_assign_reason' };
    return { owner_id: Number(id) || id, assign_reason: reason };
  };
  window.enqPhoneValue = function () {
    const v = (($('f_phone') || {}).value || '').trim(); const cc = ($('f_phone_cc') || {}).value || '+91';
    if (!v || cc === '+91' || v.startsWith('+')) return v;
    return `${cc} ${v}`;
  };

  // ---------- counters and steps
  function count(id, max) { const f = $(id); const c = $(`${id}_count`); if (f && c) c.textContent = `${f.value.length} / ${max}`; }
  function steps() {
    const v = (id) => (($(id) || {}).value || '').trim();
    const done = {
      enqSecCustomer: !!v('f_name') && !!(v('f_phone') || v('f_email')),
      enqSecEnquiry: !!v('f_source') && !!v('f_product'),
      enqSecLocation: !!v('f_state'), // 13 Dec 2026: the city is optional when it is not known (state-level fallback)
      enqSecAssign: !isSalesRequest() || mode() === 'auto' || (!!v('f_assign_engineer') && v('f_assign_reason').length >= 5),
    };
    document.querySelectorAll('#modalEnquiry .enq-step').forEach((b) => b.classList.toggle('is-done', !!done[b.dataset.step]));
  }
  function activate(stepId) { document.querySelectorAll('#modalEnquiry .enq-step').forEach((b) => b.classList.toggle('is-active', b.dataset.step === stepId)); }

  // ---------- verified city suggestions (roles other than Sales Engineer; se-enquiry-form.js does its own)
  async function cities() {
    const city = $('f_city'); const u = me(); if (!city || (u && u.tier === 'sales_engineer')) return;
    if (!city.getAttribute('list')) city.setAttribute('list', 'f_city_list');
    if (city.getAttribute('list') !== 'f_city_list') return;
    if (!locOptions) { try { locOptions = await api('/leads/location-options'); } catch (_) { locOptions = {}; } } // eslint-disable-line no-undef
    const list = (locOptions.cities_by_state && locOptions.cities_by_state[($('f_state') || {}).value || '']) || [];
    const dl = $('f_city_list'); if (dl) dl.innerHTML = list.map((c) => `<option value="${esc(c)}"></option>`).join('');
  }

  // ---------- draft (this computer only)
  const draftKey = () => { const u = me(); return u ? `tp.enqDraft.${u.id}` : null; };
  function saveDraft() {
    const k = draftKey(); if (!k) return;
    const d = { at: Date.now(), mode: mode(), engineer: ($('f_assign_engineer') || {}).value || '', values: {} };
    DRAFT_FIELDS.forEach((id) => { const el = $(id); if (el) d.values[id] = el.value; });
    if (!d.values.f_name && !d.values.f_phone && !d.values.f_email && !d.values.f_company) { tell('Type the customer details first, then save the draft.', 'warn'); return; }
    try { localStorage.setItem(k, JSON.stringify(d)); } catch (_) { tell('The draft could not be saved on this computer.', 'err'); return; }
    tell('Draft saved on this computer. It opens again the next time you start a New Enquiry.');
  }
  function clearDraft() { const k = draftKey(); if (k) { try { localStorage.removeItem(k); } catch (_) { /* private mode */ } } const n = $('enqDraftNote'); if (n) n.hidden = true; }
  function restoreDraft() {
    const k = draftKey(); if (!k) return;
    if ((($('f_name') || {}).value || '') || (($('f_phone') || {}).value || '')) return; // never overwrite typed values
    let d = null; try { d = JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { d = null; }
    if (!d || !d.values) return;
    DRAFT_FIELDS.forEach((id) => { const el = $(id); if (el && d.values[id] != null && d.values[id] !== '') { el.value = d.values[id]; el.dispatchEvent(new Event('change', { bubbles: true })); } });
    if (d.mode === 'manual' && canAssign()) { const r = document.querySelector('#enqSecAssign input[value="manual"]'); if (r) r.checked = true; }
    const n = $('enqDraftNote');
    if (n) {
      n.innerHTML = `Draft from ${esc(new Date(d.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }))} restored. <button type="button" class="btn btn-ghost btn-sm" id="enqDiscardDraft">Discard draft</button>`;
      n.hidden = false;
      $('enqDiscardDraft').onclick = () => { clearDraft(); window.enqFormReset(true); };
    }
    count('f_notes', 500); count('f_assign_reason', 250);
    loadEngineers().then(() => { const sel = $('f_assign_engineer'); if (sel && d.engineer && [...sel.options].some((o) => o.value === d.engineer)) { sel.value = d.engineer; paintAssign(); } });
  }
  window.enqFormReset = function (clearFields) {
    clearDraft();
    if (clearFields) DRAFT_FIELDS.forEach((id) => { const el = $(id); if (el && el.tagName !== 'SELECT') el.value = ''; });
    const cc = $('f_phone_cc'); if (cc) cc.value = '+91';
    const a = document.querySelector('#enqSecAssign input[value="auto"]'); if (a) a.checked = true;
    const r = $('f_assign_reason'); if (r) r.value = '';
    const s = $('f_assign_engineer'); if (s) s.value = '';
    count('f_notes', 500); count('f_assign_reason', 250); paintAssign();
  };

  // ---------- open
  // 13 Dec 2026 (startup automation brief s3, s18): the two approved machine choices, and the customer's own words for
  // a machine that is not listed. The server classifies a blank product as Not Sure / Need Guidance.
  const NOT_SURE = 'Not Sure / Need Guidance'; const OTHERS = 'Others — Machine Not Listed';
  function machineChoices() {
    const sel = $('f_product'); if (!sel) return;
    [NOT_SURE, OTHERS].forEach((label) => { if (![...sel.options].some((o) => o.value === label)) { const o = document.createElement('option'); o.value = label; o.textContent = label; sel.appendChild(o); } });
    const wrap = $('f_machine_desc_wrap'); if (wrap) wrap.hidden = !(sel.value === OTHERS || sel.value === NOT_SURE);
  }
  function onOpen() {
    place(); machineChoices();
    const show = canAssign();
    const aside = $('enqSecAssign'); if (aside) aside.hidden = !show;
    const st = $('enqStepAssign'); if (st) st.hidden = !show;
    $('modalEnquiry').classList.toggle('enq-no-assign', !show);
    // 18 Dec 2026 (Batch 1, B19): the steps are numbered as shown (1 to 4 when the Assignment step is hidden).
    let no = 0; document.querySelectorAll('#modalEnquiry .enq-step').forEach((b) => { const t = b.querySelector('b'); if (!b.hidden && t) { no += 1; t.textContent = t.textContent.replace(/^\d+\./, `${no}.`); } });
    activate('enqSecCustomer');
    const main = document.querySelector('#modalEnquiry .enq-new-main'); if (main) main.scrollTop = 0;
    restoreDraft(); cities(); paintAssign(); count('f_notes', 500); count('f_assign_reason', 250);
    if (show) queueLoad();
  }

  function wire() {
    const ov = $('modalEnquiry'); if (!ov || ov.dataset.enqWired) return Boolean(ov);
    ov.dataset.enqWired = '1';
    new MutationObserver(() => { const open = ov.classList.contains('active'); if (open && !ov.dataset.enqOpen) { ov.dataset.enqOpen = '1'; onOpen(); } else if (!open) delete ov.dataset.enqOpen; }).observe(ov, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('resize', () => { if (ov.classList.contains('active')) place(); });
    ov.querySelectorAll('.enq-step').forEach((b) => b.addEventListener('click', () => {
      const target = $(b.dataset.step); if (!target) return;
      activate(b.dataset.step);
      if (b.dataset.step === 'enqSecSubmit') { const c = $('saveEnquiryBtn'); if (c) c.focus(); return; }
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const f = target.querySelector('input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])'); if (f) setTimeout(() => f.focus({ preventScroll: true }), 250);
    }));
    ov.addEventListener('focusin', (e) => { const sec = e.target.closest('.enq-sec'); if (sec) activate(sec.id); else if (e.target.closest('#enqSecSubmit')) activate('enqSecSubmit'); });
    ov.addEventListener('input', (e) => { if (e.target.id === 'f_notes') count('f_notes', 500); if (e.target.id === 'f_assign_reason') count('f_assign_reason', 250); steps(); });
    ov.addEventListener('change', (e) => {
      const id = e.target.id;
      if (e.target.name === 'enqAssignMode') { paintAssign(); if (mode() === 'manual') { queueLoad(); const s = $('f_assign_engineer'); if (s) setTimeout(() => s.focus(), 50); } }
      if (id === 'f_assign_engineer') paintAssign();
      if (id === 'f_request_type') paintAssign();
      if (id === 'f_product') machineChoices();
      if (['f_state', 'f_city', 'f_product', 'f_pincode'].includes(id)) { if (id === 'f_state') cities(); queueLoad(); }
      steps();
    });
    const city = $('f_city'); if (city) city.addEventListener('input', queueLoad);
    const sq = $('f_assign_search'); if (sq) sq.addEventListener('input', paintRoster);
    const eng = $('enqEngList'); if (eng) eng.addEventListener('click', (e) => { const b = e.target.closest('[data-eng-id]'); if (b && !b.disabled) pickEngineer(b.dataset.engId); });
    const draft = $('enqSaveDraft'); if (draft) draft.addEventListener('click', saveDraft);
    return true;
  }
  // ---------- after saving (23 Dec 2026, Inside Sales Batch C, DEF-IS-30): what happened and what comes next, in one place.
  function resultFacts(r) {
    const id = r.id || r.service_complaint_id || '';
    const when = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
    if (r.routed_to === 'service_desk') return { id, tone: 'info', result: 'Sent to the Service Desk', who: `Service request ${r.service_complaint_id || id}`, next: 'The Support / Service Coordinator of the state takes it from here. Inside Sales does no technical work.' };
    if (r.routed_to === 'amc_desk') return { id, tone: 'info', result: 'Sent to the AMC desk', who: 'AMC Coordinator of the state', next: 'The AMC Coordinator replies to the customer. Nothing more is needed from you.' };
    if (r.routed_to === 'review_queue') return { id, tone: 'warn', result: 'Waiting: request type to confirm', who: 'Not assigned yet', next: 'Confirm Sales, Service or AMC in the Dashboard › Action Queue › Request type.' };
    if (r.held_for_duplicate_review) return { id, tone: 'warn', result: 'Held for duplicate review', who: `Same customer as ${r.possible_duplicate_of || 'an existing enquiry'}`, next: 'Decide in the Dashboard › Action Queue › Possible duplicate (release, link, confirm or keep pending, with a reason).' };
    if (r.sent_to_desk) return { id, tone: 'info', result: 'Sent to the Enquiry Desk', who: r.owner_name || 'Not assigned yet', next: r.message || 'Inside Sales assigns it.' };
    if (r.owner_id) return { id, tone: 'ok', result: String(r.assignment_method || '').toLowerCase() === 'manual' ? 'Assigned to the engineer you chose' : 'Assigned automatically', who: r.owner_name || `Sales Engineer ${r.owner_id}`,
      next: `${r.owner_name || 'The Sales Engineer'} makes the first contact${r.sla_deadline ? ` by ${when(r.sla_deadline)}` : ''}. Follow it in Follow-ups & SLA; you are told if it becomes overdue.` };
    return { id, tone: 'warn', result: 'Not assigned yet', who: r.assignment_failure_reason || 'No eligible Sales Engineer is available right now.', next: 'The CRM retries automatically when an eligible engineer checks in. It stays in the Dashboard › Action Queue › Unassigned until then; you can assign it there with a reason.' };
  }
  window.enqShowResult = function (r) {
    const u = me(); if (!r || !u || u.tier !== 'inside_sales') return false;
    const f = resultFacts(r);
    document.getElementById('enqResult')?.remove();
    const ov = document.createElement('div'); ov.id = 'enqResult'; ov.className = 'enq-result-ov';
    ov.innerHTML = `<section class="enq-result enq-result-${f.tone}" role="dialog" aria-modal="true" aria-labelledby="enqResultH"><header><span class="enq-result-ico" aria-hidden="true">${f.tone === 'ok' ? '&#10003;' : '!'}</span><div><h2 id="enqResultH">Enquiry created</h2><p>${esc(f.id)}</p></div></header>
      <dl><dt>Enquiry ID</dt><dd data-er="id">${esc(f.id)}</dd><dt>Assignment</dt><dd data-er="result">${esc(f.result)}</dd><dt>${r.owner_id ? 'Sales Engineer' : 'Reason'}</dt><dd data-er="who">${esc(f.who)}</dd><dt>Next action</dt><dd data-er="next">${esc(f.next)}</dd></dl>
      <footer>${r.id && !r.routed_to ? '<button type="button" class="btn btn-ghost" data-er-open>Open enquiry</button>' : ''}<button type="button" class="btn btn-ghost" data-er-new>New enquiry</button><button type="button" class="btn btn-primary" data-er-done>Done</button></footer></section>`;
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
    ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    ov.querySelector('[data-er-done]').onclick = close;
    ov.querySelector('[data-er-new]').onclick = () => { close(); const b = $('newEnquiryBtn2'); if (b) b.click(); };
    const o = ov.querySelector('[data-er-open]'); if (o) o.onclick = () => { close(); if (typeof window.deskOpenLead === 'function') window.deskOpenLead(r.id); };
    setTimeout(() => { const d = ov.querySelector('[data-er-done]'); if (d) d.focus(); }, 0);
    return true;
  };

  function start() { if (wire()) return; let n = 0; const t = setInterval(() => { if (wire() || ++n > 40) clearInterval(t); }, 250); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
