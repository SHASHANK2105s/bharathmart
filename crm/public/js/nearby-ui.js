/* Nearby customers (1 Dec 2026, owner: "allow access to a nearby option, so the customer's current location is easy to get
 * and the Maps option can use it").
 * "Use my current location" asks the browser once (the person allows it), then lists my customers by distance: exact
 * where a location was saved (GPS at the customer, a Google Maps / WhatsApp location link, a visit), else approximate
 * from the PIN code / city (marked "approx."). Each customer: distance, Directions (Google Maps), Call, Open customer.
 * My location is only sent to read the list; it is not saved. Data: GET /api/leads/nearby. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const RADII = [5, 10, 25, 50, 100];
  const st = { me: null, radius: 25, data: null, msg: '', busy: false };

  function render() {
    const body = $('nbBody'); if (!body) return;
    const d = st.data;
    body.innerHTML = `
      <div class="nb-start"><button type="button" class="btn btn-primary" id="nbLocate" ${st.busy ? 'disabled' : ''}>📍 ${st.me ? 'Refresh my location' : 'Use my current location'}</button>
        ${st.me ? `<a class="pp-link" href="https://www.google.com/maps/search/?api=1&query=${st.me.lat},${st.me.lng}" target="_blank" rel="noopener">Where I am on the map</a>` : ''}
        <div class="pp-chips" role="group" aria-label="Within">${RADII.map((r) => `<button type="button" class="pp-chip${st.radius === r ? ' on' : ''}" data-nbr="${r}" aria-pressed="${st.radius === r}">${r} km</button>`).join('')}</div></div>
      ${st.msg ? `<p class="pp-msg" role="status">${esc(st.msg)}</p>` : ''}
      ${!st.me ? '<div class="pp-empty">Press <b>Use my current location</b>: the browser asks once for permission. Then you see your customers nearest first, with directions.</div>'
        : !d ? '<p class="pp-mute">Loading…</p>'
        : `<p class="pp-intro">${d.within ? `${d.within} customer${d.within === 1 ? '' : 's'} within ${d.radius_km} km` : `None within ${d.radius_km} km: the nearest ones are shown`}${d.unplaced ? ` · ${d.unplaced} without an address or PIN code (open them and save their location)` : ''}</p>
          ${d.items.map((i) => `<article class="pp-card ${i.km <= 5 ? 'paid' : 'upcoming'}"><div class="nb-row">
            <div class="nb-km">${i.exact ? `${i.km < 10 ? i.km.toFixed(1) : Math.round(i.km)}<small>km</small>` : i.km < 5 ? `<span class="nb-city">in ${esc(i.city || 'town')}</span><small>approx.</small>` : `≈${Math.round(i.km)}<small>km · approx.</small>`}</div>
            <div class="nb-main"><h3 style="margin:0;font-size:15px;color:#0f1b3d">${esc(i.name)}${i.company && i.company !== i.name ? ` <span class="pp-co">${esc(i.company)}</span>` : ''}</h3>
              <p class="pp-sub">${esc([i.city, i.pincode].filter(Boolean).join(' · '))}${i.product ? ` · ${esc(i.product)}` : ''} · ${esc(i.source)}</p></div></div>
            <div class="pp-acts" style="margin-top:8px"><a class="btn btn-primary btn-sm" href="${esc(i.directions)}" target="_blank" rel="noopener">Directions</a>
              ${i.phone ? `<a class="btn btn-ghost btn-sm" href="tel:${esc(String(i.phone).replace(/[^\d+]/g, ''))}">Call</a>` : ''}
              <button type="button" class="pp-link" data-nbo="${esc(i.id)}">Open customer</button></div></article>`).join('') || '<div class="pp-empty">No customers with an address yet.</div>'}`}`;
    $('nbLocate').onclick = locate;
    body.querySelectorAll('[data-nbr]').forEach((b) => { b.onclick = () => { st.radius = Number(b.dataset.nbr); if (st.me) load(); else render(); }; });
    body.querySelectorAll('[data-nbo]').forEach((b) => { b.onclick = () => { if (typeof window.openQuickCall === 'function') window.openQuickCall(b.dataset.nbo); }; });
  }
  async function load() {
    st.data = null; render();
    try { st.data = await api(`/leads/nearby?lat=${st.me.lat}&lng=${st.me.lng}&radius_km=${st.radius}`); st.msg = ''; } catch (e) { st.data = { items: [], within: 0, radius_km: st.radius }; st.msg = e.message || 'Could not load nearby customers.'; }
    render();
  }
  function locate() {
    if (!navigator.geolocation) { st.msg = 'This browser cannot share its location.'; render(); return; }
    st.busy = true; st.msg = 'Getting your location…'; render();
    navigator.geolocation.getCurrentPosition((pos) => {
      st.busy = false; st.me = { lat: +pos.coords.latitude.toFixed(6), lng: +pos.coords.longitude.toFixed(6) };
      try { sessionStorage.setItem('tp.nbMe', JSON.stringify({ ...st.me, at: Date.now() })); } catch (_) { /* per tab */ }
      st.msg = ''; load();
    }, (err) => {
      st.busy = false;
      st.msg = err && err.code === 1 ? 'Location access is blocked: allow it for this site in the browser (the lock icon next to the address), then press the button again.' : 'Could not get your location: try again, or move to an open area.';
      render();
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  }
  function watch() {
    const v = $('view-nearby'); if (!v || v.dataset.nbWatch) return; v.dataset.nbWatch = '1';
    let was = v.classList.contains('active');
    const open = () => {
      // Reuse a position from the last 10 minutes in this tab; otherwise wait for the button (no surprise prompt).
      try { const m = JSON.parse(sessionStorage.getItem('tp.nbMe') || 'null'); if (m && Date.now() - m.at < 600000) { st.me = { lat: m.lat, lng: m.lng }; load(); return; } } catch (_) { /* none */ }
      render();
    };
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) open(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) open();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
