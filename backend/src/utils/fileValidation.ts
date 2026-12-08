// Content-based upload validation (Finding 5, HIGH — stored XSS via
// client-controlled MIME type). multer's fileFilter only ever sees the
// Content-Type header the client sends for that form field, which the
// client fully controls — it never inspects the actual bytes. That let a
// file containing an <script> payload, uploaded with a spoofed
// "image/png" Content-Type and a .html filename, pass the old filter and
// then get served back as text/html (same-origin script execution).
//
// This module re-derives the file's real type from its magic bytes via
// `file-type`, and is the single source of truth for both the allowed
// extension AND the extension actually written to disk — the client's
// declared mimetype and original filename are never trusted for either.

// file-type v21+ is ESM-only, and this backend compiles with
// `"module": "commonjs"` (package.json has "type": "commonjs" and the
// project isn't migrating to ESM just for this). A plain `import(...)`
// here would type-check fine but TS *lowers* dynamic imports to
// `Promise.resolve().then(() => require(...))` whenever the target module
// is commonjs — i.e. it silently turns back into a `require()` at
// runtime, which throws ERR_REQUIRE_ESM against an ESM-only package.
//
// `new Function(...)` builds the `import()` call at the JS-source level,
// after TypeScript has already emitted its output, so TS's commonjs
// lowering never sees it and can't rewrite it back into a `require()`.
// This is the standard, minimal-footprint way to load a single ESM
// dependency from an otherwise-CommonJS codebase. The cached promise
// means the (small) interop cost is paid once, not per upload.
const dynamicImport = new Function("specifier", "return import(specifier)") as (
  specifier: string
) => Promise<typeof import("file-type")>;

type FileTypeFromBuffer = (buffer: Buffer) => Promise<{ ext: string; mime: string } | undefined>;
let fileTypeFromBufferPromise: Promise<FileTypeFromBuffer> | undefined;

function getFileTypeFromBuffer(): Promise<FileTypeFromBuffer> {
  if (!fileTypeFromBufferPromise) {
    fileTypeFromBufferPromise = dynamicImport("file-type")
      .catch(() => import("file-type"))
      .then((mod) => mod.fileTypeFromBuffer);
  }
  return fileTypeFromBufferPromise;
}

export type UploadKind = "image" | "pdf" | "imageOrPdf" | "video" | "imageOrVideo";

const ALLOWED_IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "gif"]);
const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

// Review video uploads (Phase 5) — kept to the handful of formats every
// modern phone/browser actually produces, same allow-list philosophy as
// images above: sniffed from bytes, never trusted from the client.
const ALLOWED_VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "m4v"]);
const ALLOWED_VIDEO_MIMES = new Set(["video/mp4", "video/webm", "video/quicktime", "video/x-m4v"]);

export class InvalidFileTypeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidFileTypeError";
  }
}

/**
 * Sniffs the real file type from its bytes and checks it against an
 * allow-list for the given upload kind. Returns the verified, safe
 * extension to use when writing the file to disk — callers must not fall
 * back to the client-supplied filename's extension.
 */
export async function verifyUploadedFile(buffer: Buffer, kind: UploadKind): Promise<string> {
  const fileTypeFromBuffer = await getFileTypeFromBuffer();
  const detected = await fileTypeFromBuffer(buffer);

  if (!detected) {
    throw new InvalidFileTypeError("Could not determine file type from its contents — file may be corrupt or of an unsupported type");
  }

  const isImage = ALLOWED_IMAGE_MIMES.has(detected.mime) && ALLOWED_IMAGE_EXTENSIONS.has(detected.ext);
  const isPdf = detected.mime === "application/pdf" && detected.ext === "pdf";
  const isVideo = ALLOWED_VIDEO_MIMES.has(detected.mime) && ALLOWED_VIDEO_EXTENSIONS.has(detected.ext);

  const allowed =
    kind === "image"
      ? isImage
      : kind === "pdf"
      ? isPdf
      : kind === "video"
      ? isVideo
      : kind === "imageOrVideo"
      ? isImage || isVideo
      : isImage || isPdf;

  if (!allowed) {
    throw new InvalidFileTypeError(
      kind === "image"
        ? "File content is not a valid JPEG/PNG/WEBP/GIF image"
        : kind === "pdf"
        ? "File content is not a valid PDF"
        : kind === "video"
        ? "File content is not a valid MP4/WEBM/MOV video"
        : kind === "imageOrVideo"
        ? "File content is not a valid image or video"
        : "File content is not a valid image or PDF"
    );
  }

  // file-type always reports jpg (never jpeg) for JPEG images, so no
  // normalization is needed here.
  return detected.ext;
}
