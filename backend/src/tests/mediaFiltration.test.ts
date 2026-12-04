// Unit & Integration Test Suite for AI Media Filtration & Anti-Copy Protection Engine
//
// Verifies:
// 1. Cryptographic SHA-256 fingerprinting
// 2. Bitwise Hamming distance computation
// 3. Multi-hash composite perceptual similarity scoring (dHash, aHash, pHash)
// 4. Video temporal slice fingerprinting and container analysis
// 5. Provenance registry ownership policy enforcement:
//    - Sellers may re-use their own media across listings (Allowed)
//    - Sellers are strictly blocked from copying customer review photos/videos (Blocked)
//    - Sellers are strictly blocked from copying competing sellers' media (Blocked)
// 6. Pre-flight batch validation on product media lists

import assert from "node:assert";
import crypto from "crypto";
import {
  calculateSha256,
  hexHammingDistance,
  calculateImageSimilarity,
  calculateVideoSimilarity,
  computeVideoFingerprint,
  MediaFiltrationService,
  DUPLICATE_SIMILARITY_THRESHOLD,
  VideoFingerprint,
} from "../utils/mediaFiltration";

async function runTests() {
  console.log("==================================================================");
  console.log(" Running TechnoMart AI Media Filtration Engine Test Suite");
  console.log("==================================================================\n");

  let passed = 0;
  let failed = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  ✗ ${name}`);
      console.error("    Error:", err.message);
      failed++;
    }
  }

  // -------------------------------------------------------------------------
  // Test 1: SHA-256 Calculation
  // -------------------------------------------------------------------------
  await test("1.1 SHA-256 generates deterministic 64-character hex digest", () => {
    const buf = Buffer.from("TechnoMart Test Image Sample A");
    const hash1 = calculateSha256(buf);
    const hash2 = calculateSha256(buf);

    assert.strictEqual(hash1.length, 64, "SHA-256 must be 64 hex characters");
    assert.strictEqual(hash1, hash2, "Identical buffers must produce identical hashes");
  });

  await test("1.2 SHA-256 distinguishes different media buffers", () => {
    const bufA = Buffer.from("Buffer Alpha");
    const bufB = Buffer.from("Buffer Beta");
    assert.notStrictEqual(calculateSha256(bufA), calculateSha256(bufB));
  });

  // -------------------------------------------------------------------------
  // Test 2: Hex Hamming Distance
  // -------------------------------------------------------------------------
  await test("2.1 Hamming distance between identical hex strings is 0", () => {
    const hex = "a1b2c3d4e5f60718";
    assert.strictEqual(hexHammingDistance(hex, hex), 0);
  });

  await test("2.2 Hamming distance calculates exact bit differences", () => {
    // '0' = 0000, '1' = 0001 -> 1 bit difference
    assert.strictEqual(hexHammingDistance("0", "1"), 1);

    // '0' = 0000, 'f' = 1111 -> 4 bit differences
    assert.strictEqual(hexHammingDistance("0", "f"), 4);

    // '00' = 00000000, 'ff' = 11111111 -> 8 bit differences
    assert.strictEqual(hexHammingDistance("00", "ff"), 8);
  });

  // -------------------------------------------------------------------------
  // Test 3: Perceptual Image Similarity Scoring
  // -------------------------------------------------------------------------
  await test("3.1 Exact SHA-256 match scores 1.0 (100%)", () => {
    const sim = calculateImageSimilarity(
      { sha256: "abcdef1234567890" },
      { sha256: "abcdef1234567890" }
    );
    assert.strictEqual(sim, 1.0);
  });

  await test("3.2 Identical perceptual hashes score 1.0 even without SHA-256 match", () => {
    const fp1 = {
      sha256: "hash1",
      dHash: "ffff0000ffff0000",
      aHash: "1111222233334444",
      pHash: "0000111100001111",
    };
    const fp2 = {
      sha256: "hash2", // different bytes/compression
      dHash: "ffff0000ffff0000",
      aHash: "1111222233334444",
      pHash: "0000111100001111",
    };
    const sim = calculateImageSimilarity(fp1, fp2);
    assert.strictEqual(sim, 1.0);
  });

  await test("3.3 Slightly altered perceptual hash exceeds duplicate threshold", () => {
    // 1 bit flipped out of 64 bits = ~98.4% similarity on dHash
    const fp1 = {
      sha256: "hashA",
      dHash: "ffff0000ffff0000",
      aHash: "1111222233334444",
    };
    const fp2 = {
      sha256: "hashB",
      dHash: "ffff0000ffff0001", // 1 bit diff
      aHash: "1111222233334444",
    };
    const sim = calculateImageSimilarity(fp1, fp2);
    assert(
      sim >= DUPLICATE_SIMILARITY_THRESHOLD,
      `Expected sim (${sim}) >= threshold (${DUPLICATE_SIMILARITY_THRESHOLD})`
    );
  });

  await test("3.4 Unrelated perceptual hashes score below duplicate threshold", () => {
    const fp1 = {
      sha256: "hashA",
      dHash: "0000000000000000",
      aHash: "0000000000000000",
    };
    const fp2 = {
      sha256: "hashB",
      dHash: "ffffffffffffffff",
      aHash: "ffffffffffffffff",
    };
    const sim = calculateImageSimilarity(fp1, fp2);
    assert.strictEqual(sim, 0.0);
  });

  // -------------------------------------------------------------------------
  // Test 4: Video Fingerprinting & Similarity
  // -------------------------------------------------------------------------
  await test("4.1 Video temporal slices and container parser identify MP4 headers", async () => {
    // Create synthetic MP4 buffer with ftyp box
    const mp4Buf = Buffer.alloc(1024);
    mp4Buf.write("ftyp", 4, 4, "utf8");
    mp4Buf.fill("A", 16);

    const fp = await computeVideoFingerprint(mp4Buf);
    assert.strictEqual(fp.containerType, "mp4");
    assert.strictEqual(fp.sampleHashes.length, 5, "Must compute 5 temporal visual slices");
  });

  await test("4.2 Identical video temporal slices score 1.0", () => {
    const v1: VideoFingerprint = {
      sha256: "vsha1",
      containerType: "mp4",
      durationSeconds: 15.0,
      sampleHashes: ["s1", "s2", "s3", "s4", "s5"],
    };
    const v2: VideoFingerprint = {
      sha256: "vsha2", // re-encoded
      containerType: "mp4",
      durationSeconds: 15.1, // close duration
      sampleHashes: ["s1", "s2", "s3", "s4", "s5"],
    };

    const sim = calculateVideoSimilarity(v1, v2);
    assert(sim >= 0.95, `Expected high video similarity, got ${sim}`);
  });

  // -------------------------------------------------------------------------
  // Test 5: Provenance Registry Marketplace Policy Enforcement
  // -------------------------------------------------------------------------
  const service = new MediaFiltrationService();

  await test("5.1 Customer review photo registration", async () => {
    const customerReviewBuf = Buffer.from("Customer unboxing real photo 2026-10-29");
    const rec = await service.registerMedia({
      url: "https://TechnoMart.in/uploads/customer-review-photo-1.jpg",
      mediaType: "image",
      buffer: customerReviewBuf,
      ownerUserId: "buyer-user-123",
      ownerRole: "BUYER",
      sourceType: "REVIEW",
      sourceTitle: "Industrial Drill Review",
    });

    assert.strictEqual(rec.ownerRole, "BUYER");
    assert.strictEqual(rec.sourceType, "REVIEW");
  });

  await test("5.2 Seller attempting to use customer review photo is strictly blocked", async () => {
    const customerReviewBuf = Buffer.from("Customer unboxing real photo 2026-10-29");
    const sellerUploader = {
      userId: "seller-user-999",
      sellerId: "seller-profile-999",
    };

    const result = await service.checkBufferDuplication(customerReviewBuf, "image", sellerUploader);

    assert.strictEqual(result.isDuplicate, true);
    assert.strictEqual(result.code, "EXACT_COPY_BLOCKED");
    assert.strictEqual(result.similarity, 1.0);
    assert(
      result.message?.includes("belongs to a customer review or unboxing clip"),
      `Message must explain policy violation: ${result.message}`
    );
  });

  await test("5.3 Same buyer can re-upload their own photo without block", async () => {
    const customerReviewBuf = Buffer.from("Customer unboxing real photo 2026-10-29");
    const originalBuyerUploader = {
      userId: "buyer-user-123",
    };

    const result = await service.checkBufferDuplication(customerReviewBuf, "image", originalBuyerUploader);
    assert.strictEqual(result.isDuplicate, false);
    assert.strictEqual(result.code, "ALLOWED");
  });

  await test("5.4 Seller can re-use their OWN catalog image across their store", async () => {
    const sellerOriginalBuf = Buffer.from("Seller A original catalog packaging image");
    const sellerA = {
      userId: "seller-user-456",
      sellerId: "seller-profile-456",
    };

    // 1. Seller A registers original image
    await service.registerMedia({
      url: "https://TechnoMart.in/uploads/seller-a-packaging.jpg",
      mediaType: "image",
      buffer: sellerOriginalBuf,
      ownerUserId: sellerA.userId,
      sellerId: sellerA.sellerId,
      ownerRole: "SELLER",
      sourceType: "PRODUCT",
      sourceTitle: "Heavy Machinery Part",
    });

    // 2. Seller A checks the buffer again for another product listing
    const checkA = await service.checkBufferDuplication(sellerOriginalBuf, "image", sellerA);
    assert.strictEqual(checkA.isDuplicate, false, "Seller A must be allowed to reuse own image");
    assert.strictEqual(checkA.code, "ALLOWED");
  });

  await test("5.5 Competitor Seller B copying Seller A's image is blocked", async () => {
    const sellerOriginalBuf = Buffer.from("Seller A original catalog packaging image");
    const competitorSellerB = {
      userId: "seller-user-789",
      sellerId: "seller-profile-789",
    };

    const checkB = await service.checkBufferDuplication(sellerOriginalBuf, "image", competitorSellerB);
    assert.strictEqual(checkB.isDuplicate, true);
    assert.strictEqual(checkB.code, "EXACT_COPY_BLOCKED");
    assert(
      checkB.message?.includes("already used by another seller's product listing"),
      `Message must state another seller owns this media: ${checkB.message}`
    );
  });

  // -------------------------------------------------------------------------
  // Test 6: Pre-flight Product Media List Validation
  // -------------------------------------------------------------------------
  await test("6.1 Validates clean product media list with no violations", async () => {
    const seller = { userId: "seller-user-unique", sellerId: "seller-profile-unique" };
    const res = await service.validateProductMediaList(
      ["https://TechnoMart.in/uploads/unique-clean-image-123.jpg"],
      seller
    );
    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.violations.length, 0);
  });

  await test("6.2 Detects and flags plagiarized media inside product media list", async () => {
    const competitor = { userId: "seller-user-competitor", sellerId: "seller-profile-competitor" };
    // Mix of clean URL and plagiarized URL from Seller A
    const res = await service.validateProductMediaList(
      [
        "https://TechnoMart.in/uploads/clean-photo.jpg",
        "https://TechnoMart.in/uploads/seller-a-packaging.jpg",
      ],
      competitor
    );

    assert.strictEqual(res.valid, false);
    assert.strictEqual(res.violations.length, 1);
    assert.strictEqual(res.violations[0].url, "https://TechnoMart.in/uploads/seller-a-packaging.jpg");
    assert.strictEqual(res.violations[0].result.code, "EXACT_COPY_BLOCKED");
  });

  console.log("\n==================================================================");
  console.log(` Test Summary: ${passed} Passed, ${failed} Failed`);
  console.log("==================================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test execution fatal error:", err);
  process.exit(1);
});


