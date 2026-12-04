import { evaluatePriceRealism } from "./src/utils/priceRealismModel";

async function runEndToEndPriceRealismTests() {
  console.log("=== Running End-to-End AI Price Realism Tests ===");

  const testCases = [
    // 1. Extreme dummy / zero pricing
    {
      name: "Tractor 4WD 50HP",
      categorySlug: "agriculture",
      priceFixed: 0.5,
      expectedRealistic: false,
      expectedViolation: "Unrealistic",
    },
    // 2. Heavy equipment with dummy ₹1 price
    {
      name: "Automatic Hydraulic Injection Molding Machine",
      categorySlug: "machinery",
      priceFixed: 1.0,
      expectedRealistic: false,
      expectedViolation: "unrealistically low",
    },
    // 3. iPhone with ₹5 fake price
    {
      name: "Apple iPhone 15 Pro Max 512GB Blue Titanium",
      categorySlug: "electronics",
      priceFixed: 5,
      expectedRealistic: false,
      expectedViolation: "unrealistically low",
    },
    // 4. Inverted wholesale range
    {
      name: "Galvanized Iron Pipes",
      categorySlug: "construction",
      priceMin: 5000,
      priceMax: 200,
      expectedRealistic: false,
      expectedViolation: "Inverted wholesale",
    },
    // 5. Excessive 100x spread
    {
      name: "Diesel Power Generator 10kVA",
      categorySlug: "machinery",
      priceMin: 100,
      priceMax: 1000000,
      expectedRealistic: false,
      expectedViolation: "Excessive price spread",
    },
    // 6. Inverted MRP
    {
      name: "Organic Cotton Polo T-Shirt",
      categorySlug: "apparel",
      priceFixed: 899,
      compareAtPrice: 299,
      expectedRealistic: false,
      expectedViolation: "MRP/list price",
    },
    // 7. Inverted wholesale volume slab
    {
      name: "Kraft Paper Bags",
      categorySlug: "packaging",
      priceMin: 5,
      priceMax: 15,
      priceSlabs: [
        { minQty: 100, price: 8 },
        { minQty: 1000, price: 25 }, // inverted!
      ],
      expectedRealistic: false,
      expectedViolation: "Inverted volume slab",
    },
    // 8. Legitimate B2C Laptop
    {
      name: "Lenovo ThinkPad Core i7 16GB 512GB SSD",
      categorySlug: "computers-it",
      priceFixed: 68000,
      compareAtPrice: 79000,
      expectedRealistic: true,
    },
    // 9. Legitimate B2B Heavy Machinery
    {
      name: "Semi Automatic Strapping Machine",
      categorySlug: "machinery",
      priceMin: 32000,
      priceMax: 48000,
      moq: 1,
      expectedRealistic: true,
    },
    // 10. Legitimate Wholesale Fasteners with tiered slabs
    {
      name: "M8 Stainless Steel Hex Bolts",
      categorySlug: "mechanical-parts",
      priceMin: 4.5,
      priceMax: 6.0,
      moq: 500,
      priceSlabs: [
        { minQty: 500, price: 6.0 },
        { minQty: 2000, price: 5.2 },
        { minQty: 10000, price: 4.5 },
      ],
      expectedRealistic: true,
    },
  ];

  let passed = 0;
  for (let i = 0; i < testCases.length; i++) {
    const tc = testCases[i];
    const res = evaluatePriceRealism({
      name: tc.name,
      categorySlug: tc.categorySlug,
      priceFixed: tc.priceFixed,
      compareAtPrice: tc.compareAtPrice,
      priceMin: tc.priceMin,
      priceMax: tc.priceMax,
      moq: tc.moq,
      priceSlabs: tc.priceSlabs,
    });

    const matchesExpected = res.isRealistic === tc.expectedRealistic;
    if (!matchesExpected) {
      console.error(`❌ Case ${i + 1} FAILED for "${tc.name}": Expected realistic=${tc.expectedRealistic}, got ${res.isRealistic}`);
      console.error("Violations:", res.reasons);
      process.exit(1);
    }

    if (!tc.expectedRealistic && tc.expectedViolation) {
      const hasViolation = res.reasons.some((r) => r.toLowerCase().includes(tc.expectedViolation!.toLowerCase()));
      if (!hasViolation) {
        console.error(`❌ Case ${i + 1} violation mismatch for "${tc.name}". Expected keyword "${tc.expectedViolation}", got:`, res.reasons);
        process.exit(1);
      }
    }

    console.log(`✓ Case ${i + 1} PASSED: "${tc.name}" -> ${res.status} (confidence: ${Math.round(res.confidence * 100)}%)`);
    passed++;
  }

  console.log(`\n🎉 ALL ${passed} PRICE REALISM TEST CASES PASSED WITH 100% ACCURACY!`);
}

runEndToEndPriceRealismTests().catch((e) => {
  console.error(e);
  process.exit(1);
});
