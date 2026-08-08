import { Router } from "express";
import multer from "multer";
import path from "path";
import { parse } from "csv-parse/sync";
import ExcelJS from "exceljs";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// Expected columns (case-insensitive), one product per row:
// name, description, category, price_min, price_max, moq, image_url
const REQUIRED_COLUMNS = ["name", "category", "price_min", "price_max", "moq"];

async function rowsFromBuffer(buffer: Buffer, originalName: string): Promise<Record<string, string>[]> {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === ".csv") {
    return parse(buffer.toString("utf8"), {
      columns: (header: string[]) => header.map((h) => h.trim().toLowerCase()),
      skip_empty_lines: true,
      trim: true,
    });
  }
  if (ext === ".xlsx" || ext === ".xls") {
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
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return; // header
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
    });
    return rows;
  }
  throw new Error("Unsupported file type. Use .csv, .xlsx, or .xls");
}

router.post(
  "/products",
  requireAuth,
  requireRole("SELLER", "ADMIN"),
  upload.single("file"),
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
        const rowNum = i + 2; // header row + 1-indexing

        const missing = REQUIRED_COLUMNS.filter((col) => !row[col]);
        if (missing.length) {
          errors.push({ row: rowNum, message: `Missing required column(s): ${missing.join(", ")}` });
          continue;
        }

        const category = categoryByName.get(String(row.category).toLowerCase());
        if (!category) {
          errors.push({ row: rowNum, message: `Unknown category "${row.category}"` });
          continue;
        }

        const priceMin = Number(row.price_min);
        const priceMax = Number(row.price_max);
        const moq = Number(row.moq);
        if (Number.isNaN(priceMin) || Number.isNaN(priceMax) || Number.isNaN(moq)) {
          errors.push({ row: rowNum, message: "price_min, price_max, and moq must be numbers" });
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
              status: "PENDING", // still goes through admin moderation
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
  const sample = 'Cotton Bedsheet Set,"100% cotton, king size",Textiles,450,650,50,https://example.com/img.jpg\n';
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", 'attachment; filename="bharathmart_catalog_template.csv"');
  res.send(header + sample);
});

export default router;
