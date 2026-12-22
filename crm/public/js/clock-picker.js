/* Clock-face time picker (1 Dec 2026, owner: "in the clock option, choose from a normal real circle clock so it looks
 * more interactive").
 * Every <input type="time"> in the CRM gets a round clock instead of the browser's scrolling list: tap the box -> pick the
 * hour on the face (tap or drag, AM / PM), it moves to the minutes by itself -> pick the minutes -> Set. "Now", Cancel
 * and Esc are there too. The box still accepts typing from the keyboard (Tab into it and type), so nothing is lost.
 * The chosen time is written as HH:MM (24-hour) and the box gets the usual input / change events, so every form keeps
 * working unchanged. Opt out with data-native-time on an input. */
(function () {
  'use strict';
  let pop = null; let target = null; let st = null;
  const pad = (n) => String(n).padStart(2, '0');
  const read = (v) => { const m = /^(\d{1,2}):(\d{2})/.exec(v || ''); if (!m) { const d = new Date(); return { h: d.getHours(), m: Math.round(d.getMinutes() / 5) * 5 % 60 }; } return { h: Number(m[1]) % 24, m: Number(m[2]) % 60 }; };
  const h12 = (h) => (h % 12 === 0 ? 12 : h % 12);

  function build() {
    pop = document.createElement('div'); pop.className = 'tpc'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Choose a time');
    document.body.appendChild(pop);
    pop.addEventListener('pointerdown', (e) => e.stopPropagation());
    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(true); }
      else if (e.key === 'Enter' && !(e.target && e.target.tagName === 'BUTTON')) { e.preventDefault(); write(); close(false); } // Enter = Set
    });
  }
  function render() {
    const { h, m, mode } = st; const pm = h >= 12;
    const items = mode === 'hour' ? [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((v, i) => ({ v, label: String(v), deg: i * 30, on: h12(h) === v }))
      : Array.from({ length: 12 }, (_, i) => ({ v: i * 5, label: pad(i * 5), deg: i * 30, on: m === i * 5 }));
    const handDeg = mode === 'hour' ? (h12(h) % 12) * 30 : m * 6;
    pop.innerHTML = `<div class="tpc-head">
        <input type="text" inputmode="numeric" maxlength="2" autocomplete="off" class="tpc-part${mode === 'hour' ? ' on' : ''}" data-part="hour" aria-label="Hour (type 1 to 12)" value="${pad(h12(h))}"><span class="tpc-colon">:</span>
        <input type="text" inputmode="numeric" maxlength="2" autocomplete="off" class="tpc-part${mode === 'minute' ? ' on' : ''}" data-part="minute" aria-label="Minutes (type 0 to 59)" value="${pad(m)}">
        <span class="tpc-ampm"><button type="button" class="${!pm ? 'on' : ''}" data-tpc="am">AM</button><button type="button" class="${pm ? 'on' : ''}" data-tpc="pm">PM</button></span></div>
      <p class="tpc-tip">${mode === 'hour' ? 'Type the hour, or tap / drag on the clock' : 'Type the minutes, or tap / drag on the clock'}</p>
      <div class="tpc-face" data-face="1" aria-hidden="true"><span class="tpc-centre"></span><span class="tpc-hand" style="transform:rotate(${handDeg}deg)"><span class="tpc-knob"></span></span>
        ${items.map((it) => { const a = (it.deg - 90) * Math.PI / 180; const x = 50 + 40 * Math.cos(a); const y = 50 + 40 * Math.sin(a);
          return `<button type="button" tabindex="-1" class="tpc-num${it.on ? ' on' : ''}" style="left:${x}%;top:${y}%" data-v="${it.v}">${it.label}</button>`; }).join('')}</div>
      <div class="tpc-foot"><button type="button" class="tpc-link" data-tpc="now">Now</button><span></span>
        <button type="button" class="tpc-btn" data-tpc="cancel">Cancel</button><button type="button" class="tpc-btn tpc-ok" data-tpc="ok">Set</button></div>`;
    pop.querySelectorAll('[data-tpc]').forEach((b) => { b.onclick = () => act(b.dataset.tpc); });
    // Typing (1 Dec 2026, owner: "this must be editable"): the hour and minute boxes take numbers from the keyboard.
    // Two hour digits (or one that cannot start a 2-digit hour) move on to the minutes; Enter sets; up / down step by one.
    pop.querySelectorAll('[data-part]').forEach((inp) => {
      const part = inp.dataset.part;
      inp.onfocus = () => { if (st.mode !== part) { st.mode = part; live(); pop.querySelectorAll('.tpc-part').forEach((x) => x.classList.toggle('on', x.dataset.part === part)); const tip = pop.querySelector('.tpc-tip'); if (tip) tip.textContent = part === 'hour' ? 'Type the hour, or tap / drag on the clock' : 'Type the minutes, or tap / drag on the clock'; } setTimeout(() => inp.select(), 0); };
      inp.oninput = () => {
        const digits = inp.value.replace(/\D/g, '').slice(0, 2); if (inp.value !== digits) inp.value = digits;
        if (!digits) return;
        const n = Number(digits);
        if (part === 'hour') {
          if (n < 1 || n > 12) { if (digits.length === 2) { inp.value = digits.slice(1); } return; }
          const pm = st.h >= 12; st.h = (n % 12) + (pm ? 12 : 0); live(true);
          if (digits.length === 2 || n > 1) { const mi = pop.querySelector('[data-part="minute"]'); if (mi) mi.focus(); }
        } else {
          if (n > 59) { inp.value = digits.slice(0, 1); return; }
          st.m = n; live(true);
        }
      };
      inp.onblur = () => { inp.value = part === 'hour' ? pad(h12(st.h)) : pad(st.m); };
      inp.onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); write(); close(false); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault(); const d = e.key === 'ArrowUp' ? 1 : -1;
          if (part === 'hour') st.h = (st.h + d + 24) % 24; else st.m = (st.m + d + 60) % 60;
          live(); inp.select();
        } else if (e.key === 'Tab' && !e.shiftKey && part === 'minute') { /* normal Tab to AM / PM */ }
      };
    });
    const face = pop.querySelector('[data-face]');
    let dragging = false;
    const pickAt = (e, done) => {
      const r = face.getBoundingClientRect(); const x = e.clientX - (r.left + r.width / 2); const y = e.clientY - (r.top + r.height / 2);
      let deg = Math.atan2(y, x) * 180 / Math.PI + 90; if (deg < 0) deg += 360;
      if (st.mode === 'hour') { let v = Math.round(deg / 30) % 12; if (v === 0) v = 12; const pmNow = st.h >= 12; st.h = (v % 12) + (pmNow ? 12 : 0); }
      else st.m = Math.round(deg / 6) % 60;
      if (!done) { live(); return; } // while the finger moves: only the hand, the numbers and the readout change
      if (st.mode === 'hour') st.mode = 'minute';
      render(); const mi = pop.querySelector('[data-part="minute"]'); if (mi && st.mode === 'minute') { mi.focus({ preventScroll: true }); mi.select(); }
    };
    face.onpointerdown = (e) => { e.preventDefault(); dragging = true; face.setPointerCapture && face.setPointerCapture(e.pointerId); pickAt(e, false); };
    face.onpointermove = (e) => { if (dragging) pickAt(e, false); };
    face.onpointerup = (e) => { if (!dragging) return; dragging = false; pickAt(e, true); };
  }
  // Updates the clock in place (no redraw), so the face keeps the pointer until the finger lifts.
  function live(typing) {
    const hand = pop.querySelector('.tpc-hand'); const parts = pop.querySelectorAll('.tpc-part');
    const deg = st.mode === 'hour' ? (h12(st.h) % 12) * 30 : st.m * 6;
    if (hand) hand.style.transform = `rotate(${deg}deg)`;
    // While a box is being typed in, its own text is left alone (so "1" can still become "12").
    const active = document.activeElement;
    if (parts[0] && !(typing && active === parts[0])) parts[0].value = pad(h12(st.h));
    if (parts[1] && !(typing && active === parts[1])) parts[1].value = pad(st.m);
    pop.querySelectorAll('.tpc-ampm button').forEach((b) => b.classList.toggle('on', (b.dataset.tpc === 'pm') === (st.h >= 12)));
    pop.querySelectorAll('.tpc-num').forEach((n) => { const v = Number(n.dataset.v); n.classList.toggle('on', st.mode === 'hour' ? v === h12(st.h) : v === st.m); });
  }
  function act(k) {
    if (k === 'hour' || k === 'minute') st.mode = k;
    else if (k === 'am' && st.h >= 12) st.h -= 12;
    else if (k === 'pm' && st.h < 12) st.h += 12;
    else if (k === 'now') { const d = new Date(); st.h = d.getHours(); st.m = d.getMinutes(); st.mode = 'minute'; }
    else if (k === 'cancel') return close(true);
    else if (k === 'ok') { write(); return close(false); }
    render();
    if (k === 'am' || k === 'pm' || k === 'now') { const box = pop.querySelector(`[data-part="${st.mode}"]`); if (box) { box.focus({ preventScroll: true }); box.select(); } }
  }
  function write() {
    if (!target) return;
    target.value = `${pad(st.h)}:${pad(st.m)}`;
    target.dispatchEvent(new Event('input', { bubbles: true })); target.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function place() {
    const r = target.getBoundingClientRect(); const w = 272; const hgt = pop.offsetHeight || 380;
    let left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    let top = r.bottom + 6; if (top + hgt > window.innerHeight - 8) top = Math.max(8, r.top - hgt - 6);
    pop.style.left = `${left}px`; pop.style.top = `${top}px`;
  }
  function open(input) {
    if (!pop) build();
    target = input; const v = read(input.value); st = { h: v.h, m: v.m, mode: 'hour' };
    render(); pop.hidden = false; place();
    const f = pop.querySelector('[data-part="hour"]'); if (f) { f.focus({ preventScroll: true }); f.select(); }
  }
  function close(refocus) {
    if (!pop || pop.hidden) return; pop.hidden = true;
    const t = target; target = null; if (refocus && t) t.focus({ preventScroll: true });
  }
  const isTime = (el) => el && el.tagName === 'INPUT' && el.type === 'time' && !el.disabled && !el.readOnly && !el.hasAttribute('data-native-time');
  // A tap / click opens the clock (and stops the browser's own list); keyboard focus keeps normal typing.
  document.addEventListener('pointerdown', (e) => {
    const el = e.target;
    if (isTime(el)) { e.preventDefault(); if (pop && !pop.hidden && target === el) close(false); else open(el); return; }
    if (pop && !pop.hidden && !pop.contains(el)) close(false);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (isTime(e.target) && (e.key === 'Enter' || (e.altKey && e.key === 'ArrowDown'))) { e.preventDefault(); open(e.target); }
  });
  window.addEventListener('resize', () => { if (pop && !pop.hidden) place(); });
  document.addEventListener('scroll', () => { if (pop && !pop.hidden && target) place(); }, true);
  // The browser's own list never opens (1 Dec 2026, owner: "remove this option"): a click that reaches the box is
  // stopped, and any code that asks the browser for its picker gets the round clock instead.
  document.addEventListener('click', (e) => { if (isTime(e.target)) e.preventDefault(); }, true);
  try {
    const native = HTMLInputElement.prototype.showPicker;
    if (native) HTMLInputElement.prototype.showPicker = function () { if (isTime(this)) return open(this); return native.apply(this, arguments); };
  } catch (_) { /* older browsers: nothing to replace */ }
  window.tpClockPicker = { open, close };
})();
