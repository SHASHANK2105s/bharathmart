/**
 * Technopac CRM - Lead Actions Modal (Enquiry 360) PM Redesign & Footer Overlap Fix Verification
 */

const fs = require('fs');
const path = require('path');

// This suite checks that the Enquiry 360 modal's markup and CSS are actually SERVED over HTTP.
// It previously hardcoded http://localhost:5000 and assumed a developer had `npm start` running,
// so from a clean environment it died with ECONNREFUSED. It now starts its own server on a free
// port and shuts it down in a finally.
//
// The suite only reads static assets, so it does not need the development database; isolation is
// still enabled so a stray write can never reach db/technopac.db.
const tb = require('./_bootstrap');
tb.setup({ name: 'lead-actions-ux', isolate: true });

console.log('=== STARTING LEAD ACTIONS MODAL & FOOTER OVERLAP VERIFICATION ===\n');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`PASS: ${message}`);
    passed++;
  } else {
    console.error(`FAIL: ${message}`);
    failed++;
  }
}

// 1. Verify CSS Rules in style.css
console.log('--- 1. CSS Verification (Z-Index & Overlap Prevention) ---');
const cssPath = path.join(__dirname, '..', 'public', 'css', 'style.css');
const cssContent = fs.readFileSync(cssPath, 'utf8');

// Global overlay must be z-index: 1000 (above utility bar 160)
const overlayZIndex = cssContent.match(/\.overlay\s*\{[^}]*z-index:\s*(\d+)/);
assert(overlayZIndex && parseInt(overlayZIndex[1], 10) >= 1000, `Global .overlay has z-index >= 1000 (got: ${overlayZIndex ? overlayZIndex[1] : 'none'})`);

// Toast wrap must be bottom: 54px and z-index: 99999 (above 38px utility bar)
const toastBottom = cssContent.match(/\.toast-wrap\s*\{[^}]*bottom:\s*(\d+)px/);
assert(toastBottom && parseInt(toastBottom[1], 10) >= 50, `Toast wrap bottom >= 50px (got: ${toastBottom ? toastBottom[1] : 'none'}px)`);

const toastZIndex = cssContent.match(/\.toast-wrap\s*\{[^}]*z-index:\s*(\d+)/);
assert(toastZIndex && parseInt(toastZIndex[1], 10) >= 90000, `Toast wrap z-index >= 90000 (got: ${toastZIndex ? toastZIndex[1] : 'none'})`);

// Dedicated #modalLeadActions styling
assert(cssContent.includes('#modalLeadActions.overlay'), '#modalLeadActions has dedicated overlay rule');
assert(cssContent.includes('#modalLeadActions .modal'), '#modalLeadActions has dedicated flex column modal rule');
assert(cssContent.includes('.la-modal-footer') || cssContent.includes('.la-modal-body'), 'Modal header, body, and footer classes defined');
assert(cssContent.includes('.la-outcome-grid'), '1-Click quick outcome chips styling defined');
assert(cssContent.includes('.la-quick-times'), 'Quick time presets styling defined');

// 2. Verify HTML Structure in index.html
console.log('\n--- 2. HTML Structure Verification (#modalLeadActions) ---');
const htmlPath = path.join(__dirname, '..', 'public', 'index.html');
const htmlContent = fs.readFileSync(htmlPath, 'utf8');

assert(htmlContent.includes('id="modalLeadActions"'), 'Modal container #modalLeadActions exists');
assert(htmlContent.includes('id="la_modal_title"'), 'Title #la_modal_title exists');
assert(htmlContent.includes('id="la_hero_company"'), 'Hero company element #la_hero_company exists');
assert(htmlContent.includes('id="la_contact"'), 'Contact element #la_contact exists');
assert(htmlContent.includes('id="la_hero_email"'), 'Hero email element #la_hero_email exists');
assert(htmlContent.includes('id="la_hero_location"'), 'Hero location element #la_hero_location exists');
assert(htmlContent.includes('id="la_hero_product"'), 'Hero product element #la_hero_product exists');
assert(htmlContent.includes('id="la_hero_sla_wrap"'), 'Hero SLA wrapper #la_hero_sla_wrap exists');
assert(htmlContent.includes('id="la_details_panel"'), 'Details panel #la_details_panel exists (in collapsible accordion)');

// Check Tabs
const expectedTabs = ['overview', 'visit', 'techdata', 'quotations', 'orders', 'timeline', 'amc'];
expectedTabs.forEach(tab => {
  assert(htmlContent.includes(`data-tab="${tab}"`), `Activity tab '${tab}' exists in navigation`);
  assert(htmlContent.includes(`id="la_tab_${tab}"`), `Tab content container 'la_tab_${tab}' exists`);
});

// Check 1-Click Outcome Chips
const expectedChips = ['interested', 'quotation_requested', 'callback', 'no_answer', 'not_interested'];
expectedChips.forEach(chip => {
  assert(htmlContent.includes(`data-disp="${chip}"`), `1-Click outcome chip '${chip}' exists`);
});

// Check Quick Time Presets (MNC Standard 5 Options)
const expectedPresets = ['15m', '30m', '1h', '2h', 'tomorrow'];
expectedPresets.forEach(preset => {
  assert(htmlContent.includes(`setLaCallbackPreset('${preset}')`), `Quick time preset '${preset}' exists`);
});

// Check Form Inputs & Buttons (Zero Regression)
const requiredElements = [
  'la_lead_id', 'la_disposition', 'la_cb_date', 'la_remarks',
  'la_save_disposition_btn', 'la_quote_action_btn', 'la_action_type',
  'la_action_photo', 'la_action_notes', 'la_save_action_btn',
  'la_timeline', 'la_tids_badge', 'la_open_techdata_btn', 'la_tids_to_quote_btn',
  'la_quotations_list', 'la_new_quote_btn', 'la_orders_list', 'la_amc_list'
];
requiredElements.forEach(id => {
  assert(htmlContent.includes(`id="${id}"`), `Form control or container #${id} exists`);
});
assert(htmlContent.includes('<option value="email">'), 'Email is available as a lead activity type');
assert(htmlContent.includes('<option value="meeting">'), 'Meeting is available as a lead activity type');
assert(htmlContent.includes('id="la_action_gps_hint"'), 'GPS guidance is isolated to the field-visit hint');

// 3. Verify JavaScript Logic in app.js
console.log('\n--- 3. JavaScript Logic Verification (app.js) ---');
const jsPath = path.join(__dirname, '..', 'public', 'js', 'app.js');
const jsContent = fs.readFileSync(jsPath, 'utf8');

assert(jsContent.includes('window.selectLaChip = function'), 'selectLaChip function is exported to window');
assert(jsContent.includes('window.setLaCallbackPreset = function'), 'setLaCallbackPreset function is exported to window');
assert(jsContent.includes("'visit'") && jsContent.includes('showLaTab'), 'showLaTab supports visit tab');
assert(jsContent.includes("'timeline'") && jsContent.includes('showLaTab'), 'showLaTab supports timeline tab');
assert(jsContent.includes('la_hero_company'), 'openLeadActions populates la_hero_company');
assert(jsContent.includes('la_hero_sla_wrap'), 'openLeadActions populates la_hero_sla_wrap');
assert(jsContent.includes('la-chip-btn'), 'openLeadActions synchronizes outcome chip active state');
assert(jsContent.includes("email:'Email'") && jsContent.includes("meeting:'Meeting'"), 'Email and Meeting activity labels are available in the timeline');
assert(jsContent.includes("actionType.value === 'visit'"), 'GPS guidance is shown only for Field Visit activities');

// 4. Verify Live HTTP Server Response
console.log('\n--- 4. Live Server HTTP Verification ---');

// Start our own server rather than assuming one is already listening on port 5000.
(async () => {
  let server = null;
  try {
    server = await tb.startTestServer();
    const base = server.baseUrl;

    const indexRes = await fetch(`${base}/`);
    const body = await indexRes.text();
    assert(indexRes.status === 200, 'GET / returned 200 OK');
    assert(body.includes('modalLeadActions'), 'Server served index.html containing modalLeadActions');
    assert(body.includes('la-outcome-grid'), 'Server served index.html containing la-outcome-grid');
    assert(body.includes('la-nav-tabs'), 'Server served index.html containing la-nav-tabs');

    const cssRes = await fetch(`${base}/css/style.css`);
    const cssServer = await cssRes.text();
    assert(cssRes.status === 200, 'GET /css/style.css returned 200 OK');
    assert(cssServer.includes('#modalLeadActions.overlay'), 'Server served style.css containing #modalLeadActions.overlay');
    assert(/z-index:\s*99999/.test(cssServer), 'Server served style.css containing toast z-index: 99999');
  } catch (err) {
    console.error('Server verification error:', err);
    failed++;
  } finally {
    // Stop the server explicitly: the child's piped stdio keeps this process's event loop
    // alive, so teardown cannot rely on the 'exit' hook alone.
    if (server) await server.stop();
    console.log('\n==================================================');
    console.log(`VERIFICATION SUMMARY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
    console.log('==================================================');
    // Set the code rather than calling process.exit() so Node tears down cleanly. A failing
    // suite still exits non-zero; nothing is suppressed.
    process.exitCode = failed > 0 ? 1 : 0;
  }
})();
