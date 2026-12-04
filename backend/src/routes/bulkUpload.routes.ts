import { Router } from "express";
import multer from "multer";
import path from "path";
import { parse } from "csv-parse/sync";
import ExcelJS from "exceljs";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole, requireVerifiedSeller } from "../middleware/auth";
import { scanUploads } from "../middleware/malwareScan";
import { isSafeMediaOrUploadUrl } from "../utils/urlValidator";
import { evaluatePriceRealism } from "../utils/priceRealismModel";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// Finding 8 (LOW): the 5MB multer limit only bounds the *compressed* upload
// size. .xlsx is a zip archive, and ExcelJS decompresses it fully into
// memory with no size check of its own — a crafted zip-bomb .xlsx well
// under 5MB compressed could expand into a very large in-memory workbook.
// A hard row-count ceiling, checked while iterating rather than after
// loading the whole thing, bounds the damage without needing a separate
// zip/decompression-size-probing library.
const MAX_ROWS = 20000;

class BulkUploadTooLargeError extends Error {}

// Expected columns (case-insensitive), one product per row:
// name, description, category, price_min, price_max, moq, image_url
// `category` is optional (see resolveCategory below): a blank cell falls
// back to the same catch-all "Uncategorized" bucket the manual "Add New
// Product" form uses, and a filled-in cell that doesn't match any existing
// category is auto-created on the fly instead of rejecting the row —
// sellers in a niche trade (e.g. "Packing Machines", "Bagging Machines")
// shouldn't have to ask an admin to pre-create every category by hand
// before they can list anything.
const REQUIRED_COLUMNS = ["name", "price_min", "price_max", "moq"];

function slugify(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "category";
}

/**
 * Resolves a row's `category` cell to a Category id, creating a new
 * category on the fly if the name doesn't match an existing one, and
 * falling back to the shared "Uncategorized" bucket if the cell is blank.
 * `categoryByName` is both the lookup cache and where newly-created
 * categories get added, so repeated names within the same upload (e.g. 25
 * rows of "Packing Machines") only create the category once.
 */
async function resolveCategory(
  rawName: string | undefined,
  categoryByName: Map<string, { id: string; name: string }>
): Promise<{ id: string; name: string }> {
  const trimmed = rawName?.trim();
  if (!trimmed) {
    const fallbackKey = "uncategorized";
    const existing = categoryByName.get(fallbackKey);
    if (existing) return existing;
    const created = await prisma.category.upsert({
      where: { slug: fallbackKey },
      update: {},
      create: { name: "Uncategorized", slug: fallbackKey },
    });
    categoryByName.set(fallbackKey, created);
    return created;
  }

  const key = trimmed.toLowerCase();
  const existing = categoryByName.get(key);
  if (existing) return existing;

  const slug = slugify(trimmed);
  // upsert (not create) so two sellers uploading the same new category name
  // around the same time — or a slug collision from two differently-cased
  // names — resolve to one row instead of erroring on the unique slug.
  const created = await prisma.category.upsert({
    where: { slug },
    update: {},
    create: { name: trimmed, slug },
  });
  categoryByName.set(key, created);
  categoryByName.set(created.slug, created);
  return created;
}

async function rowsFromBuffer(buffer: Buffer, originalName: string): Promise<Record<string, string>[]> {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === ".csv") {
    const rows = parse(buffer.toString("utf8"), {
      columns: (header: string[]) => header.map((h) => h.trim().toLowerCase()),
      skip_empty_lines: true,
      trim: true,
    }) as Record<string, string>[];
    if (rows.length > MAX_ROWS) {
      throw new BulkUploadTooLargeError(`File has too many rows (max ${MAX_ROWS})`);
    }
    return rows;
  }
  if (ext === ".xlsx" || ext === ".xls") {
    const isZip = buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
    const isOle2 = buffer.length >= 4 && buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
    if ((ext === ".xlsx" && !isZip) || (ext === ".xls" && !isOle2 && !isZip)) {
      throw new Error("Invalid Excel file signature (magic-byte check failed).");
    }
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) return [];

    const headerRow = sheet.getRow(1);
    const headers: string[] = [];
    headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      headers[colNumber] = String(cell.value ?? "").trim().toLowerCase();
    });

    const rows: Record<string, string>[] = [];
    let dataRowCount = 0;
    for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
      dataRowCount += 1;
      if (dataRowCount > MAX_ROWS) {
        throw new BulkUploadTooLargeError(`File has too many rows (max ${MAX_ROWS})`);
      }
      const row = sheet.getRow(rowNumber);
      const normalized: Record<string, string> = {};
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const key = headers[colNumber];
        if (!key) return;
        const value = cell.value;
        normalized[key] =
          value === null || value === undefined
            ? ""
            : typeof value === "object" && "text" in (value as unknown as Record<string, unknown>)
            ? String((value as unknown as { text: unknown }).text)
            : String(value);
      });
      // skip fully-empty rows
      if (Object.values(normalized).some((v) => v !== "")) rows.push(normalized);
    }
    return rows;
  }
  throw new Error("Unsupported file type. Use .csv, .xlsx, or .xls");
}

router.post(
  "/products",
  requireAuth,
  requireRole("SELLER", "ADMIN"),
  requireVerifiedSeller,
  upload.single("file"),
  scanUploads,
  async (req: AuthedRequest, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'No file uploaded (expected field "file")' });

      const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

      let rows: Record<string, string>[];
      try {
        rows = await rowsFromBuffer(req.file.buffer, req.file.originalname);
      } catch (err) {
        return res.status(400).json({ error: (err as Error).message });
      }

      const categories = await prisma.category.findMany();
      const categoryByName = new Map<string, { id: string; name: string }>(
        categories.map((c: { id: string; name: string }) => [c.name.toLowerCase(), c])
      );

      const errors: { row: number; message: string }[] = [];
      let successCount = 0;

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const rowNum = i + 2;

        const missing = REQUIRED_COLUMNS.filter((col) => !row[col]);
        if (missing.length) {
          errors.push({ row: rowNum, message: `Missing required column(s): ${missing.join(", ")}` });
          continue;
        }

        const priceMin = Number(row.price_min);
        const priceMax = Number(row.price_max);
        const moq = Number(row.moq);
        if (Number.isNaN(priceMin) || Number.isNaN(priceMax) || Number.isNaN(moq) || priceMin <= 0 || priceMax < priceMin || moq < 1) {
          errors.push({ row: rowNum, message: "price_min, price_max, and moq must be valid positive numbers with price_max >= price_min" });
          continue;
        }

        if (row.image_url && !isSafeMediaOrUploadUrl(row.image_url)) {
          errors.push({ row: rowNum, message: "Invalid or unsafe image_url" });
          continue;
        }

        const category = await resolveCategory(row.category, categoryByName);
        const realism = evaluatePriceRealism({
          name: row.name,
          description: row.description || "",
          categoryId: category.id,
          priceMin,
          priceMax,
        });
        if (!realism.isRealistic) {
          errors.push({ row: rowNum, message: `Rejected by pricing realism check: ${realism.primaryViolation || "unrealistic price"}` });
          continue;
        }

        try {
          await prisma.product.create({
            data: {
              name: row.name,
              description: row.description || "",
              categoryId: category.id,
              priceMin,
              priceMax,
              moq,
              images: row.image_url ? [row.image_url] : [],
              sellerId: sellerProfile.id,
              status: "PENDING",
            },
          });
          successCount += 1;
        } catch (err) {
          errors.push({ row: rowNum, message: (err as Error).message });
        }
      }

      res.json({
        totalRows: rows.length,
        successCount,
        errorCount: errors.length,
        errors: errors.slice(0, 50),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/template", (_req, res) => {
  const header = "name,description,category,price_min,price_max,moq,image_url\n";
  // Three examples: an existing/common category, a brand-new one (created
  // automatically on upload — no need to ask an admin to add it first),
  // and a blank category (falls back to "Uncategorized").
  const samples = [
    'Cotton Bedsheet Set,"100% cotton, king size",Textiles,450,650,50,https://example.com/img.jpg\n',
    'Industrial Packing Machine,"Automatic carton sealer, 220V",Packing Machines,45000,60000,1,\n',
    'Bulk Rice 25kg,"Basmati, sourced from Punjab",,900,1100,20,\n',
  ].join("");
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", 'attachment; filename="bharathmart_catalog_template.csv"');
  res.send(header + samples);
});

export default router;
