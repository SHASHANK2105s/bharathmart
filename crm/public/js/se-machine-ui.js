/* Machine type for the Sales Engineer (owner, 9 Dec 2026: keep a complete day plan and filter it machine-wise).
 *   - One dropdown on My Day, because the machine list can be long. It shows counts for every type and an explicit
 *     Not specified option, so the count of all work can be accounted for. Enquiries keeps compact type chips.
 *     The selection applies to both lists and is remembered for the browser tab.
 *   - On the call card, next to the product: "VFFS (auto) ▾". Tap to pick another type; "Automatic" goes back.
 * The type comes from the server (services/machine-type.js): the quoted machine, else the enquiry's product; a type
 * picked by hand always wins. Loaded after app.js, se-myday-ui.js and se-quick-ui.js. Sales Engineer screens only. */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isSe = () => document.body.classList.contains('se-workspace');
  const leads = () => { try { return (typeof cache !== 'undefined' && cache && Array.isArray(cache.leads)) ? cache.leads : []; } catch (_) { return []; } };
  const SHORT = { VFFS: 'VFFS', HFFS: 'HFFS', CSM: 'CSM', FILLING: 'Filling', CAPPING: 'Capping', LABELLING: 'Labelling', CARTON: 'Carton sealer', BAGGING: 'Bagging',
    WRAPPING: 'Wrapping', VACUUM: 'Vacuum', STRAPPING: 'Strapping', CODER: 'Coder', CONVEYOR: 'Conveyor', FOOD: 'Food processing', LINE: 'Line / turnkey',
    WEIGHER: 'Weigher', INDUCTION: 'Induction', SEALING: 'Sealer', SERVICE: 'Service / AMC', OTHER: 'Other' };
  const short = (c) => SHORT[c] || c;
  const UNCLASSIFIED = '__unclassified__';
  try { window._seMachineFilter = sessionStorage.getItem('tp.seMachine') || ''; } catch (_) { window._seMachineFilter = ''; }
  let types = null;
  async function loadTypes() { if (types) return types; try { types = (await api('/leads/machine-types')).types || []; } catch (_) { types = []; } return types; }

  function normalizeCode(code) {
    const value = String(code == null ? '' : code).trim();
    return !value || value === UNCLASSIFIED ? value : value.toUpperCase();
  }
  function setFilter(code, source = 'enquiries') {
    window._seMachineFilter = normalizeCode(code);
    try { sessionStorage.setItem('tp.seMachine', window._seMachineFilter); } catch (_) { /* per page */ }
    if (source === 'enquiries') {
      try { if (typeof renderLeads === 'function') renderLeads(); } catch (_) { /* screen not ready */ }
    }
    try { if (typeof window.renderSeMyDay === 'function') window.renderSeMyDay(); } catch (_) { /* screen not ready */ }
    paint();
  }

  // Counts: My Day counts its open calls; Enquiries counts the salesman's enquiries.
  function counts(where) {
    const m = new Map(); let rows = leads();
    // 18 Dec 2026 (Batch 1, B19): the list hides customers with a later call-back unless "Show follow-ups scheduled for
    // later" is ticked; the buttons count the same customers as the list.
    const later = document.getElementById('showScheduled');
    if (where !== 'myday' && later && !later.checked) { const now = Date.now(); rows = rows.filter((l) => !(l.callback_at && l.callback_at > now && !['won', 'lost'].includes(l.status))); }
    if (where === 'myday' && typeof window.buildMyDayItems === 'function') {
      const byLead = new Map(rows.map((l) => [String(l.id), normalizeCode(l.machine_type)]));
      const open = (t) => (typeof isTaskActive === 'function' ? isTaskActive(t) : true);
      rows = window.buildMyDayItems().filter(open).map((t) => ({ machine_type: normalizeCode(t.machine_type || byLead.get(String(t.lead_id))) }));
    }
    rows.forEach((l) => { const key = normalizeCode(l.machine_type) || UNCLASSIFIED; m.set(key, (m.get(key) || 0) + 1); });
    return { list: [...m.entries()].sort((a, b) => a[0] === UNCLASSIFIED ? 1 : b[0] === UNCLASSIFIED ? -1 : b[1] - a[1]), total: rows.length };
  }
  function bar(where) {
    const c = counts(where); const cur = normalizeCode(window._seMachineFilter);
    if (!c.list.length) return '';
    if (where === 'myday') {
      const list = cur && !c.list.some(([k]) => k === cur) ? c.list.concat([[cur, 0]]) : c.list;
      const option = (code, label, n) => `<option value="${esc(code)}"${cur === code ? ' selected' : ''}>${esc(label)} (${n})</option>`;
      const help = cur ? `Showing only ${cur === UNCLASSIFIED ? 'work with no machine type' : short(cur) + ' work'}. Select All machines to clear.` : 'Select a type to filter today’s work.';
      return `<label class="smt-l" for="smtMyDaySelect">Machine type</label><select id="smtMyDaySelect" class="smt-select smt-filter-select" aria-label="Filter My Day by machine type">${option('', 'All machines', c.total)}${list.map(([k, n]) => option(k, k === UNCLASSIFIED ? 'Not specified' : short(k), n)).join('')}</select><span class="smt-filter-help">${esc(help)}</span>`;
    }
    const chip = (code, label, n) => `<button type="button" class="smt-chip${cur === code ? ' on' : ''}" data-mt="${esc(code)}" aria-pressed="${cur === code}">${esc(label)} <b>${n}</b></button>`;
    // A chosen type the salesman no longer has still shows, so it can be cleared.
    const list = cur && !c.list.some(([k]) => k === cur) ? c.list.concat([[cur, 0]]) : c.list;
    return `<span class="smt-l">Machine</span>${chip('', 'All', c.total)}${list.map(([k, n]) => chip(k, k === UNCLASSIFIED ? 'Not specified' : short(k), n)).join('')}`;
  }
  function place(id, where, anchor, before) {
    if (!anchor) return;
    let el = document.getElementById(id);
    if (!el) { el = document.createElement('div'); el.id = id; el.className = 'smt-bar'; el.setAttribute('role', 'group'); el.setAttribute('aria-label', 'Filter by machine type'); anchor.insertAdjacentElement(before ? 'beforebegin' : 'afterend', el); }
    const html = bar(where); if (el.innerHTML !== html) el.innerHTML = html;
    el.hidden = !html;
    el.querySelectorAll('[data-mt]').forEach((b) => { b.onclick = () => setFilter(window._seMachineFilter === b.dataset.mt ? '' : b.dataset.mt, 'enquiries'); });
  }
  // My Day redraws its cards after every action. Delegate the native select event so filtering survives redraws.
  document.addEventListener('change', (event) => {
    const select = event.target && event.target.closest && event.target.closest('#smtMyDaySelect');
    if (select) setFilter(select.value, 'myday');
    if (event.target && event.target.id === 'showScheduled') setTimeout(paint, 0);
  });
  window.applySeMachineFilter = (code) => setFilter(code, 'myday');
  function paint() {
    if (!isSe()) { document.querySelectorAll('.smt-bar').forEach((x) => x.remove()); return; }
    place('smtMyDay', 'myday', document.getElementById('smdBox'), true);
    const ev = document.getElementById('view-enquiries');
    const table = ev && (document.getElementById('leadsListViewWrap') || document.getElementById('leadsBody'));
    const card = table && (table.closest('.card') || table);
    place('smtEnq', 'enquiries', card, true);
  }
  // Re-paint after the app redraws its lists.
  ['renderLeads', 'renderTasks'].forEach((name) => {
    const fn = window[name]; if (typeof fn !== 'function' || fn.__smt) return;
    const w = function () { const r = fn.apply(this, arguments); try { paint(); } catch (e) { console.error('[se-machine]', e); } return r; };
    w.__smt = true; window[name] = w;
  });

  // ---- call card: the machine type next to the product, with "change" ----
  function cardPill() {
    const ov = document.getElementById('qqOverlay'); const sub = ov && ov.querySelector('.qq-head .qq-sub');
    if (!sub || sub.querySelector('.smt-pill, .smt-select')) return; // already there, or being changed
    const id = (sub.textContent.match(/\b(ENQ-[A-Z0-9-]+)\b/) || [])[1]; if (!id) return;
    const l = leads().find((x) => x.id === id); if (!l || !l.machine_type) return;
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'smt-pill';
    const label = () => `${short(l.machine_type)}${l.machine_type_auto ? ' (auto)' : ''} ▾`;
    btn.textContent = label(); btn.title = 'Machine type: tap to change';
    btn.onclick = async () => {
      const list = await loadTypes(); if (!list.length) return;
      const sel = document.createElement('select'); sel.className = 'smt-select'; sel.setAttribute('aria-label', 'Machine type');
      sel.innerHTML = `<option value="">Automatic${l.machine_type_detected ? ` (${esc(short(l.machine_type_detected))})` : ''}</option>` + list.map((t) => `<option value="${esc(t.code)}"${!l.machine_type_auto && t.code === l.machine_type ? ' selected' : ''}>${esc(t.label)}</option>`).join('');
      btn.replaceWith(sel); sel.focus();
      const done = async (save) => {
        if (save) {
          try { const r = await api(`/leads/${encodeURIComponent(id)}/machine-type`, { method: 'PATCH', body: { machine_type: sel.value } });
            Object.assign(l, { machine_type: r.machine_type, machine_type_label: r.machine_type_label, machine_type_auto: r.machine_type_auto, machine_type_detected: r.machine_type_detected });
            if (typeof showToast === 'function') showToast(`Machine type: ${r.machine_type_label}${r.machine_type_auto ? ' (automatic)' : ''}`);
          } catch (e) { if (typeof showToast === 'function') showToast((e && e.message) || 'Could not save', 'error'); }
        }
        btn.textContent = label(); sel.replaceWith(btn); paint();
      };
      sel.onchange = () => done(true); sel.onblur = () => { if (sel.isConnected) done(false); };
    };
    const meta = ov.querySelector('.qq-ws .qq-ws-meta'); // Sales Engineer's window: beside the stage, so the line below never wraps for it
    if (meta) { if (meta.querySelector('.smt-pill, .smt-select')) return; meta.appendChild(btn); return; }
    sub.appendChild(document.createTextNode(' ')); sub.appendChild(btn);
  }
  // The screens redraw themselves at different moments (My Day on its own timer, the card when opened): keep the chips
  // and the card pill in step. paint() only writes when the chips changed, so this does not loop.
  let t = null;
  new MutationObserver(() => { if (!isSe()) return; cardPill(); clearTimeout(t); t = setTimeout(() => { try { paint(); } catch (_) { /* next change */ } }, 150); })
    .observe(document.body, { childList: true, subtree: true });

  function start() { paint(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.seMachinePaint = paint;
})();
