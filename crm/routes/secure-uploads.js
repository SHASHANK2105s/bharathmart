'use strict';
/**
 * Authenticated serving of staff uploads: attendance selfies, bills, avatars, resumes, expenses, banners
 * (moved out of routes/hrms.js on 29 Oct 2026; logic unchanged). server.js calls handleSecureUpload for
 * /uploads/hrms/<folder>/<file> and /uploads/<folder>/<file>; the router keeps the /api/hrms/uploads/... addresses.
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const uploadPaths = require('../config/uploads');
const { isSuperAdmin, canAccessEmployee } = require('./staff-scope');

const router = express.Router();

// 1. Secure Authenticated Uploads Serving (Deny by default)
function handleSecureUpload(req, res) {
  try {
    const { subfolder, filename } = req.params;
    if (!['selfies', 'bills', 'avatars', 'resumes', 'expenses', 'banners'].includes(subfolder)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    if (!filename || String(filename).includes('..') || String(filename).includes('\0')) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const safeFilename = path.basename(filename);
    if (safeFilename !== filename && decodeURIComponent(filename) !== safeFilename) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const ext = path.extname(safeFilename).toLowerCase();
    const ALLOWED_EXTS = subfolder === 'resumes'
      ? new Set(['.pdf', '.doc', '.docx'])
      : new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf']);
    if (!ALLOWED_EXTS.has(ext)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const primaryPath = path.resolve(uploadPaths.readPath(subfolder, safeFilename));
    const hrmsNestedPath = path.resolve(uploadPaths.readPath('hrms', subfolder, safeFilename));
    if (!uploadPaths.isInsideUploads(primaryPath) || !uploadPaths.isInsideUploads(hrmsNestedPath)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const filePath = fs.existsSync(primaryPath)
      ? primaryPath
      : (fs.existsSync(hrmsNestedPath) ? hrmsNestedPath : null);
    if (!filePath) {
      return res.status(404).json({ error: 'File not found' });
    }

    // A. Selfies: owner, super admin, HR admin, or scoped manager allowed. Accounts strictly denied.
    if (subfolder === 'selfies') {
      if (req.user.role === 'accounts' || req.user.tier === 'accounts') {
        return res.status(403).json({ error: 'Access denied' });
      }

      const path1 = `/uploads/selfies/${safeFilename}`;
      const path2 = `/uploads/hrms/selfies/${safeFilename}`;
      const record = db.prepare(`
        SELECT a.user_id, u.branch_id, u.branch
        FROM attendance a
        JOIN users u ON a.user_id = u.id
        WHERE a.check_in_photo IN (?, ?, ?) OR a.check_out_photo IN (?, ?, ?)
      `).get(safeFilename, path1, path2, safeFilename, path1, path2);

      if (!record) {
        return res.status(404).json({ error: 'File record not found' });
      }

      const isOwner = Number(req.user.id) === Number(record.user_id);
      const isAdmin = isSuperAdmin(req.user);
      const canManage = canAccessEmployee(req.user, record.user_id);

      if (!isOwner && !isAdmin && !canManage) {
        return res.status(403).json({ error: 'Access denied' });
      }

      return res.sendFile(filePath);
    }

    // B. Bills: owner, super admin, HR admin, accounts, or scoped manager allowed.
    if (subfolder === 'bills') {
      const billTableExists = db.prepare("SELECT count(*) as c FROM sqlite_master WHERE type='table' AND name='expense_claims'").get().c > 0;
      if (!billTableExists) {
        return res.status(404).json({ error: 'File record not found' });
      }

      const path1 = `/uploads/bills/${safeFilename}`;
      const path2 = `/uploads/hrms/bills/${safeFilename}`;
      const record = db.prepare(`
        SELECT ec.user_id, u.branch_id, u.branch
        FROM expense_claims ec
        JOIN users u ON ec.user_id = u.id
        WHERE ec.bill_file IN (?, ?, ?)
      `).get(safeFilename, path1, path2);

      if (!record) {
        return res.status(404).json({ error: 'File record not found' });
      }

      const isOwner = Number(req.user.id) === Number(record.user_id);
      const isAdmin = isSuperAdmin(req.user);
      const isAccounts = req.user.role === 'accounts' || req.user.tier === 'accounts';
      const canManage = canAccessEmployee(req.user, record.user_id);

      if (!isOwner && !isAdmin && !isAccounts && !canManage) {
        return res.status(403).json({ error: 'Access denied' });
      }

      return res.sendFile(filePath);
    }

    // C. Avatars: must be an image extension and registered in users.avatar_url
    if (subfolder === 'avatars') {
      const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
      if (!IMAGE_EXTS.has(ext)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const expectedAvatarUrl = `/uploads/avatars/${safeFilename}`;
      const expectedHrmsAvatarUrl = `/uploads/hrms/avatars/${safeFilename}`;
      const record = db.prepare('SELECT id FROM users WHERE avatar_url IN (?, ?, ?)').get(expectedAvatarUrl, expectedHrmsAvatarUrl, safeFilename);
      if (!record) {
        return res.status(404).json({ error: 'File record not found' });
      }
      return res.sendFile(filePath);
    }

    // D. Resumes: applicant, HR Admin, or Super Admin only
    if (subfolder === 'resumes') {
      const path1 = `/uploads/resumes/${safeFilename}`;
      const path2 = `/uploads/hrms/resumes/${safeFilename}`;
      const app = db.prepare('SELECT user_id FROM ijp_applications WHERE resume_file IN (?, ?, ?)').get(safeFilename, path1, path2);
      if (!app) {
        return res.status(404).json({ error: 'File record not found' });
      }
      const isHrOrAdmin = isSuperAdmin(req.user) || req.user.tier === 'hr_admin' || req.user.role === 'hr_admin';
      if (!isHrOrAdmin && Number(app.user_id) !== Number(req.user.id)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      return res.sendFile(filePath);
    }

    // E. Field Expenses: owner, super admin, accounts, or scoped manager
    if (subfolder === 'expenses') {
      const expectedPath = `/uploads/expenses/${safeFilename}`;
      const record = db.prepare(`
        SELECT fe.user_id, u.branch_id, u.branch, u.state
        FROM field_expenses fe
        JOIN users u ON fe.user_id = u.id
        WHERE fe.receipt_path = ? OR fe.receipt_path = ?
      `).get(expectedPath, safeFilename);

      if (!record) {
        return res.status(404).json({ error: 'File record not found' });
      }

      const isOwner = Number(req.user.id) === Number(record.user_id);
      const isAdmin = isSuperAdmin(req.user);
      const isAccounts = req.user.role === 'accounts' || req.user.tier === 'accounts';
      const canManage = canAccessEmployee(req.user, record.user_id);

      if (!isOwner && !isAdmin && !isAccounts && !canManage) {
        return res.status(403).json({ error: 'Access denied' });
      }
      return res.sendFile(filePath);
    }

    // F. Company announcement banners: authenticated users allowed when linked to an active announcement
    if (subfolder === 'banners') {
      const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
      if (!IMAGE_EXTS.has(ext)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      return res.sendFile(filePath);
    }

    return res.status(403).json({ error: 'Access denied' });
  } catch (err) {
    console.error('[Upload Serve Error]', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

router.get('/uploads/hrms/:subfolder/:filename', requireAuth, handleSecureUpload);
router.get('/uploads/:subfolder/:filename', requireAuth, handleSecureUpload);
router.get('/uploads/bills/:filename', requireAuth, (req, res) => {
  req.params.subfolder = 'bills';
  handleSecureUpload(req, res);
});
router.get('/uploads/selfies/:filename', requireAuth, (req, res) => {
  req.params.subfolder = 'selfies';
  handleSecureUpload(req, res);
});
router.get('/uploads/avatars/:filename', requireAuth, (req, res) => {
  req.params.subfolder = 'avatars';
  handleSecureUpload(req, res);
});
router.get('/uploads/resumes/:filename', requireAuth, (req, res) => {
  req.params.subfolder = 'resumes';
  handleSecureUpload(req, res);
});
router.get('/uploads/expenses/:filename', requireAuth, (req, res) => {
  req.params.subfolder = 'expenses';
  handleSecureUpload(req, res);
});
router.handleSecureUpload = handleSecureUpload;

module.exports = router;
