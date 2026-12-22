/* WHY: Adds one auditable sales hand-off queue to existing CRM panels; owner request 10 Dec 2026. */
(function () {
  'use strict';
  const endpoint = '/api/sales-opportunity-workflow';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const user = () => window.getCurrentUser?.() || null;
  const rootFor = (u) => {
    if (!u) return null;
    const id = ['sales_engineer', 'sales_executive'].includes(u.tier) ? 'view-tasks' : ['state_head', 'branch_head', 'sales_manager'].includes(u.tier) ? 'view-statepanel' : u.tier === 'accounts' ? 'view-accounts' : ['super_admin', 'admin'].includes(u.tier) || u.role === 'admin' ? 'view-admintower' : null;
    const panel = id && document.getElementById(id);
    if (!panel) return null;
    let root = panel.querySelector('[data-sales-workflow-root]');
    if (!root) {
      root = document.createElement('section'); root.dataset.salesWorkflowRoot = '1'; root.className = 'swf-card';
      root.innerHTML = '<div class="swf-head"><div><p class="swf-kicker">CONNECTED SALES WORKFLOW</p><h2>Opportunity hand-offs</h2><p class="swf-sub">See what is waiting, who owns it and what happens next.</p></div><button type="button" class="btn btn-ghost btn-sm" data-swf-refresh>Refresh</button></div><div class="swf-message" aria-live="polite">Loading your assigned work…</div><div class="swf-list"></div>';
      const top = panel.querySelector('.topbar'); top ? top.insertAdjacentElement('afterend', root) : panel.prepend(root);
    }
    return root;
  };
  const field = (label, key, type = 'text', required = false, hint = '') => `<label class="swf-field"><span>${esc(label)}${required ? ' *' : ''}</span>${type === 'textarea' ? `<textarea name="${key}" ${required ? 'required' : ''} placeholder="${esc(hint)}"></textarea>` : `<input name="${key}" type="${type}" ${required ? 'required' : ''} placeholder="${esc(hint)}">`}</label>`;
  const select = (label, key, options, required = true) => `<label class="swf-field"><span>${esc(label)}${required ? ' *' : ''}</span><select name="${key}" ${required ? 'required' : ''}>${options.map((x) => `<option value="${esc(x[0])}">${esc(x[1])}</option>`).join('')}</select></label>`;
  const options = {
    qualification: () => `<div class="swf-grid">${field('Product or application','product_application','text',true,'e.g. rice powder, snacks')}${field('Packaging type','packaging_type')}${field('Pack size','product')}${field('Capacity needed','capacity')}${select('Automation','automation',[['','Choose'],['manual','Manual'],['semi_automatic','Semi-automatic'],['automatic','Automatic'],['fully_automatic','Fully automatic']],true)}${field('Machine configuration','machine_configuration')}${select('Power phase','power_phase',[['','Choose'],['single_phase','Single phase'],['three_phase','Three phase'],['unknown','Not known yet']],true)}${field('Budget, if shared','budget')}${field('Expected purchase timeline','purchase_timeline','text',true,'e.g. within 3 months')}${select('Customer interest','customer_interest',[['','Choose'],['interested','Interested'],['warm','Warm'],['hot','Hot'],['ready','Ready to proceed']])}${select('Ready for technical discussion or visit?','technical_meeting_willing',[['','Choose'],['yes','Yes'],['no','No'],['agreed','Agreed']])}${field('Technical information plan, if details are missing','technical_collection_plan','textarea')}${field('Why is this a HOT lead?','reason_hot','textarea',true,'Summarise the customer’s buying intent and next step.')}${field('Communication summary and objections','engagement_summary','textarea')}${field('Reason for this update','reason','textarea',false)}</div>`,
    schedule_visit: () => `<div class="swf-grid">${field('Visit date','date','date',true)}${field('Visit time','time','time',true)}${field('Visit location','location','text',true)}${field('Visit purpose','purpose','text',true)}${field('Reason / note','reason','textarea',false)}</div>`,
    record_visit: () => `<div class="swf-grid">${select('Visit outcome','outcome',[['','Choose'],['ready_for_technical_evaluation','Ready for technical evaluation'],['more_information_required','More information required'],['additional_meeting_required','Another customer meeting needed'],['customer_needs_time','Customer needs time'],['customer_not_ready','Customer not ready'],['requirement_unclear','Requirement unclear'],['customer_not_interested','Customer not interested']])}${field('Visit summary','summary','textarea',true,'Requirement, site notes, people present and next action')}${field('Follow-up date','next_followup_date','date')}${field('Reason / note','reason','textarea',false)}</div>`,
    technical_evaluation: () => `<div class="swf-grid">${select('Technical outcome','outcome',[['','Choose'],['existing_machine_suitable','Existing machine suitable'],['existing_with_modifications','Suitable with modifications'],['custom_machine_required','Custom machine required'],['more_information_required','More information required'],['site_assessment_required','Site assessment required'],['technical_clarification_required','Technical clarification required'],['technically_not_feasible','Not technically feasible']])}${field('Machine family and model','machine_family_model')}${field('Configuration and capacity','configuration','textarea')}${field('Included features and options','features','textarea')}${field('Required changes and limitations','limitations','textarea')}${field('Technical recommendation and remarks','summary','textarea',true)}</div>`,
    commercial_review: () => `<div class="swf-grid">${select('Decision','decision',[['','Choose'],['approve_for_quotation','Approve for quotation'],['return_to_technical','Return to technical team'],['return_to_state_head','Return to State Head'],['request_customer_information','Request customer information'],['request_commercial_clarification','Request commercial clarification'],['hold','Hold opportunity'],['reject','Reject opportunity']])}${field('Reason / commercial note','note','textarea',true)}</div>`,
    customer_response: () => `<div class="swf-grid">${select('Customer response','response',[['','Choose'],['interested','Interested'],['price_too_high','Price too high'],['technical_clarification_required','Technical clarification required'],['configuration_change_required','Configuration change required'],['delivery_timeline_concern','Delivery timeline concern'],['waiting_management_approval','Waiting for management approval'],['waiting_finance','Waiting for finance'],['negotiation_in_progress','Negotiation in progress'],['accepted','Accepted'],['rejected','Rejected'],['no_response','No response']])}${field('What did the customer say?','note','textarea',true)}${field('Next follow-up date','follow_up_at','date')}</div>`,
    accounts_review: () => `<div class="swf-grid">${select('Accounts outcome','decision',[['','Choose'],['payment_pending','Payment pending'],['documents_missing','Documents missing'],['mismatch_found','Mismatch found'],['return_for_clarification','Return for clarification']])}${field('Accounts note','note','textarea',true)}</div>`,
    return_to_sales_engineer: () => `<div class="swf-grid">${field('What must the Sales Engineer clarify?','reason','textarea',true)}</div>`,
    request_more_information: () => `<div class="swf-grid">${field('What information is needed?','reason','textarea',true)}</div>`,
    accept_state_review: () => `<div class="swf-grid">${field('Review note','reason','textarea',true)}</div>`,
    send_to_technical: () => `<div class="swf-grid">${field('Handover note','reason','textarea',false)}</div>`,
  };
  const roleActions = (u, c) => {
    const a = [];
    if (['sales_engineer','sales_executive'].includes(u.tier) && c.stage === 'qualification') { a.push(['qualify','Complete qualification'],['submit-hot','Submit HOT lead']); }
    if (u.tier === 'state_head' && c.stage === 'state_head_review') a.push(['accept_state_review','Accept for review'],['schedule_visit','Schedule customer visit'],['request_more_information','Request information'],['return_to_sales_engineer','Return to Sales Engineer']);
    if (u.tier === 'state_head' && c.stage === 'state_head_visit') a.push(['record_visit','Record visit outcome'],['schedule_visit','Schedule another visit'],['send_to_technical','Send for technical evaluation']);
    if (Number(c.technical_owner_id) === Number(u.id) && ['technical_evaluation','technical_in_progress'].includes(c.stage)) a.push(['technical_evaluation','Save technical evaluation']);
    if (u.tier === 'sales_manager' && ['sales_manager_review','held'].includes(c.stage)) a.push(['commercial_review','Review opportunity']);
    if (['sales_engineer','sales_executive'].includes(u.tier) && ['quotation_preparation','quotation_approval','customer_negotiation','awaiting_customer_po'].includes(c.stage)) a.push(['customer_response','Record customer response']);
    if (u.tier === 'accounts' && c.stage === 'accounts_verification') a.push(['accounts_review','Record Accounts check']);
    return a;
  };
  async function call(url, method = 'GET', body) {
    const res = await fetch(url, { method, credentials: 'same-origin', headers: body ? { 'Content-Type':'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }
  function actionForm(root, leadId, action) {
    if (action === 'qualify' || action === 'submit-hot') action = action === 'qualify' ? 'qualification' : 'submit-hot';
    const title = ({ qualification:'Edit qualification', 'submit-hot':'Submit HOT lead', schedule_visit:'Schedule customer visit', record_visit:'Record customer visit', technical_evaluation:'Technical evaluation', commercial_review:'Sales Manager review', customer_response:'Record customer response', accounts_review:'Accounts check', return_to_sales_engineer:'Return to Sales Engineer', request_more_information:'Request more information', accept_state_review:'Accept for review', send_to_technical:'Send for technical evaluation' })[action] || 'Update opportunity';
    const dialog = document.createElement('dialog'); dialog.className = 'swf-dialog';
    dialog.innerHTML = `<form method="dialog" class="swf-form"><div class="swf-dialog-head"><h3>${esc(title)}</h3><button class="swf-x" value="cancel" aria-label="Close">×</button></div>${options[action]?.() || ''}<div class="swf-form-actions"><button class="btn btn-ghost" value="cancel">Cancel</button><button class="btn btn-primary" value="save">${action === 'submit-hot' ? 'Submit for State Head review' : 'Save'}</button></div></form>`;
    root.appendChild(dialog); dialog.showModal();
    dialog.querySelector('form').addEventListener('submit', async (ev) => {
      ev.preventDefault(); const fd = new FormData(ev.currentTarget); const body = Object.fromEntries(fd.entries());
      if (dialog.returnValue === 'cancel') { dialog.close(); dialog.remove(); return; }
      const submit = ev.submitter; if (submit?.value === 'cancel') { dialog.close(); dialog.remove(); return; }
      const save = dialog.querySelector('[value="save"]'); save.disabled = true;
      try {
        if (action === 'qualification') await call(`${endpoint}/cases/${encodeURIComponent(leadId)}/qualification`, 'PUT', body);
        else if (action === 'submit-hot') await call(`${endpoint}/cases/${encodeURIComponent(leadId)}/submit-hot`, 'POST', body);
        else await call(`${endpoint}/cases/${encodeURIComponent(leadId)}/actions`, 'POST', { ...body, action });
        dialog.close(); dialog.remove(); render();
      } catch (e) { alert(e.message); save.disabled = false; }
    });
    dialog.addEventListener('close', () => dialog.remove(), { once:true });
  }
  async function render() {
    const root = rootFor(user()); if (!root) return;
    const message = root.querySelector('.swf-message'); const list = root.querySelector('.swf-list');
    message.textContent = 'Loading your assigned work…'; list.innerHTML = '';
    try {
      const result = await call(`${endpoint}/queue`);
      const cases = result.cases || []; const eligible = result.eligible || [];
      message.textContent = `${cases.length} active hand-off${cases.length === 1 ? '' : 's'} · ${eligible.length} lead${eligible.length === 1 ? '' : 's'} ready for qualification`;
      const rows = [...eligible, ...cases];
      if (!rows.length) { list.innerHTML = '<p class="swf-empty">Nothing is waiting in your workflow queue. New work will appear here when it is assigned.</p>'; return; }
      list.innerHTML = rows.map((c) => {
        const id = c.lead_id; const actions = roleActions(user(), c);
        return `<article class="swf-row"><div class="swf-row-main"><div class="swf-row-title">${esc(c.company || c.name || id)} <small>${esc(id)}</small></div><div class="swf-meta">${esc(c.city || '')}${c.city && c.state ? ', ' : ''}${esc(c.state || '')} · Assigned Sales Engineer: ${esc(c.owner_name || '—')}</div><div class="swf-stage">${esc(c.stage_label || 'Qualification')}${c.technical_owner_name ? ` · Technical: ${esc(c.technical_owner_name)}` : ''}${c.linked_quote_id ? ` · Quote ${esc(c.linked_quote_id)}` : ''}${c.linked_order_id ? ` · Order ${esc(c.linked_order_id)}` : ''}</div></div><div class="swf-actions"><button type="button" class="btn btn-ghost btn-sm" data-swf-detail="${esc(id)}">Details &amp; history</button>${actions.map(([key,label]) => `<button type="button" class="btn btn-primary btn-sm" data-swf-action="${esc(key)}" data-lead="${esc(id)}">${esc(label)}</button>`).join('')}</div><div class="swf-detail" data-swf-detail-root="${esc(id)}" hidden></div></article>`;
      }).join('');
    } catch (e) { message.textContent = e.message; list.innerHTML = '<p class="swf-empty">Your role may not have access to this queue. The existing panel still works as usual.</p>'; }
  }
  document.addEventListener('click', async (ev) => {
    const refresh = ev.target.closest('[data-swf-refresh]'); if (refresh) return render();
    const action = ev.target.closest('[data-swf-action]'); if (action) { actionForm(rootFor(user()), action.dataset.lead, action.dataset.swfAction); return; }
    const detailBtn = ev.target.closest('[data-swf-detail]'); if (detailBtn) {
      const root = rootFor(user()); const box = root?.querySelector(`[data-swf-detail-root="${CSS.escape(detailBtn.dataset.swfDetail)}"]`); if (!box) return;
      if (!box.hidden) { box.hidden = true; return; }
      box.hidden = false; box.textContent = 'Loading opportunity history…';
      try { const data = await call(`${endpoint}/cases/${encodeURIComponent(detailBtn.dataset.swfDetail)}`); const c = data.case; const pieces = [c.qualification && `<b>Qualification:</b> ${esc(c.qualification.product_application || c.qualification.product || 'Not entered')} · Budget ${esc(c.qualification.budget || 'not shared')} · Timeline ${esc(c.qualification.purchase_timeline || 'not recorded')}`, c.visit && `<b>Visit:</b> ${esc(c.visit.date || '')} ${esc(c.visit.time || '')} · ${esc(c.visit.outcome || 'scheduled')} · ${esc(c.visit.summary || c.visit.location || '')}`, c.technical_evaluation && `<b>Technical recommendation:</b> ${esc(c.technical_evaluation.machine_family_model || '')} · ${esc(c.technical_evaluation.outcome || '')} · ${esc(c.technical_evaluation.summary || '')}`, c.commercial_review && `<b>Commercial decision:</b> ${esc(c.commercial_review.decision || '')} · ${esc(c.commercial_review.note || '')}`].filter(Boolean); box.innerHTML = `${pieces.map((p) => `<p>${p}</p>`).join('')}<h4>Handover history</h4><ol>${(c.history || []).map((h) => `<li><b>${esc(h.action.replace(/_/g,' '))}</b> · ${esc(h.actor_name)} · ${esc(new Date(h.created_at).toLocaleString())}${h.reason ? ` — ${esc(h.reason)}` : ''}${h.previous_stage || h.new_stage ? ` <small>(${esc(h.previous_stage || 'start')} → ${esc(h.new_stage || '')})</small>` : ''}</li>`).join('') || '<li>No hand-offs recorded yet.</li>'}</ol>`; }
      catch (e) { box.textContent = e.message; }
    }
  });
  let queued = false;
  const schedule = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; render(); }, 80); };
  document.addEventListener('click', (ev) => { if (ev.target.closest('.nav-item')) schedule(); });
  const observer = new MutationObserver(schedule); observer.observe(document.body, { attributes:true, subtree:true, attributeFilter:['class','style'] });
  document.addEventListener('DOMContentLoaded', schedule); setTimeout(schedule, 1000);
})();
