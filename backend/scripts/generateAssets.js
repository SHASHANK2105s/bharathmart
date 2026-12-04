const path = require("path");
const fs = require("fs");
const { Jimp, rgbaToInt } = require("jimp");

async function generateBrandIcons() {
  console.log("Generating BharathMart Brand & PWA Assets...");

  const frontendIconsDir = path.join(__dirname, "..", "..", "frontend", "public", "icons");
  const mobileAssetsDir = path.join(__dirname, "..", "..", "mobile", "assets");

  fs.mkdirSync(frontendIconsDir, { recursive: true });
  fs.mkdirSync(mobileAssetsDir, { recursive: true });

  const NAVY = 0x1a3fa0ff;
  const NAVY_DARK = 0x122c73ff;
  const SAFFRON = 0xff9933ff;
  const WHITE = 0xffffffff;
  const EMERALD = 0x138808ff;
  const GOLD = 0xffc107ff;

  /** Draws the BharathMart branded graphic on a Jimp canvas */
  function drawEmblem(image, size, isMaskable = false) {
    const scale = size / 512;
    const padding = isMaskable ? Math.floor(size * 0.2) : Math.floor(size * 0.08);
    const usableSize = size - padding * 2;
    const cx = Math.floor(size / 2);
    const cy = Math.floor(size / 2);

    // Gradient background: deep navy to dark navy
    for (let y = 0; y < size; y++) {
      const ratio = y / size;
      const r = Math.round(0x1a * (1 - ratio * 0.3) + 0x10 * (ratio * 0.3));
      const g = Math.round(0x3f * (1 - ratio * 0.3) + 0x24 * (ratio * 0.3));
      const b = Math.round(0xa0 * (1 - ratio * 0.3) + 0x6e * (ratio * 0.3));
      const color = rgbaToInt(r, g, b, 255);
      for (let x = 0; x < size; x++) {
        image.setPixelColor(color, x, y);
      }
    }

    // Outer subtle gold rounded boundary ring
    const radius = Math.floor(usableSize * 0.44);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dist = Math.hypot(x - cx, y - cy);
        if (dist >= radius - 3 * scale && dist <= radius) {
          image.setPixelColor(GOLD, x, y);
        }
      }
    }

    // Decorative Indian Saffron top ribbon arc
    const ribbonR = Math.floor(usableSize * 0.36);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dist = Math.hypot(x - cx, y - (cy - 10 * scale));
        if (dist >= ribbonR - 8 * scale && dist <= ribbonR && y < cy - 20 * scale) {
          image.setPixelColor(SAFFRON, x, y);
        }
      }
    }

    // Decorative Emerald bottom ribbon arc
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dist = Math.hypot(x - cx, y - (cy + 10 * scale));
        if (dist >= ribbonR - 8 * scale && dist <= ribbonR && y > cy + 20 * scale) {
          image.setPixelColor(EMERALD, x, y);
        }
      }
    }

    // Central marketplace building / shopping emblem ("B" & "M" monogram block)
    const blockWidth = Math.floor(140 * scale);
    const blockHeight = Math.floor(140 * scale);
    const startX = cx - Math.floor(blockWidth / 2);
    const startY = cy - Math.floor(blockHeight / 2);

    // Draw stylized 'B' pillar
    const barW = Math.floor(26 * scale);
    for (let y = startY; y < startY + blockHeight; y++) {
      for (let x = startX; x < startX + barW; x++) {
        image.setPixelColor(WHITE, x, y);
      }
    }

    // Top B lobe
    const lobeRadius = Math.floor(35 * scale);
    const lobe1Cy = startY + Math.floor(blockHeight * 0.25);
    for (let y = startY; y < startY + Math.floor(blockHeight * 0.5); y++) {
      for (let x = startX + barW; x < startX + barW + lobeRadius; x++) {
        const dist = Math.hypot(x - (startX + barW), y - lobe1Cy);
        if (dist <= lobeRadius && dist >= lobeRadius - barW) {
          image.setPixelColor(WHITE, x, y);
        }
      }
    }

    // Bottom B lobe
    const lobe2Cy = startY + Math.floor(blockHeight * 0.75);
    for (let y = startY + Math.floor(blockHeight * 0.5); y < startY + blockHeight; y++) {
      for (let x = startX + barW; x < startX + barW + lobeRadius; x++) {
        const dist = Math.hypot(x - (startX + barW), y - lobe2Cy);
        if (dist <= lobeRadius && dist >= lobeRadius - barW) {
          image.setPixelColor(WHITE, x, y);
        }
      }
    }

    // Draw stylized 'M'
    const mStartX = startX + barW + lobeRadius + Math.floor(16 * scale);
    const mW = Math.floor(65 * scale);

    // M left leg
    for (let y = startY; y < startY + blockHeight; y++) {
      for (let x = mStartX; x < mStartX + barW; x++) {
        image.setPixelColor(GOLD, x, y);
      }
    }

    // M right leg
    for (let y = startY; y < startY + blockHeight; y++) {
      for (let x = mStartX + mW - barW; x < mStartX + mW; x++) {
        image.setPixelColor(GOLD, x, y);
      }
    }

    // M center chevron
    for (let i = 0; i < Math.floor(blockHeight * 0.5); i++) {
      const y = startY + i;
      const x1 = mStartX + barW + Math.floor((i / (blockHeight * 0.5)) * (mW / 2 - barW));
      const x2 = mStartX + mW - barW - Math.floor((i / (blockHeight * 0.5)) * (mW / 2 - barW));
      for (let w = 0; w < Math.floor(12 * scale); w++) {
        image.setPixelColor(GOLD, x1 + w, y);
        image.setPixelColor(GOLD, x2 - w, y);
      }
    }

    return image;
  }

  // 1. Generate PWA Icons
  const pwaTargets = [
    { name: "icon-512.png", size: 512, maskable: false },
    { name: "icon-maskable-512.png", size: 512, maskable: true },
    { name: "icon-192.png", size: 192, maskable: false },
    { name: "apple-touch-icon.png", size: 180, maskable: false },
    { name: "icon-32.png", size: 32, maskable: false },
  ];

  for (const t of pwaTargets) {
    const img = new Jimp({ width: t.size, height: t.size, color: NAVY });
    drawEmblem(img, t.size, t.maskable);
    const dest = path.join(frontendIconsDir, t.name);
    await img.write(dest);
    console.log(`  ✓ Created PWA Icon: frontend/public/icons/${t.name} (${t.size}x${t.size})`);
  }

  // Copy 32px icon to favicon.ico in frontend/public
  const fav32 = path.join(frontendIconsDir, "icon-32.png");
  const favDest = path.join(__dirname, "..", "..", "frontend", "public", "favicon.ico");
  fs.copyFileSync(fav32, favDest);
  console.log("  ✓ Created favicon.ico in frontend/public/");

  // 2. Generate Mobile Icons
  const mobileTargets = [
    { name: "icon.png", size: 1024, maskable: false },
    { name: "adaptive-icon.png", size: 1024, maskable: true },
    { name: "favicon.png", size: 48, maskable: false },
  ];

  for (const t of mobileTargets) {
    const img = new Jimp({ width: t.size, height: t.size, color: NAVY });
    drawEmblem(img, t.size, t.maskable);
    const dest = path.join(mobileAssetsDir, t.name);
    await img.write(dest);
    console.log(`  ✓ Created Mobile Asset: mobile/assets/${t.name} (${t.size}x${t.size})`);
  }

  // 3. Generate Mobile Splash Screen (1284 x 2778)
  const splashWidth = 1284;
  const splashHeight = 2778;
  const splash = new Jimp({ width: splashWidth, height: splashHeight, color: NAVY });

  // Gradient background
  for (let y = 0; y < splashHeight; y++) {
    const ratio = y / splashHeight;
    const r = Math.round(0x1a * (1 - ratio * 0.4) + 0x0f * (ratio * 0.4));
    const g = Math.round(0x3f * (1 - ratio * 0.4) + 0x1c * (ratio * 0.4));
    const b = Math.round(0xa0 * (1 - ratio * 0.4) + 0x58 * (ratio * 0.4));
    const color = rgbaToInt(r, g, b, 255);
    for (let x = 0; x < splashWidth; x++) {
      splash.setPixelColor(color, x, y);
    }
  }

  // Draw 512px center emblem on splash
  const centerEmblem = new Jimp({ width: 512, height: 512, color: 0x00000000 });
  drawEmblem(centerEmblem, 512, false);

  const startX = Math.floor((splashWidth - 512) / 2);
  const startY = Math.floor((splashHeight - 512) / 2) - 100;
  splash.composite(centerEmblem, startX, startY);

  const splashDest = path.join(mobileAssetsDir, "splash.png");
  await splash.write(splashDest);
  console.log(`  ✓ Created Mobile Splash: mobile/assets/splash.png (${splashWidth}x${splashHeight})`);

  console.log("\nAll PWA and Mobile Brand Assets Successfully Generated!");
}

generateBrandIcons().catch((err) => {
  console.error("Asset generation error:", err);
  process.exit(1);
});

