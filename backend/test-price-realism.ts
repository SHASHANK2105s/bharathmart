import { evaluatePriceRealism } from "./src/utils/priceRealismModel";

function runPriceRealismTests() {
  console.log("=== Testing AI Price Realism & Anomaly Detection Model ===");

  // Test 1: Absurd dummy price for heavy industrial machine (₹1 for CNC Lathe)
  console.log("-> Test 1: Heavy Industrial Machine with dummy ₹1 price...");
  const t1 = evaluatePriceRealism({
    name: "Heavy Duty CNC Lathe Machine",
    categorySlug: "machinery",
    priceFixed: 1.0,
  });
  console.log("T1 Realistic?", t1.isRealistic, "| Violations:", t1.reasons);
  if (t1.isRealistic) throw new Error("FAIL: ₹1 CNC Lathe was not flagged as unrealistic!");

  // Test 2: Absurdly low price for smartphone (₹10 for iPhone 15 Pro)
  console.log("-> Test 2: Smartphone with ₹10 dummy price...");
  const t2 = evaluatePriceRealism({
    name: "Apple iPhone 15 Pro Max 256GB",
    categorySlug: "electronics",
    priceFixed: 10,
  });
  console.log("T2 Realistic?", t2.isRealistic, "| Violations:", t2.reasons);
  if (t2.isRealistic) throw new Error("FAIL: ₹10 iPhone was not flagged as unrealistic!");

  // Test 3: Inverted wholesale range (priceMin > priceMax)
  console.log("-> Test 3: Inverted wholesale bounds (Min ₹25,000 > Max ₹5,000)...");
  const t3 = evaluatePriceRealism({
    name: "Industrial Steel Flanges",
    categorySlug: "metals-raw-materials",
    priceMin: 25000,
    priceMax: 5000,
  });
  console.log("T3 Realistic?", t3.isRealistic, "| Violations:", t3.reasons);
  if (t3.isRealistic) throw new Error("FAIL: Inverted wholesale range was not flagged!");

  // Test 4: Excessive dummy spread (Min ₹10, Max ₹1,000,000)
  console.log("-> Test 4: Excessive wholesale spread (Min ₹10, Max ₹1,000,000)...");
  const t4 = evaluatePriceRealism({
    name: "Solar Inverter 5kVA",
    categorySlug: "renewable-energy",
    priceMin: 10,
    priceMax: 1000000,
  });
  console.log("T4 Realistic?", t4.isRealistic, "| Violations:", t4.reasons);
  if (t4.isRealistic) throw new Error("FAIL: Excessive spread was not flagged!");

  // Test 5: Inverted MRP (compareAtPrice < priceFixed)
  console.log("-> Test 5: Inverted MRP (MRP ₹200 < Selling price ₹999)...");
  const t5 = evaluatePriceRealism({
    name: "Leather Messenger Bag",
    categorySlug: "bags",
    priceFixed: 999,
    compareAtPrice: 200,
  });
  console.log("T5 Realistic?", t5.isRealistic, "| Violations:", t5.reasons);
  if (t5.isRealistic) throw new Error("FAIL: MRP less than price was not flagged!");

  // Test 6: Inverted wholesale quantity slabs
  console.log("-> Test 6: Inverted volume slab (higher qty costs more per unit)...");
  const t6 = evaluatePriceRealism({
    name: "Corrugated Packaging Boxes",
    categorySlug: "packaging",
    priceMin: 20,
    priceMax: 50,
    priceSlabs: [
      { minQty: 100, price: 30 },
      { minQty: 1000, price: 80 }, // Inverted! Buying 1000 costs 80/unit vs 30/unit
    ],
  });
  console.log("T6 Realistic?", t6.isRealistic, "| Violations:", t6.reasons);
  if (t6.isRealistic) throw new Error("FAIL: Inverted volume slab was not flagged!");

  // Test 7: Valid B2C Product with Realistic Price (Laptop at ₹45,000 with MRP ₹52,000)
  console.log("-> Test 7: Valid B2C Laptop at ₹45,000...");
  const t7 = evaluatePriceRealism({
    name: "Dell Inspiron Core i5 16GB RAM Laptop",
    categorySlug: "computers-it",
    priceFixed: 45000,
    compareAtPrice: 52000,
  });
  console.log("T7 Realistic?", t7.isRealistic, "| Confidence:", t7.confidence);
  if (!t7.isRealistic) throw new Error(`FAIL: Valid Laptop was falsely rejected! Reasons: ${t7.reasons.join(", ")}`);

  // Test 8: Valid B2B Product with Realistic Wholesale Range & Tiered Slabs
  console.log("-> Test 8: Valid B2B Industrial Valves with proper tiered slabs...");
  const t8 = evaluatePriceRealism({
    name: "Stainless Steel SS 304 Ball Valve 2 Inch",
    categorySlug: "machinery",
    priceMin: 1200,
    priceMax: 1800,
    moq: 10,
    priceSlabs: [
      { minQty: 10, price: 1800 },
      { minQty: 50, price: 1500 },
      { minQty: 200, price: 1200 },
    ],
  });
  console.log("T8 Realistic?", t8.isRealistic, "| Confidence:", t8.confidence);
  if (!t8.isRealistic) throw new Error(`FAIL: Valid B2B Valve was falsely rejected! Reasons: ${t8.reasons.join(", ")}`);

  console.log("\nALL PRICE REALISM TESTS PASSED SUCCESSFULLY! ✅");
}

runPriceRealismTests();

