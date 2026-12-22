#!/usr/bin/env node
/**
 * Safely downscales and compresses oversized raster assets (> 500 KB) inside
 * frontend/public/content and frontend/public/uploads using Jimp while
 * preserving exact filenames, URLs, aspect ratios, and alpha channels.
 */
const fs = require("fs");
const path = require("path");

const JIMP_PATH = path.resolve(__dirname, "..", "backend", "node_modules", "jimp", "dist", "commonjs", "index.js");
if (!fs.existsSync(JIMP_PATH)) {
  console.error("Missing jimp dependency at", JIMP_PATH, "- run npm install in backend first.");
  process.exit(1);
}
const { Jimp } = require(JIMP_PATH);

const TARGET_DIRS = [
  path.resolve(__dirname, "..", "frontend", "public", "content"),
  path.resolve(__dirname, "..", "frontend", "public", "uploads"),
];

const SIZE_THRESHOLD_BYTES = 500 * 1024;

async function optimizeFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (![".jpg", ".jpeg", ".png"].includes(ext)) return { status: "skipped-ext", filePath };

  const origBuf = fs.readFileSync(filePath);
  if (origBuf.length <= SIZE_THRESHOLD_BYTES) return { status: "skipped-small", filePath };

  const base = path.basename(filePath).toLowerCase();
  const isHero = base.includes("hero");
  const isJpeg = ext === ".jpg" || ext === ".jpeg";
  const maxWidth = isHero ? 1600 : isJpeg ? 1400 : 1024;

  const img = await Jimp.read(origBuf);
  const origW = img.bitmap.width;
  const origH = img.bitmap.height;

  if (origW > maxWidth) {
    img.resize({ w: maxWidth });
  }

  const outBuf = isJpeg
    ? await img.getBuffer("image/jpeg", { quality: 82 })
    : await img.getBuffer("image/png");

  // Re-parse buffer to verify integrity before replacing
  await Jimp.read(outBuf);

  if (outBuf.length < origBuf.length * 0.85) {
    fs.writeFileSync(filePath, outBuf);
    return {
      status: "optimized",
      filePath,
      origKB: Math.round(origBuf.length / 1024),
      newKB: Math.round(outBuf.length / 1024),
      dims: `${origW}x${origH} -> ${img.bitmap.width}x${img.bitmap.height}`,
    };
  }

  return {
    status: "kept-original",
    filePath,
    origKB: Math.round(origBuf.length / 1024),
    candidateKB: Math.round(outBuf.length / 1024),
  };
}

async function main() {
  let optimizedCount = 0;
  let savedBytes = 0;

  for (const dir of TARGET_DIRS) {
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir)) {
      const fullPath = path.join(dir, entry);
      if (!fs.statSync(fullPath).isFile()) continue;
      const res = await optimizeFile(fullPath);
      if (res.status === "optimized") {
        optimizedCount++;
        savedBytes += (res.origKB - res.newKB) * 1024;
        console.log(`OPTIMIZED ${path.relative(process.cwd(), res.filePath)}: ${res.origKB}KB -> ${res.newKB}KB (${res.dims})`);
      } else if (res.status === "kept-original") {
        console.log(`KEPT      ${path.relative(process.cwd(), res.filePath)}: ${res.origKB}KB (candidate ${res.candidateKB}KB)`);
      }
    }
  }

  console.log(`\nSummary: optimized ${optimizedCount} files, saved ${(savedBytes / 1024 / 1024).toFixed(2)} MB.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
