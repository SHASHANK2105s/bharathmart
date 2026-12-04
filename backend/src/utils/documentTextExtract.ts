// Text extraction for the "AI Auto-Fill" product form feature (Product
// Manager > Add New Product). A seller drops in a spec sheet / catalog
// page / vendor quote in almost any common format and we pull out plain
// text here, which productFieldExtractor.ts then turns into structured
// product fields.
//
// Same spirit as bulkUpload.routes.ts's rowsFromBuffer(): dispatch on file
// extension, everything stays in memory (multer memoryStorage), nothing is
// written to disk. Every branch is defensive — a file that fails to parse
// (corrupt PDF, password-protected doc, etc.) throws a clear, user-facing
// message rather than a raw library stack trace.

import path from "path";
import ExcelJS from "exceljs";
import { parse as parseCsv } from "csv-parse/sync";

export type ExtractedSource = "pdf" | "docx" | "pptx" | "xlsx" | "csv" | "txt" | "rtf" | "image";

export interface ExtractedDocument {
  sourceType: ExtractedSource;
  /** Best-effort plain text pulled from the document, used for label-based field extraction. */
  text: string;
  /**
   * When the source is a spreadsheet/CSV with a recognizable header row, the
   * first data row is also returned so callers can try a precise
   * column-name mapping before falling back to free-text heuristics.
   */
  structuredRow?: Record<string, string>;
}

const EXT_TO_SOURCE: Record<string, ExtractedSource> = {
  ".pdf": "pdf",
  ".docx": "docx",
  ".pptx": "pptx",
  ".xlsx": "xlsx",
  ".xls": "xlsx",
  ".csv": "csv",
  ".txt": "txt",
  ".rtf": "rtf",
  ".jpg": "image",
  ".jpeg": "image",
  ".png": "image",
  ".webp": "image",
  ".gif": "image",
};

// Legacy binary formats (pre-2007 Office) that we deliberately do NOT
// support — the libraries here (mammoth/exceljs) only read the modern
// XML-based .docx/.xlsx/.pptx formats, and there's no in-process parser
// for the old binary ones without a much heavier dependency. Called out
// explicitly so the seller gets an actionable message ("save as .docx")
// instead of a generic "unsupported file type".
const LEGACY_OFFICE_EXTENSIONS: Record<string, string> = {
  ".doc": "Word",
  ".ppt": "PowerPoint",
};
const LEGACY_OFFICE_MIMES: Record<string, string> = {
  "application/msword": "Word",
  "application/vnd.ms-powerpoint": "PowerPoint",
};

export class UnsupportedDocumentError extends Error {}

// Used by the upload route's early per-file gate, BEFORE extractDocument()
// is called, to decide whether a file is even worth attempting — including
// legacy .doc/.ppt files, which we deliberately let through here (even
// though they're not actually extractable) so detectSourceType() below
// gets a chance to throw its specific "save as .docx" guidance instead of
// the route falling back to a generic "unsupported file type" message.
// Checks the file extension first (reliable, client can't easily get this
// wrong) and only falls back to the client-declared mimetype for files
// with no/unrecognized extension.
export function isRecognizedUpload(originalName: string, mimetype: string): boolean {
  const ext = path.extname(originalName).toLowerCase();
  if (EXT_TO_SOURCE[ext] || LEGACY_OFFICE_EXTENSIONS[ext]) return true;
  if (ext) return false; // has a recognizable-looking extension, just not one of ours
  return (
    mimetype === "application/pdf" ||
    mimetype.includes("wordprocessingml") ||
    mimetype.includes("presentationml") ||
    mimetype.includes("spreadsheetml") ||
    mimetype === "application/vnd.ms-excel" ||
    mimetype === "text/csv" ||
    mimetype === "text/plain" ||
    mimetype === "application/rtf" ||
    mimetype === "text/rtf" ||
    mimetype.startsWith("image/") ||
    !!LEGACY_OFFICE_MIMES[mimetype]
  );
}

export function detectSourceType(originalName: string, mimetype: string): ExtractedSource {
  const ext = path.extname(originalName).toLowerCase();

  if (LEGACY_OFFICE_EXTENSIONS[ext] || LEGACY_OFFICE_MIMES[mimetype]) {
    const kind = LEGACY_OFFICE_EXTENSIONS[ext] || LEGACY_OFFICE_MIMES[mimetype];
    throw new UnsupportedDocumentError(
      `That's an older ${kind} 97-2003 file (${ext || "no extension"}), which isn't supported. Open it in ${kind} and ` +
        `use "Save As" to save it as ${kind === "Word" ? ".docx" : ".pptx"}, then upload that instead.`
    );
  }

  if (EXT_TO_SOURCE[ext]) return EXT_TO_SOURCE[ext];
  // Fall back to the declared mimetype for clients that upload without a
  // recognizable extension (e.g. pasted from a clipboard).
  if (mimetype === "application/pdf") return "pdf";
  if (mimetype.includes("wordprocessingml")) return "docx";
  if (mimetype.includes("presentationml")) return "pptx";
  if (mimetype.includes("spreadsheetml") || mimetype === "application/vnd.ms-excel") return "xlsx";
  if (mimetype === "text/csv") return "csv";
  if (mimetype === "text/plain") return "txt";
  if (mimetype === "application/rtf" || mimetype === "text/rtf") return "rtf";
  if (mimetype.startsWith("image/")) return "image";
  throw new UnsupportedDocumentError(
    "Unsupported file type. Upload a PDF, Word (.docx), PowerPoint (.pptx), Excel/CSV, RTF, plain text, or image (JPG/PNG/WEBP/GIF) file."
  );
}

async function extractFromPdf(buffer: Buffer): Promise<string> {
  // IMPORTANT: require the internal lib file, NOT "pdf-parse" itself.
  // pdf-parse@1.1.1's package entry (index.js) has leftover debug/test
  // code that runs `if (!module.parent) { ...read a fixture file... }` at
  // require-time. In several bundling/interop setups `module.parent` ends
  // up unset even though this is a plain `require()` from application
  // code, so that debug branch fires on a totally healthy install and
  // throws (ENOENT reading its own test fixture) before ever touching the
  // uploaded buffer. That crash was being swallowed by the catch below and
  // misreported as "password-protected, or corrupted" regardless of what
  // was actually wrong with the PDF (see the linked upstream issue:
  // https://gitlab.com/autokent/pdf-parse/-/issues/24). Requiring
  // lib/pdf-parse.js directly skips that broken entrypoint entirely.
  let pdfParse: (buf: Buffer) => Promise<{ text: string; numpages: number; numrender: number }>;
  try {
    pdfParse = require("pdf-parse/lib/pdf-parse.js");
  } catch {
    // Package missing/corrupted install — genuinely a server-side problem.
    throw new Error("PDF reading is temporarily unavailable on the server. Please try again shortly or use a different file format.");
  }

  let result: { text: string; numpages: number; numrender: number };
  try {
    result = await pdfParse(buffer);
  } catch (err: any) {
    const name = err?.name || "";
    const message = String(err?.message || "");

    // pdf.js (which pdf-parse wraps) throws specifically named errors —
    // use those instead of guessing, so the message the seller sees
    // actually matches what's wrong with their file.
    if (name === "PasswordException" || /password/i.test(message)) {
      throw new Error("That PDF is password-protected. Remove the password (or export/print a copy without one) and upload it again.");
    }
    if (name === "InvalidPDFException" || name === "MissingPDFException") {
      throw new Error("That doesn't look like a valid PDF file — it may be corrupted or renamed from another format. Try re-exporting it.");
    }
    // Unexpected failure — log the real reason server-side so it's
    // debuggable, but keep the seller-facing message generic and honest
    // (not falsely blaming a password).
    console.error("[ai-autofill] unexpected pdf-parse error:", err);
    throw new Error("Couldn't read that PDF — it may be corrupted. Try re-saving/exporting it and uploading again.");
  }

  const text = (result.text || "").trim();
  // A PDF that parsed fine structurally but yielded no text at all almost
  // always means it's scanned pages / photos embedded as images with no
  // real text layer, rather than being "corrupted". That's a distinct,
  // actionable case (OCR it as an image), so it gets its own message.
  if (!text && result.numpages > 0) {
    throw new Error(
      "That PDF has no selectable text — it looks like a scanned or photographed document. Try taking/uploading a clear photo of a page instead so it can be read via OCR."
    );
  }
  return text;
}

async function extractFromDocx(buffer: Buffer): Promise<string> {
  try {
    const mammoth = require("mammoth") as typeof import("mammoth");
    const result = await mammoth.extractRawText({ buffer });
    return result.value || "";
  } catch (err) {
    throw new Error("Couldn't read that Word document — try re-saving it as .docx and uploading again.");
  }
}

// .pptx is a zip archive of XML parts (same OOXML family as .docx/.xlsx).
// Slide text lives in ppt/slides/slideN.xml as a series of <a:t>...</a:t>
// runs. Rather than pull in a full presentation-parsing library for what's
// ultimately just "get the text off each slide", jszip (already a
// transitive dep via exceljs) unzips it and a small regex pulls the text
// runs out — good enough for reading spec/catalog content off slides,
// which is all this feature needs.
function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

async function extractFromPptx(buffer: Buffer): Promise<string> {
  const MAX_ZIP_ENTRIES = 500;
  const MAX_SLIDES = 150;
  const MAX_DECOMPRESSED_BYTES = 25 * 1024 * 1024;
  let zip;
  try {
    const JSZip = require("jszip") as typeof import("jszip");
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error("Couldn't read that PowerPoint file — make sure it's a valid .pptx file.");
  }

  const allEntries = Object.keys(zip.files);
  if (allEntries.length > MAX_ZIP_ENTRIES) {
    throw new Error("PowerPoint archive contains too many entries.");
  }

  const slideFiles = allEntries
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const numA = Number(a.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
      const numB = Number(b.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
      return numA - numB;
    })
    .slice(0, MAX_SLIDES);

  if (!slideFiles.length) {
    throw new Error("That PowerPoint file doesn't contain any readable slides.");
  }

  const slideTexts: string[] = [];
  let totalBytes = 0;
  for (const slideFile of slideFiles) {
    const xml = await zip.files[slideFile].async("text");
    totalBytes += Buffer.byteLength(xml, "utf8");
    if (totalBytes > MAX_DECOMPRESSED_BYTES) {
      throw new Error("PowerPoint decompressed XML size exceeds safe limits.");
    }
    const runs = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => decodeXmlEntities(m[1]));
    const slideText = runs.join(" ").trim();
    if (slideText) slideTexts.push(slideText);
  }

  const text = slideTexts.join("\n");
  if (!text) {
    throw new Error(
      "That PowerPoint file has no readable text on its slides — if the content is in images, try uploading a photo/screenshot of the slide instead."
    );
  }
  return text;
}

// RTF is a plain-text format with backslash control words and brace-delimited
// groups wrapping the actual readable text — no binary/compressed data, so a
// lightweight strip is enough without a dedicated parsing library. This
// covers the common case (a spec sheet saved/exported as .rtf) without
// attempting to fully reconstruct formatting, tables, or embedded objects.
function extractFromRtf(buffer: Buffer): string {
  let raw = buffer.toString("utf8");
  // Drop font/color/style tables and other metadata groups that don't
  // contain body text, then strip control words and braces.
  raw = raw.replace(/\\par[d]?/g, "\n");
  raw = raw.replace(/\{\\\*[^{}]*\}/g, ""); // ignorable destination groups
  raw = raw.replace(/\\[a-zA-Z]+-?\d* ?/g, ""); // control words like \b, \fs24
  raw = raw.replace(/[{}]/g, "");
  raw = raw.replace(/\\'[0-9a-fA-F]{2}/g, ""); // hex-escaped chars, best-effort drop
  const text = raw.replace(/\n{3,}/g, "\n\n").trim();
  if (!text) {
    throw new Error("Couldn't find any readable text in that RTF file.");
  }
  return text;
}

// Column names we recognize directly, same vocabulary as the bulk-upload
// CSV/XLSX template (bulkUpload.routes.ts) plus a few singular-product
// synonyms sellers commonly use in ad-hoc sheets.
const COLUMN_SYNONYMS: Record<string, string[]> = {
  name: ["name", "product name", "product_name", "title", "item"],
  description: ["description", "details", "product description", "desc"],
  price_min: ["price_min", "min price", "price min", "min_price"],
  price_max: ["price_max", "max price", "price max", "max_price"],
  price: ["price", "rate", "unit price", "price_fixed", "mrp"],
  moq: ["moq", "minimum order quantity", "min order qty", "min_order_qty"],
  stock: ["stock", "quantity", "qty", "stock quantity", "available quantity"],
  hsn_code: ["hsn", "hsn code", "hsn/sac", "hsn_code", "sac", "sac code"],
  gst_rate: ["gst", "gst rate", "gst %", "gst_rate", "gst rate %", "tax rate"],
};

function normalizeHeader(raw: string): string | null {
  const clean = raw.trim().toLowerCase();
  for (const [canonical, synonyms] of Object.entries(COLUMN_SYNONYMS)) {
    if (synonyms.includes(clean)) return canonical;
  }
  return null;
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object" && "text" in (value as unknown as Record<string, unknown>)) {
    return String((value as unknown as { text: unknown }).text ?? "");
  }
  if (typeof value === "object" && "result" in (value as unknown as Record<string, unknown>)) {
    // Formula cells (ExcelJS returns { formula, result }) — use the
    // computed result, which is what a seller actually sees in the sheet.
    return String((value as unknown as { result: unknown }).result ?? "");
  }
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value);
}

// Real vendor/catalog sheets are rarely a clean "row 1 = headers" export —
// there's often a title, logo caption, or blank spacer row above the
// actual header row. Scan the first few rows and pick whichever one
// contains the most columns we recognize, rather than assuming row 1.
function findHeaderRow(sheet: ExcelJS.Worksheet): { rowNumber: number; rawHeaders: string[]; canonicalHeaders: (string | null)[] } {
  let best = { rowNumber: 1, rawHeaders: [] as string[], canonicalHeaders: [] as (string | null)[], score: -1 };
  const scanLimit = Math.min(sheet.rowCount, 10);
  for (let rowNumber = 1; rowNumber <= scanLimit; rowNumber++) {
    const row = sheet.getRow(rowNumber);
    const rawHeaders: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      rawHeaders[colNumber] = cellText(cell.value).trim();
    });
    const canonicalHeaders = rawHeaders.map((h) => (h ? normalizeHeader(h) : null));
    const score = canonicalHeaders.filter(Boolean).length;
    if (score > best.score) best = { rowNumber, rawHeaders, canonicalHeaders, score };
    if (score >= 3) break; // good enough, stop scanning
  }
  return best;
}

async function extractFromXlsx(buffer: Buffer): Promise<ExtractedDocument> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  } catch {
    throw new Error("Couldn't read that spreadsheet — make sure it's a valid .xlsx or .xls file.");
  }
  if (!workbook.worksheets.length) return { sourceType: "xlsx", text: "" };

  const allLines: string[] = [];
  let firstDataRow: Record<string, string> | null = null;

  // Some sellers keep the product list on a second/third tab ("Sheet1" =
  // instructions, "Products" = data, etc.), so every sheet is scanned —
  // not just the first — and their text is combined.
  for (const sheet of workbook.worksheets) {
    if (sheet.rowCount === 0) continue;
    const { rowNumber: headerRowNumber, rawHeaders, canonicalHeaders } = findHeaderRow(sheet);

    for (let rowNumber = headerRowNumber + 1; rowNumber <= Math.min(sheet.rowCount, 500); rowNumber++) {
      const row = sheet.getRow(rowNumber);
      const cells: string[] = [];
      const structured: Record<string, string> = {};
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const text = cellText(cell.value);
        if (!text) return;
        const header = rawHeaders[colNumber];
        if (header) cells.push(`${header}: ${text}`);
        const canonical = canonicalHeaders[colNumber];
        if (canonical) structured[canonical] = text;
      });
      if (cells.length) allLines.push(cells.join(" | "));
      if (!firstDataRow && Object.keys(structured).length) firstDataRow = structured;
    }
  }

  return { sourceType: "xlsx", text: allLines.join("\n"), structuredRow: firstDataRow ?? undefined };
}

function extractFromCsv(buffer: Buffer): ExtractedDocument {
  let rows: Record<string, string>[];
  try {
    rows = parseCsv(buffer.toString("utf8"), {
      columns: (header: string[]) => header.map((h) => h.trim()),
      skip_empty_lines: true,
      trim: true,
    }) as Record<string, string>[];
  } catch {
    throw new Error("Couldn't read that CSV file — check it's plain comma-separated text.");
  }

  const lines: string[] = [];
  let firstDataRow: Record<string, string> | null = null;
  for (const row of rows.slice(0, 500)) {
    const cells: string[] = [];
    const structured: Record<string, string> = {};
    for (const [header, value] of Object.entries(row)) {
      if (!value) continue;
      cells.push(`${header}: ${value}`);
      const canonical = normalizeHeader(header);
      if (canonical) structured[canonical] = value;
    }
    if (cells.length) lines.push(cells.join(" | "));
    if (!firstDataRow && Object.keys(structured).length) firstDataRow = structured;
  }

  return { sourceType: "csv", text: lines.join("\n"), structuredRow: firstDataRow ?? undefined };
}

// OCR languages, configurable per deployment. Defaults to English +
// Hindi since sellers' spec sheets/labels are commonly bilingual;
// override with a comma-separated tesseract language list
// (e.g. "eng+hin+tam") via env if a seller base needs other scripts.
const OCR_LANGUAGES = (process.env.AI_AUTOFILL_OCR_LANGUAGES || "eng+hin").trim();

// Guards a promise with a hard deadline so a slow/blocked network fetch
// (e.g. OCR language data) can't hold an upload request open forever —
// important since this route is reachable by many sellers concurrently.
function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function extractFromImage(buffer: Buffer): Promise<string> {
  try {
    // tesseract.js runs entirely in-process (WASM), no external service
    // required. Lazy-required for the same reason as pdf-parse/mammoth
    // above — an optional feature shouldn't be able to crash server boot.
    const { createWorker } = require("tesseract.js") as typeof import("tesseract.js");
    // CRITICAL: tesseract.js rethrows internal worker errors (e.g. failing
    // to download language traineddata over the network) as an uncaught
    // exception UNLESS an `errorHandler` is supplied — without one, a
    // single bad image/network blip can crash the entire Node process,
    // taking every seller's session down, not just this one upload.
    // Supplying this handler stops that unconditional throw; the relevant
    // call (createWorker's own promise, or worker.recognize() below) still
    // rejects normally either way, so our own try/catch blocks handle it.
    const workerOptions = { errorHandler: (e: unknown) => { console.error("[ai-autofill] tesseract worker error:", e); } };
    const OCR_TIMEOUT_MS = 25_000;
    const TIMEOUT_MSG = "OCR_TIMEOUT";
    let worker: Awaited<ReturnType<typeof createWorker>>;
    try {
      worker = await withTimeout(createWorker(OCR_LANGUAGES, undefined, workerOptions), OCR_TIMEOUT_MS, TIMEOUT_MSG);
    } catch (err: any) {
      // If loading even timed out (vs. just erroring quickly), the retry
      // below shares the same network path and would almost certainly
      // time out too — don't make the seller wait through it twice.
      if (err?.message === TIMEOUT_MSG) {
        throw new Error("Timed out loading OCR language data — check the server's network connection and try again.");
      }
      // Otherwise (e.g. a fast, non-network load error) it's worth one
      // retry with just English, in case the extra language was the issue.
      worker = await withTimeout(createWorker("eng", undefined, workerOptions), OCR_TIMEOUT_MS, TIMEOUT_MSG);
    }
    try {
      const {
        data: { text },
      } = await withTimeout(worker.recognize(buffer), OCR_TIMEOUT_MS, "Timed out running OCR on that image.");
      return text || "";
    } finally {
      // Best-effort cleanup — if the worker itself is the thing that's
      // hung (e.g. stuck mid-fetch), don't let terminate() hang the
      // request too. Any failure here is swallowed since it doesn't
      // affect the already-computed OCR result.
      await withTimeout(worker.terminate(), 5_000, "worker terminate timeout").catch(() => {});
    }
  } catch (err: any) {
    // Preserve our own deliberately-worded errors (timeout guidance, etc.)
    // instead of masking them with the generic message below.
    if (err instanceof Error && err.message.startsWith("Timed out")) {
      throw err;
    }
    console.error("[ai-autofill] image OCR failed:", err);
    throw new Error(
      "Couldn't read text from that image (OCR failed). Try a clearer photo/scan, or upload a PDF/Word/Excel file instead."
    );
  }
}

export async function extractDocument(
  buffer: Buffer,
  originalName: string,
  mimetype: string
): Promise<ExtractedDocument> {
  const sourceType = detectSourceType(originalName, mimetype);
  switch (sourceType) {
    case "pdf":
      return { sourceType, text: await extractFromPdf(buffer) };
    case "docx":
      return { sourceType, text: await extractFromDocx(buffer) };
    case "pptx":
      return { sourceType, text: await extractFromPptx(buffer) };
    case "xlsx":
      return extractFromXlsx(buffer);
    case "csv":
      return extractFromCsv(buffer);
    case "txt":
      return { sourceType, text: buffer.toString("utf8") };
    case "rtf":
      return { sourceType, text: extractFromRtf(buffer) };
    case "image":
      return { sourceType, text: await extractFromImage(buffer) };
  }
}
