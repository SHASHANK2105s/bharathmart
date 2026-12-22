/* Marketing team collaboration on the screen (4 Nov 2026; server: services/marketing-collab.js, /api/marketing-panel).
 *   Team tab        updates and announcements (managers pin / announce), and budget increase requests to decide.
 *   Discuss         a comment thread on a campaign or a content item.
 *   More budget     ask for more budget on an approved / running campaign, with a reason. */
(function () {
  'use strict';
  const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s));
  const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  const when = (t) => new Date(Number(t)).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  let counts = {};
  const countOf = (type, id) => counts[`${type}:${id}`] || 0;
  let refresh = () => {};

  function discussButton(type, id) {
    const n = countOf(type, id);
    return `<button type="button" class="prod-act" data-mkt-discuss="${esc(type)}:${esc(id)}">Discuss${n ? ` (${n})` : ''}</button>`;
  }
  function campaignButtons(c, canAsk) {
    return discussButton('campaign', c.id) + (canAsk && ['approved', 'active'].includes(c.status) ? `<button type="button" class="prod-act" data-mkt-morebud="${esc(c.id)}">Ask for more budget</button>` : '');
  }

  function dialog(title, inner) {
    let w = document.getElementById('mktCollabDlg');
    if (!w) { w = document.createElement('div'); w.id = 'mktCollabDlg'; w.className = 'mkt-dlg-wrap'; document.body.appendChild(w); }
    w.innerHTML = `<div class="mkt-dlg" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="mkt-dlg-h"><b>${esc(title)}</b><button type="button" class="mkt-dlg-x" aria-label="Close">×</button></div>${inner}<p class="mkt-dlg-msg" role="status"></p></div>`;
    w.hidden = false;
    w.querySelector('.mkt-dlg-x').onclick = () => { w.hidden = true; refresh(); };
    return { el: w, say: (t) => { w.querySelector('.mkt-dlg-msg').textContent = t || ''; } };
  }

  async function discuss(type, id) {
    const render = async () => {
      let data;
      try { data = await api(`/marketing-panel/comments/${encodeURIComponent(type)}/${encodeURIComponent(id)}`); } catch (e) { dialog('Discussion', `<p>${esc(e.message)}</p>`); return; }
      const d = dialog(`Discussion · ${id}`, `<ul class="mkt-thread">${data.comments.map((c) => `<li class="${c.mine ? 'mine' : ''}"><b>${esc(c.author || '')}</b> <span class="prod-muted">${esc(when(c.at))}</span><p>${esc(c.body)}</p></li>`).join('') || '<li class="prod-muted">No comments yet. Start the discussion.</li>'}</ul>
        <textarea id="mktCmText" rows="3" maxlength="2000" placeholder="Write a comment, a question or the client's feedback"></textarea>
        <div class="mkt-dlg-a"><button type="button" class="btn btn-primary" id="mktCmSend">Post comment</button></div>`);
      d.el.querySelector('#mktCmSend').onclick = async () => {
        const body = d.el.querySelector('#mktCmText').value.trim(); if (!body) { d.say('Write the comment.'); return; }
        try { await api(`/marketing-panel/comments/${encodeURIComponent(type)}/${encodeURIComponent(id)}`, { method: 'POST', body: { body } }); counts[`${type}:${id}`] = countOf(type, id) + 1; render(); }
        catch (e) { d.say(e.message); }
      };
      const list = d.el.querySelector('.mkt-thread'); if (list) list.scrollTop = list.scrollHeight;
    };
    render();
  }

  function askBudget(id) {
    const d = dialog(`More budget · ${id}`, `<label class="prod-f"><span>Extra amount (₹)</span><input type="number" id="mktBrAmt" min="1" step="1000"></label>
      <label class="prod-f prod-f-wide"><span>Why is it needed?</span><textarea id="mktBrWhy" rows="3" maxlength="1000" placeholder="e.g. cost per lead is low and leads are good; extend for 2 weeks"></textarea></label>
      <div class="mkt-dlg-a"><button type="button" class="btn btn-primary" id="mktBrSend">Send for approval</button></div>`);
    d.el.querySelector('#mktBrSend').onclick = async () => {
      try { await api(`/marketing-panel/campaigns/${encodeURIComponent(id)}/budget-request`, { method: 'POST', body: { amount: Number(d.el.querySelector('#mktBrAmt').value), reason: d.el.querySelector('#mktBrWhy').value } }); d.el.hidden = true; if (typeof toast === 'function') toast('Budget request sent for approval', 'ok'); refresh(); }
      catch (e) { d.say(e.message); }
    };
  }

  async function team() {
    const box = document.getElementById('mktTeam'); if (!box) return;
    let t;
    try { t = await api('/marketing-panel/team'); } catch (e) { box.innerHTML = `<p class="prod-err">${esc(e.message)}</p>`; return; }
    const pending = t.requests.filter((r) => r.status === 'pending');
    box.innerHTML = `<div class="mkt-team-grid"><section><h3>Team updates</h3>
        <form id="mktPostForm" class="mkt-post"><textarea id="mktPostText" rows="2" maxlength="2000" placeholder="Share an update with the marketing team"></textarea>
          <div class="mkt-dlg-a">${t.can_announce ? '<label class="prod-check"><input type="checkbox" id="mktPostAnn"> Announcement</label><label class="prod-check"><input type="checkbox" id="mktPostPin"> Pin</label>' : ''}<button type="submit" class="btn btn-primary">Post</button></div></form>
        <ul class="mkt-feed">${t.posts.map((p) => `<li class="${p.kind === 'announcement' ? 'ann' : ''} ${p.pinned ? 'pin' : ''}"><div><b>${esc(p.author || '')}</b> <span class="prod-muted">${esc(when(p.at))}</span>${p.pinned ? ' <span class="prod-pill prod-p-amber">Pinned</span>' : ''}${p.kind === 'announcement' ? ' <span class="prod-pill prod-p-purple">Announcement</span>' : ''}
          ${t.can_announce ? `<button type="button" class="prod-link" data-mkt-pin="${p.id}" data-on="${p.pinned ? 0 : 1}">${p.pinned ? 'Unpin' : 'Pin'}</button>` : ''}</div><p>${esc(p.body)}</p></li>`).join('') || '<li class="prod-muted">No updates yet.</li>'}</ul></section>
      <section><h3>Budget requests ${pending.length ? `<span class="prod-pill prod-p-purple">${pending.length} waiting</span>` : ''}</h3>
        <ul class="mkt-feed">${t.requests.map((r) => `<li><div><b>${esc(r.title)}</b> <span class="prod-muted">${esc(r.campaign_id)}</span> · <b>+${inr(r.amount)}</b> · ${esc(r.status)}</div>
          <p>${esc(r.reason)}</p><p class="prod-muted">Asked by ${esc(r.requested_by || '')} ${esc(when(r.at))} · now ${inr(r.spent)} of ${inr(r.approved_budget)} spent${r.decided_by ? ` · decided by ${esc(r.decided_by)}${r.note ? `: ${esc(r.note)}` : ''}` : ''}</p>
          ${t.can_decide && r.status === 'pending' && !r.mine ? `<div class="mkt-dlg-a"><button type="button" class="prod-act prod-act-ok" data-mkt-bud="${r.id}" data-d="approved">Approve +${inr(r.amount)}</button><button type="button" class="prod-act" data-mkt-bud="${r.id}" data-d="rejected">Refuse</button></div>` : ''}</li>`).join('') || '<li class="prod-muted">No budget requests.</li>'}</ul></section></div>`;
    box.querySelector('#mktPostForm').onsubmit = async (e) => {
      e.preventDefault(); const body = box.querySelector('#mktPostText').value.trim(); if (!body) return;
      try { await api('/marketing-panel/team', { method: 'POST', body: { body, kind: box.querySelector('#mktPostAnn')?.checked ? 'announcement' : 'update', pinned: !!box.querySelector('#mktPostPin')?.checked } }); team(); }
      catch (err) { if (typeof toast === 'function') toast(err.message); }
    };
    box.querySelectorAll('[data-mkt-pin]').forEach((b) => { b.onclick = async () => { try { await api(`/marketing-panel/team/${b.dataset.mktPin}/pin`, { method: 'POST', body: { pinned: b.dataset.on === '1' } }); team(); } catch (err) { if (typeof toast === 'function') toast(err.message); } }; });
    box.querySelectorAll('[data-mkt-bud]').forEach((b) => { b.onclick = async () => {
      let note = '';
      if (b.dataset.d === 'rejected') { note = window.prompt('Reason for refusing:', '') || ''; if (!note.trim()) return; }
      try { await api(`/marketing-panel/budget-requests/${b.dataset.mktBud}/decision`, { method: 'POST', body: { decision: b.dataset.d, note } }); if (typeof toast === 'function') toast(b.dataset.d === 'approved' ? 'Budget increased' : 'Request refused', 'ok'); team(); }
      catch (err) { if (typeof toast === 'function') toast(err.message); }
    }; });
  }

  function afterRender(tab, data, reload) {
    refresh = reload || refresh;
    if (data && data.comment_counts) counts = data.comment_counts;
    document.querySelectorAll('#mktPane [data-mkt-discuss]').forEach((b) => { b.onclick = () => { const [type, ...rest] = b.dataset.mktDiscuss.split(':'); discuss(type, rest.join(':')); }; });
    document.querySelectorAll('#mktPane [data-mkt-morebud]').forEach((b) => { b.onclick = () => askBudget(b.dataset.mktMorebud); });
    if (tab === 'team') team();
  }
  window.mktCollab = { afterRender, discussButton, campaignButtons };
})();
