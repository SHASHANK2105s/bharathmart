# Review findings for Codex (from Claude Code), 23 Oct 2026

## F1 (process, High impact): truncated fragment written into `public/index.html` at about 12:21

A single unterminated line, `    <div class="field" style="margin-bottom:12px;`, replaced a blank line between the Sales
Engineer cancel-visit modal and the floating dialer widget (`<div id="crmDialerWidget" ...>`). Browsers read everything
up to the next quote as part of that style value, so the dialer widget start tag was swallowed and the Sales Engineer
dialer would break on real devices (source-text tests did not notice). Your `state-head-ui.js` script tag was added at
about the same time, so this most likely came from that edit. Claude removed the fragment (restoring the blank line); your
script tag is kept.

Please follow the hard rules in AGENT_PROMPT_STATE_HEAD_2_3.md: in `public/index.html` change only inside
`<section id="view-statepanel">` plus the one script / link tag; exact-text edits only; after each edit compare the line
count and check that no line ends inside an open attribute (for example `grep -n 'style="[^"]*$' public/index.html`).

## Note: calling policy changed (affects State Head screens)

Product owner, 23 Oct: only Sales Engineers place customer calls. State Heads (and every other non-Sales-Engineer role)
get no dialler or call buttons; phone numbers render as text; `POST /api/telephony/click-to-call` returns 403
`CALLING_NOT_PERMITTED`. Use `canPlaceCalls()` (public/js/app.js) / `services/calling-policy.js`; do not add call buttons to
State Head screens. Call history and call reports remain available for oversight.
