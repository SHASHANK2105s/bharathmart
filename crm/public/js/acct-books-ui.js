/* Accounts books (spec 2.14, 25 Oct 2026): adds tabs to the Accounts panel (acct-ui.js) for the Accounts team -
 * Receivables (the existing queues), Invoices, Credit notes & refunds, Supplier bills, Reports and Billing settings.
 * Data: /api/accounts-panel/{invoices,adjustments,payables,reports,settings}. Invoice values come from the order or its
 * approved quotation only; approvals never by the requester. Other roles see no change. Loaded after acct-ui.js. */
(function () {
  'use strict';

  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  // 24 Nov 2026: the Super Admin gets the same Accounts panel (control over receivables, verification, books).
  const isAccounts = () => { const u = me(); return !!u && (u.tier === 'accounts' || u.tier === 'super_admin'); };
  const inr = (v) => `₹${(Number(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  const fmtDay = (v) => { if (!v) return '—'; const d = /^\d+$/.test(String(v)) ? new Date(Number(v)) : new Date(String(v)); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
  const today = () => new Date().toISOString().slice(0, 10);
  // 24 Nov 2026: Tally export moved here from the old full Accounts screen (one place for the Accounts team's work).
  const TABS = [['receivables', 'Receivables'], ['invoices', 'Invoices'], ['adjust', 'Credit notes & refunds'], ['bills', 'Supplier bills'], ['tally', 'Tally export'], ['reports', 'Reports'], ['settings', 'Billing settings']];
  let tab = 'receivables'; let busy = false;

  const field = (label, html, cls) => `<label class="prod-f ${cls || ''}"><span>${label}</span>${html}</label>`;
  const table = (head, rows, empty) => (rows.length ? `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : `<div class="prod-empty">${esc(empty)}</div>`);
  const pill = (t, tone) => `<span class="prod-pill prod-p-${tone}">${esc(t)}</span>`;

  function inject() {
    const r = document.getElementById('acctRoot');
    if (!r || !isAccounts() || document.getElementById('acctBooksTabs')) return;
    const status = document.getElementById('acctStatus');
    const tabs = document.createElement('div'); tabs.id = 'acctBooksTabs'; tabs.className = 'prod-tabs acct-books-tabs'; tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Accounts sections');
    status.parentNode.insertBefore(tabs, status.nextSibling);
    const pane = document.createElement('section'); pane.id = 'acctBooks'; pane.className = 'card prod-pane acct-books'; pane.setAttribute('role', 'tabpanel'); pane.hidden = true;
    r.appendChild(pane);
    renderTabs();
  }
  function renderTabs() {
    const t = document.getElementById('acctBooksTabs'); if (!t) return;
    t.innerHTML = TABS.map(([k, l]) => `<button type="button" role="tab" id="acctBk-${k}" aria-selected="${tab === k}" class="prod-tab ${tab === k ? 'on' : ''}" data-bk="${k}">${esc(l)}</button>`).join('');
    t.querySelectorAll('[data-bk]').forEach((b) => b.addEventListener('click', () => go(b.dataset.bk)));
  }
  function go(k) {
    tab = k; renderTabs();
    const r = document.getElementById('acctRoot'); const pane = document.getElementById('acctBooks');
    r.classList.toggle('acct-books-on', k !== 'receivables'); pane.hidden = k === 'receivables';
    pane.setAttribute('aria-labelledby', `acctBk-${k}`);
    if (k !== 'receivables') load();
  }
  const err = (m) => { const e = document.getElementById('acctBkErr'); if (e) e.textContent = m || ''; };
  async function act(path, opts, ok) {
    err('');
    try { const out = await api(path, opts); if (ok && typeof toast === 'function') toast(ok, 'ok'); await load(); return out || true; }
    catch (e) { err(e.message || 'Could not save.'); return null; }
  }
  async function load() {
    if (busy) return; busy = true;
    const pane = document.getElementById('acctBooks');
    try {
      const url = { invoices: '/accounts-panel/invoices', adjust: '/accounts-panel/adjustments', bills: '/accounts-panel/payables', tally: '/export/tally/status', reports: '/accounts-panel/reports', settings: '/accounts-panel/settings' }[tab];
      const [d, extra] = await Promise.all([api(url), tab === 'adjust' ? api('/accounts-panel/invoices') : Promise.resolve(null)]);
      pane.innerHTML = ({ invoices: invoicesPane, adjust: adjustPane, bills: billsPane, tally: tallyPane, reports: reportsPane, settings: settingsPane })[tab](d, extra) + '<div class="prod-err" id="acctBkErr" role="alert"></div>';
      wire(d, extra);
    } catch (e) { pane.innerHTML = `<div class="prod-empty">${esc(e.message || 'Could not load.')}</div>`; }
    finally { busy = false; }
  }

  // Tally export: download the XML files for TallyPrime, then mark them as imported so they are not sent twice.
  let tallyQ = { date_from: '', date_to: '', unexported_only: '1' };
  function tallyPane(d) {
    const qs = new URLSearchParams(Object.entries(tallyQ).filter(([, x]) => x)).toString();
    const dl = (file, label, hint) => `<a class="prod-act acct-tally-dl" href="/api/export/tally/${file}.xml${qs ? `?${qs}` : ''}" download>${esc(label)}</a><span class="acct-muted acct-tally-h">${esc(hint)}</span>`;
    const pending = d.unexported_orders + d.unexported_payments;
    return `<h2 class="prod-h2">Tally export</h2>
      <p class="acct-muted">Not yet in Tally: <b>${d.unexported_orders}</b> of ${d.total_orders} orders and <b>${d.unexported_payments}</b> of ${d.total_payments} receipts.</p>
      <form class="prod-form acct-tally-f" id="acctTallyForm">
        ${field('From', `<input type="date" id="tlFrom" value="${esc(tallyQ.date_from)}">`)}${field('To', `<input type="date" id="tlTo" value="${esc(tallyQ.date_to)}">`)}
        <label class="acct-tally-chk"><input type="checkbox" id="tlOnly" ${tallyQ.unexported_only ? 'checked' : ''}> Only what is not yet in Tally</label>
        <button type="submit" class="prod-act">Apply</button></form>
      <div class="acct-tally-grid">
        ${dl('combined', 'Full package (.xml)', 'customers + sales + receipts in one file (recommended)')}
        ${dl('sales', 'Sales invoices (.xml)', 'orders as sales vouchers with GST')}
        ${dl('receipts', 'Receipts (.xml)', 'payments received')}
        ${dl('masters', 'Customer ledgers (.xml)', 'new customers as Sundry Debtors')}
      </div>
      <p class="acct-muted">Import the file in TallyPrime (Gateway → Import → Vouchers / Masters). When the import worked, mark it here:</p>
      <button type="button" class="prod-act prod-act-ok" id="tlMark" ${pending ? '' : 'disabled'}>Mark ${d.unexported_orders} orders and ${d.unexported_payments} receipts as imported into Tally</button>`;
  }

  function invoicesPane(d) {
    const s = d.settings;
    return `${s.complete ? '' : `<p class="prod-warn">Invoices cannot be issued until the billing settings are complete (${esc(s.missing.join(', '))}). <button type="button" class="prod-link" data-goto="settings">Open Billing settings</button></p>`}
      <h3>Ready to invoice <span class="prod-count">${d.billable.length}</span></h3>
      ${table(['Order', 'Customer', 'Taxable value', 'GST', 'Total', 'HSN / SAC', ''], d.billable.map((o) => `<tr><th scope="row">${esc(o.order_id)}<div class="prod-muted">${esc(fmtDay(o.order_date))} · ${esc(o.item || '')}</div></th><td>${esc(o.customer)}<div class="prod-muted">${esc(o.state || '')}${o.gstin ? ` · ${esc(o.gstin)}` : ''}</div></td>
        ${o.basis ? `<td class="prod-nowrap">${inr(o.basis.taxable)}<div class="prod-muted">from ${esc(o.basis.source)}</div></td><td class="prod-nowrap">${inr(o.basis.gst)} <span class="prod-muted">(${esc(o.basis.gst_pct)}%)</span></td><td class="prod-nowrap"><b>${inr(o.basis.total)}</b></td>
          <td><input type="text" class="prod-stage-in acct-hsn" id="hsn-${esc(o.order_id)}" value="${esc(o.basis.hsn || '')}" maxlength="8" inputmode="numeric" aria-label="HSN or SAC for ${esc(o.order_id)}" placeholder="e.g. 8422"></td>
          <td>${s.complete ? `<button type="button" class="prod-act prod-act-ok" data-issue="${esc(o.order_id)}">Issue invoice</button>` : ''}</td>`
          : '<td colspan="5"><span class="prod-muted">No GST breakdown on the order or its quotation; it cannot be invoiced from the CRM.</span></td>'}</tr>`), 'Every confirmed order already has an invoice.')}
      <h3>Invoices issued <span class="prod-count">${d.invoices.length}</span></h3>
      ${table(['Invoice', 'Customer', 'Taxable', 'GST', 'Total', 'Credited', 'Status', ''], d.invoices.map((i) => `<tr><th scope="row">${esc(i.invoice_no)}<div class="prod-muted">${esc(fmtDay(i.invoice_date))} · ${esc(i.order_id)}</div></th><td>${esc(i.customer_name)}<div class="prod-muted">${esc(i.supply_type === 'intra_state' ? 'CGST + SGST' : 'IGST')} · HSN ${esc(i.hsn_sac)}</div></td>
        <td class="prod-nowrap">${inr(i.taxable)}</td><td class="prod-nowrap">${inr(i.cgst + i.sgst + i.igst)}</td><td class="prod-nowrap"><b>${inr(i.total)}</b></td><td class="prod-nowrap">${i.credited ? inr(i.credited) : '—'}</td>
        <td>${i.status === 'issued' ? pill('Issued', 'green') : `${pill('Cancelled', 'late')}<div class="prod-muted">${esc(i.cancel_reason || '')}</div>`}</td>
        <td class="acct-acts-cell"><a class="prod-act" href="/api/accounts-panel/invoices/${i.id}/print" target="_blank" rel="noopener">Print</a>${i.status === 'issued' ? `<button type="button" class="prod-act prod-act-bad" data-cancel="${i.id}">Cancel</button>` : ''}</td></tr>`), 'No invoices yet.')}
      <p class="prod-muted">Values come from the confirmed order or its approved quotation; GST is split CGST + SGST within ${esc(s.state || 'the company state')} and IGST outside it. An issued invoice is never edited: cancel it with a reason and reissue, or raise a credit note.</p>`;
  }
  function adjustPane(d, inv) {
    const issued = (inv.invoices || []).filter((i) => i.status === 'issued');
    const st = (x) => (x === 'pending' ? pill('Awaiting approval', 'purple') : x === 'approved' ? pill('Approved', 'green') : x === 'paid' ? pill('Refund paid', 'teal') : pill('Rejected', 'late'));
    const decide = (kind, x) => (x.can_decide ? `<input type="text" class="prod-stage-in" id="${kind}Note-${x.id}" placeholder="Note (needed to reject)" maxlength="500" aria-label="Decision note"><button type="button" class="prod-act prod-act-ok" data-${kind}="${x.id}" data-d="approve">Approve</button><button type="button" class="prod-act prod-act-bad" data-${kind}="${x.id}" data-d="reject">Reject</button>`
      : x.status === 'pending' ? `<span class="prod-muted">${Number(x.requested_by_id) === Number((me() || {}).id) ? 'Waiting for another approver' : 'Waiting for an approver'}</span>` : '');
    return `<h3>Credit notes</h3>${table(['Credit note', 'Invoice', 'Amount', 'Reason', 'Status', ''], d.credit_notes.map((c) => `<tr><th scope="row">${esc(c.cn_no || `Request ${c.id}`)}<div class="prod-muted">${esc(fmtDay(c.requested_at))} · ${esc(c.requested_by || '')}</div></th><td>${esc(c.invoice_no)}<div class="prod-muted">${esc(c.customer_name)}</div></td>
        <td class="prod-nowrap">${inr(c.total)}<div class="prod-muted">${inr(c.taxable)} + GST</div></td><td class="prod-wrap">${esc(c.reason)}</td><td>${st(c.status)}${c.decided_by ? `<div class="prod-muted">${esc(c.decided_by)}</div>` : ''}</td><td class="acct-acts-cell">${decide('cn', c)}</td></tr>`), 'No credit notes.')}
      <form class="prod-form" id="acctCnForm">${field('Invoice', `<select id="cnInv"><option value="">Choose</option>${issued.map((i) => `<option value="${i.id}">${esc(i.invoice_no)} · ${esc(i.customer_name)} (${inr(i.taxable)})</option>`).join('')}</select>`, 'acct-f-lg')}${field('Taxable amount to credit', '<input type="number" id="cnAmt" min="1" step="0.01">')}${field('Reason', '<input type="text" id="cnWhy" maxlength="500">', 'acct-f-lg')}<button type="submit" class="btn btn-primary prod-btn-primary">Raise credit note</button></form>
      <h3>Refunds</h3>${table(['Refund', 'Order', 'Amount', 'Reason', 'Status', ''], d.refunds.map((r) => `<tr><th scope="row">Request ${r.id}<div class="prod-muted">${esc(fmtDay(r.requested_at))} · ${esc(r.requested_by || '')}</div></th><td>${esc(r.order_id)}<div class="prod-muted">${esc(r.customer || '')}</div></td><td class="prod-nowrap">${inr(r.amount)}</td>
        <td class="prod-wrap">${esc(r.reason)}</td><td>${st(r.status)}${r.paid_reference ? `<div class="prod-muted">${esc(r.paid_reference)}</div>` : ''}</td>
        <td class="acct-acts-cell">${decide('rf', r)}${r.status === 'approved' ? `<input type="text" class="prod-stage-in" id="rfRef-${r.id}" placeholder="Bank reference" maxlength="80" aria-label="Refund bank reference"><button type="button" class="prod-act" data-rfpaid="${r.id}">Record as paid</button>` : ''}</td></tr>`), 'No refunds.')}
      <form class="prod-form" id="acctRfForm">${field('Order', '<input type="text" id="rfOrder" maxlength="40" placeholder="e.g. ORD-0012">')}${field('Amount', '<input type="number" id="rfAmt" min="1" step="0.01">')}${field('Reason', '<input type="text" id="rfWhy" maxlength="500">', 'acct-f-lg')}<button type="submit" class="btn btn-primary prod-btn-primary">Raise refund</button></form>
      <p class="prod-muted">Another Accounts approver (or the Super Admin) decides; nobody approves their own credit note or refund. A refund never exceeds the money received. Recording a refund as paid does not move money: the bank transfer is made outside the CRM.</p>`;
  }
  function billsPane(d) {
    return `<ul class="prod-chips">${d.ageing.map((a) => `<li class="prod-chip ${a.amount && a.label !== 'Not yet due' ? 'prod-chip-red' : ''}"><b>${inr(a.amount)}</b> ${esc(a.label)} (${a.count})</li>`).join('')}<li class="prod-chip"><b>${inr(d.outstanding)}</b> payable in all</li></ul>
      ${table(['Bill', 'Vendor', 'Total', 'Paid', 'Balance', 'Due', ''], d.bills.map((b) => `<tr><th scope="row">${esc(b.bill_no)}<div class="prod-muted">${esc(fmtDay(b.bill_date))}${b.po_id ? ` · ${esc(b.po_id)}` : ''}</div></th><td>${esc(b.vendor_name || b.vendor_id)}</td><td class="prod-nowrap">${inr(b.total)}<div class="prod-muted">GST ${inr(b.gst)}</div></td>
        <td class="prod-nowrap">${inr(b.paid)}</td><td class="prod-nowrap"><b class="${b.overdue_days ? 'prod-bad' : ''}">${inr(b.balance)}</b>${b.overdue_days ? `<div class="prod-bad">${b.overdue_days} days overdue</div>` : ''}</td><td class="prod-nowrap">${esc(fmtDay(b.due_date))}</td>
        <td class="acct-acts-cell">${b.balance > 0 ? `<input type="number" class="prod-stage-in" id="bp-${b.id}" min="1" step="0.01" placeholder="Amount" aria-label="Amount paid"><input type="text" class="prod-stage-in" id="bpRef-${b.id}" maxlength="80" placeholder="UTR / cheque" aria-label="Payment reference"><button type="button" class="prod-act" data-pay="${b.id}">Record payment</button>` : pill('Paid', 'green')}</td></tr>`), 'No supplier bills recorded.')}
      <h3>Record a supplier bill</h3><form class="prod-form" id="acctBillForm">${field('Vendor', `<select id="sbVendor"><option value="">Choose</option>${d.vendors.map((v) => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select>`)}${field('Purchase order (optional)', `<select id="sbPo"><option value="">None</option>${d.purchase_orders.map((p) => `<option value="${esc(p.id)}" data-vendor="${esc(p.vendor_id)}">${esc(p.id)}</option>`).join('')}</select>`)}
        ${field('Bill number', '<input type="text" id="sbNo" maxlength="60">')}${field('Bill date', `<input type="date" id="sbDate" value="${today()}">`)}${field('Taxable value', '<input type="number" id="sbTax" min="0" step="0.01">')}${field('GST', '<input type="number" id="sbGst" min="0" step="0.01">')}${field('Due date', '<input type="date" id="sbDue">')}
        ${field('Notes', '<input type="text" id="sbNotes" maxlength="500">', 'acct-f-lg')}<button type="submit" class="btn btn-primary prod-btn-primary">Record bill</button></form>
      <p class="prod-muted">Recording a payment notes a transfer already made from the bank; payment release stays with the authorised signatories outside the CRM.</p>`;
  }
  function reportsPane(d) {
    const row = (cells) => `<tr>${cells.map((c, i) => (i ? `<td class="prod-nowrap">${c}</td>` : `<th scope="row">${c}</th>`)).join('')}</tr>`;
    return `<ul class="prod-chips"><li class="prod-chip"><b>${inr(d.position.receivable)}</b> receivable</li><li class="prod-chip"><b>${inr(d.position.payable)}</b> payable</li><li class="prod-chip ${d.position.net < 0 ? 'prod-chip-red' : ''}"><b>${inr(d.position.net)}</b> net position</li></ul>
      <h3>GST report <a class="prod-act" href="/api/accounts-panel/reports/gst.csv" download>Download CSV</a></h3>
      ${table(['Month', 'Taxable sales', 'Output GST', 'Reversed by credit notes', 'Input GST (bills)', 'Net GST'], d.gst.map((g) => row([esc(g.month), inr(g.taxable_sales), inr(g.output_gst), inr(g.credit_note_gst), inr(g.input_gst), `<b>${inr(g.net_gst)}</b>`])), 'No data.')}
      <h3>Cash flow <a class="prod-act" href="/api/accounts-panel/reports/cash.csv" download>Download CSV</a></h3>
      ${table(['Month', 'Received from customers', 'Paid to suppliers and refunds', 'Net cash'], d.cash.map((c) => row([esc(c.month), inr(c.received), inr(c.paid_out), `<b class="${c.net < 0 ? 'prod-bad' : ''}">${inr(c.net)}</b>`])), 'No data.')}
      <p class="prod-muted">GST figures are from invoices issued in the CRM and supplier bills recorded here; confirm with your GST return before filing.</p>`;
  }
  function settingsPane(s) {
    return `${s.complete ? '<p class="prod-muted">Billing details are complete. Changes apply to invoices issued from now; issued invoices keep the details they were issued with.</p>' : `<p class="prod-warn">Enter the missing details to start invoicing: ${esc(s.missing.join(', '))}.${s.gstin_problem ? ` ${esc(s.gstin_problem)}.` : ''}</p>`}
      <p class="prod-muted">Enter the details exactly as on the GST registration certificate. The GSTIN is checked for its format, its check character and the state code of the company's state; nothing is filled in for you.</p>
      <form class="prod-form" id="acctSetForm">${field('Legal name', `<input type="text" id="bsName" maxlength="160" value="${esc(s.legal_name)}">`, 'acct-f-lg')}${field('GSTIN', `<input type="text" id="bsGst" maxlength="15" value="${esc(s.gstin)}">`)}
        ${field('Registered address', `<input type="text" id="bsAddr" maxlength="600" value="${esc(s.address)}">`, 'prod-f-wide')}${field('City', `<input type="text" id="bsCity" maxlength="80" value="${esc(s.city)}">`)}${field('State', `<input type="text" id="bsState" maxlength="60" value="${esc(s.state)}">`)}${field('PIN code', `<input type="text" id="bsPin" maxlength="10" value="${esc(s.pincode)}">`)}
        ${field('Email', `<input type="email" id="bsEmail" maxlength="160" value="${esc(s.email)}">`)}${field('Phone', `<input type="tel" id="bsPhone" maxlength="20" value="${esc(s.phone)}">`)}${field('Invoice prefix', `<input type="text" id="bsPrefix" maxlength="10" value="${esc(s.invoice_prefix)}">`)}
        ${field('Terms printed on invoices (optional)', `<input type="text" id="bsTerms" maxlength="600" value="${esc(s.terms)}">`, 'prod-f-wide')}<button type="submit" class="btn btn-primary prod-btn-primary">Save billing settings</button></form>
      <p class="prod-muted">Invoice numbers: <b>${esc(s.sample_number)}</b> (prefix / financial year / running number, no gaps). Every change is recorded in the audit log.</p>`;
  }

  const v = (id) => ((document.getElementById(id) || {}).value || '').trim();
  function wire() {
    const P = document.getElementById('acctBooks');
    const click = (sel, fn) => P.querySelectorAll(sel).forEach((b) => b.addEventListener('click', () => fn(b)));
    const submit = (id, fn) => document.getElementById(id)?.addEventListener('submit', (e) => { e.preventDefault(); fn(); });
    click('[data-goto]', (b) => go(b.dataset.goto));
    submit('acctTallyForm', () => { tallyQ = { date_from: v('tlFrom'), date_to: v('tlTo'), unexported_only: document.getElementById('tlOnly').checked ? '1' : '' }; load(); });
    click('#tlMark', () => { if (!window.confirm('Mark these as imported into Tally? Do this only after TallyPrime accepted the file.')) return;
      api('/export/tally/status').then((s) => act('/export/tally/mark-exported', { method: 'POST', body: { order_ids: s.unexported_order_ids || [], payment_ids: s.unexported_payment_ids || [] } }, 'Marked as imported into Tally')); });
    click('[data-issue]', (b) => act('/accounts-panel/invoices', { method: 'POST', body: { order_id: b.dataset.issue, hsn_sac: v(`hsn-${b.dataset.issue}`), invoice_date: today() } }, 'Invoice issued'));
    click('[data-cancel]', (b) => { const reason = window.prompt('Reason for cancelling this invoice:', '') || ''; if (reason.trim()) act(`/accounts-panel/invoices/${b.dataset.cancel}/cancel`, { method: 'POST', body: { reason } }, 'Invoice cancelled'); });
    click('[data-cn]', (b) => act(`/accounts-panel/credit-notes/${b.dataset.cn}/decision`, { method: 'POST', body: { decision: b.dataset.d, note: v(`cnNote-${b.dataset.cn}`) } }, b.dataset.d === 'approve' ? 'Credit note approved' : 'Credit note rejected'));
    click('[data-rf]', (b) => act(`/accounts-panel/refunds/${b.dataset.rf}/decision`, { method: 'POST', body: { decision: b.dataset.d, note: v(`rfNote-${b.dataset.rf}`) } }, b.dataset.d === 'approve' ? 'Refund approved' : 'Refund rejected'));
    click('[data-rfpaid]', (b) => act(`/accounts-panel/refunds/${b.dataset.rfpaid}/decision`, { method: 'POST', body: { decision: 'paid', reference: v(`rfRef-${b.dataset.rfpaid}`) } }, 'Refund recorded as paid'));
    click('[data-pay]', (b) => act(`/accounts-panel/bills/${b.dataset.pay}/payments`, { method: 'POST', body: { amount: v(`bp-${b.dataset.pay}`), reference: v(`bpRef-${b.dataset.pay}`) } }, 'Payment recorded'));
    submit('acctCnForm', () => act('/accounts-panel/credit-notes', { method: 'POST', body: { invoice_id: v('cnInv'), taxable: v('cnAmt'), reason: v('cnWhy') } }, 'Credit note sent for approval'));
    submit('acctRfForm', () => act('/accounts-panel/refunds', { method: 'POST', body: { order_id: v('rfOrder'), amount: v('rfAmt'), reason: v('rfWhy') } }, 'Refund sent for approval'));
    submit('acctBillForm', () => act('/accounts-panel/bills', { method: 'POST', body: { vendor_id: v('sbVendor'), po_id: v('sbPo') || null, bill_no: v('sbNo'), bill_date: v('sbDate'), taxable: v('sbTax'), gst: v('sbGst') || 0, due_date: v('sbDue') || null, notes: v('sbNotes') } }, 'Bill recorded'));
    submit('acctSetForm', () => act('/accounts-panel/settings', { method: 'PUT', body: { legal_name: v('bsName'), gstin: v('bsGst'), address: v('bsAddr'), city: v('bsCity'), state: v('bsState'), pincode: v('bsPin'), email: v('bsEmail'), phone: v('bsPhone'), invoice_prefix: v('bsPrefix'), terms: v('bsTerms') } }, 'Billing settings saved'));
  }

  // Focused navigation for the Accounts team (acct.css body.acct-nav), as for the other back-office panels.
  function applyNav() {
    const on = isAccounts();
    document.body.classList.toggle('acct-nav', on);
    if (on) { const sw = document.getElementById('crmAppSwitcherLabel'); if (sw) sw.textContent = 'Accounts Panel'; }
  }
  const originalShowApp = window.showApp;
  if (typeof originalShowApp === 'function' && !originalShowApp.__acctNav) {
    window.showApp = function () { const r = originalShowApp.apply(this, arguments); try { applyNav(); } catch (_) { /* never block sign-in */ } return r; };
    window.showApp.__acctNav = true;
  }
  applyNav();

  function watch() {
    const view = document.getElementById('view-accounts'); if (!view || view.dataset.booksWatch) return;
    view.dataset.booksWatch = '1';
    new MutationObserver(() => { if (isAccounts()) inject(); }).observe(view, { childList: true, subtree: true });
    if (isAccounts()) inject();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
