/* Premium visual layer (owner, 25 Oct 2026: "all icons and UI like the State Head panel; now it looks childish").
 * One consistent line-icon set for the whole CRM:
 *  - header, footer and rail controls get line icons (bell, help, settings, chat, phone, logout...);
 *  - an element that is only an emoji (an icon chip, a KPI icon, a tab icon) becomes the matching line icon;
 *  - status-dot emoji become small coloured dots;
 *  - a leading or trailing emoji on a label, title, button or pill is removed ("🎯 Monthly Progress" -> "Monthly Progress").
 * Customer data and anything people type are never touched: inputs, textareas, editable areas, chat / message bodies
 * and table cells' free text are skipped. Runs on page load and on every change, in small batches. */
(function () {
  'use strict';

  const P = {
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
    clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M9 12h6"/><path d="M9 16h6"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    tool: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M12 6h.01"/><path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/>',
    trophy: '<path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M17 5h3v2a3 3 0 0 1-3 3"/><path d="M7 5H4v2a3 3 0 0 0 3 3"/>',
    chart: '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>', trend: '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
    bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>', alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    handshake: '<path d="m11 17 2 2a1 1 0 1 0 3-3"/><path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4"/><path d="m21 3 1 11h-2"/><path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/><path d="M3 4h8"/>',
    target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    box: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
    rupee: '<path d="M6 3h12"/><path d="M6 8h12"/><path d="m6 13 8.5 8"/><path d="M6 13h3"/><path d="M9 13c6.67 0 6.67-10 0-10"/>',
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    coffee: '<path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><path d="M6 2v2"/><path d="M10 2v2"/><path d="M14 2v2"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>', edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>', file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>', shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', check: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z"/><path d="M8 7h8"/><path d="M8 11h8"/><path d="M8 15h5"/>',
    car: '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
    meal: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
    rocket: '<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>', award: '<circle cx="12" cy="8" r="6"/><path d="M15.48 12.89 17 22l-5-3-5 3 1.52-9.11"/>',
    map: '<polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/>',
    card: '<rect width="20" height="14" x="2" y="5" rx="2"/><path d="M2 10h20"/>', factory: '<path d="M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-7 5V8l-7 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/>',
    bug: '<path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/><path d="M9 7.13v-1a3 3 0 1 1 6 0v1"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>', chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>', download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    tag: '<path d="M12.59 2.59A2 2 0 0 0 11.17 2H4a2 2 0 0 0-2 2v7.17a2 2 0 0 0 .59 1.41l8.7 8.7a2.43 2.43 0 0 0 3.42 0l6.58-6.58a2.43 2.43 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r="1"/>',
    clip: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>', info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
    ruler: '<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/><path d="m17.5 15.5 2-2"/>',
    mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>', eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    megaphone: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>', link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>', truck: '<path d="M10 17h4V5H2v12h3"/><path d="M20 17h2v-3.34a4 4 0 0 0-1.17-2.83L19 9h-5v8h1"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
    timer: '<path d="M10 2h4"/><path d="M12 14l3-3"/><circle cx="12" cy="14" r="8"/>', alarm: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/>',
    plug: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>', bot: '<rect x="3" y="11" width="18" height="10" rx="2"/><circle cx="12" cy="5" r="2"/><path d="M12 7v4"/><path d="M8 16h.01"/><path d="M16 16h.01"/>',
    phoneoff: '<path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07"/><path d="M22 2 2 22"/><path d="M5.19 12.81A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
    sparkle: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.29 1.29L3 12l5.8 1.9a2 2 0 0 1 1.29 1.29L12 21l1.9-5.8a2 2 0 0 1 1.29-1.29L21 12l-5.8-1.9a2 2 0 0 1-1.29-1.29Z"/>',
  };
  const E = {
    '📞': 'phone', '📱': 'phone', '☎': 'phone', '📵': 'phoneoff', '🔍': 'search', '🔎': 'search', '🔄': 'refresh', '🔁': 'refresh', '📋': 'clipboard', '📅': 'calendar', '📆': 'calendar', '🗓': 'calendar',
    '📍': 'pin', '🛠': 'tool', '🔧': 'tool', '🔩': 'tool', '🏢': 'building', '🏬': 'building', '🗼': 'building', '🏆': 'trophy', '🥇': 'trophy', '📊': 'chart', '📈': 'trend', '📉': 'trend', '⚡': 'bolt',
    '⚠': 'alert', '🚨': 'alert', '❗': 'alert', '👥': 'users', '🧑': 'user', '👤': 'user', '👨': 'user', '👩': 'user', '⚙': 'gear', '🤝': 'handshake', '🎯': 'target', '📦': 'box', '🧰': 'box', '💰': 'rupee',
    '💵': 'rupee', '💸': 'rupee', '🪙': 'rupee', '📥': 'inbox', '📭': 'inbox', '📤': 'download', '☕': 'coffee', '🌟': 'star', '⭐': 'star', '👏': 'star', '💾': 'save', '🕒': 'clock', '🕐': 'clock', '⏱': 'timer',
    '⏳': 'timer', '⌛': 'timer', '⏰': 'alarm', '📝': 'edit', '✏': 'edit', '🖊': 'edit', '📑': 'file', '📄': 'file', '📃': 'file', '📜': 'file', '🗂': 'file', '📁': 'file', '🏠': 'home', '🏡': 'home', '🔔': 'bell',
    '🛡': 'shield', '❌': 'x', '✖': 'x', '⛔': 'ban', '🚫': 'ban', '✅': 'check', '✔': 'check', '☑': 'check', '🧾': 'receipt', '🚗': 'car', '🚙': 'car', '🚚': 'truck', '🚛': 'truck', '🍱': 'meal', '🍽': 'meal',
    '🚀': 'rocket', '🔒': 'lock', '🔐': 'lock', '🎖': 'award', '🏅': 'award', '🗺': 'map', '💳': 'card', '🏭': 'factory', '🐞': 'bug', '🐛': 'bug', '🚪': 'logout', '💬': 'chat', '🗨': 'chat', '❓': 'help', '❔': 'help',
    '⬇': 'download', '🤖': 'bot', '🏷': 'tag', '📎': 'clip', '🔌': 'plug', 'ℹ': 'info', '📐': 'ruler', '✉': 'mail', '📧': 'mail', '📨': 'mail', '👁': 'eye', '📢': 'megaphone', '📣': 'megaphone', '🔗': 'link', '✨': 'sparkle', '☀': 'sun', '🌤': 'sun', '🌙': 'sun', '💡': 'sparkle',
  };
  const DOT = { '🟢': '#16a34a', '🔴': '#dc2626', '⚪': '#94a3b8', '🟠': '#f97316', '🟣': '#7c3aed', '🔵': '#2563eb', '🟡': '#eab308', '⚫': '#0f172a', '🟤': '#92400e' };
  const RE = /[\p{Extended_Pictographic}\u{1F7E0}-\u{1F7EB}]️?(?:‍[\p{Extended_Pictographic}]️?)*/gu;
  const ONLY = /^[\s️‍]*(?:[\p{Extended_Pictographic}\u{1F7E0}-\u{1F7EB}]️?(?:‍[\p{Extended_Pictographic}]️?)*[\s️‍]*)+$/u;
  const LEAD = /^(\s*)((?:[\p{Extended_Pictographic}\u{1F7E0}-\u{1F7EB}]️?(?:‍[\p{Extended_Pictographic}]️?)*\s*)+)/u;
  const TRAIL = /(\s*(?:[\p{Extended_Pictographic}\u{1F7E0}-\u{1F7EB}]️?(?:‍[\p{Extended_Pictographic}]️?)*\s*)+)$/u;
  const SKIP = 'input, textarea, select, script, style, svg, [contenteditable="true"], .pu-keep, [data-user-content], .wa-msg, .wa-message, .chat-bubble, .la-note-text, .note-body, [class*="message"], [class*="msg"], [class*="comment"], [class*="remark"], [class*="chat"], blockquote';
  // Leading / trailing emoji are removed only from UI chrome (labels, titles, buttons, tabs, pills); any other text may be
  // something a person typed and is shown exactly as entered.
  const CHROME = 'h1, h2, h3, h4, h5, h6, button, .btn, label, th, legend, summary, .pill, [class*="badge"], [class*="title"], [class*="label"], [class*="header"], [class*="tab"], [class*="kpi"], [class*="stat"], [class*="nav"], [class*="menu"], [role="tab"], [role="menuitem"], .eyebrow, .card-title';
  const svg = (name, size) => `<svg class="pu-ic" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[name] || P.sparkle}</svg>`;
  const HAS = new RegExp(RE.source, 'u'); // non-global: .test() keeps no position between calls
  const first = (t) => { const m = HAS.exec(t); return m ? m[0].replace(/[️‍]/g, '').slice(0, 2) : ''; };
  const iconFor = (emoji) => { const base = [...emoji][0]; return E[emoji] || E[base] || null; };

  // An element whose whole text is an emoji becomes the matching icon (keeping its size from the font size).
  function swapIconElement(el) {
    // No "done" flag: the app often re-renders an icon's text after the swap, so the emoji test alone decides.
    const t = el.textContent;
    if (!t || t.length > 12 || !ONLY.test(t) || el.children.length) return;
    const e = first(t); if (!e) return;
    el.dataset.puDone = '1';
    if (DOT[e] || DOT[[...e][0]]) { el.innerHTML = `<span class="pu-dot" style="background:${DOT[e] || DOT[[...e][0]]}" aria-hidden="true"></span>`; return; }
    const size = Math.max(14, Math.min(26, Math.round(parseFloat(getComputedStyle(el).fontSize) || 16)));
    el.innerHTML = svg(iconFor(e) || 'sparkle', size);
    el.classList.add('pu-iconbox');
  }
  // Leading / trailing emoji in a text node: status dots become a coloured dot, other emoji are dropped.
  function cleanText(node) {
    const t = node.nodeValue; if (!t || !HAS.test(t)) return;
    const parent = node.parentElement; if (!parent || parent.closest(SKIP)) return;
    // Table cells and body text may hold what a person typed: nothing is removed there. Each known emoji is shown as its
    // line icon instead (so '📍 Bengaluru' keeps its meaning); unknown emoji are left exactly as they are.
    const chrome = !!parent.closest(CHROME) && !parent.closest('td');
    if (!chrome && !(ONLY.test(t) && parent.childNodes.length === 1 && !parent.closest('td'))) { inlineIcons(node, parent); return; }
    if (ONLY.test(t)) {
      if (parent.childNodes.length === 1) { swapIconElement(parent); return; }
      const e = first(t); const span = document.createElement('span');
      if (DOT[e] || DOT[[...e][0]]) span.innerHTML = `<span class="pu-dot" style="background:${DOT[e] || DOT[[...e][0]]}" aria-hidden="true"></span>`;
      else span.innerHTML = svg(iconFor(e) || 'sparkle', Math.max(14, Math.min(22, Math.round(parseFloat(getComputedStyle(parent).fontSize) || 15))));
      span.className = 'pu-inline'; node.replaceWith(span); return;
    }
    let v = t; const lead = LEAD.exec(v);
    if (lead) {
      const e = first(lead[2]);
      if (DOT[e] || DOT[[...e][0]]) { const dot = document.createElement('span'); dot.className = 'pu-dot pu-dot-inline'; dot.style.background = DOT[e] || DOT[[...e][0]]; dot.setAttribute('aria-hidden', 'true'); parent.insertBefore(dot, node); }
      v = lead[1] + v.slice(lead[0].length);
    }
    v = v.replace(TRAIL, '');
    if (v !== t) node.nodeValue = v;
  }
  function inlineIcons(node, parent) {
    const t = node.nodeValue; const frag = document.createDocumentFragment(); let last = 0; let changed = false;
    const px = Math.max(13, Math.min(18, Math.round(parseFloat(getComputedStyle(parent).fontSize) || 14)));
    RE.lastIndex = 0; let m;
    while ((m = RE.exec(t))) {
      const e = m[0].replace(/[️‍]/g, ''); const dot = DOT[e] || DOT[[...e][0]]; const name = iconFor(e);
      if (!dot && !name) continue;
      frag.appendChild(document.createTextNode(t.slice(last, m.index)));
      const span = document.createElement('span'); span.className = 'pu-inline pu-inline-ic';
      span.innerHTML = dot ? `<span class="pu-dot" style="background:${dot}" aria-hidden="true"></span>` : svg(name, px);
      frag.appendChild(span); last = m.index + m[0].length; changed = true;
    }
    RE.lastIndex = 0;
    if (!changed) return;
    frag.appendChild(document.createTextNode(t.slice(last)));
    node.replaceWith(frag);
  }
  function process(root) {
    if (!root || root.nodeType !== 1 || root.closest?.(SKIP)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (HAS.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
    const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(cleanText);
  }

  // Header / footer / rail controls: replace their emoji glyph with a proper icon, keep badges and labels.
  function fixed() {
    const setIcon = (sel, name, size = 20) => document.querySelectorAll(sel).forEach((el) => {
      if (el.dataset.puIcon) return; el.dataset.puIcon = '1';
      [...el.childNodes].forEach((n) => { if (n.nodeType === 3 && HAS.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(RE, '').trim(); });
      if (el.querySelector('svg, img')) return; // already has a proper icon (e.g. the reference panels' header)
      el.insertAdjacentHTML('afterbegin', svg(name, size));
    });
    setIcon('#sldsNotifBtn', 'bell'); setIcon('#headerHelpBtn', 'help'); setIcon('#headerSetupBtn', 'gear'); setIcon('#headerWhatsAppBtn', 'chat');
    setIcon('.slds-rail-logout-btn', 'logout', 18); setIcon('.slds-search-icon', 'search', 16);
    document.querySelectorAll('.slds-dialer-icon, #sldsUtilTodo > span:first-child, #sldsUtilNotif > span:first-child').forEach(swapIconElement);
    const chev = document.getElementById('sldsHeroChevronIcon'); if (chev && chev.textContent.trim() === '⌄') chev.innerHTML = svg('chevron', 16);
    document.querySelectorAll('.se-welcome-date > span[aria-hidden="true"]').forEach((el) => { if (el.textContent.trim() === '▦') el.innerHTML = svg('calendar', 16); });
  }

  // Wide tables (UI acceptance, 25 Oct): the identifying columns stay in place while the rest scrolls sideways, so a
  // row stays readable on a laptop without hiding any column. Offsets come from the real header widths.
  const STICKY = { leadsTable: 3, scTable: 3, towerBranchScorecard: 1 };
  function stickyColumns() {
    Object.entries(STICKY).forEach(([tid, n]) => {
      const t = document.getElementById(tid); if (!t || !t.offsetParent || !t.tHead || !t.tHead.rows[0]) return;
      const head = [...t.tHead.rows[0].cells].slice(0, n); let left = 0; const lefts = head.map((c) => { const l = left; left += c.getBoundingClientRect().width; return l; });
      // Re-renders often replace rows with the same number of rows, so "done" means every row's first cell is marked.
      const key = lefts.map(Math.round).join(',');
      if (t.dataset.puSticky === key && [...t.rows].every((r) => !r.cells[0] || r.cells[0].classList.contains('pu-sticky'))) return;
      t.dataset.puSticky = key;
      [...t.rows].forEach((row) => {
        // A highlighted row (e.g. overdue tint) keeps its colour on the fixed cells: the row tint laid over white.
        const tint = getComputedStyle(row).backgroundColor; const tinted = tint && !/rgba\(0, 0, 0, 0\)|transparent/.test(tint);
        [...row.cells].slice(0, n).forEach((cell, i) => {
          cell.classList.add('pu-sticky'); cell.classList.toggle('pu-sticky-last', i === n - 1); cell.style.left = `${lefts[i]}px`;
          if (tinted && row.parentElement && row.parentElement.tagName === 'TBODY') cell.style.background = `linear-gradient(${tint}, ${tint}), #ffffff`;
        });
      });
    });
  }
  window.addEventListener('resize', () => { Object.keys(STICKY).forEach((tid) => { const t = document.getElementById(tid); if (t) delete t.dataset.puSticky; }); stickyColumns(); });

  // Accessibility (UI acceptance, 25 Oct): many form fields sit under a visible label that is not linked to them, so a
  // screen reader announced only "date" or "combo box". A field with no accessible name takes its own visible label's
  // text as aria-label. Attribute only; nothing on screen changes.
  function nameFields() {
    document.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([aria-label]), select:not([aria-label]), textarea:not([aria-label])').forEach((el) => {
      if (el.dataset.puLbl || (el.labels && el.labels.length) || el.title || el.getAttribute('aria-labelledby')) return;
      el.dataset.puLbl = '1';
      let lab = el.previousElementSibling && el.previousElementSibling.tagName === 'LABEL' ? el.previousElementSibling : null;
      if (!lab) { const box = el.closest('.field, .form-group, .form-row, .filter-group'); lab = box ? box.querySelector('label') : null; }
      const text = lab ? lab.textContent.replace(/\s+/g, ' ').replace(/[*:]\s*$/, '').trim() : '';
      if (text && text.length <= 60) el.setAttribute('aria-label', text);
    });
  }

  let queue = new Set(); let scheduled = false;
  function flush() { scheduled = false; const roots = [...queue]; queue = new Set(); roots.forEach(process); try { fixed(); stickyColumns(); nameFields(); } catch (_) { /* never block */ } }
  function enqueue(n) { if (n && n.nodeType === 1) queue.add(n); else if (n && n.nodeType === 3 && n.parentElement) queue.add(n.parentElement); if (!scheduled) { scheduled = true; requestAnimationFrame(flush); } }
  function start() {
    fixed(); process(document.body); try { stickyColumns(); nameFields(); } catch (_) { /* never block */ }
    new MutationObserver((muts) => { for (const m of muts) { if (m.type === 'characterData') enqueue(m.target); m.addedNodes.forEach(enqueue); } }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  const originalShowApp = window.showApp;
  if (typeof originalShowApp === 'function' && !originalShowApp.__pu) {
    window.showApp = function () { const r = originalShowApp.apply(this, arguments); try { fixed(); } catch (_) { /* never block */ } return r; };
    window.showApp.__pu = true;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
