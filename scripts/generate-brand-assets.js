#!/usr/bin/env node
/**
 * Generates crisp vector SVGs and rasterized PNG/ICO/Splash assets for BharathMart's
 * Indian Tricolour Flag + Golden Ashoka Emblem + 24-Spoke Ashoka Chakra brand mark.
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const JIMP_PATH = path.resolve(__dirname, "..", "backend", "node_modules", "jimp", "dist", "commonjs", "index.js");
const { Jimp } = require(JIMP_PATH);

const ROOT = path.resolve(__dirname, "..");

function findBrowser() {
  const candidates = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Neither Chrome nor Edge found for SVG rasterization.");
}

function chakraLines(cx, cy, r, color = "#000080") {
  const spokeOuter = r * 0.88;
  const hubRadius = Math.max(0.7, r * 0.19);
  const swRing = Math.max(0.65, r * 0.18).toFixed(2);
  const swSpoke = Math.max(0.32, r * 0.085).toFixed(2);
  let out = `<circle cx="${cx}" cy="${cy}" r="${r}" stroke="${color}" stroke-width="${swRing}" fill="none"/>`;
  out += `<circle cx="${cx}" cy="${cy}" r="${hubRadius.toFixed(2)}" fill="${color}"/>`;
  for (let i = 0; i < 24; i++) {
    const rad = (i * 15 * Math.PI) / 180;
    const x2 = (cx + spokeOuter * Math.cos(rad)).toFixed(2);
    const y2 = (cy + spokeOuter * Math.sin(rad)).toFixed(2);
    out += `<line x1="${cx}" y1="${cy}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${swSpoke}" stroke-linecap="round"/>`;
  }
  return out;
}

function buildEmblemSvg({ size = 1024, maskable = false } = {}) {
  const scale = size / 64;
  const innerTransform = maskable ? `translate(${size * 0.12},${size * 0.12}) scale(${scale * 0.76})` : `scale(${scale})`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="${size}" y2="${size}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#16233F"/>
      <stop offset="100%" stop-color="#091020"/>
    </linearGradient>
    <linearGradient id="gold" x1="20" y1="5" x2="44" y2="21" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FDE68A"/>
      <stop offset="50%" stop-color="#F59E0B"/>
      <stop offset="100%" stop-color="#B45309"/>
    </linearGradient>
    <clipPath id="shieldClip">
      <path d="M13 21.5 H51 V34 C51 43.2 42.8 49.4 32 52.5 C21.2 49.4 13 43.2 13 34 Z"/>
    </clipPath>
  </defs>
  ${maskable ? `<rect width="${size}" height="${size}" fill="url(#bg)"/>` : ""}
  <g transform="${innerTransform}">
    ${maskable ? "" : `<rect width="64" height="64" rx="15" fill="url(#bg)"/><rect x="0.8" y="0.8" width="62.4" height="62.4" rx="14.2" stroke="url(#gold)" stroke-opacity="0.48" stroke-width="1.2"/>`}
    <g fill="url(#gold)">
      <path d="M28.6 15.8 C28.2 13.6 28.5 11.1 29.9 9.7 C30.6 9.0 31.3 8.8 32 8.8 C32.7 8.8 33.4 9.0 34.1 9.7 C35.5 11.1 35.8 13.6 35.4 15.8 Z"/>
      <path d="M22.2 15.8 C21.9 14.3 22.3 12.8 23.4 11.8 C24.3 10.9 25.6 10.2 26.8 10.6 C27.6 10.9 28.0 13.0 28.0 15.8 Z"/>
      <path d="M41.8 15.8 C42.1 14.3 41.7 12.8 40.6 11.8 C39.7 10.9 38.4 10.2 37.2 10.6 C36.4 10.9 36.0 13.0 36.0 15.8 Z"/>
      <rect x="20.5" y="16.2" width="23" height="2.6" rx="1.1"/>
      <path d="M22.5 19.1 H41.5 L39.2 21.2 H24.8 Z"/>
    </g>
    <circle cx="32" cy="17.5" r="0.95" fill="#091020"/>
    <path d="M28.3 12.4 L28.3 15.6 M35.7 12.4 L35.7 15.6" stroke="#091020" stroke-width="0.6" stroke-linecap="round"/>
    <g clip-path="url(#shieldClip)">
      <path d="M12 20.5 H52 V32.2 C43 30.8 23 33.4 12 31.8 Z" fill="#FF9933"/>
      <path d="M12 31.4 C23 33 43 30.4 52 31.8 V42 C43 40.6 23 43.2 12 41.6 Z" fill="#FFFFFF"/>
      <path d="M12 41.2 C23 42.8 43 40.2 52 41.6 V54 H12 Z" fill="#138808"/>
      ${chakraLines(32, 36.6, 4.5, "#000080")}
    </g>
    <path d="M13 21.5 H51 V34 C51 43.2 42.8 49.4 32 52.5 C21.2 49.4 13 43.2 13 34 Z" stroke="url(#gold)" stroke-width="1.2" fill="none"/>
    <path d="M16 54.8 C24.5 58.6, 39.5 58.6, 48.5 53.5" stroke="#FF9933" stroke-width="2.1" stroke-linecap="round"/>
    <path d="M46 53 L50.5 52.8 L48.6 56.8 Z" fill="#FF9933"/>
  </g>
</svg>`;
}

function buildHorizontalSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1400 340" width="1400" height="340" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="320" y2="320" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#16233F"/>
      <stop offset="100%" stop-color="#091020"/>
    </linearGradient>
    <linearGradient id="gold" x1="20" y1="5" x2="44" y2="21" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FDE68A"/>
      <stop offset="50%" stop-color="#F59E0B"/>
      <stop offset="100%" stop-color="#B45309"/>
    </linearGradient>
    <linearGradient id="martGrad" x1="820" y1="60" x2="1280" y2="220" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FF9933"/>
      <stop offset="100%" stop-color="#EA580C"/>
    </linearGradient>
    <clipPath id="shieldClipH">
      <path d="M13 21.5 H51 V34 C51 43.2 42.8 49.4 32 52.5 C21.2 49.4 13 43.2 13 34 Z"/>
    </clipPath>
  </defs>
  <g transform="translate(10,10) scale(5)">
    <rect width="64" height="64" rx="15" fill="url(#bg)"/>
    <rect x="0.8" y="0.8" width="62.4" height="62.4" rx="14.2" stroke="url(#gold)" stroke-opacity="0.48" stroke-width="1.2"/>
    <g fill="url(#gold)">
      <path d="M28.6 15.8 C28.2 13.6 28.5 11.1 29.9 9.7 C30.6 9.0 31.3 8.8 32 8.8 C32.7 8.8 33.4 9.0 34.1 9.7 C35.5 11.1 35.8 13.6 35.4 15.8 Z"/>
      <path d="M22.2 15.8 C21.9 14.3 22.3 12.8 23.4 11.8 C24.3 10.9 25.6 10.2 26.8 10.6 C27.6 10.9 28.0 13.0 28.0 15.8 Z"/>
      <path d="M41.8 15.8 C42.1 14.3 41.7 12.8 40.6 11.8 C39.7 10.9 38.4 10.2 37.2 10.6 C36.4 10.9 36.0 13.0 36.0 15.8 Z"/>
      <rect x="20.5" y="16.2" width="23" height="2.6" rx="1.1"/>
      <path d="M22.5 19.1 H41.5 L39.2 21.2 H24.8 Z"/>
    </g>
    <circle cx="32" cy="17.5" r="0.95" fill="#091020"/>
    <path d="M28.3 12.4 L28.3 15.6 M35.7 12.4 L35.7 15.6" stroke="#091020" stroke-width="0.6" stroke-linecap="round"/>
    <g clip-path="url(#shieldClipH)">
      <path d="M12 20.5 H52 V32.2 C43 30.8 23 33.4 12 31.8 Z" fill="#FF9933"/>
      <path d="M12 31.4 C23 33 43 30.4 52 31.8 V42 C43 40.6 23 43.2 12 41.6 Z" fill="#FFFFFF"/>
      <path d="M12 41.2 C23 42.8 43 40.2 52 41.6 V54 H12 Z" fill="#138808"/>
      ${chakraLines(32, 36.6, 4.5, "#000080")}
    </g>
    <path d="M13 21.5 H51 V34 C51 43.2 42.8 49.4 32 52.5 C21.2 49.4 13 43.2 13 34 Z" stroke="url(#gold)" stroke-width="1.2" fill="none"/>
    <path d="M16 54.8 C24.5 58.6, 39.5 58.6, 48.5 53.5" stroke="#FF9933" stroke-width="2.1" stroke-linecap="round"/>
    <path d="M46 53 L50.5 52.8 L48.6 56.8 Z" fill="#FF9933"/>
  </g>
  <text x="380" y="192" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" font-weight="900" font-size="144" letter-spacing="-4">
    <tspan fill="#0F172A">Bharath</tspan><tspan fill="url(#martGrad)">Mart</tspan>
  </text>
  <path d="M388 228 C610 256, 980 256, 1260 220" stroke="#FF9933" stroke-width="12" stroke-linecap="round"/>
  <path d="M388 242 C610 270, 980 270, 1260 234" stroke="#F8FAFC" stroke-width="12" stroke-linecap="round"/>
  <path d="M388 256 C610 284, 980 284, 1260 248" stroke="#138808" stroke-width="12" stroke-linecap="round"/>
  <circle cx="825" cy="249" r="26" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2.5"/>
  ${chakraLines(825, 249, 21, "#000080")}
  <text x="392" y="308" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" font-weight="700" font-size="34" letter-spacing="7" fill="#475569">INDIA MANUFACTURES • BHARAT CONNECTS</text>
</svg>`;
}

function renderSvgWithBrowser(browserPath, tmpDir, name, svgMarkup, width, height, outPng) {
  const htmlPath = path.join(tmpDir, `${name}.html`);
  const profileDir = path.join(tmpDir, `profile-${name}`);
  fs.mkdirSync(profileDir, { recursive: true });
  fs.writeFileSync(
    htmlPath,
    `<!doctype html><html><body style="margin:0;padding:0;background:transparent;overflow:hidden">${svgMarkup}</body></html>`,
    "utf8",
  );
  execFileSync(
    browserPath,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--hide-scrollbars",
      `--user-data-dir=${profileDir}`,
      "--default-background-color=00000000",
      `--window-size=${width},${height}`,
      `--screenshot=${outPng}`,
      `file:///${htmlPath.replace(/\\/g, "/")}`,
    ],
    { stdio: "ignore", timeout: 30000 },
  );
}

function buildIcoFromPngBuffers(images) {
  // ICONDIR (6 bytes) + N * ICONDIRENTRY (16 bytes) + PNG blobs
  const count = images.length;
  const headerSize = 6 + count * 16;
  let offset = headerSize;
  const parts = [];
  const dir = Buffer.alloc(headerSize);
  dir.writeUInt16LE(0, 0);
  dir.writeUInt16LE(1, 2);
  dir.writeUInt16LE(count, 4);

  images.forEach(({ size, buf }, idx) => {
    const pos = 6 + idx * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, pos);
    dir.writeUInt8(size >= 256 ? 0 : size, pos + 1);
    dir.writeUInt8(0, pos + 2);
    dir.writeUInt8(0, pos + 3);
    dir.writeUInt16LE(1, pos + 4);
    dir.writeUInt16LE(32, pos + 6);
    dir.writeUInt32LE(buf.length, pos + 8);
    dir.writeUInt32LE(offset, pos + 12);
    offset += buf.length;
    parts.push(buf);
  });

  return Buffer.concat([dir, ...parts]);
}

async function main() {
  const browser = findBrowser();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bm-brand-"));
  try {
    const faviconSvg = buildEmblemSvg({ size: 64, maskable: false });
    const iconSvg = buildEmblemSvg({ size: 1024, maskable: false });
    const maskableSvg = buildEmblemSvg({ size: 1024, maskable: true });
    const horizSvg = buildHorizontalSvg();

    fs.writeFileSync(path.join(ROOT, "frontend/public/favicon.svg"), faviconSvg, "utf8");
    fs.writeFileSync(path.join(ROOT, "frontend/public/brand/icon.svg"), iconSvg, "utf8");
    fs.writeFileSync(path.join(ROOT, "frontend/public/brand/logo-horizontal.svg"), horizSvg, "utf8");

    const masterPng = path.join(tmpDir, "master-1024.png");
    const masterMaskPng = path.join(tmpDir, "master-mask-1024.png");
    const masterHorizPng = path.join(tmpDir, "master-horiz.png");

    renderSvgWithBrowser(browser, tmpDir, "icon", iconSvg, 1024, 1024, masterPng);
    renderSvgWithBrowser(browser, tmpDir, "mask", maskableSvg, 1024, 1024, masterMaskPng);
    renderSvgWithBrowser(browser, tmpDir, "horiz", horizSvg, 1400, 340, masterHorizPng);

    fs.copyFileSync(masterHorizPng, path.join(ROOT, "frontend/public/brand/logo-horizontal.png"));

    const masterImg = await Jimp.read(masterPng);
    const maskImg = await Jimp.read(masterMaskPng);

    const pngTargets = [
      ["frontend/public/icons/icon-512.png", masterImg, 512],
      ["frontend/public/icons/icon-192.png", masterImg, 192],
      ["frontend/public/icons/apple-touch-icon.png", maskImg, 180],
      ["frontend/public/icons/icon-32.png", masterImg, 32],
      ["frontend/public/icons/favicon-32.png", masterImg, 32],
      ["frontend/public/icons/favicon-16.png", masterImg, 16],
      ["frontend/public/icons/icon-maskable-512.png", maskImg, 512],
      ["mobile/assets/icon.png", masterImg, 1024],
      ["mobile/assets/adaptive-icon.png", maskImg, 1024],
      ["mobile/assets/favicon.png", masterImg, 48],
    ];

    const icoBlobs = [];
    for (const [rel, src, sz] of pngTargets) {
      const cloned = src.clone();
      if (cloned.bitmap.width !== sz || cloned.bitmap.height !== sz) {
        cloned.resize({ w: sz, h: sz });
      }
      const outBuf = await cloned.getBuffer("image/png");
      fs.writeFileSync(path.join(ROOT, rel), outBuf);
      if (rel.endsWith("favicon-16.png") || rel.endsWith("favicon-32.png")) {
        icoBlobs.push({ size: sz, buf: outBuf });
      }
      console.log(`Generated ${rel} (${sz}x${sz}, ${Math.round(outBuf.length / 1024)}KB)`);
    }

    fs.writeFileSync(path.join(ROOT, "frontend/public/favicon.ico"), buildIcoFromPngBuffers(icoBlobs));
    console.log("Generated frontend/public/favicon.ico");

    // Splash screen 1284x2778 deep navy canvas with centered emblem
    const splash = new Jimp({ width: 1284, height: 2778, color: 0x0f172aff });
    const centerEmblem = masterImg.clone();
    centerEmblem.resize({ w: 512, h: 512 });
    splash.composite(centerEmblem, (1284 - 512) / 2, (2778 - 512) / 2);
    const splashBuf = await splash.getBuffer("image/png");
    fs.writeFileSync(path.join(ROOT, "mobile/assets/splash.png"), splashBuf);
    console.log(`Generated mobile/assets/splash.png (1284x2778, ${Math.round(splashBuf.length / 1024)}KB)`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
