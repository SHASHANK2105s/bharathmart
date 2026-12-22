'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getKolkataDayBounds, getTodayKolkataISO, parseKolkataDateTime } = require('../services/hrms-geo');

test('CRM day remains the prior date one millisecond before Asia/Kolkata midnight', () => {
  const instant = new Date('2026-10-13T18:29:59.999Z');
  const bounds = getKolkataDayBounds(instant);
  assert.equal(bounds.date, '2026-10-13');
  assert.equal(bounds.end, instant.getTime());
  assert.ok(instant.getTime() >= bounds.start && instant.getTime() <= bounds.end);
});

test('CRM day advances exactly at Asia/Kolkata midnight and timestamps stay in that day', () => {
  const instant = new Date('2026-10-13T18:30:00.000Z');
  const bounds = getKolkataDayBounds(instant);
  assert.equal(bounds.date, '2026-10-14');
  assert.equal(bounds.start, instant.getTime());
  assert.ok(instant.getTime() >= bounds.start && instant.getTime() <= bounds.end);
  assert.equal(getTodayKolkataISO(new Date(bounds.end)), '2026-10-14');
  assert.equal(getTodayKolkataISO(new Date(bounds.end + 1)), '2026-10-15');
});

test('task due date and wall-clock time are interpreted in Asia/Kolkata', () => {
  assert.equal(parseKolkataDateTime('2026-10-14', '00:00'), Date.parse('2026-10-13T18:30:00.000Z'));
  assert.equal(parseKolkataDateTime('2026-10-14', '23:59'), Date.parse('2026-10-14T18:29:00.000Z'));
  assert.ok(Number.isNaN(parseKolkataDateTime('2026-02-30', '10:00')));
  assert.ok(Number.isNaN(parseKolkataDateTime('2026-10-14', '24:00')));
});
