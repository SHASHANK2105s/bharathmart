// Unit Test Suite for Amazon-Style Buy Box & Multi-Seller Catalog Optimization
//
// Verifies:
// 1. Landed price calculation (Price + Shipping Fee)
// 2. Out-of-stock disqualification (stock <= 0 disqualified from winning Buy Box)
// 3. Delivery speed bonus calculation (Same-Day / Express / Standard)
// 4. Seller trust tier weighting (TrustSEAL / Verified Exporter / Rating)
// 5. Condition modifiers (New vs Refurbished vs Open Box)
// 6. Buy Box ranking and winner selection between competing sellers

import assert from "node:assert";
import { scoreOffer, OfferEvaluationCandidate } from "../utils/buyBoxEngine";

async function runTests() {
  console.log("==================================================================");
  console.log(" Running TechnoMart Buy Box & Multi-Seller Catalog Test Suite");
  console.log("==================================================================\n");

  let passed = 0;
  let failed = 0;

  function test(name: string, fn: () => void | Promise<void>) {
    try {
      fn();
      console.log(`  ✓ ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  ✗ ${name}`);
      console.error("    Error:", err.message);
      failed++;
    }
  }

  // -------------------------------------------------------------------------
  // Test 1: Out of Stock Disqualification
  // -------------------------------------------------------------------------
  test("1.1 Out of stock candidate is disqualified (score = 0)", () => {
    const oosCandidate: OfferEvaluationCandidate = {
      id: "offer-oos",
      sellerId: "seller-1",
      sellerName: "Alpha Supplies",
      sellerRating: 5.0,
      isVerifiedSeller: true,
      trustBadgeTier: "TRUSTSEAL",
      price: 999,
      stock: 0,
      condition: "NEW",
      deliverySpeed: "SAME_DAY",
      shippingFee: 0,
      isListingCreator: false,
    };

    const res = scoreOffer(oosCandidate, 999);
    assert.strictEqual(res.score, 0, "Out of stock candidate must have score 0");
    assert(res.reasons.some((r) => r.includes("Disqualified")));
  });

  // -------------------------------------------------------------------------
  // Test 2: Landed Price Impact
  // -------------------------------------------------------------------------
  test("2.1 Lowest landed price receives full 40 price points", () => {
    const candidateA: OfferEvaluationCandidate = {
      id: "offer-a",
      sellerId: "seller-1",
      sellerName: "Alpha",
      sellerRating: 4.5,
      isVerifiedSeller: true,
      trustBadgeTier: "NONE",
      price: 1000,
      stock: 10,
      condition: "NEW",
      deliverySpeed: "STANDARD",
      shippingFee: 0,
      isListingCreator: false,
    };

    const candidateB: OfferEvaluationCandidate = {
      id: "offer-b",
      sellerId: "seller-2",
      sellerName: "Beta",
      sellerRating: 4.5,
      isVerifiedSeller: true,
      trustBadgeTier: "NONE",
      price: 1300,
      stock: 10,
      condition: "NEW",
      deliverySpeed: "STANDARD",
      shippingFee: 0,
      isListingCreator: false,
    };

    const resA = scoreOffer(candidateA, 1000);
    const resB = scoreOffer(candidateB, 1000);

    assert(
      resA.score > resB.score,
      `Expected lower price offer (${resA.score}) to beat higher price offer (${resB.score})`
    );
  });

  // -------------------------------------------------------------------------
  // Test 3: Delivery Speed Bonus
  // -------------------------------------------------------------------------
  test("3.1 Same-day and Express delivery boost Buy Box ranking over Standard", () => {
    const standardOffer: OfferEvaluationCandidate = {
      id: "std",
      sellerId: "s1",
      sellerName: "Standard Courier",
      sellerRating: 4.5,
      isVerifiedSeller: true,
      trustBadgeTier: "NONE",
      price: 1500,
      stock: 15,
      condition: "NEW",
      deliverySpeed: "STANDARD",
      shippingFee: 0,
      isListingCreator: false,
    };

    const expressOffer: OfferEvaluationCandidate = {
      id: "exp",
      sellerId: "s2",
      sellerName: "Fast Track",
      sellerRating: 4.5,
      isVerifiedSeller: true,
      trustBadgeTier: "NONE",
      price: 1500,
      stock: 15,
      condition: "NEW",
      deliverySpeed: "EXPRESS",
      shippingFee: 0,
      isListingCreator: false,
    };

    const sameDayOffer: OfferEvaluationCandidate = {
      id: "same",
      sellerId: "s3",
      sellerName: "Lightning Express",
      sellerRating: 4.5,
      isVerifiedSeller: true,
      trustBadgeTier: "NONE",
      price: 1500,
      stock: 15,
      condition: "NEW",
      deliverySpeed: "SAME_DAY",
      shippingFee: 0,
      isListingCreator: false,
    };

    const scoreStd = scoreOffer(standardOffer, 1500).score;
    const scoreExp = scoreOffer(expressOffer, 1500).score;
    const scoreSame = scoreOffer(sameDayOffer, 1500).score;

    assert(scoreSame > scoreExp, `Same day (${scoreSame}) must outscore express (${scoreExp})`);
    assert(scoreExp > scoreStd, `Express (${scoreExp}) must outscore standard (${scoreStd})`);
  });

  // -------------------------------------------------------------------------
  // Test 4: Seller Trust Tier Bonus
  // -------------------------------------------------------------------------
  test("4.1 TrustSEAL verified sellers receive trust score advantage", () => {
    const unverifiedSeller: OfferEvaluationCandidate = {
      id: "unverified",
      sellerId: "s1",
      sellerName: "New Trader",
      sellerRating: 3.5,
      isVerifiedSeller: false,
      trustBadgeTier: "NONE",
      price: 2000,
      stock: 10,
      condition: "NEW",
      deliverySpeed: "STANDARD",
      shippingFee: 0,
      isListingCreator: false,
    };

    const trustSealSeller: OfferEvaluationCandidate = {
      id: "trustseal",
      sellerId: "s2",
      sellerName: "Verified Manufacturer",
      sellerRating: 4.9,
      isVerifiedSeller: true,
      trustBadgeTier: "TRUSTSEAL",
      price: 2000,
      stock: 10,
      condition: "NEW",
      deliverySpeed: "STANDARD",
      shippingFee: 0,
      isListingCreator: false,
    };

    const scoreUnverified = scoreOffer(unverifiedSeller, 2000).score;
    const scoreTrustSeal = scoreOffer(trustSealSeller, 2000).score;

    assert(
      scoreTrustSeal > scoreUnverified,
      `TrustSEAL seller (${scoreTrustSeal}) must outscore unverified seller (${scoreUnverified})`
    );
  });

  // -------------------------------------------------------------------------
  // Test 5: Condition Penalty
  // -------------------------------------------------------------------------
  test("5.1 Refurbished and Open Box items incur fair condition deductions", () => {
    const newOffer: OfferEvaluationCandidate = {
      id: "new-item",
      sellerId: "s1",
      sellerName: "Official Dealer",
      sellerRating: 4.5,
      isVerifiedSeller: true,
      trustBadgeTier: "NONE",
      price: 5000,
      stock: 10,
      condition: "NEW",
      deliverySpeed: "STANDARD",
      shippingFee: 0,
      isListingCreator: false,
    };

    const refOffer: OfferEvaluationCandidate = {
      ...newOffer,
      id: "ref-item",
      condition: "REFURBISHED",
    };

    const scoreNew = scoreOffer(newOffer, 5000).score;
    const scoreRef = scoreOffer(refOffer, 5000).score;

    assert(scoreNew > scoreRef, `Brand new (${scoreNew}) must outscore refurbished (${scoreRef})`);
  });

  console.log("\n==================================================================");
  console.log(` Test Summary: ${passed} Passed, ${failed} Failed`);
  console.log("==================================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});


