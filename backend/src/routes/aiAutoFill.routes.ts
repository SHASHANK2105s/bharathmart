// "AI Auto-Fill" for the seller's Add New Product form (Product Manager
// tab). A seller uploads a spec sheet / vendor quote / catalog page in
// almost any common format and we extract text from it, then run a
// deterministic field extractor over that text to pre-fill the product
// form — same UX goal as the existing "Bulk Upload Products" CSV/Excel
// importer (bulkUpload.routes.ts), but for a single product coming from an
// unstructured document instead of a templated spreadsheet row.
//
// Entirely in-process (no external AI API key needed): text extraction via
// pdf-parse/mammoth/exceljs/jszip/csv-parse/tesseract.js (PDF, Word, Excel/
// CSV, PowerPoint, RTF, plain text, and images via OCR), field extraction
// via productFieldExtractor.ts's label/pattern heuristics. Nothing here is
// written to disk — multer memoryStorage only, buffer is discarded once
// the request completes.

import { Router } from "express";
import multer from "multer";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { scanUploads } from "../middleware/malwareScan";
import { extractDocument, isRecognizedUpload, UnsupportedDocumentError } from "../utils/documentTextExtract";
import { countMatchedFields, extractProductFields } from "../utils/productFieldExtractor";

const router = Router();

// Per-file size cap, configurable via AI_MAX_FILE_MB (defaults to 100MB —
// generous enough for a high-resolution multi-page scan or a photo-heavy
// PowerPoint catalog deck). Falls back to the default if the env var is
// unset, empty, or not a positive number, rather than silently becoming
// NaN/0 and rejecting every upload.
const configuredMaxMb = Number(process.env.AI_MAX_FILE_MB);
const MAX_FILE_MB = Number.isFinite(configuredMaxMb) && configuredMaxMb > 0 ? configuredMaxMb : 100;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 5 }, // up to 5 files for multi-page photographed quotes
  // NOTE: mimetype/extension is deliberately NOT filtered here via multer's
  // `fileFilter`. Two reasons:
  //  1. multer's fileFilter rejects the *entire* multipart request the
  //     moment any one file fails it — with multi-file upload now
  //     supported, one bad file (e.g. a stray .zip dropped in with 4 good
  //     photos) would previously throw away all 5, rather than just
  //     skipping the one that's actually unsupported.
  //  2. A fileFilter rejection surfaces as a plain `Error`, not a
  //     `MulterError`, so it fell through the shared errorHandler's
  //     generic branch — returning a misleading HTTP 500 with the real
  //     "Unsupported file type" message hidden in production (see
  //     middleware/errorHandler.ts's isProduction check).
  // Checking isRecognizedUpload() per-file below instead lets each file
  // succeed or fail independently, with the correct 422 + message either
  // way — and lets legacy .doc/.ppt files reach detectSourceType() so its
  // specific "save as .docx" guidance fires instead of a generic message.
});

router.post(
  "/extract",
  requireAuth,
  requireRole("SELLER", "ADMIN"),
  // Accept 1+ files under the "document" field — a seller photographing a
  // multi-page vendor quote/catalog typically has one photo per page, and
  // making them stitch those into a single PDF first is unnecessary
  // friction. A single upload still works exactly as before.
  upload.array("document", 5),
  // Scans every attached file before any text extraction/OCR runs on it —
  // this route in particular is the highest-risk of the four (up to
  // 100MB per file, images go through tesseract.js OCR, PDFs/Office
  // files go through parsers with their own history of malformed-input
  // bugs), so nothing from the upload touches those parsers unscanned.
  scanUploads,
  async (req: AuthedRequest, res, next) => {
    try {
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (!files.length) return res.status(400).json({ error: 'No file uploaded (expected field "document")' });

      const textParts: string[] = [];
      let structuredRow: Record<string, string> | undefined;
      let sourceType: string | undefined;
      const perFileErrors: string[] = [];

      for (const file of files) {
        // Type check now happens per-file here rather than in multer's
        // fileFilter — see the comment on `upload` above for why. This is
        // deliberately permissive (extension-or-mimetype, including
        // legacy .doc/.ppt) — the precise, final decision (and the
        // specific error message for anything unreadable) happens inside
        // extractDocument()/detectSourceType() below.
        if (!isRecognizedUpload(file.originalname, file.mimetype)) {
          const message =
            "Unsupported file type. Use PDF, Word (.docx), PowerPoint (.pptx), Excel/CSV, RTF, plain text, or an image (JPG/PNG/WEBP/GIF).";
          perFileErrors.push(files.length > 1 ? `${file.originalname}: ${message}` : message);
          continue;
        }
        try {
          const extracted = await extractDocument(file.buffer, file.originalname, file.mimetype);
          const pageText = (extracted.text || "").trim();
          if (pageText) textParts.push(pageText);
          if (!structuredRow && extracted.structuredRow) structuredRow = extracted.structuredRow;
          // If files of mixed types are uploaded, report the first
          // recognized type; matters only for the UI's "via OCR" label.
          if (!sourceType) sourceType = extracted.sourceType;
        } catch (err) {
          // One bad page in a multi-file upload shouldn't sink the whole
          // batch — collect the message and keep going with the rest.
          const message = err instanceof UnsupportedDocumentError || err instanceof Error ? err.message : "Couldn't read this file.";
          perFileErrors.push(files.length > 1 ? `${file.originalname}: ${message}` : message);
        }
      }

      const text = textParts.join("\n\n").trim();
      if (!text) {
        return res.status(422).json({
          // Multi-file: show every failure, not just the first, so a
          // seller with e.g. 3 bad files out of 3 can see what's wrong
          // with each rather than only the first one.
          error: perFileErrors.length ? perFileErrors.join("; ") : "No readable text found in that file.",
        });
      }

      const fields = extractProductFields(text, structuredRow);
      const matchedCount = countMatchedFields(fields);

      res.json({
        sourceType: sourceType ?? "txt",
        fields,
        matchedCount,
        // Trimmed preview only — lets the seller sanity-check what the
        // extractor actually saw without shipping the whole document text
        // back over the wire for large files.
        rawTextPreview: text.slice(0, 1200),
        warning:
          matchedCount === 0
            ? "Couldn't confidently detect any product details — please fill the form in manually."
            : perFileErrors.length
            ? `Some files couldn't be read: ${perFileErrors.join("; ")}`
            : undefined,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
