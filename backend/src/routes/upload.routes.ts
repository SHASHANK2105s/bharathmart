import { Router } from "express";
import multer from "multer";
import { requireAuth, requireRole } from "../middleware/auth";
import { scanUploads } from "../middleware/malwareScan";
import { saveFile } from "../utils/storageAdapter";
import { verifyUploadedFile, InvalidFileTypeError } from "../utils/fileValidation";

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
  fileFilter: (_req, file, cb) => {
    // This is only a cheap, early rejection based on the client-declared
    // Content-Type — it is NOT the security control. The client fully
    // controls this header, so every route below re-verifies the file's
    // real type from its bytes via verifyUploadedFile() before it's ever
    // written to disk (Finding 5).
    const allowedImage = /^image\/(jpeg|png|webp|gif)$/;
    const allowedVideo = /^video\/(mp4|webm|quicktime|x-m4v)$/;
    if (file.fieldname === "image" && !allowedImage.test(file.mimetype)) {
      return cb(new Error("Only JPEG/PNG/WEBP/GIF images are allowed"));
    }
    if (file.fieldname === "catalog" && file.mimetype !== "application/pdf") {
      return cb(new Error("Catalog must be a PDF"));
    }
    if (file.fieldname === "verificationDoc" && !allowedImage.test(file.mimetype) && file.mimetype !== "application/pdf") {
      return cb(new Error("Verification document must be a JPEG/PNG/WEBP/GIF scan or a PDF"));
    }
    if (file.fieldname === "reviewMedia" && !allowedImage.test(file.mimetype) && !allowedVideo.test(file.mimetype)) {
      return cb(new Error("Only JPEG/PNG/WEBP/GIF images or MP4/WEBM/MOV videos are allowed"));
    }
    cb(null, true);
  },
});

// Separate multer instance for review media: same memory-storage/type
// pattern as `upload` above, but a bigger size ceiling since a phone-shot
// unboxing clip is routinely 50-150MB, unlike a product photo or KYC scan.
// Phase 3 (dispute resolution) reuses this same instance for evidence
// uploads too — a "the box arrived crushed" photo is the same shape of
// file as a review's unboxing clip — via the second accepted fieldname
// below rather than standing up a near-identical third multer instance.
const uploadReviewMedia = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 150 * 1024 * 1024 }, // 150MB
  fileFilter: (_req, file, cb) => {
    const allowedImage = /^image\/(jpeg|png|webp|gif)$/;
    const allowedVideo = /^video\/(mp4|webm|quicktime|x-m4v)$/;
    const allowedField = file.fieldname === "reviewMedia" || file.fieldname === "disputeEvidence";
    if (!allowedField || (!allowedImage.test(file.mimetype) && !allowedVideo.test(file.mimetype))) {
      return cb(new Error("Only JPEG/PNG/WEBP/GIF images or MP4/WEBM/MOV videos are allowed"));
    }
    cb(null, true);
  },
});

// Sellers only — buyers don't upload media.
router.post("/image", requireAuth, requireRole("SELLER", "ADMIN"), upload.single("image"), scanUploads, async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No image file provided (field name: image)" });
    const ext = await verifyUploadedFile(req.file.buffer, "image");
    const stored = await saveFile(req.file, ext);
    res.status(201).json(stored);
  } catch (err) {
    if (err instanceof InvalidFileTypeError) return res.status(400).json({ error: err.message });
    next(err);
  }
});

router.post("/catalog", requireAuth, requireRole("SELLER"), upload.single("catalog"), scanUploads, async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No PDF file provided (field name: catalog)" });
    const ext = await verifyUploadedFile(req.file.buffer, "pdf");
    const stored = await saveFile(req.file, ext);
    res.status(201).json(stored);
  } catch (err) {
    if (err instanceof InvalidFileTypeError) return res.status(400).json({ error: err.message });
    next(err);
  }
});

// Buyers only — a review's photo/video attachments (Phase 5). Accepts a
// still image or a short video in one field; the caller (ProductReviews.tsx)
// distinguishes which by content-type in the response and slots the URL
// into review.images or review.videos accordingly when it later POSTs
// /reviews. `imageOrVideo` in fileValidation.ts covers both in one check.
router.post(
  "/review-media",
  requireAuth,
  requireRole("BUYER"),
  uploadReviewMedia.single("reviewMedia"),
  scanUploads,
  async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ error: "No file provided (field name: reviewMedia)" });
      const ext = await verifyUploadedFile(req.file.buffer, "imageOrVideo");
      const stored = await saveFile(req.file, ext);
      const isVideo = ["mp4", "webm", "mov", "m4v"].includes(ext);
      res.status(201).json({ ...stored, kind: isVideo ? "video" : "image" });
    } catch (err) {
      if (err instanceof InvalidFileTypeError) return res.status(400).json({ error: err.message });
      next(err);
    }
  }
);

// GST certificate / KYC document scan — sellers only, feeds SellerProfile.verificationDocUrl.
router.post(
  "/verification-doc",
  requireAuth,
  requireRole("SELLER"),
  upload.single("verificationDoc"),
  scanUploads,
  async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ error: "No file provided (field name: verificationDoc)" });
      const ext = await verifyUploadedFile(req.file.buffer, "imageOrPdf");
      const stored = await saveFile(req.file, ext);
      res.status(201).json(stored);
    } catch (err) {
      if (err instanceof InvalidFileTypeError) return res.status(400).json({ error: err.message });
      next(err);
    }
  }
);

// Dispute evidence (Phase 3 — dispute resolution): either party (buyer or
// seller, unlike review-media which is buyer-only) attaches a photo/video
// to an open DisputeCase. Reuses the same multer instance/size ceiling as
// review media rather than a third near-identical one — a "the box
// arrived crushed" photo and a review unboxing clip have the same shape
// of file.
router.post(
  "/dispute-evidence",
  requireAuth,
  requireRole("BUYER", "SELLER"),
  uploadReviewMedia.single("disputeEvidence"),
  scanUploads,
  async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ error: "No file provided (field name: disputeEvidence)" });
      const ext = await verifyUploadedFile(req.file.buffer, "imageOrVideo");
      const stored = await saveFile(req.file, ext);
      const isVideo = ["mp4", "webm", "mov", "m4v"].includes(ext);
      res.status(201).json({ ...stored, kind: isVideo ? "video" : "image" });
    } catch (err) {
      if (err instanceof InvalidFileTypeError) return res.status(400).json({ error: err.message });
      next(err);
    }
  }
);

// B2B Buy Requirement specification / RFQ attachments (PDF or image) for any authenticated buyer or seller
router.post(
  "/requirement-doc",
  requireAuth,
  upload.single("file"),
  scanUploads,
  async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ error: "No file provided (field name: file)" });
      const ext = await verifyUploadedFile(req.file.buffer, "imageOrPdf");
      const stored = await saveFile(req.file, ext);
      res.status(201).json(stored);
    } catch (err) {
      if (err instanceof InvalidFileTypeError) return res.status(400).json({ error: err.message });
      next(err);
    }
  }
);

export default router;
