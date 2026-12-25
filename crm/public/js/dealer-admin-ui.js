/* Dealer portal administration (spec 2.18 s17, 4 Dec 2026) - internal staff only, view 'dealeradmin'.
 * Super Admin: More modules > Dealer portal admin, and the "Dealer portal admin" button on the Dealers screen.
 * Sections: Dealers (performance, open queues), Duplicate checks, Profile changes, Messages, Spare parts,
 * Announcements, Settings (portal permissions + MFA, Super Admin). A dealer page has logins (create / reset / enable /
 * disable), per-dealer permissions, territory / category, record shares, enquiries and the activity log.
 * Every action is re-checked by /api/dealer-admin (services/dealer-admin.js). Loaded after app.js. */
(function () {
  'use strict';

  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN');
  const inr = (v) => (v == null ? '—' : `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`);
  const fmtDay = (v) => { if (!v) return '—'; const d = /^\d+$/.test(String(v)) ? new Date(Number(v)) : new Date(String(v)); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
  const fmtTime = (v) => { if (!v) return '—'; const d = new Date(Number(v)); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  const table = (head, rows, empty) => (rows.length ? `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : `<div class="prod-empty">${esc(empty || 'Nothing here.')}</div>`);
  const pill = (t, tone) => `<span class="prod-pill prod-p-${tone || 'slate'}">${esc(t)}</span>`;
  const btn = (act, id, label, tone) => `<button type="button" class="btn btn-${tone || 'ghost'} btn-sm" data-act="${act}" data-id="${esc(id)}">${esc(label)}</button>`;
  const field = (label, html, cls) => `<label class="prod-f ${cls || ''}"><span>${label}</span>${html}</label>`;
  const PERM_LABEL = { show_prices: 'Show quotation prices and PDFs', show_order_value: 'Show order value', show_transporter: 'Show transporter name', allow_service: 'Allow service requests', allow_spares: 'Allow spare parts requests', allow_quote_ack: 'Allow quotation acknowledgement',
    show_engineer_name: 'Show the assigned Sales Engineer name, designation and area', show_engineer_contact: 'Show the Sales Engineer official contact (business phone, work e-mail)', share_dispatch_docs: 'Share dispatch documents (LR / e-way bill) of dispatched orders - an e-way bill can show the invoice value', share_service_reports: 'Share service reports once the Service Manager has approved them', allow_export: 'Allow report downloads (CSV)', show_catalogue: 'Show the product catalogue',
    show_quotations: 'Show sent quotations', allow_quote_pdf: 'Allow quotation PDF download',
    allow_quote_request: 'Allow machine quotation requests', allow_spare_quote: 'Allow spare parts quotation requests', allow_warranty: 'Allow warranty claims', allow_amc: 'Allow AMC enquiries',
    show_approval_progress: 'Show approval progress', show_communications: 'Show communication history', allow_tech_docs: 'Allow technical documents and brochures',
    show_invoices: 'Show invoices (financial - full invoice amount, even when order value is off)', allow_invoice_pdf: 'Allow invoice copy download (financial)', show_payment_status: 'Show payment status (financial)', show_payment_amounts: 'Show received and outstanding amounts (financial)' };
  // 23 Dec 2026 (owner): authorised invoices show their full amount even when order value is hidden; warn the Super Admin.
  const INVOICE_WARN = '<p class="dla-warn" style="background:#fff7ed;border:1px solid #fdba74;color:#9a3412;border-radius:8px;padding:8px 10px;margin:0 0 10px;font-size:13px;flex-basis:100%;width:100%"><b>Warning:</b> Invoices and e-way bills are commercial documents: an invoice shows its full amount, and an e-way bill can show the invoice value, even when &quot;Show order value&quot; is off. Internal costs and margins are never shown to dealers.</p>';
  // 12 Dec 2026: every configuration change asks for a reason (kept in the audit log).
  const REASON = { name: 'reason', label: 'Reason for this change', type: 'textarea', required: true, max: 300 };
  const reasonBox = '<label class="prod-f prod-f-wide"><span>Reason for this change *</span><input type="text" name="reason" maxlength="300" required></label>';
  const SPARE_TONE = { submitted: 'amber', under_review: 'amber', stock_checked: 'blue', quoted: 'purple', approved: 'green', dispatched: 'teal', rejected: 'late', closed: 'slate' };
  const KIND_LABEL = { product_update: 'Product update', new_product: 'New product', technical: 'Technical update', campaign: 'Campaign', training: 'Training', circular: 'Circular', brochure: 'Brochure', promotion: 'Promotion' };

  let st = { tab: 'dealers', dealer: null }; let ov = null;
  const TABS = [['dealers', 'Dealers'], ['claims', 'Duplicate checks'], ['profile', 'Profile changes'], ['messages', 'Messages'], ['spares', 'Spare parts'], ['announcements', 'Announcements'], ['settings', 'Settings']];

  function ask(title, fields, intro, saveLabel) {
    return new Promise((resolve) => {
      const d = document.createElement('dialog'); d.className = 'fin-dialog dla-dialog'; d.setAttribute('aria-label', title);
      d.innerHTML = `<form method="dialog" class="prod-form"><h3 class="prod-h3">${esc(title)}</h3>${intro ? `<p class="prod-mute">${intro}</p>` : ''}
        ${fields.map((f) => field(esc(f.label) + (f.required ? ' *' : ''), f.type === 'select' ? `<select name="${f.name}" ${f.required ? 'required' : ''}>${(f.options || []).map(([v, l]) => `<option value="${esc(v)}" ${String(f.value) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`
          : f.type === 'textarea' ? `<textarea name="${f.name}" rows="${f.rows || 3}" ${f.required ? 'required' : ''} maxlength="${f.max || 2000}">${esc(f.value || '')}</textarea>`
            : f.type === 'file' ? `<input name="${f.name}" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.mp4,.webm">`
              : `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value == null ? '' : f.value)}" ${f.required ? 'required' : ''} maxlength="${f.max || 200}" ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''}>`, 'prod-f-wide')).join('')}
        <div class="prod-bar"><button value="ok" class="btn btn-primary btn-sm prod-btn-primary">${esc(saveLabel || 'Save')}</button><button value="cancel" formnovalidate class="btn btn-ghost btn-sm">Cancel</button></div></form>`;
      document.body.appendChild(d);
      d.addEventListener('close', () => {
        const ok = d.returnValue === 'ok'; const out = {};
        if (ok) { const fd = new FormData(d.querySelector('form')); for (const f of fields) out[f.name] = f.type === 'file' ? (fd.get(f.name) && fd.get(f.name).size ? fd.get(f.name) : null) : String(fd.get(f.name) == null ? '' : fd.get(f.name)).trim(); }
        d.remove(); resolve(ok ? out : null);
      });
      d.showModal(); const first = d.querySelector('input,select,textarea'); if (first) first.focus();
    });
  }
  function showOnce(title, html) {
    const d = document.createElement('dialog'); d.className = 'fin-dialog dla-dialog'; d.setAttribute('aria-label', title);
    d.innerHTML = `<form method="dialog"><h3 class="prod-h3">${esc(title)}</h3>${html}<div class="prod-bar"><button value="ok" class="btn btn-primary btn-sm">Done</button></div></form>`;
    document.body.appendChild(d); d.addEventListener('close', () => d.remove()); d.showModal();
  }
  function say(t, tone) { const el = document.getElementById('dlaStatus'); if (el) { el.className = t ? `prod-status prod-status-${tone === 'bad' ? 'error' : 'ok'}` : ''; el.textContent = t || ''; } }
  async function call(method, url, body, okMsg) {
    try { const r = await api(url, { method, body }); if (okMsg) say(okMsg); await render(); return r; } catch (e) { say(e.message || 'Could not save.', 'bad'); return null; }
  }

  function root() {
    const v = document.getElementById('view-dealeradmin'); if (!v) return null;
    if (!document.getElementById('dlaRoot')) v.innerHTML = '<div class="prod-root dla-root" id="dlaRoot"></div>';
    return document.getElementById('dlaRoot');
  }
  let seq = 0;
  async function render() {
    const r = root(); if (!r) return; const my = ++seq;
    let o; try { o = await api('/dealer-admin/overview'); } catch (e) { if (my === seq) r.innerHTML = `<div class="prod-status prod-status-error" role="alert">${esc(e.message || 'Not available')}</div>`; return; }
    if (my !== seq) return; ov = o;
    const q = ov.queues; const counts = { claims: q.claims, profile: q.profile, messages: q.messages, spares: q.spares };
    // 19 Dec 2026 (D-2): Sales Engineers, the service desk, AMC coordinators and Stores answer their own dealer messages.
    const tabs = TABS.filter(([k]) => (k === 'settings' ? ov.can.sa : k === 'spares' ? ov.can.spares : k === 'announcements' ? ov.can.announce : k === 'messages' ? ov.can.answer : k === 'claims' ? ov.can.claims : ov.can.manage));
    if (!tabs.length) { r.innerHTML = '<div class="prod-status prod-status-error" role="alert">Not available for your role.</div>'; return; }
    if (!tabs.some(([k]) => k === st.tab)) st.tab = tabs[0][0];
    if (!r.dataset.shell) {
      r.dataset.shell = '1';
      // 23 Dec 2026 (owner, Inside Sales Batch C, DEF-IS-22): Inside Sales sees this screen as its Dealer Desk (the two tabs
      // its rights allow: duplicate checks and dealer messages). Rights and actions are unchanged; only the heading differs.
      const desk = !!(typeof currentUser !== 'undefined' && currentUser && currentUser.tier === 'inside_sales' && !ov.can.manage);
      r.innerHTML = desk ? `<header class="prod-head"><div><h1>Dealer Desk</h1><p class="prod-sub">Dealer duplicate checks and dealer messages for your states. Every decision and answer is recorded.</p></div></header>`
        : `<header class="prod-head"><div><h1>Dealer portal admin</h1><p class="prod-sub">Dealer logins and permissions, duplicate checks, profile changes, dealer messages, spare parts requests and announcements. Dealer creation and approval stay on the Dealers screen.</p></div>
        <div class="prod-head-ctl"><button type="button" class="btn btn-ghost" id="dlaToDealers">Dealers screen</button></div></header>`;
      r.innerHTML += `<div id="dlaStatus" role="status" aria-live="polite"></div><nav class="prod-tabs" id="dlaTabs" aria-label="Dealer admin sections"></nav><section class="dla-pane" id="dlaPane"></section>`;
      const toDealers = document.getElementById('dlaToDealers'); if (toDealers) toDealers.onclick = () => document.querySelector('.nav-item[data-view="dealers"]')?.click();
    }
    const tabsEl = document.getElementById('dlaTabs');
    tabsEl.innerHTML = tabs.map(([k, l]) => `<button type="button" class="prod-tab ${st.tab === k && !st.dealer ? 'on' : ''}" data-tab="${k}">${esc(l)}${counts[k] ? ` <span class="prod-tab-n">${num(counts[k])}</span>` : ''}</button>`).join('');
    tabsEl.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { st.tab = b.dataset.tab; st.dealer = null; say(''); render(); }; });
    const pane = document.getElementById('dlaPane'); pane.innerHTML = '<div class="prod-empty">Loading…</div>';
    let html; try { html = st.dealer ? await dealerPage(st.dealer) : await (SECTIONS[st.tab])(); } catch (e) { if (my === seq) pane.innerHTML = `<div class="prod-status prod-status-error" role="alert">${esc(e.message || 'Could not load')}</div>`; return; }
    if (my !== seq) return; pane.innerHTML = html;
    pane.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => ACT[b.dataset.act](b.dataset.id, b); });
    pane.querySelector('#dlaFilter')?.addEventListener('input', (e) => { const s = e.target.value.trim().toLowerCase(); pane.querySelectorAll('tbody tr').forEach((tr) => { tr.hidden = s && !tr.textContent.toLowerCase().includes(s); }); });
    pane.querySelector('#dlaSettings')?.addEventListener('submit', (e) => { e.preventDefault(); const f = e.target; const defaults = {}; Object.keys(PERM_LABEL).forEach((k) => { defaults[k] = f.querySelector(`[name="${k}"]`).checked; }); const rules = { reminders_on: f.querySelector('[name="reminders_on"]').checked, remind_after_working_days: Number(f.querySelector('[name="remind_after_working_days"]').value), escalate_after_working_days: Number(f.querySelector('[name="escalate_after_working_days"]').value), repeat_guard_hours: Number(f.querySelector('[name="repeat_guard_hours"]').value) };
      call('PUT', '/dealer-admin/settings', { defaults, rules, mfa_required: f.querySelector('[name="mfa"]').checked, reason: f.querySelector('[name="reason"]').value.trim() }, 'Portal settings saved'); });
    pane.querySelector('#dlaPerms')?.addEventListener('submit', (e) => { e.preventDefault(); const f = e.target; const perms = {}; Object.keys(PERM_LABEL).forEach((k) => { const v = f.querySelector(`[name="${k}"]`).value; if (v !== '') perms[k] = v === '1'; }); call('PUT', '/dealer-admin/settings', { dealer_id: st.dealer, perms: Object.keys(perms).length ? perms : null, reason: f.querySelector('[name="reason"]').value.trim() }, 'Permissions saved for this dealer'); });
  }

  const SECTIONS = {
    async dealers() {
      const q = ov.queues;
      return `<div class="prod-kpis dla-kpis">${[['Dealers', ov.dealers.length, 'dealers'], ['Waiting for approval', q.pending_dealers, 'dealers'], ['Duplicate checks', q.claims, 'claims'], ['Profile changes', q.profile, 'profile'], ['Open dealer messages', q.messages, 'messages'], ['Open spare requests', q.spares, 'spares']]
        .map(([l, v, t]) => `<button type="button" class="prod-kpi prod-t-${v ? 'amber' : 'slate'}" data-act="tab" data-id="${t}"><span class="prod-kpi-b"><span class="prod-kpi-l">${esc(l)}</span><span class="prod-kpi-v">${num(v)}</span></span></button>`).join('')}</div>
        <div class="card"><div class="prod-filters"><label class="prod-search"><input type="search" id="dlaFilter" placeholder="Filter dealers" aria-label="Filter dealers"></label></div>
        ${table(['Dealer', 'State / territory', 'Status', 'Representative', 'Logins', 'Enquiries', 'Qualified', 'Quotations', 'Orders', ...(ov.show_value ? ['Sales value'] : []), 'Open service'],
          ov.dealers.map((d) => `<tr><th scope="row"><button type="button" class="prod-link" data-act="dealer" data-id="${esc(d.id)}">${esc(d.name)}</button><div class="prod-muted">${esc(d.id)} · ${esc(d.type)}${d.category ? ` · ${esc(d.category)}` : ''}</div></th>
            <td>${esc(d.state || '—')}${d.territory ? `<div class="prod-muted">${esc(d.territory)}</div>` : ''}</td><td>${pill(String(d.status).replace(/_/g, ' '), d.status === 'active' ? 'green' : d.status === 'pending_approval' ? 'amber' : 'late')}</td><td>${esc(d.representative || '—')}</td>
            <td>${num(d.logins)}</td><td>${num(d.enquiries)}</td><td>${num(d.qualified)}</td><td>${num(d.quotations)}</td><td>${num(d.orders)}</td>${ov.show_value ? `<td>${inr(d.sales_value)}</td>` : ''}<td>${num(d.open_service)}</td></tr>`), 'No dealers in your scope.')}</div>`;
    },
    async claims() {
      const r = await api('/dealer-admin/claims'); claimCan = new Map(r.rows.map((c) => [c.id, c.can || []]));
      // 19 Dec 2026 (D-3): Inside Sales verifies routine checks; a customer another dealer already has is a dispute for the State Head.
      const who = r.role === 'inside_sales' ? ' You verify routine checks; when another dealer already has the customer, escalate it: the State Head decides dealer ownership.' : r.role === 'state_head' ? ' These are dealer ownership disputes for your state: you decide them.' : '';
      return `<div class="card"><p class="prod-muted">A dealer sent a customer that matches an existing enquiry. The dealer was told only that it may already exist. Accept to link the existing enquiry to the dealer (or share it if another dealer already has it); reject to keep it as it is. Nothing is merged.${esc(who)}</p>
        ${table(['Check', 'Dealer', 'Sent by the dealer', 'Matches', 'Matched on', 'Status', ''], r.rows.map((c) => `<tr><th scope="row">${esc(c.id)}<div class="prod-muted">${esc(fmtDay(c.created_at))}</div></th><td>${esc(c.dealer)}</td>
          <td class="prod-wrap">${esc(c.payload.company)} · ${esc(c.payload.name)}<div class="prod-muted">${esc(c.payload.phone)} · ${esc(c.payload.city)} · ${esc(c.payload.product_category)}</div><div class="prod-muted">${esc(String(c.payload.description || '').slice(0, 160))}</div></td>
          <td class="prod-wrap">${c.matched ? `${esc(c.matched.id)} · ${esc(c.matched.company || c.matched.name)}<div class="prod-muted">${esc(c.matched.status)} · owner ${esc(c.matched.owner || '—')}${c.matched.other_dealer ? ` · dealer ${esc(c.matched.other_dealer)}` : ''}</div>` : '—'}</td>
          <td>${esc(String(c.matched_on || '').replace(/,/g, ', '))}</td><td>${pill(c.status === 'disputed' ? 'with State Head' : c.status, c.status === 'pending' ? 'amber' : c.status === 'disputed' ? 'purple' : c.status === 'accepted' ? 'green' : 'late')}${c.dispute_reason ? `<div class="prod-muted">Dispute: ${esc(c.dispute_reason)}</div>` : ''}${c.decision_note ? `<div class="prod-muted">${esc(c.decision_note)}</div>` : ''}</td>
          <td>${(c.can || []).length ? btn('claim', c.id, 'Decide', 'primary') : ''}</td></tr>`), 'No duplicate checks.')}</div>`;
    },
    async profile() {
      const r = await api('/dealer-admin/profile-requests');
      return `<div class="card">${table(['Dealer', 'Requested', 'Changes', 'Reason', 'Status', ''], r.rows.map((x) => `<tr><th scope="row">${esc(x.dealer)}<div class="prod-muted">by ${esc(x.requested_by_name || '—')}</div></th><td>${esc(fmtDay(x.created_at))}</td>
        <td class="prod-wrap">${Object.entries(x.changes).map(([k, v]) => `${esc(k.replace(/_/g, ' '))}: ${esc(v.old || '—')} → <b>${esc(v.new)}</b>`).join('<br>')}</td><td>${esc(x.reason || '—')}</td>
        <td>${pill(x.status, x.status === 'pending' ? 'amber' : x.status === 'approved' ? 'green' : 'late')}${x.decision_note ? `<div class="prod-muted">${esc(x.decision_note)}</div>` : ''}</td><td>${x.status === 'pending' && ov.can.approve ? btn('prof', x.id, 'Decide', 'primary') : ''}</td></tr>`), 'No profile change requests.')}</div>`;
    },
    async messages() {
      const r = await api('/dealer-admin/messages');
      return `<div class="card"><div class="prod-filters"><label class="prod-search"><input type="search" id="dlaFilter" placeholder="Filter messages" aria-label="Filter messages"></label>${r.can_ask ? btn('newmsg', '', 'Ask a dealer for information') : ''}</div>
        ${table(['When', 'Dealer', 'Record', 'Type', 'Message', 'Status', ''], r.rows.map((m) => `<tr><td class="prod-nowrap">${esc(fmtTime(m.created_at))}</td><td>${esc(m.dealer)}<div class="prod-muted">${m.from_dealer ? esc(m.author || '') : `Technopac · ${esc(m.author || '')}`}</div></td>
          <td>${esc(m.entity_type)} ${esc(m.entity_id || '')}</td><td>${esc(m.kind_label)}${m.topic_label ? `<div class="prod-muted">${esc(m.topic_label)}</div>` : ''}</td><td class="prod-wrap dlr-pre">${esc(m.body)}</td>
          <td>${pill(m.status, m.status === 'open' ? 'amber' : 'green')}${m.answered_by_name ? `<div class="prod-muted">${esc(m.answered_by_name)}</div>` : ''}</td><td>${m.from_dealer && m.status === 'open' ? btn('reply', m.id, 'Reply', 'primary') : ''}</td></tr>`), 'No dealer messages.')}</div>`;
    },
    async spares() {
      const r = await api('/dealer-admin/spares'); cacheSpares = r;
      return `<div class="card"><p class="prod-muted">Changing the status tells the dealer. No stock is reserved or issued here: use Purchase &amp; Stores for that.</p>
        ${table(['Request', 'Dealer', 'Customer', 'Part', 'Qty', 'Urgency', 'Status', ''], r.rows.map((x) => `<tr><th scope="row">${esc(x.id)}<div class="prod-muted">${esc(fmtDay(x.requested_at))}${x.related_ticket ? ` · ${esc(x.related_ticket)}` : ''}</div></th><td>${esc(x.dealer)}</td><td>${esc(x.customer || '—')}</td>
          <td class="prod-wrap">${esc(x.part_name || '—')}<div class="prod-muted">${esc(x.part_number || '')}${x.machine_serial ? ` · SN ${esc(x.machine_serial)}` : ''}</div></td><td>${num(x.quantity)}</td><td>${esc(x.urgency || 'normal')}</td>
          <td>${pill(x.status_label, SPARE_TONE[x.status])}${x.status_note ? `<div class="prod-muted">${esc(x.status_note)}</div>` : ''}</td><td>${!['closed'].includes(x.status) ? btn('spare', x.id, 'Update', 'primary') : ''}</td></tr>`), 'No spare parts requests from dealers.')}</div>`;
    },
    async announcements() {
      const r = await api('/dealer-admin/announcements');
      return `<div class="card"><div class="prod-bar">${btn('ann', '', 'New announcement', 'primary')}</div>
        ${table(['Title', 'Type', 'Audience', 'Status', 'Published', ''], r.rows.map((a) => `<tr><th scope="row">${esc(a.title)}<div class="prod-muted">${esc(String(a.body).slice(0, 120))}</div></th><td>${esc(KIND_LABEL[a.kind] || a.kind)}</td>
          <td>${a.target.all ? 'All dealers' : esc([...(a.target.states || []), ...(a.target.territories || []), ...(a.target.categories || []), ...(a.target.dealer_ids || [])].join(', '))}<div class="prod-muted">${num(a.audience)} active dealer(s)</div></td>
          <td>${pill(a.status, a.status === 'published' ? 'green' : a.status === 'draft' ? 'amber' : 'slate')}</td><td>${esc(fmtDay(a.publish_at || a.created_at))}${a.expires_at ? `<div class="prod-muted">until ${esc(fmtDay(a.expires_at))}</div>` : ''}</td>
          <td>${btn('ann', a.id, 'Edit')}${a.status === 'published' ? btn('withdraw', a.id, 'Withdraw') : ''}</td></tr>`), 'No announcements yet.')}</div>`;
    },
    async settings() {
      const ps = ov.portal_settings || { defaults: {}, mfa_required: false }; const def = ps.defaults;
      return `<form class="card prod-form" id="dlaSettings"><h3 class="prod-h3">Portal defaults for every dealer</h3><p class="prod-muted">A dealer page can override these for one dealer. Dealers never see cost, margin, internal notes or other dealers' records, whatever is set here.</p>
        ${INVOICE_WARN}
        ${Object.entries(PERM_LABEL).map(([k, l]) => `<label class="dla-check"><input type="checkbox" name="${k}" ${def[k] ? 'checked' : ''}> ${esc(l)}</label>`).join('')}
        <label class="dla-check"><input type="checkbox" name="mfa" ${ps.mfa_required ? 'checked' : ''}> Require a sign-in code (MFA) for every dealer login</label>
        <h3 class="prod-h3" style="grid-column:1 / -1;flex-basis:100%;width:100%">Reminders and repeat entries</h3><p class="prod-muted" style="grid-column:1 / -1;flex-basis:100%;width:100%">Unanswered dealer messages, duplicate checks, profile changes and quotation requests: one reminder to the responsible person, then one escalation to their supervisor. Working days skip Sundays and company holidays. Nothing more is sent once the item is answered or decided.</p>
        <label class="dla-check"><input type="checkbox" name="reminders_on" ${(ps.rules || {}).reminders_on !== false ? 'checked' : ''}> Send reminders and escalations</label>
        ${field('Reminder after (working days)', `<input type="number" name="remind_after_working_days" min="1" max="10" step="1" value="${esc((ps.rules || {}).remind_after_working_days || 1)}">`)}
        ${field('Escalation after (working days)', `<input type="number" name="escalate_after_working_days" min="2" max="15" step="1" value="${esc((ps.rules || {}).escalate_after_working_days || 2)}">`)}
        ${field('Same customer and machine again within (hours) is refused as a double entry', `<input type="number" name="repeat_guard_hours" min="1" max="168" step="1" value="${esc((ps.rules || {}).repeat_guard_hours || 24)}">`)}
        ${reasonBox}<div class="prod-bar"><button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Save settings</button></div></form>`;
    },
  };
  let cacheSpares = null; let claimCan = new Map();

  async function dealerPage(id) {
    const d = await api(`/dealer-admin/dealers/${encodeURIComponent(id)}`); const dl = d.dealer; const sa = ov.can.sa; const pf = d.performance;
    const ovr = d.perm_overrides || {};
    return `<button type="button" class="prod-backlink" data-act="back" data-id="">‹ All dealers</button>
      <div class="card"><h2>${esc(dl.name)} ${pill(String(dl.status).replace(/_/g, ' '), dl.status === 'active' ? 'green' : 'amber')}</h2>
        <div class="dla-grid"><dl class="prod-kv"><dt>Dealer ID</dt><dd>${esc(dl.id)}</dd><dt>Registered name</dt><dd>${esc(dl.legal_name || '—')}</dd><dt>Type</dt><dd>${esc(dl.type)}</dd><dt>Category</dt><dd>${esc(dl.category || '—')}</dd><dt>Territory</dt><dd>${esc(dl.territory || '—')}</dd>
          <dt>City / state</dt><dd>${esc([dl.city, dl.state].filter(Boolean).join(', ') || '—')}</dd><dt>Contact</dt><dd>${esc(dl.contact_person || '—')} · ${esc(dl.phone || '')} · ${esc(dl.email || '')}</dd><dt>GST</dt><dd>${esc(dl.gst_number || '—')}</dd></dl>
          <dl class="prod-kv"><dt>Enquiries</dt><dd>${num(pf.enquiries)}</dd><dt>Qualified</dt><dd>${num(pf.qualified)}</dd><dt>Quotations</dt><dd>${num(pf.quotations)}</dd><dt>Orders</dt><dd>${num(pf.orders)} <span class="prod-muted">of ${num(pf.enquiries)} enquiries</span></dd>${pf.sales_value != null ? `<dt>Sales value</dt><dd>${inr(pf.sales_value)}</dd>` : ''}<dt>Open service</dt><dd>${num(pf.open_service)}</dd></dl></div>
        <div class="prod-bar">${btn('fields', dl.id, 'Edit territory / category / name')}</div></div>
      <div class="card"><h3 class="prod-h3">Portal logins</h3>${table(['Name', 'Email', 'Role', 'Status', 'Must change password', 'MFA', ''], d.logins.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${esc(u.tier === 'dealer_partner' ? 'Dealer partner' : 'Dealer')}</td>
        <td>${pill(u.is_active ? 'active' : 'disabled', u.is_active ? 'green' : 'late')}</td><td>${u.must_change_password ? 'Yes' : 'No'}</td><td>${u.mfa_required ? 'On' : 'Off'}</td>
        <td>${sa ? `${btn('reset', u.id, 'Reset access')}${u.is_active ? btn('disable', u.id, 'Disable') : btn('enable', u.id, 'Enable')}` : ''}</td></tr>`), 'No portal login yet.')}
        ${sa ? `<div class="prod-bar">${btn('newlogin', dl.id, 'Create a portal login', 'primary')}</div>` : '<p class="prod-muted">Only the Super Admin creates or changes dealer logins.</p>'}</div>
      ${sa ? `<form class="card prod-form" id="dlaPerms"><h3 class="prod-h3">Permissions for this dealer</h3><p class="prod-muted">"Default" follows the portal settings.</p>
        ${INVOICE_WARN}
        ${Object.entries(PERM_LABEL).map(([k, l]) => field(esc(l), `<select name="${k}"><option value="">Default (${(ov.portal_settings || { defaults: {} }).defaults[k] ? 'yes' : 'no'})</option><option value="1" ${ovr[k] === true ? 'selected' : ''}>Yes</option><option value="0" ${ovr[k] === false ? 'selected' : ''}>No</option></select>`)).join('')}
        ${reasonBox}<div class="prod-bar"><button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Save permissions</button></div></form>` : ''}
      <div class="card"><h3 class="prod-h3">Enquiries the dealer sees</h3>${table(['Enquiry', 'Customer', 'City', 'Status (dealer view)', 'Registered', ''], d.enquiries.map((l) => `<tr><td>${esc(l.id)}</td><td>${esc(l.company || l.name)}</td><td>${esc(l.city || '—')}</td><td>${esc(l.stage)}</td><td>${esc(fmtDay(l.created_at))}</td>
        <td>${l.shared ? `${pill('shared', 'purple')} ${sa ? btn('unshare', l.id, 'Remove share') : ''}` : ''}</td></tr>`), 'No enquiries.')}
        ${sa ? `<div class="prod-bar">${btn('share', dl.id, 'Share another enquiry with this dealer')}</div>` : ''}</div>
      <div class="card"><h3 class="prod-h3">Files from the dealer</h3>${table(['File', 'On', 'Uploaded', 'By'], (d.uploads || []).map((f) => `<tr><td><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.original_name)}</a>${f.category ? ` <span class="prod-muted">(${esc(f.category)})</span>` : ''}</td><td>${esc(f.entity_type === 'general' ? 'General' : `${f.entity_type} ${f.entity_id || ''}`)}</td><td class="prod-nowrap">${esc(fmtTime(f.uploaded_at))}</td><td>${esc(f.uploaded_by_name || '')}</td></tr>`), 'No files uploaded by the dealer.')}
        <p class="prod-muted">Files on an enquiry, order, customer, service or spare request also appear on that enquiry's Documents tab (From the dealer).</p></div>
      <div class="card"><h3 class="prod-h3">Activity log</h3>${table(['When', 'Who', 'Action', 'Record'], d.activity.map((a) => `<tr><td class="prod-nowrap">${esc(fmtTime(a.created_at))}</td><td>${esc(a.user)}</td><td>${esc(String(a.action).replace(/_/g, ' '))}</td><td>${esc(a.entity_type)} ${esc(a.entity_id || '')}</td></tr>`), 'No activity yet.')}</div>`;
  }

  const ACT = {
    tab: (t) => { st.tab = t; st.dealer = null; render(); },
    dealer: (id) => { st.dealer = id; say(''); render(); window.scrollTo(0, 0); },
    back: () => { st.dealer = null; render(); },
    claim: async (id) => { const can = claimCan.get(id) || []; const opts = [['accept', 'Accept: link the existing enquiry to this dealer'], ['reject', 'Reject: the enquiry stays as it is'], ['escalate', 'Escalate to the State Head: dealer ownership is disputed']].filter(([k]) => can.includes(k));
      const v = await ask(`Duplicate check ${id}`, [{ name: 'decision', label: 'Decision', type: 'select', required: true, options: opts }, { name: 'note', label: 'Note (for the dealer; for an escalation, the reason for the State Head)', type: 'textarea', required: true }], 'An accept or reject note is shown to the dealer. An escalation reason stays inside Technopac.'); if (v) await call('POST', `/dealer-admin/claims/${encodeURIComponent(id)}/decide`, v, 'Decision saved; the dealer was told'); },
    prof: async (id) => { const v = await ask('Profile change request', [{ name: 'decision', label: 'Decision', type: 'select', required: true, options: [['approve', 'Approve and apply'], ['reject', 'Reject']] }, { name: 'note', label: 'Note (needed to reject)', type: 'textarea' }]); if (v) await call('POST', `/dealer-admin/profile-requests/${id}/decide`, v, 'Decision saved; the dealer was told'); },
    reply: async (id) => { const v = await ask('Reply to the dealer', [{ name: 'body', label: 'Reply', type: 'textarea', required: true }], 'The dealer sees this on the record and gets a notification.', 'Send'); if (v) await call('POST', '/dealer-admin/messages', { parent_id: Number(id), body: v.body }, 'Reply sent'); },
    newmsg: async () => { const v = await ask('Ask a dealer for information', [{ name: 'dealer_id', label: 'Dealer', type: 'select', required: true, options: ov.dealers.map((d) => [d.id, `${d.name} (${d.id})`]) }, { name: 'entity_type', label: 'About', type: 'select', required: true, options: [['general', 'General'], ['enquiry', 'An enquiry'], ['order', 'An order'], ['service', 'A service request'], ['spare', 'A spare parts request']] }, { name: 'entity_id', label: 'Record reference (if any)', max: 40 }, { name: 'body', label: 'What do you need', type: 'textarea', required: true }], '', 'Send'); if (v) await call('POST', '/dealer-admin/messages', { ...v, kind: 'info_request' }, 'Sent to the dealer'); },
    spare: async (id) => { const x = (cacheSpares.rows || []).find((y) => y.id === id); const v = await ask(`Spare parts request ${id}`, [{ name: 'status', label: 'New status', type: 'select', required: true, value: x && x.status, options: Object.entries(cacheSpares.statuses).filter(([k]) => k !== 'submitted') }, { name: 'note', label: 'Note for the dealer (needed for "quotation prepared" and "not possible")', type: 'textarea' }]); if (v) await call('POST', `/dealer-admin/spares/${encodeURIComponent(id)}/status`, v, 'Status updated; the dealer was told'); },
    ann: async (id) => {
      const cur = id ? (await api('/dealer-admin/announcements')).rows.find((a) => String(a.id) === String(id)) : null; const t = (cur && cur.target) || { all: true };
      const v = await ask(cur ? 'Edit announcement' : 'New announcement', [{ name: 'title', label: 'Title', required: true, value: cur && cur.title, max: 160 }, { name: 'kind', label: 'Type', type: 'select', value: cur ? cur.kind : 'circular', options: Object.entries(KIND_LABEL) },
        { name: 'body', label: 'Text', type: 'textarea', required: true, rows: 5, value: cur && cur.body, max: 5000 }, { name: 'audience', label: 'Who sees it', type: 'select', value: t.all ? 'all' : 'some', options: [['all', 'All active dealers'], ['some', 'Only the states / territories / categories / dealers below']] },
        { name: 'states', label: 'States (comma separated)', value: (t.states || []).join(', ') }, { name: 'territories', label: 'Territories', value: (t.territories || []).join(', ') }, { name: 'categories', label: 'Dealer categories', value: (t.categories || []).join(', ') }, { name: 'dealer_ids', label: 'Dealer IDs', value: (t.dealer_ids || []).join(', ') },
        { name: 'status', label: 'Status', type: 'select', value: cur ? cur.status : 'published', options: [['published', 'Published'], ['draft', 'Draft']] }, { name: 'expires_at', label: 'Show until (optional)', type: 'date' }, { name: 'file', label: 'Attachment (PDF, image or video, optional)', type: 'file' }], 'Dealers who can see it get a notification when it is published.', cur ? 'Save' : 'Publish');
      if (!v) return;
      const f = new FormData(); for (const [k, val] of Object.entries(v)) { if (k === 'file') { if (val) f.append('file', val); } else if (val !== '') f.append(k, val); }
      if (v.audience === 'some') f.append('target', JSON.stringify({ states: v.states.split(',').map((s) => s.trim()).filter(Boolean), territories: v.territories.split(',').map((s) => s.trim()).filter(Boolean), categories: v.categories.split(',').map((s) => s.trim()).filter(Boolean), dealer_ids: v.dealer_ids.split(',').map((s) => s.trim()).filter(Boolean) }));
      await call(cur ? 'PUT' : 'POST', cur ? `/dealer-admin/announcements/${cur.id}` : '/dealer-admin/announcements', f, cur ? 'Announcement saved' : 'Announcement published');
    },
    withdraw: async (id) => { if (!window.confirm('Withdraw this announcement? Dealers will no longer see it.')) return; const f = new FormData(); f.append('status', 'withdrawn'); await call('PUT', `/dealer-admin/announcements/${id}`, f, 'Announcement withdrawn'); },
    fields: async (id) => { const dl = ov.dealers.find((d) => d.id === id) || {}; const v = await ask('Dealer details', [{ name: 'legal_name', label: 'Registered business name', max: 160 }, { name: 'city', label: 'City', max: 60 }, { name: 'territory', label: 'Territory', value: dl.territory, max: 80 }, { name: 'category', label: 'Category (e.g. Gold, Silver, Service partner)', value: dl.category, max: 40 }, REASON], 'Empty fields are left as they are.'); if (v) { const body = Object.fromEntries(Object.entries(v).filter(([, x]) => x)); if (Object.keys(body).length > 1) await call('PATCH', `/dealer-admin/dealers/${encodeURIComponent(id)}`, body, 'Dealer details saved'); } },
    newlogin: async (id) => {
      const v = await ask('Create a portal login', [{ name: 'name', label: 'Person name', required: true, max: 100 }, { name: 'email', label: 'Login email', type: 'email', required: true, max: 120 }, { name: 'tier', label: 'Role', type: 'select', options: [['dealer', 'Dealer'], ['dealer_partner', 'Dealer partner']] }, REASON], 'A temporary password is shown once; the dealer must change it at first sign-in.', 'Create');
      if (!v) return; try { const r = await api(`/dealer-admin/dealers/${encodeURIComponent(id)}/logins`, { method: 'POST', body: v }); showOnce('Login created', `<p>Email: <b>${esc(r.email)}</b><br>Temporary password: <code class="dla-pw">${esc(r.temporary_password)}</code></p><p class="prod-mute">${esc(r.note)}</p>`); await render(); } catch (e) { say(e.message, 'bad'); }
    },
    reset: async (uid) => { const v = await ask('Reset this login', [REASON], 'Its sessions end and a new temporary password is created.', 'Reset'); if (!v) return; try { const r = await api(`/dealer-admin/dealers/${encodeURIComponent(st.dealer)}/logins/${uid}/reset`, { method: 'POST', body: v }); showOnce('Access reset', `<p>New temporary password: <code class="dla-pw">${esc(r.temporary_password)}</code></p><p class="prod-mute">Give it to the dealer once; they must change it at sign-in.</p>`); await render(); } catch (e) { say(e.message, 'bad'); } },
    disable: async (uid) => { const v = await ask('Disable this login', [REASON], 'It is signed out at once.', 'Disable'); if (v) await call('POST', `/dealer-admin/dealers/${encodeURIComponent(st.dealer)}/logins/${uid}/disable`, v, 'Login disabled'); },
    enable: async (uid) => { const v = await ask('Enable this login', [REASON], '', 'Enable'); if (v) await call('POST', `/dealer-admin/dealers/${encodeURIComponent(st.dealer)}/logins/${uid}/enable`, v, 'Login enabled'); },
    share: async (id) => { const v = await ask('Share an enquiry with this dealer', [{ name: 'lead_id', label: 'Enquiry ID (e.g. ENQ-0123)', required: true, max: 40 }, { name: 'reason', label: 'Reason (company-authorised sharing)', type: 'textarea', required: true }], 'The dealer will see this enquiry and its quotations / orders, as for its own.', 'Share'); if (v) await call('POST', `/dealer-admin/dealers/${encodeURIComponent(id)}/shares`, v, 'Enquiry shared'); },
    unshare: async (leadId) => { const v = await ask('Stop sharing this enquiry with the dealer', [REASON], '', 'Stop sharing'); if (v) await call('POST', `/dealer-admin/dealers/${encodeURIComponent(st.dealer)}/shares`, { lead_id: leadId, remove: true, reason: v.reason }, 'Share removed'); },
  };

  function addDealersButton() {
    const top = document.querySelector('#view-dealers .topbar'); if (!top || document.getElementById('dlaOpenBtn')) return;
    // The server decides (Super Admin or Dealer management edit); the button is offered to the management roles only.
    if (typeof currentUser === 'undefined' || !currentUser || !['super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager', 'marketing_manager'].includes(currentUser.tier)) return;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'dlaOpenBtn'; b.className = 'btn btn-ghost'; b.textContent = 'Dealer portal admin';
    b.title = 'Dealer logins, permissions, duplicate checks, profile changes, messages, spare parts, announcements';
    b.onclick = () => { const n = document.querySelector('.nav-item[data-view="dealeradmin"]'); if (n) n.click(); };
    const nb = document.getElementById('newDealerBtn'); if (nb) nb.before(b); else top.appendChild(b);
  }
  // Purchase & Stores answer dealer spare parts requests: a button on their Spare Parts screen opens that queue.
  function addSparesButton() {
    const top = document.querySelector('#view-spares .topbar > div:last-child'); if (!top || document.getElementById('dlaSparesBtn')) return;
    if (typeof currentUser === 'undefined' || !currentUser || !['purchase_stores', 'super_admin'].includes(currentUser.tier)) return;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'dlaSparesBtn'; b.className = 'btn btn-ghost'; b.textContent = 'Dealer spare requests';
    b.title = 'Spare parts requests sent by dealers: update the status, the dealer is told';
    b.onclick = () => { st.tab = 'spares'; st.dealer = null; const n = document.querySelector('.nav-item[data-view="dealeradmin"]'); if (n) n.click(); };
    top.prepend(b);
  }
  // 23 Dec 2026 (owner): a permanent way into Dealer messages for every team that answers dealers, inside the screen the
  // header bell already opens (Alerts); no new menu item. The count is what waits for this person (GET my-waiting).
  const ANSWER_TIERS = ['sales_engineer', 'support', 'service_manager', 'amc_coordinator', 'purchase_stores', 'inside_sales', 'production', 'accounts'];
  function addMessagesButton() {
    const top = document.querySelector('#view-alerts .topbar'); if (!top) return;
    if (typeof currentUser === 'undefined' || !currentUser || !ANSWER_TIERS.includes(currentUser.tier)) return;
    let b = document.getElementById('dlaMsgBtn');
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.id = 'dlaMsgBtn'; b.className = 'btn btn-ghost'; b.style.marginLeft = 'auto'; b.textContent = 'Dealer messages';
      b.title = 'Messages and requests from dealers that your team answers';
      b.onclick = () => window.dealerAdminOpen('messages');
      top.style.display = 'flex'; top.style.alignItems = 'center'; top.appendChild(b);
    }
    api('/dealer-admin/my-waiting').then((r) => { const n = ((r && r.items) || []).length; b.textContent = n ? `Dealer messages (${n} waiting)` : 'Dealer messages'; }).catch(() => {});
  }
  function watch(viewId, fn) {
    const v = document.getElementById(viewId); if (!v || v.dataset.dlaWatch) return; v.dataset.dlaWatch = '1';
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) fn(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) fn();
  }
  function init() {
    watch('view-dealeradmin', () => { if (typeof currentUser !== 'undefined' && currentUser) render(); });
    watch('view-dealers', addDealersButton);
    watch('view-spares', addSparesButton);
    watch('view-alerts', addMessagesButton);
  }
  // 12 Dec 2026: the Super Admin Control Centre (panel 2.18) opens this screen at a tab or straight at one dealer.
  window.dealerAdminOpen = (tab, dealerId) => {
    if (tab && TABS.some(([k]) => k === tab)) st.tab = tab;
    st.dealer = dealerId || null;
    const n = document.querySelector('.nav-item[data-view="dealeradmin"]'); if (n) n.click();
    const v = document.getElementById('view-dealeradmin');
    // 19 Dec 2026 (D-2): roles without the menu item (Sales Engineer, service desk, AMC, Stores) open it from the bell.
    if (v && !v.classList.contains('active')) { document.querySelectorAll('.view.active').forEach((x) => x.classList.remove('active')); v.classList.add('active'); return; }
    if (v && v.classList.contains('active')) render();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
