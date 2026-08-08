import { Router } from "express";
import multer from "multer";
import { requireAuth, requireRole } from "../middleware/auth";
import { saveFile } from "../utils/storageAdapter";

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (_req, file, cb) => {
    const allowedImage = /^image\/(jpeg|png|webp|gif)$/;
    if (file.fieldname === "image" && !allowedImage.test(file.mimetype)) {
      return cb(new Error("Only JPEG/PNG/WEBP/GIF images are allowed"));
    }
    if (file.fieldname === "catalog" && file.mimetype !== "application/pdf") {
      return cb(new Error("Catalog must be a PDF"));
    }
    if (file.fieldname === "verificationDoc" && !allowedImage.test(file.mimetype) && file.mimetype !== "application/pdf") {
      return cb(new Error("Verification document must be a JPEG/PNG/WEBP/GIF scan or a PDF"));
    }
    cb(null, true);
  },
});

// Sellers only — buyers don't upload media.
router.post("/image", requireAuth, requireRole("SELLER", "ADMIN"), upload.single("image"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No image file provided (field name: image)" });
    const stored = await saveFile(req.file);
    res.status(201).json(stored);
  } catch (err) {
    next(err);
  }
});

router.post("/catalog", requireAuth, requireRole("SELLER"), upload.single("catalog"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No PDF file provided (field name: catalog)" });
    const stored = await saveFile(req.file);
    res.status(201).json(stored);
  } catch (err) {
    next(err);
  }
});

// GST certificate / KYC document scan — sellers only, feeds SellerProfile.verificationDocUrl.
router.post(
  "/verification-doc",
  requireAuth,
  requireRole("SELLER"),
  upload.single("verificationDoc"),
  async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ error: "No file provided (field name: verificationDoc)" });
      const stored = await saveFile(req.file);
      res.status(201).json(stored);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
