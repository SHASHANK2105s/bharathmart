'use strict';
/**
 * Calendar file (.ics, RFC 5545) for a booked visit (7 Nov 2026, gap analysis: calendar sync). Attached to the visit
 * reminder e-mails so the engineer and the customer can add the visit to Google / Outlook / phone calendars in one
 * tap. METHOD:PUBLISH (an entry to add, not a meeting request to accept). One fixed UID per visit, so the day-before
 * and the same-day e-mail update the same calendar entry. Times are India time (Asia/Kolkata, +05:30, no DST); a visit
 * without a time is an all-day entry.
 */
const pad = (n) => String(n).padStart(2, '0');

function escText(s) {
  return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
/** Lines longer than 75 octets are folded (CRLF + space), without splitting a multi-byte character. */
function fold(line) {
  const out = []; let cur = ''; let bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}
function utcStamp(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/**
 * @param {object} o  uid, date 'YYYY-MM-DD', time 'HH:MM' or null, durationMin (default 60), summary, description,
 *                    location, url, now (ms, for DTSTAMP)
 * @returns {string} the .ics text, or null when the date is not valid
 */
function icsFor(o) {
  const date = String(o.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const ymd = date.replace(/-/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Technopac//CRM Visits//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  const time = /^\d{2}:\d{2}$/.test(String(o.time || '')) ? o.time : null;
  if (time) {
    lines.push('BEGIN:VTIMEZONE', 'TZID:Asia/Kolkata', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0530', 'TZOFFSETTO:+0530', 'TZNAME:IST', 'END:STANDARD', 'END:VTIMEZONE');
  }
  lines.push('BEGIN:VEVENT', `UID:${escText(o.uid)}`, `DTSTAMP:${utcStamp(o.now || Date.now())}`, 'SEQUENCE:0');
  if (time) {
    const [h, m] = time.split(':').map(Number);
    const start = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), h, m);
    const end = new Date(start + (Number(o.durationMin) > 0 ? Number(o.durationMin) : 60) * 60000);
    const local = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00`;
    lines.push(`DTSTART;TZID=Asia/Kolkata:${local(new Date(start))}`, `DTEND;TZID=Asia/Kolkata:${local(end)}`);
  } else {
    const next = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)) + 1));
    lines.push(`DTSTART;VALUE=DATE:${ymd}`, `DTEND;VALUE=DATE:${next.getUTCFullYear()}${pad(next.getUTCMonth() + 1)}${pad(next.getUTCDate())}`);
  }
  lines.push(`SUMMARY:${escText(o.summary || 'Visit')}`);
  if (o.location) lines.push(`LOCATION:${escText(o.location)}`);
  if (o.description) lines.push(`DESCRIPTION:${escText(o.description)}`);
  if (o.url && /^https?:\/\//i.test(o.url)) lines.push(`URL:${o.url}`);
  lines.push('STATUS:CONFIRMED', 'TRANSP:OPAQUE', 'END:VEVENT', 'END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

/** Nodemailer attachment for the visit. */
function attachmentFor(o) {
  const ics = icsFor(o);
  return ics ? { filename: 'visit.ics', content: ics, contentType: 'text/calendar; charset=utf-8; method=PUBLISH' } : null;
}

module.exports = { icsFor, attachmentFor, escText, fold };
