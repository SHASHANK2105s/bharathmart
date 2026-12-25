/* Sales Engineer "My Day", simple version (18 Nov 2026, owner: "very complex for the sales engineer to manage, make it
 * simple and premium").
 * The old My Day showed 4 overlapping count boxes, a click-to-call banner, a filter bar and one long table of mixed rows
 * whose buttons moved from row to row. For the Sales Engineer it now opens on:
 *   1. one line: "19 customers to call · 15 are late"
 *   2. three tabs: To call now (same count as Home) · Coming up · No next step
 *   3. "To call now" grouped as Late (oldest first) and Today (by time)
 *   4. one card per customer: name, company, a short plain reason, a time tag, and always the same buttons in the same
 *      place: Log call (main), call, and "..." (reschedule, done, open enquiry, WhatsApp)
 * Data: the CRM's one shared My Day list (window.buildMyDayItems, app.js), so Home, this screen and the old table agree.
 * The old screen is kept, unchanged, behind "Show full table" (the CRM and its tests keep using it).
 * Loaded after app.js. Other roles are not affected. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => (Number(n) || 0).toLocaleString('en-IN');
  const isSe = () => document.body.classList.contains('se-workspace');
  let tab = 'now'; let showOld = false; let openMenu = null; let filt = 'all'; let focusMode = null; let pendingFocus = null; // filt: the chosen box (1 Dec 2026)
  try { showOld = sessionStorage.getItem('tp.smdOld') === '1'; } catch (_) { /* per tab */ }

  const today = () => (typeof todayISO === 'function' ? todayISO() : new Date().toISOString().slice(0, 10));
  const UNCLASSIFIED_MACHINE = '__unclassified__';
  const active = (t) => (typeof isTaskActive === 'function' ? isTaskActive(t) : ['open', 'scheduled', 'overdue'].includes(t.status));
  function filterMachineItems(items) {
    const rawFilter = String(window._seMachineFilter || '').trim();
    const filter = rawFilter === UNCLASSIFIED_MACHINE ? rawFilter : rawFilter.toUpperCase();
    if (!filter) return items;
    const source = (window.cache && window.cache.leads) || (typeof cache !== 'undefined' && cache.leads) || [];
    const byLead = new Map(source.map((l) => [String(l.id), String(l.machine_type || '').trim().toUpperCase()]));
    return items.filter((t) => {
      const type = String(t.machine_type || byLead.get(String(t.lead_id)) || '').trim().toUpperCase();
      return filter === UNCLASSIFIED_MACHINE ? !type : type === filter;
    });
  }
  const dayDiff = (iso) => Math.round((Date.parse(`${today()}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) / 864e5);
  const timeOf = (t) => t.due_time || (Number(t.due_at) > 0 ? new Date(Number(t.due_at)).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }) : '');

  // One short, plain reason per card.
  function reason(t) {
    const notes = String(t.notes || '').replace(/^Follow up:\s*/i, '').replace(/^Last outcome:\s*/i, '').trim();
    if (t._kind === 'newlead') return { tag: 'New enquiry', text: String(t.notes || '').replace(/^Call now\s*·?\s*/i, '') || 'First call' };
    if (t._kind === 'callback') return { tag: 'Call back', text: notes && !/scheduled callback|callback scheduled/i.test(notes) ? `Last time: ${notes}` : 'Call back as promised' };
    if (t._kind === 'collection') return { tag: 'Payment', text: notes };
    if (t._kind === 'nostep') return { tag: 'No next step', text: String(t.notes || '').replace(/\s*·\s*log the call and set a follow-up$/i, '') };
    if (t._kind === 'response') return { tag: 'Customer response', text: t.notes || 'Review the customer’s response and choose the next action' };
    if (t._kind === 'quote_response') return { tag: 'Quotation reply', text: t.notes || 'Waiting for the customer to reply to the quotation' };
    const type = String(t.type || 'Follow-up');
    if (/quotation/i.test(notes) || /quotation/i.test(type)) return { tag: 'Quotation', text: notes || 'Follow up on the quotation' };
    if (/visit/i.test(type)) return { tag: 'Visit', text: notes || 'Customer visit' };
    if (/whatsapp/i.test(type)) return { tag: 'WhatsApp', text: notes || 'Send a WhatsApp' };
    if (/amc/i.test(type)) return { tag: 'AMC', text: notes || type };
    // "Follow up: Interested" is the outcome of the last call.
    if (/^Follow up:/i.test(String(t.notes || '')) && notes && notes.length <= 40) return { tag: 'Follow-up', text: `Last time: ${notes.toLowerCase()}` };
    return { tag: 'Follow-up', text: notes && !/^follow-?up( call)?$/i.test(notes) ? notes : 'Call to follow up' };
  }

  function when(t) {
    if (t._kind === 'nostep' || !t.due_date) return { text: 'Set a follow-up', tone: 'amber' };
    const d = dayDiff(t.due_date); const tm = timeOf(t);
    if (t._fcOverdue) return { text: 'First contact overdue', tone: 'red' }; // D2: the deadline managers are alerted on
    if (t._kind === 'newlead' && d > 0) return { text: `Waiting ${d} day${d === 1 ? '' : 's'}`, tone: 'red' };
    if (d > 1) return { text: `${d} days late`, tone: 'red' };
    if (d === 1) return { text: 'Late since yesterday', tone: 'red' };
    if (d === 0) { const due = Number(t.due_at) || 0; return due && due <= Date.now() ? { text: tm ? `Due now · ${tm}` : 'Due now', tone: 'blue' } : { text: tm ? `Today · ${tm}` : 'Today', tone: '' }; }
    if (d === -1) return { text: tm ? `Tomorrow · ${tm}` : 'Tomorrow', tone: '' };
    return { text: new Date(`${t.due_date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + (tm ? ` · ${tm}` : ''), tone: '' };
  }

  function lists() {
    let all = (typeof window.buildMyDayItems === 'function' ? window.buildMyDayItems() : []).filter(active);
    // Machine selection applies to every tab and to the focused Home queues.
    all = filterMachineItems(all);
    const t0 = today();
    const ts = (t) => Number(t.due_at) || Date.parse(`${t.due_date}T23:59:00+05:30`) || 0;
    // 13 Dec 2026 (D2): a missed first contact is overdue even when its call-back is later (app.js isMyDayOverdue).
    const od = (t) => (typeof window.isMyDayOverdue === 'function' ? window.isMyDayOverdue(t, t0) : (t.due_date && t.due_date < t0));
    const late = all.filter(od).sort((a, b) => ts(a) - ts(b));
    const now = all.filter((t) => t.due_date === t0 && !od(t)).sort((a, b) => ts(a) - ts(b));
    const later = all.filter((t) => t.due_date && t.due_date > t0 && !od(t)).sort((a, b) => ts(a) - ts(b));
    const nostep = all.filter((t) => !t.due_date);
    // 1 Dec 2026 (owner): four boxes, like the Enquiries boxes - 1 All calls, 2 Fresh leads (assigned today), 3 Follow-ups
    // set for today (call-backs, follow-ups, quotation follow-ups), 4 Payment follow-ups (instalments due or promised
    // today). "All calls" lists every section; anything from earlier days sits in "Missed earlier" so nothing is lost.
    const due = [...late, ...now];
    const isPay = (t) => t._kind === 'collection' || /payment/i.test(String(t.type || ''));
    const isQuote = (t) => !isPay(t) && t._kind !== 'newlead' && (/quotation/i.test(String(t.type || '')) || /quotation|\bQT-/i.test(String(t.notes || '')));
    const isFollow = (t) => !isPay(t) && t._kind !== 'newlead' && (isQuote(t) || t._kind === 'callback' || (t._kind === 'task' && /follow|call ?back|callback|^call$/i.test(String(t.type || 'Follow-up'))));
    const onDay = (t) => t.due_date === t0;
    const steps = [
      ['fresh', 'New enquiries', 'enquiries assigned to you today', now.filter((t) => t._kind === 'newlead'), 8],
      ['follow', 'Follow-ups', "call-backs, follow-ups and quotation follow-ups set for today", now.filter(isFollow), 6],
      ['pay', 'Payment follow-ups', 'instalments due or promised today', now.filter(isPay), 5],
    ];
    const used = new Set(steps.flatMap((x) => x[3]));
    steps.push(['other', 'Other calls today', 'AMC, visits and other tasks', now.filter((t) => !used.has(t)), 5]);
    steps.push(['late', 'Missed earlier', 'from earlier days: enquiries not called yet, follow-ups and payments - call these too', late, 6]);
    void onDay;
    return { late, now, later, nostep, steps };
  }
  // A simple call schedule: each step gets a time slot from its number of calls (about 8 min a fresh lead, 6 a follow-up,
  // 5 a payment or other call), starting now (or 10 am if earlier).
  function schedule(steps) {
    const ist = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const start = new Date(ist); start.setHours(10, 0, 0, 0);
    let t = ist > start ? new Date(Math.ceil(ist.getTime() / 300000) * 300000) : start;
    const fmt = (d) => d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    return steps.map(([k, , , items, per]) => {
      if (!items.length) return { k, slot: '' };
      const mins = items.length * per; const from = new Date(t); t = new Date(t.getTime() + mins * 60000);
      return { k, slot: `${fmt(from)} – ${fmt(t)} · about ${mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60 ? `${mins % 60} min` : ''}`.trim() : `${mins} min`}` };
    });
  }

  // Requirement already taken, per customer (GET /api/requirements/mine), loaded once per My Day visit.
  let reqSum = {}; let reqLoading = false; let reqLoadedAt = 0;
  function loadReq() {
    if (reqLoading || Date.now() - reqLoadedAt < 60000 || typeof api !== 'function') return;
    reqLoading = true;
    api('/requirements/mine').then((r) => { reqSum = (r && r.summaries) || {}; reqLoadedAt = Date.now(); render(); }).catch(() => { reqLoadedAt = Date.now(); }).finally(() => { reqLoading = false; });
  }

  // ---- Start calling (1 Dec 2026, owner: "click and start calling, a complete day schedule") -----------------------
  // The day's customers in plan order (fresh leads, follow-ups, quotation follow-ups, payments due, the rest). The first call card opens; when it closes, a bar offers the next customer.
  // Final completion (11 Dec 2026, decisions 3.2 / 3.3): Start calling leaves out customers it cannot call - a number
  // Inside Sales is verifying, or an e-mail-only enquiry with no phone. They stay on the list with their reason.
  function uncallable(t) {
    const l = (typeof cache !== 'undefined' && cache && Array.isArray(cache.leads)) ? cache.leads.find((x) => String(x.id) === String(t.lead_id)) : null;
    if (!l) return '';
    if (l.disposition === 'wrong_number') return 'number to verify';
    if (!String(l.phone || '').replace(/\D/g, '')) return 'e-mail only';
    return '';
  }
  function skippedOf(L) { const seen = new Set(); let n = 0; (L.steps || []).forEach(([, , , items]) => items.forEach((t) => { if (!t.lead_id || seen.has(t.lead_id)) return; seen.add(t.lead_id); if (uncallable(t)) n += 1; })); return n; }
  function queueOf(L) {
    const seen = new Set(); const out = [];
    (L.steps || []).forEach(([, , , items]) => items.forEach((t) => { if (!t.lead_id || seen.has(t.lead_id) || uncallable(t)) return; /* payments due are calls too (1 Dec 2026) */ seen.add(t.lead_id); out.push({ id: t.lead_id, name: String(t.lead_name || 'Customer').split(' · ')[0] }); }));
    return out;
  }
  // 18 Dec 2026 (D3): the list counts calls; "Start calling" counts customers. Say both, so the figures add up.
  function callsNote(items) {
    const ids = [...new Set(items.map((t) => t.lead_id).filter(Boolean))]; const why = ids.map((id) => uncallable({ lead_id: id })).filter(Boolean);
    const text = typeof window.seSkippedText === 'function' ? window.seSkippedText(why) : '';
    return ` · <b>${num(ids.length - why.length)}</b> customer${ids.length - why.length === 1 ? '' : 's'} to call now${text ? ` <small class="smd-skip">(${esc(text)})</small>` : ''}`;
  }
  let run = null;
  function runBar() {
    let bar = $('smdRunBar');
    if (!run) { if (bar) bar.remove(); return; }
    if (!bar) { bar = document.createElement('div'); bar.id = 'smdRunBar'; bar.className = 'smd-runbar'; bar.setAttribute('role', 'status'); document.body.appendChild(bar); }
    const next = run.list[run.i];
    bar.innerHTML = next ? `<span>Calling your day · <b>${run.i} of ${run.list.length}</b> done</span><span class="smd-run-next">Next: <b>${esc(next.name)}</b></span>
        <button type="button" class="smd-main" data-run="next">Call next ▶</button><button type="button" class="smd-icon smd-run-stop" data-run="stop">Stop</button>`
      : `<span>✓ Done: <b>${run.list.length}</b> customer${run.list.length === 1 ? '' : 's'} called today.</span><button type="button" class="smd-icon smd-run-stop" data-run="stop">Close</button>`;
    bar.querySelectorAll('[data-run]').forEach((b) => { b.onclick = () => { if (b.dataset.run === 'stop') { run = null; runBar(); } else openNext(); }; });
  }
  function openNext() {
    if (!run) return; const next = run.list[run.i]; if (!next) { runBar(); return; }
    run.i += 1; run.waiting = true;
    const bar = $('smdRunBar'); if (bar) bar.hidden = true;
    const open = () => { if (run && typeof window.openQuickCall === 'function') window.openQuickCall(next.id); };
    if (window.seCallsPage && window.seCallsPage.ensureLead) window.seCallsPage.ensureLead(next.id).then(open, open); else open();
  }
  // 11 Dec 2026 (SE redesign §11): the Customer Workspace offers "Save & next" while a Start-calling run is on.
  window.seMyDayRun = { active: () => !!(run && run.list[run.i]), nextName: () => (run && run.list[run.i] ? run.list[run.i].name : ''), next: () => openNext(),
    start: (list) => { if (!list || !list.length) return; run = { list, i: 0, waiting: false }; openNext(); } };
  function startRun() {
    const L = lists(); const list = queueOf({ steps: L.steps.filter(([k]) => filt === 'all' || k === filt) }); if (!list.length) return;
    run = { list, i: 0, waiting: false }; openNext();
  }
  // When the call card closes during a run, show the bar with the next customer.
  (function watchCard() {
    const ov = document.getElementById('qqOverlay');
    if (!ov) { setTimeout(watchCard, 1000); return; }
    new MutationObserver(() => { if (run && run.waiting && ov.hidden) { run.waiting = false; runBar(); const bar = $('smdRunBar'); if (bar) { bar.hidden = false; const n = bar.querySelector('[data-run="next"]'); if (n) n.focus(); } } })
      .observe(ov, { attributes: true, attributeFilter: ['hidden'] });
  })();

  // Step cards in the Enquiries style (1 Dec 2026, owner: "like the boxes in Enquiries"): label, big count, one line.
  const money = (n) => (typeof window.fmtShortVal === 'function' ? window.fmtShortVal(n) : `₹${(Number(n) || 0).toLocaleString('en-IN')}`);
  function quotedValue(items) {
    const qs = (window.cache && window.cache.quotations) || (typeof cache !== 'undefined' && cache.quotations) || [];
    return items.reduce((sum, t) => {
      const q = qs.filter((x) => x.lead_id === t.lead_id && ['sent', 'viewed', 'accepted'].includes(x.status)).sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0))[0];
      return sum + (q ? (Number(q.total_amount) || parseFloat(String(q.amount || '').replace(/[^0-9.]/g, '')) || 0) : 0);
    }, 0);
  }
  // Money still open on my orders (GET /api/collections/pending), shown on the Payments card when nothing falls due today.
  let payOpen = 0; let payAt = 0; let payLoading = false;
  function loadPayOpen() {
    if (payLoading || Date.now() - payAt < 60000 || typeof api !== 'function') return;
    payLoading = true;
    api('/collections/pending').then((r) => { payOpen = Number(r && r.totals && r.totals.outstanding) || 0; payAt = Date.now(); render(); }).catch(() => { payAt = Date.now(); }).finally(() => { payLoading = false; });
  }
  // 23 Dec 2026 (dealer brief F): dealers waiting for this engineer (open dealer messages they answer, open dealer
  // quotation requests on their enquiries), GET /api/dealer-admin/my-waiting; at most once a minute.
  let dlrItems = []; let dlrAt = 0; let dlrLoading = false;
  function loadDealerWaiting() {
    if (dlrLoading || Date.now() - dlrAt < 60000 || typeof api !== 'function') return;
    dlrLoading = true;
    api('/dealer-admin/my-waiting').then((r) => { dlrItems = (r && r.items) || []; dlrAt = Date.now(); render(); }).catch(() => { dlrAt = Date.now(); }).finally(() => { dlrLoading = false; });
  }
  function dealerStrip() {
    loadDealerWaiting();
    if (!dlrItems.length) return '';
    return `<section class="smd-dealer" aria-label="Dealers waiting for you"><h3>Dealers waiting for you <span>${num(dlrItems.length)}</span></h3><ul>${dlrItems.slice(0, 5).map((i) => `<li><span><b>${esc(i.dealer || 'Dealer')}</b> · ${esc(i.label)}${i.lead_id ? ` · ${esc(i.lead_id)}` : ''}${i.text ? `<br><span class="smd-dealer-t">${esc(i.text)}</span>` : ''}</span>${i.lead_id ? `<button type="button" class="smd-main" data-smd="open" data-lead="${esc(i.lead_id)}">Open</button>` : ''}</li>`).join('')}</ul>${dlrItems.length > 5 ? `<p class="smd-dealer-t">and ${num(dlrItems.length - 5)} more</p>` : ''}</section>`;
  }
  function ribbon(L) {
    loadPayOpen();
    const t0 = today();
    const line = (k, items) => {
      if (k === 'all') { const n = items.filter((t) => t.due_date && t.due_date < t0).length; return n ? `${num(n)} missed earlier` : 'all for today'; }
      if (k === 'fresh') return items.length ? 'assigned today' : 'none assigned today';
      if (k === 'follow') { const q = items.filter((t) => /quotation|\bQT-/i.test(`${t.type || ''} ${t.notes || ''}`)).length; return items.length ? (q ? `${num(q)} on quotations` : 'set for today') : 'none set for today'; }
      if (k === 'quote') return items.length ? 'scheduled for today' : 'none scheduled today';
      if (k === 'pay') { const v = items.reduce((a, t) => a + (Number(t.amount) || 0), 0); return v ? `${money(v)} to collect today` : (payOpen > 0 ? `none today · ${money(payOpen)} open` : 'none today'); }
      return 'AMC, visits, tasks';
    };
    const by = Object.fromEntries(L.steps.map(([k, , , items]) => [k, items]));
    const all = L.steps.flatMap(([, , , items]) => items);
    const quotes = quotationQueue();
    const boxes = [['all', 'All calls', all], ['fresh', 'New enquiries', by.fresh], ['follow', 'Follow-ups', by.follow], ['pay', 'Payment follow-ups', by.pay], ['quote', 'Quotation follow-ups', quotes]];
    return `<div class="exec-pipeline-ribbon smd-ribbon" role="tablist" aria-label="Filter today’s work">${boxes.map(([k, label, items], n) => `<div role="tab" aria-selected="${k === 'quote' ? tab === 'quotations' : filt === k}" class="exec-stage-card smd-rc${(k === 'quote' ? tab === 'quotations' : filt === k) ? ' active' : ''}${items.length ? '' : ' smd-rc-empty'}${k === 'pay' && items.length ? ' smd-rc-pay' : ''}" data-filt="${k}" tabindex="0" title="Show ${esc(label.toLowerCase())}">
        <div class="exec-stage-label"><span class="smd-rc-n">${n + 1}</span><span class="smd-plan-l">${esc(label)}</span></div>
        <div class="exec-stage-count">${num(items.length)}</div>
        <div class="exec-stage-val">${esc(line(k, items))}</div></div>`).join('')}</div>`;
  }

  function card(t) {
    const r = reason(t); const w = when(t);
    const name = String(t.lead_name || 'Customer'); const [who, company] = name.split(' · ');
    const lead = esc(t.lead_id || '');
    // 18 Dec 2026 (D4): no call or WhatsApp button while Inside Sales verifies the number; the card says why.
    const held = uncallable(t) === 'number to verify';
    const canLog = t.lead_id && typeof canUseQuickCall === 'function' && canUseQuickCall();
    const primary = t._kind === 'collection'
      ? `<button type="button" class="smd-main" data-smd="pay" data-order="${esc(t.order_id)}">Report payment</button>`
      : t._kind === 'response' ? `<button type="button" class="smd-main" data-smd="review" data-lead="${lead}">Review response</button>`
      : t._kind === 'quote_response' ? `<button type="button" class="smd-main" data-smd="review-quote" data-quote="${esc(t.id)}">Review quote</button>`
      : canLog ? `<button type="button" class="smd-main quick-update-btn" data-quick-lead="${lead}" data-smd="log" data-lead="${lead}"${/\bAMC\b/i.test(String(t.type || '')) ? ` data-ctx="amc" data-ctx-note="${esc(String(t.notes || t.type || '').slice(0, 200))}"` : ''}>${held ? 'View' : 'Open'}</button>`
        : `<button type="button" class="smd-main" data-smd="open" data-lead="${lead}">Open</button>`;
    const menu = [
      t._kind === 'task' ? `<button type="button" role="menuitem" data-smd="resched" data-task="${esc(t.id)}">Reschedule</button>` : '',
      t._kind === 'task' ? `<button type="button" role="menuitem" data-smd="done" data-task="${esc(t.id)}">Mark done</button>` : '',
      t.lead_id && !canLog ? `<button type="button" role="menuitem" data-smd="open" data-lead="${lead}">Open</button>` : '', // 18 Dec 2026 (Batch 2): the main button already opens the customer
      t.lead_phone && !held ? `<button type="button" role="menuitem" data-smd="wa" data-phone="${esc(t.lead_phone)}">WhatsApp</button>` : '',
    ].filter(Boolean).join('');
    return `<li class="smd-card ${w.tone === 'red' ? 'is-late' : ''}">
      <span class="smd-av" aria-hidden="true">${esc(who.trim().charAt(0).toUpperCase() || '?')}</span>
      <div class="smd-main-col">
        <div class="smd-who"><b>${esc(who)}</b>${company ? `<span>${esc(company)}</span>` : ''}</div>
        <div class="smd-why"><span class="smd-tag smd-tag-${esc(r.tag.toLowerCase().replace(/[^a-z]+/g, '-'))}">${esc(r.tag)}</span><span class="smd-text" title="${esc(r.text)}">${esc(r.text)}</span></div>
        ${held ? '<div class="smd-req"><b>Number being verified by Inside Sales.</b> Calling and WhatsApp start again when it is confirmed.</div>' : ''}
        ${t._kind !== 'newlead' && reqSum[t.lead_id] ? `<div class="smd-req" title="${esc(reqSum[t.lead_id])}"><span aria-hidden="true">📋</span> ${esc(reqSum[t.lead_id])}</div>` : ''}
      </div>
      <span class="smd-when ${w.tone}">${esc(w.text)}</span>
      <div class="smd-acts">
        ${primary}
        ${t.lead_phone && t.lead_id && !held ? `<button type="button" class="smd-icon" data-smd="call" data-lead="${lead}" title="Call ${esc(t.lead_phone)}" aria-label="Call ${esc(who)}">📞</button>` : ''}
        ${menu ? `<div class="smd-more"><button type="button" class="smd-icon" data-smd="menu" aria-haspopup="true" aria-expanded="false" aria-label="More actions for ${esc(who)}">⋯</button><div class="smd-menu" role="menu" hidden>${menu}</div></div>` : ''}
      </div></li>`;
  }

  function section(title, items, note) {
    if (!items.length) return '';
    return `<section class="smd-sec"><h3>${esc(title)} <span>${num(items.length)}</span>${note ? `<small>${esc(note)}</small>` : ''}</h3><ul class="smd-list">${items.map(card).join('')}</ul></section>`;
  }

  function focusedQueue() {
    const w = window._myWork || {};
    const all = (typeof window.buildMyDayItems === 'function' ? window.buildMyDayItems() : []).filter(active);
    if (focusMode === 'calls') return { title: 'Calls to make', items: filterMachineItems(all).filter((t) => (t.due_date && t.due_date <= today()) || (typeof window.isMyDayOverdue === 'function' && window.isMyDayOverdue(t))), kind: 'tasks' };
    if (focusMode === 'uncontacted') return { title: 'Uncontacted enquiries', items: filterMachineItems((w.new_leads || []).map((l) => ({ ...l, lead_id: l.id, lead_name: l.name, lead_phone: l.phone, _kind: 'newlead', notes: 'First call' }))), kind: 'tasks' };
    if (focusMode === 'quotations') return { title: 'Quotations to follow up', items: filterMachineItems((w.quotations_awaiting_followup || []).map((q) => ({ ...q, lead_id: q.lead_id, lead_name: q.lead_name || 'Customer', _kind: 'quote', notes: `Quotation ${q.quote_no || q.number || q.id}` }))), kind: 'quotes' };
    if (focusMode === 'orders') return { title: 'Orders to follow up or collect', items: filterMachineItems((w.orders_requiring_followup || []).map((o) => ({ ...o, lead_id: o.lead_id, lead_name: o.lead_name || 'Customer', _kind: 'order', notes: `Order ${o.order_no || o.order_number || o.id}` }))), kind: 'orders' };
    return null;
  }
  function quotationQueue() {
    const w = window._myWork || {};
    const toTimestamp = (value) => {
      if (value == null || value === '') return 0;
      if (typeof value === 'number' || /^\d+$/.test(String(value))) {
        const n = Number(value);
        return n > 0 ? (n < 1e12 ? n * 1000 : n) : 0;
      }
      const parsed = Date.parse(value);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    // The work API also returns quotes merely waiting for a reply. My Day is a daily schedule,
    // so include only quotes with a follow-up explicitly scheduled for today in India time.
    return filterMachineItems((w.quotations_awaiting_followup || []).map((q) => {
      const dueAt = toTimestamp(q.next_followup_at);
      const dueDate = dueAt ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(dueAt)) : '';
      return { ...q, lead_id: q.lead_id, lead_name: q.lead_name || 'Customer', due_at: dueAt || null, due_date: dueDate, _kind: 'quote', notes: `Quotation ${q.quote_no || q.number || q.id}` };
    }).filter((q) => q.due_date === today() && ['sent', 'viewed'].includes(String(q.status || '').toLowerCase()))
      .sort((a, b) => a.due_at - b.due_at));
  }
  function focusView(key) {
    focusMode = ['calls', 'uncontacted', 'quotations', 'orders'].includes(key) ? key : 'calls';
    pendingFocus = null; tab = 'focus'; filt = 'all'; openMenu = null; render();
  }

  function responseQueue() {
    const w = window._myWork || {};
    const labels = {interested:'Interested',wants_quotation:'Wants a quotation',price_too_high:'Price is too high',technical_clarification:'Needs technical clarification',wants_demo:'Wants a demonstration',wants_site_visit:'Wants a site visit',needs_time:'Needs time to decide',management_discussion:'Discussing with management',not_interested:'Not interested',unable_to_contact:'Unable to contact',callback_requested:'Call back requested',other:'Other'};
    const actionItems = (w.customer_responses_pending || []).map((r) => {
      const due = r.next_followup_at ? new Date(r.next_followup_at) : null;
      const dueAt = due && Number.isFinite(due.getTime()) ? due.getTime() : null;
      const dueDate = dueAt ? new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Kolkata', year:'numeric', month:'2-digit', day:'2-digit' }).format(due) : '';
      const detail = [labels[r.customer_response] || r.customer_response, r.response_remarks || r.objections || r.notes].filter(Boolean).join(' · ');
      return { ...r, lead_id:r.lead_id, lead_name:r.lead_name || 'Customer', lead_phone:r.lead_phone, due_at:dueAt, due_date:dueDate, notes:detail, _kind:'response' };
    });
    const quoteItems = (w.quotations_awaiting_customer_response || []).map((q) => ({ ...q, id:q.id, lead_id:q.lead_id, lead_name:q.lead_name || 'Customer', notes:`Quotation ${q.quote_no || q.number || q.id} · waiting for customer reply`, _kind:'quote_response' }));
    return filterMachineItems([...actionItems, ...quoteItems]);
  }

  function completedTodayQueue() {
    const rows = (window._myWork && window._myWork.completed_today) || [];
    return filterMachineItems(rows).slice().sort((a, b) => Number(b.completed_at || 0) - Number(a.completed_at || 0));
  }
  function completedTime(ts) {
    const n = Number(ts) || Date.parse(ts);
    return Number.isFinite(n) && n > 0 ? new Date(n).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }) : 'Time not recorded';
  }

  function render() {
    const view = $('view-tasks'); if (!view) return;
    let box = $('smdBox');
    // Classes change only when they differ, so the screen's class watcher does not loop.
    const setCls = (el, c, on) => { if (el.classList.contains(c) !== on) el.classList.toggle(c, on); };
    if (!isSe()) { if (box) box.remove(); setCls(view, 'smd-on', false); setCls(view, 'smd-show-old', false); return; }
    const old = [$('ctiBanner'), $('tasksStageRibbon'), $('tasksToolbar'), $('tasksListViewWrap') && $('tasksListViewWrap').closest('.card')].filter(Boolean);
    old.forEach((el) => setCls(el, 'smd-old', true));
    setCls(view, 'smd-on', true); setCls(view, 'smd-show-old', showOld);
    const title = $('tasksTitle'); if (title) title.textContent = 'My Day';
    const eyebrow = $('tasksEyebrow'); if (eyebrow) eyebrow.textContent = '';
    if (!box) { box = document.createElement('div'); box.id = 'smdBox'; box.className = 'smd'; const top = view.querySelector('.topbar'); (top || view.firstChild).insertAdjacentElement(top ? 'afterend' : 'beforebegin', box); }
    const L = lists(); const due = L.late.length + L.now.length; loadReq();
    // 11 Dec 2026 (SE redesign §15): one customer can have two items due (e.g. a payment follow-up task and the instalment
    // itself). The line counts calls AND customers so it matches "Start calling", which calls each customer once.
    const dueCustomers = new Set([...L.late, ...L.now].map((t) => t.lead_id).filter(Boolean)).size;
    if (!['now', 'later', 'nostep', 'quotations', 'responses', 'completed', 'focus'].includes(tab)) tab = 'now';
    const quoteCount = quotationQueue().length;
    const responses = responseQueue();
    const completed = completedTodayQueue();
    const tabs = [['now', 'To call now', due], ['quotations', 'Quotation follow-ups', quoteCount], ['later', 'Coming up', L.later.length], ['nostep', 'No next step', L.nostep.length]]
      .filter(([k, , n]) => k === 'now' || k === 'quotations' || k === 'completed' || n > 0 || tab === k);
    tabs.splice(2, 0, ['responses', 'Customer responses', responses.length]);
    tabs.push(['completed', 'Completed today', completed.length]);
    let body = '';
    if (tab === 'now') {
      const slots = schedule(L.steps);
      const plan = L.steps.map(([k, label, , items], n) => `<li><button type="button" class="smd-plan-step${items.length ? '' : ' done'}" data-plan="${k}" title="${k === 'pay' ? 'Open Pending payments: every order with money to collect' : `Go to ${esc(label)}`}"><span class="smd-plan-n">${n + 1}</span><span class="smd-plan-l">${esc(label)}</span><b>${num(items.length)}</b></button></li>`).join('');
      void plan;
      const shown = L.steps.filter(([k]) => filt === 'all' || k === filt);
      body = due || quoteCount ? ''
        + (shown.some(([, , , items]) => items.length) ? '' : `<div class="smd-empty"><b>No calls due right now</b>${quoteCount ? ` You have ${num(quoteCount)} quotation follow-ups; open that card above to review them.` : esc({ fresh: 'No enquiry was assigned to you today.', follow: 'No follow-up is set for today.', pay: 'No instalment is due or promised today.' }[filt] || '')} <button type="button" class="prod-link" data-filt="all">See all calls</button></div>`)
        + shown.map(([k, label, note, items]) => { const n = L.steps.findIndex((x) => x[0] === k); return (items.length ? `<section class="smd-sec smd-step" data-step="${k}"><h3><span class="smd-step-n${k === 'late' ? ' late' : ''}">${k === 'late' ? '!' : n + 1}</span>${esc(label)} <span>${num(items.length)}</span><small>${esc(note)}${slots[n] && slots[n].slot ? ` · ${esc(slots[n].slot)}` : ''}</small></h3>
            <ul class="smd-list">${items.map(card).join('')}</ul></section>` : ''); }).join('')
        + (L.nostep.length ? `<p class="smd-nostep-hint">Then: ${num(L.nostep.length)} customer${L.nostep.length === 1 ? '' : 's'} with no next step — see the “No next step” tab.</p>` : '')
        : '<div class="smd-empty"><b>All caught up</b>No calls or quotation follow-ups are waiting right now.</div>';
    }
    if (tab === 'later') body = section('Coming up', L.later) || '<div class="smd-empty">Nothing planned yet.</div>';
    if (tab === 'nostep') body = section('No next step set', L.nostep, 'log a call and set a follow-up') || '<div class="smd-empty">Every customer has a next step.</div>';
    if (tab === 'quotations') {
      const items = quotationQueue();
      body = `<div class="smd-focus-head"><div><h3>Quotation follow-ups scheduled today <span>${num(items.length)}</span></h3><p>Only quotations with a follow-up scheduled for today are shown, filtered by your selected machine type.</p></div></div>${items.length ? `<ul class="smd-list">${items.map((item) => card(item).replace('<div class="smd-acts">', `<div class="smd-acts"><button type="button" class="smd-icon smd-record-open" data-record="quote" data-record-id="${esc(item.id)}" aria-label="Open quotation">Open quote</button>`)).join('')}</ul>` : '<div class="smd-empty"><b>No quotation follow-ups scheduled today</b>Quotes scheduled for another day or with no follow-up date are not part of today’s list.</div>'}`;
    }
    if (tab === 'responses') {
      const quoteRequests = (window._myWork && window._myWork.quotations_to_prepare || []).length;
      const techRequests = (window._myWork && window._myWork.pending_technical_clarifications || []).length;
      const quoteReplyCount = (window._myWork && window._myWork.quotations_awaiting_customer_response || []).length;
      body = `<div class="smd-focus-head"><div><h3>Customer responses awaiting action <span>${num(responses.length)}</span></h3><p>${num(quoteRequests)} quotation request${quoteRequests===1?'':'s'} to prepare · ${num(techRequests)} technical clarification${techRequests===1?'':'s'} pending · ${num(quoteReplyCount)} sent quotation${quoteReplyCount===1?'':'s'} awaiting customer reply</p></div></div>${responses.length ? `<ul class="smd-list">${responses.map(card).join('')}</ul>` : '<div class="smd-empty"><b>No customer responses waiting</b>New quotation requests, clarifications and other next steps will appear here.</div>'}`;
    }
    if (tab === 'completed') {
      body = `<div class="smd-focus-head"><div><h3>Work you completed today <span>${num(completed.length)}</span></h3><p>Calls, logged interactions, finished tasks, completed customer visits and quotations sent. Times use India Standard Time.</p></div></div>${completed.length ? `<ul class="smd-list">${completed.map((item) => `<li class="smd-card"><span class="smd-av" aria-hidden="true">✓</span><div class="smd-main-col"><div class="smd-who"><b>${esc(String(item.lead_name || 'Customer').split(' · ')[0])}</b>${String(item.lead_name || '').includes(' · ') ? `<span>${esc(String(item.lead_name).split(' · ').slice(1).join(' · '))}</span>` : ''}</div><div class="smd-why"><span class="smd-tag">${esc(item.title || 'Completed')}</span><span class="smd-text" title="${esc(item.detail || '')}">${esc(item.detail || '')}</span></div></div><span class="smd-when">${esc(completedTime(item.completed_at))}</span><div class="smd-acts"><button type="button" class="smd-icon" data-completed="${esc(item.record_type)}" data-record-id="${esc(item.quotation_id || item.id)}" data-lead="${esc(item.lead_id)}">${item.record_type === 'quotation' ? 'Open quote' : 'Open enquiry'}</button></div></li>`).join('')}</ul>` : '<div class="smd-empty"><b>No completed work recorded today yet</b>When you log calls, finish tasks, complete visits or send quotations, they will appear here.</div>'}`;
    }
    if (tab === 'focus') {
      const q = focusedQueue();
      const items = q ? q.items : [];
      const rows = items.map((item) => {
        const c = card(item);
        if (item._kind === 'quote') return c.replace('<div class="smd-acts">', `<div class="smd-acts"><button type="button" class="smd-icon smd-record-open" data-record="quote" data-record-id="${esc(item.id)}" aria-label="Open quotation">Open quote</button>`);
        if (item._kind === 'order') return c.replace('<div class="smd-acts">', `<div class="smd-acts"><button type="button" class="smd-icon smd-record-open" data-record="order" data-record-id="${esc(item.id)}" aria-label="Open order">Open order</button>`);
        return c;
      }).join('');
      body = `<div class="smd-focus-head"><div><h3>${esc(q ? q.title : 'Selected work')} <span>${num(items.length)}</span></h3><p>Showing the same records counted on your Home dashboard.</p></div><button type="button" class="smd-focus-back" data-back-all="1">Back to all calls</button></div>${rows ? `<ul class="smd-list">${rows}</ul>` : `<div class="smd-empty"><b>No matching work</b>The Home count and this queue will refresh together when your work data reloads.</div>`}`;
    }
    const narrow = window.matchMedia && window.matchMedia('(max-width: 700px)').matches;
    box.innerHTML = `
      <p class="smd-sum"><span>${tab === 'focus' && focusedQueue() ? `<b>${num(focusedQueue().items.length)}</b> ${esc(focusedQueue().title.toLowerCase())}${focusMode === 'calls' ? callsNote(focusedQueue().items) : ''}` : tab === 'quotations' ? `<b>${num(quoteCount)}</b> quotation follow-ups` : tab === 'completed' ? `<b>${num(completed.length)}</b> activities completed today` : due ? `<b>${num(due)}</b> call${due === 1 ? '' : 's'} due${dueCustomers !== due ? ` for <b>${num(dueCustomers)}</b> customer${dueCustomers === 1 ? '' : 's'}` : ''}${L.late.length ? ` · <b class="late">${num(L.late.length)} ${L.late.length === 1 ? 'is' : 'are'} late</b>` : ''}` : 'No calls due right now'}</span>
        ${(() => { const q = queueOf({ steps: L.steps.filter(([k]) => filt === 'all' || k === filt) }); return q.length && tab === 'now' ? `<button type="button" class="smd-start" data-smd-start="1">▶ Start calling · ${num(q.length)} customer${q.length === 1 ? '' : 's'}</button>${(() => { const sk = skippedOf({ steps: L.steps.filter(([k]) => filt === 'all' || k === filt) }); return sk ? ` <small class="smd-skip">${num(sk)} not included: number being verified or e-mail only</small>` : ''; })()}` : ''; })()}</p>
      ${tab === 'focus' ? '' : dealerStrip()}
      ${tab === 'focus' ? '' : `<div class="smd-tabs" role="tablist" aria-label="My Day">${tabs.map(([k, l, n]) => `<button type="button" role="tab" aria-selected="${tab === k}" class="smd-tab${tab === k ? ' on' : ''}" data-tab="${k}" aria-label="${esc(l)}, ${num(n)}">${esc(narrow ? ({ now: 'To call', quotations: 'Quotes', responses:'Responses', completed:'Done', later: 'Later', nostep: 'No step' })[k] : l)} <span>${num(n)}</span></button>`).join('')}</div>`}
      ${tab === 'focus' ? '' : ribbon(L)}
      <div class="smd-body" role="tabpanel">${body}</div>
      <button type="button" class="smd-oldbtn" aria-expanded="${showOld}">${showOld ? 'Hide full table ▴' : 'Show full table ▾'}</button>`;
    wire(box);
  }

  function closeMenu() { if (openMenu) { openMenu.hidden = true; const b = openMenu.previousElementSibling; if (b) b.setAttribute('aria-expanded', 'false'); openMenu = null; } }
  function wire(box) {
    box.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; render(); }; });
    // The plan: a step jumps to its list; "Pending payments" opens the full screen (orders without dates are there too).
    box.querySelectorAll('[data-filt]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.filt === 'quote') { tab = 'quotations'; filt = 'all'; render(); const quoteTab = box.querySelector('[data-tab="quotations"]'); if (quoteTab) quoteTab.focus(); return; }
        filt = b.dataset.filt; render(); const f = document.querySelector(`#smdBox [data-filt="${filt}"].smd-rc`); if (f) f.focus();
      };
      if (b.classList.contains('smd-rc')) b.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } };
    });
    box.querySelectorAll('[data-plan]').forEach((b) => { b.onclick = () => {
      const sec = box.querySelector(`.smd-step[data-step="${b.dataset.plan}"]`);
      if (b.dataset.plan === 'pay' && !sec) { if (typeof window.openPendingPayments === 'function') window.openPendingPayments(); return; }
      if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }; });
    const startBtn = box.querySelector('[data-smd-start]'); if (startBtn) startBtn.onclick = () => startRun();
    const backAll = box.querySelector('[data-back-all]'); if (backAll) backAll.onclick = () => { focusMode = null; tab = 'now'; filt = 'all'; render(); };
    box.querySelectorAll('[data-record]').forEach((b) => { b.onclick = () => {
      const id = b.dataset.recordId;
      if (b.dataset.record === 'quote' && typeof window.openQuoteModal === 'function') window.openQuoteModal(id);
      else if (b.dataset.record === 'order' && typeof window.openOrderDetail === 'function') window.openOrderDetail(id);
    }; });
    box.querySelectorAll('[data-completed]').forEach((b) => { b.onclick = () => {
      if (b.dataset.completed === 'quotation' && typeof window.openQuoteModal === 'function') window.openQuoteModal(b.dataset.recordId);
      else if (b.dataset.lead && typeof window.openEnquiry === 'function') window.openEnquiry(b.dataset.lead);
    }; });
    box.querySelector('.smd-oldbtn').onclick = () => { showOld = !showOld; try { sessionStorage.setItem('tp.smdOld', showOld ? '1' : '0'); } catch (_) { /* ignore */ } render(); };
    box.querySelectorAll('[data-smd]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation(); const a = b.dataset.smd;
        if (a === 'menu') { const m = b.nextElementSibling; const was = openMenu === m; closeMenu(); if (!was) { m.hidden = false; b.setAttribute('aria-expanded', 'true'); openMenu = m; const f = m.querySelector('button'); if (f) f.focus(); } return; }
        closeMenu();
        if (a === 'log' && typeof window.openQuickCall === 'function') window.openQuickCall(b.dataset.lead, b.dataset.ctx ? { context: b.dataset.ctx, contextNote: b.dataset.ctxNote || '' } : {});
        else if (a === 'call' && typeof window.triggerClickToDial === 'function') window.triggerClickToDial(b.dataset.lead, false);
        else if (a === 'open' && typeof window.openEnquiry === 'function') window.openEnquiry(b.dataset.lead);
        else if (a === 'review' && typeof window.openLeadActions === 'function') window.openLeadActions(b.dataset.lead);
        else if (a === 'review-quote' && typeof window.openQuoteModal === 'function') window.openQuoteModal(b.dataset.quote);
        else if (a === 'pay' && typeof window.openOrderPayments === 'function') window.openOrderPayments(b.dataset.order);
        else if (a === 'resched' && typeof window.openRescheduleModal === 'function') window.openRescheduleModal(b.dataset.task);
        else if (a === 'done' && typeof window.completeTask === 'function') window.completeTask(b.dataset.task);
        else if (a === 'wa') { const d = String(b.dataset.phone || '').replace(/\D/g, ''); window.open(`https://wa.me/${d.length === 10 ? '91' + d : d}`, '_blank', 'noopener'); }
      };
    });
  }
  document.addEventListener('click', (e) => { if (openMenu && !openMenu.parentElement.contains(e.target)) closeMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openMenu) { const b = openMenu.previousElementSibling; closeMenu(); if (b) b.focus(); } });

  // Redraw whenever the CRM redraws My Day (after every refresh, call logged, task done) and when My Day is opened.
  function hook() {
    const fn = window.renderTasks;
    if (typeof fn !== 'function' || fn.__smd) return false;
    window.renderTasks = function () { const r = fn.apply(this, arguments); try { render(); } catch (e) { console.error('[se-myday]', e); } return r; };
    window.renderTasks.__smd = true;
    return true;
  }
  if (!hook()) { let n = 0; const t = setInterval(() => { if (hook() || ++n > 40) clearInterval(t); }, 250); }
  function start() {
    const view = $('view-tasks'); if (!view) return;
    // Redraw when My Day is opened, and when the workspace (Sales Engineer or not) is set after sign-in.
    let wasActive = false; let wasSe = isSe();
    new MutationObserver(() => { const a = view.classList.contains('active'); if (a && !wasActive) { if (pendingFocus) focusView(pendingFocus); else { focusMode = null; tab = 'now'; filt = 'all'; } /* normal opens retain the familiar all-calls view */ try { render(); } catch (e) { console.error('[se-myday]', e); } } wasActive = a; }).observe(view, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(() => { const se = isSe(); if (se !== wasSe) { wasSe = se; try { render(); } catch (_) { /* ignore */ } } }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.renderSeMyDay = render;
  window.openSeMyDayFocus = (key) => {
    pendingFocus = key;
    const view = $('view-tasks');
    if (view && view.classList.contains('active')) { focusView(key); return; }
    const nav = document.querySelector('#seNavList .nav-item[data-view="tasks"]') || document.querySelector('.nav-item[data-view="tasks"]');
    if (nav) nav.click();
  };
})();
