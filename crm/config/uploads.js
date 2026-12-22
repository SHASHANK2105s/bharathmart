'use strict';

/**
 * One base folder for every uploaded file.
 *
 * UPLOAD_DIR moves it (for example onto a mounted persistent volume). When UPLOAD_DIR is not set,
 * everything stays in <app>/uploads exactly as before.
 *
 * Files written before UPLOAD_DIR was set are not moved. Stored paths are relative to the uploads
 * folder, so readPath() looks under UPLOAD_ROOT first and, only when UPLOAD_DIR is set and the file
 * is not there, under the old <app>/uploads folder (still confined to that folder).
 */

const fs = require('fs');
const path = require('path');

function isInside(root, candidate) {
  const r = path.resolve(root);
  return path.resolve(candidate).startsWith(r.endsWith(path.sep) ? r : r + path.sep);
}

/** Builds the helpers for one uploads folder and its pre-UPLOAD_DIR location (tests pass temp folders). */
function createUploadPaths({ uploadDir, legacyRoot, appRoot }) {
  const LEGACY_UPLOAD_ROOT = path.resolve(legacyRoot);
  const UPLOAD_ROOT = uploadDir ? path.resolve(uploadDir) : LEGACY_UPLOAD_ROOT;
  const HAS_LEGACY_FALLBACK = UPLOAD_ROOT !== LEGACY_UPLOAD_ROOT;

  /** Where a file is written: <UPLOAD_ROOT>/<segments...>. */
  function uploadPath(...segments) {
    return path.join(UPLOAD_ROOT, ...segments);
  }

  /** Where a stored file is read from: UPLOAD_ROOT first, then the pre-UPLOAD_DIR location. */
  function readPath(...segments) {
    const primary = path.join(UPLOAD_ROOT, ...segments);
    if (!HAS_LEGACY_FALLBACK || fs.existsSync(primary)) return primary;
    const legacy = path.join(LEGACY_UPLOAD_ROOT, ...segments);
    if (isInside(LEGACY_UPLOAD_ROOT, legacy) && fs.existsSync(legacy)) return legacy;
    return primary;
  }

  /** True when the path sits inside the uploads folder (or the pre-UPLOAD_DIR folder). */
  function isInsideUploads(candidate) {
    return isInside(UPLOAD_ROOT, candidate) || (HAS_LEGACY_FALLBACK && isInside(LEGACY_UPLOAD_ROOT, candidate));
  }

  /**
   * Some tables store "uploads/<sub>/<file>" (historically path.relative(<app>, file)). Keep that
   * format whatever UPLOAD_DIR is: "uploads/" always means "the uploads folder".
   */
  function toStoredUploadsPath(absolutePath) {
    return `uploads/${path.relative(UPLOAD_ROOT, absolutePath).replace(/\\/g, '/')}`;
  }

  /** Resolve a stored "uploads/..." path; null when it points outside the uploads folder. */
  function resolveStoredUploadsPath(stored) {
    const legacyAbsolute = path.resolve(appRoot, String(stored));
    if (!isInside(LEGACY_UPLOAD_ROOT, legacyAbsolute)) return null;
    return path.resolve(readPath(path.relative(LEGACY_UPLOAD_ROOT, legacyAbsolute)));
  }

  return {
    UPLOAD_ROOT, LEGACY_UPLOAD_ROOT, HAS_LEGACY_FALLBACK,
    uploadPath, readPath, isInside, isInsideUploads, toStoredUploadsPath, resolveStoredUploadsPath,
  };
}

const APP_ROOT = path.resolve(__dirname, '..');
module.exports = createUploadPaths({ uploadDir: process.env.UPLOAD_DIR, legacyRoot: path.join(APP_ROOT, 'uploads'), appRoot: APP_ROOT });
module.exports.createUploadPaths = createUploadPaths;
