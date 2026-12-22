'use strict';

// State Head screen set, part 2 (services/state-head-lists.js): customers, orders, follow-ups, visits, targets, reports.
// Behind requireAuth + requirePasswordChanged (server.js) and the Enquiries view right; the service scopes every list
// to the viewer's state / branch / team and refuses other roles.
const { requireExportPermission: needExport } = require('../middleware/auth'); // 5 Dec 2026: downloads need the Export right
const express = require('express');
const { requireModulePermission } = require('../middleware/auth');
const { buildList } = require('../services/state-head-lists');

const router = express.Router();

// 4 Dec 2026 (owner's testing sheet): every report of the period in ONE Excel workbook - a Summary sheet first, then one
// sheet per report. Same scope and right as the screen (the reports are already visible there and downloadable as CSV).
router.get('/reports-all.xlsx', requireModulePermission('enquiries_leads', 'V'), needExport('dashboards_reports'), (req, res) => {
  try {
    const d = buildList(req.user, 'reports', { ...req.query, key: 'all' });
    const XLSX = require('xlsx');
    const wb = XLSX.utils.book_new();
    const safe = (v) => (typeof v === 'string' && v && ('=+-@'.includes(v[0]) || v.charCodeAt(0) === 9 || v.charCodeAt(0) === 13) ? `'${v}` : v);
    const summary = [['Technopac CRM - all reports'], ['Scope', d.scope_label || ''], ['Period', `${d.period.from} to ${d.period.to}`], ['Generated', new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC'], [], ['Sheet', 'Report', 'What it shows', 'Rows']];
    const used = new Set();
    const sheetName = (t) => { let n = [...String(t)].map((ch) => ('[]:*?/'.includes(ch) || ch.charCodeAt(0) === 92 ? ' ' : ch)).join('').slice(0, 31).trim(); let i = 2; while (used.has(n.toLowerCase())) { n = `${n.slice(0, 28)} ${i}`; i += 1; } used.add(n.toLowerCase()); return n; };
    const sheets = d.all.map((r) => ({ r, name: sheetName(r.title) }));
    sheets.forEach(({ r, name }) => summary.push([name, r.title, r.desc || '', r.rows.length]));
    const ws0 = XLSX.utils.aoa_to_sheet(summary); ws0['!cols'] = [{ wch: 32 }, { wch: 36 }, { wch: 70 }, { wch: 8 }];
    XLSX.utils.book_append_sheet(wb, ws0, 'Summary');
    sheets.forEach(({ r, name }) => {
      const aoa = [[r.title], [`${d.scope_label || ''} - ${d.period.from} to ${d.period.to}`], [], r.columns, ...(r.rows.length ? r.rows.map((row) => row.map(safe)) : [['No data for this period.']])];
      const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = r.columns.map((c, i) => ({ wch: i === 0 ? 30 : Math.max(12, String(c).length + 2) }));
      XLSX.utils.book_append_sheet(wb, ws, name);
    });
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    try { require('../db').prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(req.user.id, 'reports_workbook_export', 'report', 'all', JSON.stringify({ from: d.period.from, to: d.period.to, sheets: sheets.length }), Date.now()); } catch (_) { /* audit optional */ }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="all-reports-${d.period.from}-to-${d.period.to}.xlsx"`);
    res.send(buf);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[state-head-lists] workbook', e.message);
    res.status(500).json({ error: 'Could not build the workbook' });
  }
});

router.get('/:key', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  try { res.json(buildList(req.user, req.params.key, req.query)); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[state-head-lists]', e.message);
    res.status(500).json({ error: 'Could not load this screen' });
  }
});

module.exports = router;
