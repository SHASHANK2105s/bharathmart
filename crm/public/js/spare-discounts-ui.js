(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const money = (value) => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`;
  const statusLabel = {
    engineer_offer: 'Engineer offer ready',
    pending_state_head: 'Waiting for State Head',
    state_head_approved: 'State Head offer ready',
    state_head_rejected: 'Rejected by State Head',
    pending_super_admin: 'Waiting for Super Admin',
    super_admin_approved: 'Super Admin offer ready',
    super_admin_rejected: 'Rejected by Super Admin',
    customer_accepted: 'Customer accepted',
    customer_declined: 'Customer declined',
  };
  const showModal = (title, body, buttons) => {
    $('spareDiscountModalTitle').textContent = title;
    $('spareDiscountModalBody').innerHTML = body;
    $('spareDiscountModalFoot').innerHTML = buttons || '<button class="btn btn-ghost" type="button" data-close>Close</button>';
    const overlay = $('modalSpareDiscount');
    overlay.querySelectorAll('[data-close]').forEach((button) => { button.onclick = closeModal; });
    window.openModal('modalSpareDiscount');
  };
  const closeModal = () => window.closeModal('modalSpareDiscount');
  const refreshEngineerRequests = async () => {
    if (typeof window.loadServiceDashboard === 'function' && $('sedRoot')) {
      await window.loadServiceDashboard();
    } else if (typeof window.renderSpareDiscountRequests === 'function') {
      await window.renderSpareDiscountRequests();
    }
  };
  const loadCatalog = async () => {
    const [catalog, policy] = await Promise.all([
      api('/spare-discounts/catalog'),
      api('/spare-discounts/policy'),
    ]);
    return { catalog, policy };
  };

  window.openSpareDiscountRequest = async (complaintId) => {
    try {
      const { catalog, policy } = await loadCatalog();
      if (!catalog.parts.length) {
        toast('No demo-priced spare parts are available. Ask the administrator to seed the local demo catalog.', 'err');
        return;
      }
      showModal('Request a customer spare offer', `
        <p class="sub">${esc(catalog.notice)}</p>
        <div class="form-grid">
          <div class="field full"><label>Demo spare part</label><select id="sdrPart">${catalog.parts.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} — ${money(p.list_unit_price)} / ${esc(p.unit || 'unit')}</option>`).join('')}</select></div>
          <div class="field"><label>Quantity</label><input id="sdrQty" type="number" min="1" max="999" value="1"></div>
          <div class="field"><label>Customer-requested discount (%)</label><input id="sdrPct" type="number" min="0" max="${Number(policy.super_admin_max_pct)}" step="0.5" value="${Number(policy.engineer_max_pct)}"></div>
          <div class="field full"><label>Reason from customer</label><textarea id="sdrReason" rows="3" maxlength="1000" placeholder="Explain what discount the customer requested and why"></textarea></div>
        </div>
        <p class="sub">Your current offer authority is up to ${Number(policy.engineer_max_pct)}%. A higher request will be sent for approval. You remain the customer contact and will receive the decision here.</p>
      `, '<button class="btn btn-ghost" type="button" data-close>Cancel</button><button class="btn btn-primary" id="sdrSubmit" type="button">Submit request</button>');
      $('sdrSubmit').onclick = async () => {
        const button = $('sdrSubmit');
        button.disabled = true;
        try {
          await api('/spare-discounts/requests', {
            method: 'POST',
            body: {
              service_complaint_id: complaintId,
              part_id: $('sdrPart').value,
              qty: Number($('sdrQty').value),
              requested_discount_pct: Number($('sdrPct').value),
              reason: $('sdrReason').value.trim(),
            },
          });
          closeModal();
          toast('Spare discount request saved', 'ok');
          await refreshEngineerRequests();
        } catch (err) {
          toast(err.message || 'Could not submit the spare discount request', 'err');
          button.disabled = false;
        }
      };
    } catch (err) {
      toast(err.message || 'Could not load the demo spare catalog', 'err');
    }
  };

  window.renderSpareDiscountRequests = async () => {
    const wrap = $('portalSpareDiscounts');
    const user = window.getCurrentUser && window.getCurrentUser();
    if (!wrap || !user || user.tier !== 'service_engineer') return;
    let requests;
    try {
      requests = await api('/spare-discounts/requests');
    } catch (err) {
      wrap.textContent = err.message || 'Could not load spare discount requests.';
      return;
    }
    wrap.innerHTML = requests.map((r) => {
      const offer = r.offered_discount_pct == null
        ? 'No offer decided yet'
        : `Current offer ${Number(r.offered_discount_pct)}% off · ${money(r.offered_total)} total`;
      const events = (r.events || []).map((e) => `<div class="meta">${esc(e.actor_name || 'User')} · ${esc(e.event_type.replace(/_/g, ' '))}${e.discount_pct == null ? '' : ` · ${Number(e.discount_pct)}%`}${e.note ? ` — ${esc(e.note)}` : ''}</div>`).join('');
      const actions = ['engineer_offer', 'state_head_approved'].includes(r.status)
        ? `<button class="btn btn-primary btn-sm" type="button" data-accept="${esc(r.id)}">Customer accepted</button>
           <button class="btn btn-ghost btn-sm" type="button" data-asks-more="${esc(r.id)}">Customer asks for more</button>`
        : r.status === 'super_admin_approved'
          ? `<button class="btn btn-primary btn-sm" type="button" data-accept="${esc(r.id)}">Customer accepted</button>
             <button class="btn btn-ghost btn-sm" type="button" data-decline="${esc(r.id)}">Customer declined</button>`
          : '';
      return `<div class="timeline-item">
        <b>${esc(r.part_name)} × ${Number(r.qty)} · ${esc(r.customer_name)}</b>
        <div class="meta">${esc(r.id)} · ${esc(statusLabel[r.status] || r.status)} · Requested by ${esc(r.requester_name || 'you')}</div>
        <div class="meta">Illustrative list total ${money(r.list_total)} · ${offer}</div>
        ${r.decision_note ? `<div class="meta">Decision: ${esc(r.decision_note)}</div>` : ''}
        ${events}
        ${actions ? `<div class="flex gap-1 mt-1">${actions}</div>` : ''}
      </div>`;
    }).join('') || '<span class="sub">No demo spare discount offers yet.</span>';
    wrap.querySelectorAll('[data-accept]').forEach((button) => {
      button.onclick = () => recordCustomerResponse(button.dataset.accept, 'accepted');
    });
    wrap.querySelectorAll('[data-asks-more]').forEach((button) => {
      button.onclick = () => askCustomerForMore(button.dataset.asksMore);
    });
    wrap.querySelectorAll('[data-decline]').forEach((button) => {
      button.onclick = () => recordCustomerResponse(button.dataset.decline, 'declined');
    });
  };

  async function recordCustomerResponse(id, response) {
    try {
      const note = response === 'declined' ? window.prompt('Reason the customer declined:') : '';
      if (response === 'declined' && note === null) return;
      await api(`/spare-discounts/requests/${encodeURIComponent(id)}/customer-response`, {
        method: 'POST',
        body: { response, note: note || undefined },
      });
      toast(response === 'accepted' ? 'Customer acceptance recorded' : 'Customer response recorded', 'ok');
      await refreshEngineerRequests();
    } catch (err) {
      toast(err.message || 'Could not record the customer response', 'err');
    }
  }
  window.recordSpareDiscountCustomerResponse = recordCustomerResponse;

  function askCustomerForMore(id) {
    showModal('Record a request for a larger discount', `
      <p class="sub">The Service Engineer remains responsible for communicating with the customer. A higher amount may require another approval.</p>
      <div class="form-grid">
        <div class="field"><label>New discount requested (%)</label><input id="sdrNextPct" type="number" min="0" max="100" step="0.5"></div>
        <div class="field full"><label>Why does the customer need more?</label><textarea id="sdrNextReason" rows="3" maxlength="1000"></textarea></div>
      </div>
    `, '<button class="btn btn-ghost" type="button" data-close>Cancel</button><button class="btn btn-primary" id="sdrNextSubmit" type="button">Send for review</button>');
    $('sdrNextSubmit').onclick = async () => {
      const button = $('sdrNextSubmit');
      button.disabled = true;
      try {
        await api(`/spare-discounts/requests/${encodeURIComponent(id)}/customer-response`, {
          method: 'POST',
          body: {
            response: 'asks_more',
            requested_discount_pct: Number($('sdrNextPct').value),
            note: $('sdrNextReason').value.trim(),
          },
        });
        closeModal();
        toast('Further discount request sent for approval', 'ok');
        await refreshEngineerRequests();
      } catch (err) {
        toast(err.message || 'Could not escalate the customer request', 'err');
        button.disabled = false;
      }
    };
  }
  window.askMoreSpareDiscountRequest = askCustomerForMore;

  window.reviewSpareDiscountRequest = async (id) => {
    try {
      const requests = await api('/spare-discounts/requests');
      const request = requests.find((r) => String(r.id) === String(id));
      if (!request) {
        toast('This request is no longer waiting for your decision', 'err');
        return;
      }
      const policy = await api('/spare-discounts/policy');
      const max = Math.min(Number(policy.state_head_max_pct), Number(request.state_head_limit_pct), Number(request.requested_discount_pct));
      showModal('Review spare discount request', `
        <p><b>${esc(request.part_name)} × ${Number(request.qty)}</b> for ${esc(request.customer_name)}</p>
        <p class="sub">Requested by ${esc(request.requester_name)} · customer requested ${Number(request.requested_discount_pct)}% (requested total ${money(request.requested_total)}) · list total ${money(request.list_total)}.</p>
        <div class="field"><label>Discount to offer (%) — max ${max}%</label><input id="sdrStatePct" type="number" min="0" max="${max}" step="0.5" value="${max}"></div>
        <div class="field"><label>Decision note (required)</label><textarea id="sdrStateNote" rows="3" maxlength="1000"></textarea></div>
        <p class="sub">The Service Engineer who raised the request will receive your decision and continue the customer conversation.</p>
      `, '<button class="btn btn-ghost" type="button" data-close>Cancel</button><button class="btn btn-ghost" id="sdrStateReject" type="button">Reject</button><button class="btn btn-primary" id="sdrStateApprove" type="button">Approve offer</button>');
      const decide = async (decision) => {
        const note = $('sdrStateNote').value.trim();
        const body = { decision, note };
        if (decision === 'approve') body.approved_discount_pct = Number($('sdrStatePct').value);
        const button = decision === 'approve' ? $('sdrStateApprove') : $('sdrStateReject');
        button.disabled = true;
        try {
          await api(`/spare-discounts/requests/${encodeURIComponent(id)}/state-head-decision`, { method: 'POST', body });
          closeModal();
          toast(decision === 'approve' ? 'Spare discount offer approved' : 'Spare discount request rejected', 'ok');
          if (typeof window.renderStatePanel === 'function') window.renderStatePanel();
        } catch (err) {
          toast(err.message || 'Could not decide the spare discount request', 'err');
          button.disabled = false;
        }
      };
      $('sdrStateApprove').onclick = () => decide('approve');
      $('sdrStateReject').onclick = () => decide('reject');
    } catch (err) {
      toast(err.message || 'Could not load the spare discount request', 'err');
    }
  };

  window.loadSpareDiscountPolicy = async () => {
    const card = $('spareDiscountPolicyCard');
    if (!card) return;
    const user = window.getCurrentUser && window.getCurrentUser();
    if (!user || user.tier !== 'super_admin') {
      card.style.display = 'none';
      return;
    }
    card.style.display = '';
    const status = $('spareDiscountPolicyStatus');
    try {
      const [policy, catalog] = await Promise.all([
        api('/spare-discounts/policy'),
        api('/spare-discounts/catalog'),
      ]);
      $('spareDiscountEngineerLimit').value = policy.engineer_max_pct;
      $('spareDiscountStateHeadLimit').value = policy.state_head_max_pct;
      $('spareDiscountSuperAdminLimit').value = policy.super_admin_max_pct;
      $('spareDiscountDemoCatalog').textContent = catalog.parts.length
        ? `Demo catalog: ${catalog.parts.map((p) => `${p.name} (${money(p.list_unit_price)})`).join(' · ')}`
        : 'No demo catalog seeded. Run npm run seed:spare-discount-demo in a local development environment.';
      status.textContent = '';
    } catch (err) {
      status.textContent = err.message || 'Could not load spare discount settings.';
    }
  };

  window.saveSpareDiscountPolicy = async () => {
    const status = $('spareDiscountPolicyStatus');
    try {
      const saved = await api('/spare-discounts/policy', {
        method: 'PUT',
        body: {
          engineer_max_pct: Number($('spareDiscountEngineerLimit').value),
          state_head_max_pct: Number($('spareDiscountStateHeadLimit').value),
          super_admin_max_pct: Number($('spareDiscountSuperAdminLimit').value),
        },
      });
      $('spareDiscountEngineerLimit').value = saved.engineer_max_pct;
      $('spareDiscountStateHeadLimit').value = saved.state_head_max_pct;
      $('spareDiscountSuperAdminLimit').value = saved.super_admin_max_pct;
      status.textContent = 'Spare discount limits saved.';
      toast('Spare discount limits saved', 'ok');
    } catch (err) {
      status.textContent = err.message || 'Could not save spare discount limits.';
      toast(status.textContent, 'err');
    }
  };
}());
