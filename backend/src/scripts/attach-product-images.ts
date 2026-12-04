import "dotenv/config";
/**
 * One-off script: attaches the embedded packaging-machinery photos
 * (frontend/public/media/products/**) to products that are already sitting
 * in the database with an empty `images` array.
 *
 * Why this exists: the ~100+ packaging-machinery products (batch coders, pad
 * printers, shrink tunnels, strapping machines, band sealers, label-shrink
 * machines) were added straight to the database — they were never part of
 * seed.ts — so there was no seed step to attach photos to them. This script
 * is that missing step, run once against the real database.
 *
 * HOW MATCHING WORKS
 * Only ~51 real photos exist for a much larger set of products, so this is
 * keyword matching against `name`, not a hand-verified 1:1 SKU lookup:
 *   1. Every product's `name` is tested against MATCHERS in order (most
 *      specific pattern first — e.g. "hand held coder" is checked before
 *      the generic "coder" fallback would ever apply).
 *   2. The first pattern that matches decides which photo bucket the
 *      product draws from (see IMAGE_BUCKETS below).
 *   3. Within a bucket, photos are handed out round-robin (a running
 *      counter per bucket), so a family of near-identical products (e.g.
 *      six "Shrink Tunnel 453…" variants) cycles through that bucket's
 *      photos instead of every product getting the exact same one.
 *   4. A product whose name matches nothing is left untouched and logged
 *      under "no match" — it keeps the Package-icon fallback rather than
 *      risk getting an unrelated photo.
 *
 * Only products with `images: []` are touched, so this is safe to re-run —
 * it will never overwrite a product that already has a real photo (from
 * this script's own earlier run, or added by hand since).
 *
 * USAGE (run from backend/, against whatever DATABASE_URL your .env points
 * at — this only works against a real, reachable database):
 *   npx ts-node src/scripts/attach-product-images.ts
 *   npx ts-node src/scripts/attach-product-images.ts --dry-run   (preview only, writes nothing)
 */
import { prisma } from "../lib/prisma";
console.log("Connecting to:", process.env.DATABASE_URL);

const BASE = "/media/products";

// Every path below must exist under frontend/public/media/products/ — that's
// where the actual image files were copied to, served the same way
// /media/categories/*.jpg already is for category tiles.
const IMAGE_BUCKETS: Record<string, string[]> = {
  bandSealer: [
    "band-sealer/band-sealer-1.jpg",
    "band-sealer/band-sealer-2-hualian.webp",
    "band-sealer/band-sealer-3-vertical.webp",
    "band-sealer/band-sealer-4-green-belt.jpg",
  ],
  shrinkTunnel: [
    "shrink-tunnel/shrink-tunnel-1.webp",
    "shrink-tunnel/shrink-tunnel-2.jpg",
    "shrink-tunnel/shrink-tunnel-3.jpg",
    "shrink-tunnel/shrink-tunnel-4-smartpack.png",
    "shrink-tunnel/shrink-tunnel-5.webp",
    "shrink-tunnel/shrink-tunnel-6.webp",
    "shrink-tunnel/shrink-tunnel-7-qs4525.webp",
    "shrink-tunnel/shrink-tunnel-8.jpg",
    "shrink-tunnel/shrink-tunnel-9.webp",
    "shrink-tunnel/shrink-tunnel-10.webp",
    "shrink-tunnel/shrink-tunnel-11.jpg",
    "shrink-tunnel/shrink-tunnel-12-kopack.png",
    "shrink-tunnel/shrink-tunnel-13.jpg",
  ],
  labelShrinkBottle: [
    "label-shrink-bottle/label-shrink-bottle-1.webp",
    "label-shrink-bottle/label-shrink-bottle-2-swiftpack.jpg",
    "label-shrink-bottle/label-shrink-bottle-3-dingye-combo.webp",
  ],
  labelShrinkCap: [
    "label-shrink-cap/label-shrink-cap-1.jpeg",
    "label-shrink-cap/label-shrink-cap-2-dingye.png",
    "label-shrink-cap/label-shrink-cap-3.jpg",
    "label-shrink-cap/label-shrink-cap-4-youlan.png",
    "label-shrink-cap/label-shrink-cap-5-dingye.jpg",
  ],
  strappingChali: ["strapping/strapping-7-chali.webp"],
  strapping: [
    "strapping/strapping-1-combo-sealer.webp",
    "strapping/strapping-2-arch-upack.png",
    "strapping/strapping-3-arch-auto.jpg",
    "strapping/strapping-4-combo-taping.png",
    "strapping/strapping-5-arch.webp",
    "strapping/strapping-6-joinpack-carton.jpg",
    "strapping/strapping-8-teal.webp",
    "strapping/strapping-9-arch-blue.webp",
    "strapping/strapping-10-highlow-blue.webp",
    "strapping/strapping-11-combo-taping.webp",
    "strapping/strapping-12-packway.webp",
    "strapping/strapping-13-feathertouch.png",
    "strapping/strapping-14-packway.webp",
    "strapping/strapping-15-swiftpack.webp",
    "strapping/strapping-16-swiftpack-arch.jpg",
    "strapping/strapping-17-pallet-portable.jpg",
  ],
  padPrinter: [
    "pad-printer/pad-printer-1-sharpline.jpg",
    "pad-printer/pad-printer-2-floor.jpg",
    "pad-printer/pad-printer-3-tabletop.jpg",
  ],
  batchCoder: [
    "batch-coder/batch-coder-1.png",
    "batch-coder/batch-coder-2.jpg",
    "batch-coder/batch-coder-3-swiftpack.webp",
    "batch-coder/batch-coder-4-ms-body.webp",
    "batch-coder/batch-coder-5-green.jpg",
    "batch-coder/batch-coder-6-ss-body.jpg",
  ],
  handheldCoder: ["handheld-coder/handheld-coder-1.jpg"],
};

// Order matters — first match wins, so more specific patterns come first
// (e.g. "hand held coder" before a hypothetical generic "coder" rule).
const MATCHERS: { pattern: RegExp; bucket: keyof typeof IMAGE_BUCKETS }[] = [
  { pattern: /hand\s*held.*coder/i, bucket: "handheldCoder" },
  { pattern: /batch coder/i, bucket: "batchCoder" },
  { pattern: /pad printer/i, bucket: "padPrinter" },
  { pattern: /shrink tunnel/i, bucket: "shrinkTunnel" },
  { pattern: /label shrink.*\(for cap\)/i, bucket: "labelShrinkCap" },
  { pattern: /label shrink.*\(for bottle\)/i, bucket: "labelShrinkBottle" },
  { pattern: /label shrink/i, bucket: "labelShrinkBottle" }, // fallback if "(for ...)" wasn't captured
  { pattern: /continuous band sealer/i, bucket: "bandSealer" },
  { pattern: /strapping.*chali/i, bucket: "strappingChali" },
  { pattern: /strapping/i, bucket: "strapping" },
  { pattern: /taping.*machine.*combo/i, bucket: "strapping" },
];

async function main() {
  const dryRun = process.argv.includes("--dry-run");

  const products = await prisma.product.findMany({
    where: { images: { isEmpty: true } },
    select: { id: true, name: true },
  });

  const counters: Record<string, number> = {};
  const matched: { name: string; bucket: string; image: string }[] = [];
  const unmatched: string[] = [];

  for (const product of products) {
    const rule = MATCHERS.find((m) => m.pattern.test(product.name));
    if (!rule) {
      unmatched.push(product.name);
      continue;
    }
    const bucket = IMAGE_BUCKETS[rule.bucket];
    const i = counters[rule.bucket] ?? 0;
    const relPath = bucket[i % bucket.length];
    counters[rule.bucket] = i + 1;
    const url = `${BASE}/${relPath}`;

    matched.push({ name: product.name, bucket: rule.bucket, image: url });
    if (!dryRun) {
      await prisma.product.update({ where: { id: product.id }, data: { images: [url] } });
    }
  }

  console.log(`\n${dryRun ? "[DRY RUN] " : ""}Matched ${matched.length} of ${products.length} product(s) with empty images:\n`);
  for (const m of matched) {
    console.log(`  [${m.bucket}] ${m.name}\n      -> ${m.image}`);
  }

  if (unmatched.length) {
    console.log(`\n${unmatched.length} product(s) had no matching photo bucket and were left untouched:\n`);
    for (const name of unmatched) console.log(`  - ${name}`);
  }

  if (dryRun) {
    console.log("\nDry run only — no database rows were changed. Re-run without --dry-run to apply.");
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

