/* Setup > Quotation letterhead (26 Oct 2026). The Super Admin enters the company identity printed on quotations
 * (name, address, GSTIN, contact, signatory, bank account) and can adjust the standard cover letter, notes and terms.
 * Until the identity is complete, quotation PDFs carry a DRAFT stamp and Sales Engineers cannot share them.
 * Sales Head and Accounts see it read-only; other roles see only whether it is complete. */
(function () {
  'use strict';
  const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s));
  const FIELDS = [
    ['company_name', 'Company name (as on GST registration)'], ['state', 'State of GST registration'], ['gstin', 'GSTIN'],
    ['email', 'Email'], ['phone', 'Phone'], ['works_city', 'Ex-works city and jurisdiction'], ['ref_prefix', 'Reference prefix (e.g. MR/M/Q-)'],
    ['signatory_name', 'Signatory name'], ['signatory_title', 'Signatory designation'], ['signatory_phones', 'Signatory phone numbers'],
    ['bank_account_name', 'Bank account name'], ['bank_name', 'Bank'], ['bank_branch', 'Branch'], ['bank_account_no', 'Account number'], ['bank_ifsc', 'IFSC'],
  ];
  async function load() {
    const root = document.getElementById('qlhRoot'); if (!root) return;
    let r;
    try { r = await api('/settings/quotation-letterhead'); } catch (e) { root.innerHTML = `<p class="qlh-msg error">${esc(e.message || 'Could not load the letterhead.')}</p>`; return; }
    const status = r.complete
      ? '<div class="qlh-status ok">Complete: quotations print with these details and can be shared.</div>'
      : `<div class="qlh-status warn">Incomplete: quotation PDFs are marked DRAFT and Sales Engineers cannot share them. Missing: ${esc((r.problems || []).join(', '))}.</div>`;
    if (!r.value) { root.innerHTML = `<h2 class="qlh-h">Quotation letterhead</h2>${status}<p class="qlh-note">Only the Super Admin can view and change these details.</p>`; return; }
    const v = r.value; const ro = !r.can_edit;
    const input = (k, label) => `<label class="qlh-f"><span>${esc(label)}</span><input name="${k}" value="${esc(v[k] || '')}" ${ro ? 'readonly' : ''} ${k === 'gstin' ? 'maxlength="15" style="text-transform:uppercase"' : ''}></label>`;
    const area = (k, label, val, rows) => `<label class="qlh-f qlh-wide"><span>${esc(label)}</span><textarea name="${k}" rows="${rows}" ${ro ? 'readonly' : ''}>${esc(val)}</textarea></label>`;
    root.innerHTML = `
      <h2 class="qlh-h">Quotation letterhead</h2>
      ${status}
      <form id="qlhForm" class="qlh-form" autocomplete="off">
        <h3>Company and signatory</h3>
        <div class="qlh-grid">${FIELDS.slice(0, 10).map(([k, l]) => input(k, l)).join('')}
          ${area('address_lines', 'Registered address (one line per row, up to 4)', (v.address_lines || []).join('\n'), 3)}</div>
        <h3>Bank details printed in the terms (optional)</h3>
        <div class="qlh-grid">${FIELDS.slice(10).map(([k, l]) => input(k, l)).join('')}</div>
        <h3>Cover letter</h3>
        <div class="qlh-grid">
          ${area('intro', 'Opening paragraph', v.intro, 2)}
          ${area('about', 'Company introduction (green line)', v.about, 2)}
          ${area('client_lines', 'Client list (one line per row; "Sector: names")', (v.client_lines || []).join('\n'), 4)}
          ${area('closing', 'Closing line', v.closing, 1)}
        </div>
        <h3>Notes and terms</h3>
        <div class="qlh-grid">
          ${area('notes', 'Notes under the price table (one per row)', (v.notes || []).join('\n'), 4)}
          ${area('tech_note', 'Technical note', v.tech_note, 2)}
          ${area('terms', 'Terms & Conditions (one per row: "Title: text"; {company_name}, {address}, {gstin}, {works_city} are filled in)', (v.terms || []).map((t) => `${t[0]}: ${t[1]}`).join('\n'), 12)}
        </div>
        ${ro ? '<p class="qlh-note">Read-only: only the Super Admin can change these details.</p>' : '<div class="qlh-actions"><button type="submit" class="btn btn-primary">Save letterhead</button></div>'}
        <p class="qlh-msg" id="qlhMsg" role="status" aria-live="polite"></p>
      </form>`;
    if (ro) return;
    document.getElementById('qlhForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target; const val = (n) => f.elements[n].value;
      const lines = (n) => val(n).split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      const body = {};
      FIELDS.forEach(([k]) => { body[k] = val(k).trim(); });
      body.address_lines = lines('address_lines'); body.client_lines = lines('client_lines'); body.notes = lines('notes');
      body.intro = val('intro'); body.about = val('about'); body.closing = val('closing'); body.tech_note = val('tech_note');
      body.terms = lines('terms').map((t) => { const i = t.indexOf(':'); return i > 0 ? [t.slice(0, i).trim(), t.slice(i + 1).trim()] : null; }).filter(Boolean);
      const msg = document.getElementById('qlhMsg'); msg.className = 'qlh-msg'; msg.textContent = 'Saving…';
      try {
        const out = await api('/settings/quotation-letterhead', { method: 'PUT', body });
        msg.className = `qlh-msg ${out.complete ? 'ok' : 'warn'}`;
        msg.textContent = out.complete ? 'Saved. Quotations now print with these details.' : `Saved. Still missing: ${(out.problems || []).join(', ')}.`;
        if (typeof toast === 'function') toast('Letterhead saved', 'ok');
        setTimeout(load, 900);
      } catch (err) { msg.className = 'qlh-msg error'; msg.textContent = err.message || 'Could not save.'; }
    });
  }
  // Setup > Discount Policies & Pricing: who approves discount requests above a person's own limit (owner setting).
  async function loadRoute() {
    const panel = document.getElementById('setup-panel-discounts'); if (!panel) return;
    let card = document.getElementById('qlhRouteCard');
    if (!card) { card = document.createElement('div'); card.id = 'qlhRouteCard'; card.className = 'qlh-route'; panel.insertBefore(card, panel.firstChild); }
    let r; try { r = await api('/settings/discount-approval-route'); } catch (_) { card.remove(); return; }
    const canEdit = typeof currentUser !== 'undefined' && currentUser && (currentUser.tier === 'super_admin' || currentUser.role === 'admin');
    card.innerHTML = `<h3>Who approves a discount above a person's limit</h3>
      <label><input type="radio" name="qlhRoute" value="super_admin" ${r.route === 'super_admin' ? 'checked' : ''} ${canEdit ? '' : 'disabled'}> <b>Always the Super Admin</b> - every request comes to the Super Admin's approvals.</label>
      <label><input type="radio" name="qlhRoute" value="hierarchy" ${r.route === 'hierarchy' ? 'checked' : ''} ${canEdit ? '' : 'disabled'}> <b>The lowest manager whose limit covers it</b> - Branch Head, then State Head, Sales Head, Super Admin (limits below).</label>
      ${canEdit ? '<button type="button" class="btn btn-primary btn-sm" id="qlhRouteSave">Save</button>' : ''}<span class="qlh-msg" id="qlhRouteMsg"></span>`;
    const save = document.getElementById('qlhRouteSave');
    if (save) save.onclick = async () => {
      const route = (card.querySelector('input[name="qlhRoute"]:checked') || {}).value;
      try { await api('/settings/discount-approval-route', { method: 'PUT', body: { route } }); document.getElementById('qlhRouteMsg').textContent = 'Saved.'; if (typeof toast === 'function') toast('Approval route saved', 'ok'); }
      catch (e) { document.getElementById('qlhRouteMsg').textContent = e.message || 'Could not save.'; }
    };
    loadSalesmanRule(panel, card, canEdit);
  }
  // 1 Dec 2026 (owner): a Sales Engineer may give up to N% himself; above it the State Head of the customer's state decides.
  async function loadSalesmanRule(panel, after, canEdit) {
    let box = document.getElementById('qlhSdrCard');
    if (!box) { box = document.createElement('div'); box.id = 'qlhSdrCard'; box.className = 'qlh-route'; after.insertAdjacentElement('afterend', box); }
    let r; try { r = await api('/settings/salesman-discount-rule'); } catch (_) { box.remove(); return; }
    box.innerHTML = `<h3>Salesperson discount and approvals</h3>
      <label><input type="checkbox" id="qlhSdrOn" ${r.enabled ? 'checked' : ''} ${canEdit ? '' : 'disabled'}> <b>On</b>: a salesperson (Sales Engineer, Inside Sales, Sales Manager, Branch Head) may give up to
        <input type="number" id="qlhSdrPct" min="0" max="50" step="0.5" value="${r.self_max_pct}" style="width:72px;" ${canEdit ? '' : 'disabled'}> % off the list price and send the quotation himself.
        Above it - and every other approval their quotation needs (a price below the floor price, a custom machine, a high value, "send for approval") - goes to the <b>State Head</b> of the customer's state, who approves up to
        <input type="number" id="qlhSdrShPct" min="0" max="100" step="0.5" value="${r.state_head_max_pct == null ? 100 : r.state_head_max_pct}" style="width:72px;" ${canEdit ? '' : 'disabled'}> % (100 = no cap); above that the <b>Super Admin</b> decides. When the state has no active State Head, the Super Admin decides.
        <br><b>Branch Head</b> (separate limit, never copied from the State Head): a discount up to
        <input type="number" id="qlhSdrBhPct" min="0" max="100" step="0.5" value="${r.branch_head_max_pct == null ? 0 : r.branch_head_max_pct}" style="width:72px;" ${canEdit ? '' : 'disabled'}> % waits for the Branch Head of the customer's branch first (0 = off: it goes straight to the State Head). Price exceptions always go to the State Head.</label>
      <p class="sub" style="margin:6px 0;">Quotations may have at most 4 payment instalments.</p>
      <p style="margin:6px 0;"><b>Escalations</b> raised by a Branch Head or Sales Manager go to <select id="qlhEscTarget" ${canEdit ? '' : 'disabled'}><option value="state_head">the State Head of the state</option><option value="sales_head">the Sales Head</option><option value="super_admin">the Super Admin</option></select></p>
      ${canEdit ? '<button type="button" class="btn btn-primary btn-sm" id="qlhSdrSave">Save</button>' : ''}<span class="qlh-msg" id="qlhSdrMsg"></span>`;
    api('/escalation-requests/settings').then((e) => { const sel = document.getElementById('qlhEscTarget'); if (sel) sel.value = e.target; }).catch(() => {});
    const save = document.getElementById('qlhSdrSave');
    if (save) save.onclick = async () => {
      const msg = document.getElementById('qlhSdrMsg');
      try { const v = await api('/settings/salesman-discount-rule', { method: 'PUT', body: { enabled: document.getElementById('qlhSdrOn').checked, self_max_pct: Number(document.getElementById('qlhSdrPct').value), state_head_max_pct: Number(document.getElementById('qlhSdrShPct').value), branch_head_max_pct: Number(document.getElementById('qlhSdrBhPct').value) } });
        try { await api('/escalation-requests/settings', { method: 'PUT', body: { target: document.getElementById('qlhEscTarget').value } }); } catch (_) { /* shown below */ }
        msg.textContent = `Saved: salesperson up to ${v.self_max_pct}%, ${v.branch_head_max_pct > 0 ? `Branch Head up to ${v.branch_head_max_pct}%, ` : ''}State Head up to ${v.state_head_max_pct}%${v.enabled ? '' : ' (rule off)'}.`; if (typeof toast === 'function') toast('Sales Engineer discount saved', 'ok'); }
      catch (e) { msg.textContent = e.message || 'Could not save.'; }
    };
  }

  const original = window.switchSetupPanel;
  if (typeof original === 'function' && !original.__qlh) {
    window.switchSetupPanel = function (panelId) { const r = original.apply(this, arguments); if (panelId === 'setup-panel-letterhead') load(); if (panelId === 'setup-panel-discounts') loadRoute(); return r; };
    window.switchSetupPanel.__qlh = true;
  }
  window.loadQuotationLetterhead = load;
})();
