/* Manager enquiry view (4 Dec 2026, owner's testing sheet, State Head + Branch Head Pipeline): one window per enquiry with
 * the final quotation (view / edit through quote-revise-ui.js), the technical details the client gave, customer sites
 * (add one), site-visit remarks (add one; the owner and Branch Head are told) and Reassign Sales Engineer.
 * Data: GET /api/sh-enquiry/:id, POST /api/sh-enquiry/:id/sites, POST /api/sh-enquiry/:id/remarks,
 * reassign: POST /api/leads/:id/assign { owner_id } (lead_assignment Edit, scope-checked on the server).
 * window.tpEnquiryView(leadId, { tab, onChange }) */
(function () {
  'use strict';
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const inr = (v) => '₹' + Math.round(Number(v) || 0).toLocaleString('en-IN');
  const when = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const TABS = [['overview', 'Overview'], ['quotation', 'Final quotation'], ['technical', 'Technical details'], ['sites', 'Customer sites'], ['visits', 'Site visits & remarks']];

  function dlg() {
    let d = document.getElementById('sevDialog');
    if (!d) { d = document.createElement('dialog'); d.id = 'sevDialog'; d.className = 'qrv-dialog sev-dialog'; d.setAttribute('aria-labelledby', 'sevTitle'); document.body.appendChild(d); }
    return d;
  }
  let cur = null; let opts = {}; let tab = 'overview'; let flash = '';

  async function open(id, o = {}) {
    opts = o; tab = o.tab || 'overview'; flash = '';
    const d = dlg(); d.innerHTML = `<div class="qrv-body"><p class="qrv-muted">Loading ${esc(id)}…</p></div>`;
    if (!d.open) d.showModal();
    await reload(id);
  }
  async function reload(id) {
    const d = dlg();
    try { cur = await api(`/sh-enquiry/${encodeURIComponent(id)}`); render(); }
    catch (e) { d.innerHTML = `<div class="qrv-body"><p class="qrv-err">${esc(e.message || 'Could not load the enquiry')}</p><div class="qrv-acts"><button type="button" class="btn btn-ghost" data-close>Close</button></div></div>`; d.querySelector('[data-close]').onclick = () => d.close(); }
  }
  const kv = (rows) => `<div class="qrv-kv">${rows.filter((r) => r[1] !== undefined).map(([l, v]) => `<span>${esc(l)}</span><b>${v === null || v === '' ? '—' : esc(v)}</b>`).join('')}</div>`;

  function body() {
    const c = cur; const L = c.lead;
    if (tab === 'overview') {
      return `${kv([['Customer', L.customer], ['Contact', L.contact], ['Phone', L.phone], ['City', [L.city, L.state].filter(Boolean).join(', ')], ['Product', L.product], ['Source', L.source], ['Status', L.status], ['Sales Engineer', L.owner]])}
        <h3 class="sev-h3">Reassign Sales Engineer</h3>
        ${c.can_reassign ? (c.candidates.length ? `<form id="sevAssign" class="sev-form"><label class="qrv-lab" for="sevOwner">New Sales Engineer</label>
            <select id="sevOwner" required><option value="">Choose…</option>${c.candidates.map((p) => `<option value="${p.id}" ${p.current ? 'disabled' : ''}>${esc(p.name)}${p.branch ? ` · ${esc(p.branch)}` : ''} · ${p.open} open${p.current ? ' (current)' : ''}</option>`).join('')}</select>
            <div class="qrv-acts"><button type="submit" class="btn btn-primary">Reassign</button></div></form>` : '<p class="qrv-muted">No other active Sales Engineer in your area.</p>')
          : `<p class="qrv-muted">${['won', 'lost'].includes(String(L.status)) ? 'A closed enquiry is not reassigned.' : 'Reassigning needs the Lead assignment (Edit) right, set by the Super Admin.'}</p>`}`;
    }
    if (tab === 'quotation') {
      const q = c.final_quotation;
      if (!q) return '<p class="qrv-muted">No quotation yet for this enquiry.</p>';
      return `${kv([['Quotation', `${q.id} (v${q.version})`], ['Machine', q.item], ['Value incl. GST', inr(q.total)], ['Status', q.status], ['Approval', `${q.approval_status || 'not required'}${q.revised ? ' · revised by manager' : ''}`]])}
        <div class="qrv-acts"><button type="button" class="btn btn-ghost" data-q="${esc(q.id)}">View quotation</button>${window.tpIsQuoteManager && window.tpIsQuoteManager() ? `<button type="button" class="btn btn-primary" data-qe="${esc(q.id)}">Edit &amp; send back</button>` : ''}</div>
        ${c.quotations.length > 1 ? `<h3 class="sev-h3">All quotations</h3><table class="qrv-table"><tbody>${c.quotations.map((x) => `<tr><th scope="row">${esc(x.id)} <span class="qrv-muted">v${esc(x.version)}</span></th><td>${esc(x.item || '')}</td><td class="qrv-num">${esc(inr(x.total))}</td><td>${esc(x.status)}</td><td><button type="button" class="btn btn-ghost btn-sm" data-q="${esc(x.id)}">View</button></td></tr>`).join('')}</tbody></table>` : ''}`;
    }
    if (tab === 'technical') {
      const t = c.technical;
      if (!t.fields.length && !t.requirement.length) return '<p class="qrv-muted">The Sales Engineer has not recorded the machine requirement yet (Lead Actions → Machine requirement).</p>';
      return `${t.requirement.length ? `<h3 class="sev-h3">What the client asked for</h3>${kv(t.requirement.map((r) => [r.label, r.value]))}` : ''}
        ${t.fields.length ? `<h3 class="sev-h3">Technical details</h3>${kv(t.fields.map((r) => [r.label, r.value]))}` : ''}
        <p class="qrv-muted">Last updated ${esc(when(t.updated_at))}${t.status ? ` · ${esc(t.status)}` : ''}.</p>`;
    }
    if (tab === 'sites') {
      return `${c.sites.length ? `<table class="qrv-table"><thead><tr><th scope="col">Site</th><th scope="col">Address</th><th scope="col">Contact</th><th scope="col">Added</th></tr></thead><tbody>${c.sites.map((s) => `<tr><th scope="row">${esc(s.label)}<div class="qrv-muted">${esc(s.site_type_label)}</div></th><td>${esc(s.address)}${s.city || s.pincode ? `<div class="qrv-muted">${esc([s.city, s.pincode].filter(Boolean).join(' '))}</div>` : ''}${s.maps_link ? `<div><a href="${esc(s.maps_link)}" target="_blank" rel="noopener">Map</a></div>` : ''}</td><td>${esc(s.contact_name || '—')}${s.contact_phone ? `<div class="qrv-muted">${esc(s.contact_phone)}</div>` : ''}</td><td>${esc(s.created_by_name)}<div class="qrv-muted">${esc(when(s.created_at))}</div></td></tr>`).join('')}</tbody></table>` : '<p class="qrv-muted">No sites recorded for this customer yet.</p>'}
        <h3 class="sev-h3">Add customer site</h3>
        <form id="sevSite" class="sev-grid">
          <label>Type<select name="site_type">${Object.entries(c.site_types).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
          <label>Site name<input name="label" required minlength="2" maxlength="120" placeholder="e.g. Hosur plant"></label>
          <label class="sev-wide">Address<textarea name="address" required minlength="8" maxlength="600" rows="2" placeholder="Street, area, town"></textarea></label>
          <label>City<input name="city" maxlength="80"></label><label>PIN code<input name="pincode" inputmode="numeric" maxlength="6" pattern="[1-9][0-9]{5}"></label>
          <label>Contact person<input name="contact_name" maxlength="80"></label><label>Contact phone<input name="contact_phone" inputmode="tel" maxlength="14"></label>
          <label class="sev-wide">Google Maps link <span class="qrv-muted">(optional)</span><input name="maps_link" maxlength="400" placeholder="https://maps.app.goo.gl/..."></label>
          <div class="sev-wide qrv-acts"><button type="submit" class="btn btn-primary">Save site</button></div></form>`;
    }
    // visits
    return `${c.visits.length ? `<h3 class="sev-h3">Site visits</h3><table class="qrv-table"><tbody>${c.visits.map((v) => `<tr><th scope="row">${esc(v.type)}</th><td>${esc(v.date || '—')}</td><td>${esc(v.status || '')}</td><td>${esc(v.by)}</td><td>${esc(String(v.outcome || '').slice(0, 160))}</td></tr>`).join('')}</tbody></table>` : '<p class="qrv-muted">No site visit recorded yet.</p>'}
      <h3 class="sev-h3">Remarks</h3>
      ${c.remarks.length ? `<ul class="sev-remarks">${c.remarks.map((r) => `<li><b>${esc(r.kind_label)}</b> · ${esc(r.author_name)} · <span class="qrv-muted">${esc(when(r.created_at))}${r.visit_date ? ` · visit ${esc(r.visit_date)}` : ''}</span><div>${esc(r.remark)}</div></li>`).join('')}</ul>` : '<p class="qrv-muted">No remarks yet.</p>'}
      <form id="sevRemark" class="sev-grid">
        <label>Remark about<select name="kind">${Object.entries(c.remark_kinds).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
        <label>Visit date <span class="qrv-muted">(optional)</span><input type="date" name="visit_date" max="${today()}"></label>
        <label class="sev-wide">Remark<textarea name="remark" required minlength="5" maxlength="1500" rows="3" placeholder="e.g. Visit the plant before the quotation; check the line speed with the production manager"></textarea></label>
        <div class="sev-wide qrv-acts"><span class="qrv-muted">The Sales Engineer${cur && cur.lead && cur.lead.owner_id ? ` (${esc(cur.lead.owner)})` : ''} and the Branch Head are told.</span><span class="qrv-gap"></span><button type="submit" class="btn btn-primary">Save remark</button></div></form>`;
  }

  function render() {
    const d = dlg(); const L = cur.lead;
    d.innerHTML = `<header class="qrv-head"><div><h2 id="sevTitle">${esc(L.customer)} <span class="qrv-muted">${esc(L.id)}</span></h2><div class="qrv-muted">${esc(L.owner)} · ${esc(L.status)}</div></div><button type="button" class="qrv-x" data-close aria-label="Close">×</button></header>
      <div class="sev-tabs" role="tablist">${TABS.map(([k, l]) => `<button type="button" role="tab" class="sev-tab ${tab === k ? 'on' : ''}" aria-selected="${tab === k}" data-tab="${k}">${l}${k === 'sites' && cur.sites.length ? ` (${cur.sites.length})` : ''}${k === 'visits' && cur.remarks.length ? ` (${cur.remarks.length})` : ''}</button>`).join('')}</div>
      <div class="qrv-body">${flash ? `<p class="qrv-info" role="status">${esc(flash)}</p>` : ''}${body()}<p class="qrv-err" id="sevErr" role="alert"></p>
        <div class="qrv-acts"><button type="button" class="btn btn-ghost" id="sevOpenLead">Open full enquiry</button><span class="qrv-gap"></span><button type="button" class="btn btn-ghost" data-close>Close</button></div></div>`;
    flash = '';
    d.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => d.close(); });
    d.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; render(); }; });
    d.querySelector('#sevOpenLead').onclick = () => { d.close(); if (typeof window.openLeadActions === 'function') window.openLeadActions(L.id); else if (typeof window.gotoLead === 'function') window.gotoLead(L.id); };
    d.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => window.tpQuoteReview && window.tpQuoteReview(b.dataset.q, { onDone: () => reload(L.id), reloadAll: false }); });
    d.querySelectorAll('[data-qe]').forEach((b) => { b.onclick = () => window.tpQuoteReview && window.tpQuoteReview(b.dataset.qe, { edit: true, onDone: () => reload(L.id), reloadAll: false }); });
    const err = (m) => { const e = d.querySelector('#sevErr'); if (e) e.textContent = m || ''; };
    const submit = (sel, fn) => { const f = d.querySelector(sel); if (!f) return; f.onsubmit = async (ev) => { ev.preventDefault(); const btn = f.querySelector('[type=submit]'); btn.disabled = true; err(''); try { await fn(f); } catch (e) { err(e.message || 'Could not save'); btn.disabled = false; } }; };
    submit('#sevAssign', async () => {
      const id = d.querySelector('#sevOwner').value; if (!id) throw new Error('Choose the Sales Engineer');
      const p = cur.candidates.find((x) => String(x.id) === String(id));
      // 21 Dec 2026: a manual reassignment needs a written reason (owner rule, 18 Dec); without one the server refused it.
      const reason = prompt(`Reassign ${L.id} to ${p ? p.name : 'this Sales Engineer'}? They are told at once.\nReason (at least 5 characters):`);
      if (reason === null) { d.querySelector('#sevAssign [type=submit]').disabled = false; return; }
      if (reason.trim().length < 5) throw new Error('Write a reason of at least 5 characters to reassign.');
      await api(`/leads/${encodeURIComponent(L.id)}/assign`, { method: 'POST', body: { owner_id: Number(id), reason: reason.trim() } });
      flash = `Reassigned to ${p ? p.name : 'the new Sales Engineer'}.`; await reload(L.id); if (typeof opts.onChange === 'function') opts.onChange();
    });
    submit('#sevSite', async (f) => { const v = Object.fromEntries(new FormData(f).entries()); await api(`/sh-enquiry/${encodeURIComponent(L.id)}/sites`, { method: 'POST', body: v }); flash = 'Site saved.'; await reload(L.id); });
    submit('#sevRemark', async (f) => { const v = Object.fromEntries(new FormData(f).entries()); if (!v.visit_date) delete v.visit_date; const r = await api(`/sh-enquiry/${encodeURIComponent(L.id)}/remarks`, { method: 'POST', body: v }); flash = `Remark saved${r.told ? `; ${r.told} ${r.told === 1 ? 'person was' : 'people were'} told` : ''}.`; await reload(L.id); });
  }
  window.tpEnquiryView = open;
})();
