import {
  evaluateSellerDocument,
  extractFieldsFromText,
  computeStringSimilarity,
  STATE_CODES,
} from "./utils/aiVerificationModel";

async function runTests() {
  console.log("=== Testing BharathMart AI Verification & Anti-Fraud Engine ===");

  // Test 1: Fuzzy String Similarity
  console.log("\n[Test 1] Testing Company Name Normalization & Fuzzy Similarity...");
  const s1 = computeStringSimilarity("3S Automation", "3S AUTOMATION PRIVATE LIMITED");
  const s2 = computeStringSimilarity("3S Automation", "3S Systems & Automation");
  const s3 = computeStringSimilarity("3S Automation", "Completely Different Sweets Ltd");
  console.log(`- '3S Automation' vs '3S AUTOMATION PRIVATE LIMITED': ${(s1 * 100).toFixed(1)}% (Expected: >= 90%)`);
  console.log(`- '3S Automation' vs '3S Systems & Automation': ${(s2 * 100).toFixed(1)}% (Expected: >= 75%)`);
  console.log(`- '3S Automation' vs 'Completely Different Sweets Ltd': ${(s3 * 100).toFixed(1)}% (Expected: < 20%)`);
  if (s1 < 0.85 || s3 > 0.3) {
    throw new Error("String similarity test failed");
  }

  // Test 2: Field Extraction on Form GST REG-06 text
  console.log("\n[Test 2] Testing Field Extraction on Form GST REG-06 document text...");
  const sampleGstText = `
    Government of India
    Form GST REG-06
    [See Rule 10(1)]
    Registration Certificate

    Registration Number: 29AABCS1429B1ZQ
    1. Legal Name: 3S AUTOMATION PRIVATE LIMITED
    2. Trade Name, if any: 3S Automation
    3. Constitution of Business: Private Limited Company
    4. Address of Principal Place of Business:
       Plot No 48, Peenya Industrial Area, 2nd Phase,
       Bengaluru, Karnataka, 560058
    5. Date of validity: From 14/06/2013
    6. Type of Registration: Regular
  `;

  const extracted = extractFieldsFromText(sampleGstText);
  console.log("- Extracted Document Type:", extracted.documentType);
  console.log("- Extracted GSTIN:", extracted.gstin);
  console.log("- Extracted Legal Name:", extracted.legalName);
  console.log("- Extracted Trade Name:", extracted.tradeName);
  console.log("- Extracted State:", extracted.stateName, `(Code: ${extracted.stateCode})`);
  console.log("- Extracted City:", extracted.city);
  console.log("- Extracted Registration Date:", extracted.registrationDate);
  console.log("- Extracted Business Vintage (years):", extracted.yearsInBusiness);

  if (extracted.gstin !== "29AABCS1429B1ZQ") throw new Error("GSTIN extraction failed");
  if (extracted.stateName !== "Karnataka") throw new Error("State extraction failed");
  if (!extracted.legalName?.includes("3S AUTOMATION")) throw new Error("Legal name extraction failed");
  if (!extracted.yearsInBusiness || extracted.yearsInBusiness < 10) throw new Error("Vintage calculation failed");

  // Test 3: Evaluation of Clean, Authentic Seller Document (Zero Fraud)
  console.log("\n[Test 3] Testing Clean Document Verification (Zero Fraud, 100% Match)...");
  const cleanSeller = {
    id: "test-seller-1",
    companyName: "3S Automation",
    gstNo: "29AABCS1429B1ZQ",
    state: "Karnataka",
    city: "Bengaluru",
  };

  const cleanDecision = await evaluateSellerDocument(sampleGstText, cleanSeller);
  console.log("- Decision isVerified:", cleanDecision.isVerified);
  console.log("- Confidence Score:", cleanDecision.confidenceScore);
  console.log("- Fraud Risk Score:", cleanDecision.fraudRiskScore);
  console.log("- Trust Badges Awarded:", cleanDecision.badgesAwarded);
  console.log("- Assigned Badge Tier:", cleanDecision.trustBadgeTier);
  console.log("- Passed Checks Count:", cleanDecision.checks.filter((c) => c.passed).length);

  if (!cleanDecision.isVerified) throw new Error("Clean document failed verification!");
  if (cleanDecision.fraudRiskScore !== 0) throw new Error(`Fraud risk score is not 0 (got ${cleanDecision.fraudRiskScore})`);
  if (!cleanDecision.badgesAwarded.includes("GST") || !cleanDecision.badgesAwarded.includes("TRUSTSEAL")) {
    throw new Error("Did not award GST or TRUSTSEAL badges for clean verification!");
  }

  // Test 4: Fraud Detection: Fraudulent Business Name Mismatch
  console.log("\n[Test 4] Testing Fraud Detection: Company Name Mismatch...");
  const impostorSeller = {
    id: "test-seller-2",
    companyName: "Apex Global Spices", // Completely different business trying to use 3S Automation's GST certificate!
    gstNo: "29AABCS1429B1Z8",
    state: "Karnataka",
    city: "Bengaluru",
  };

  const fraudDecision1 = await evaluateSellerDocument(sampleGstText, impostorSeller);
  console.log("- Decision isVerified:", fraudDecision1.isVerified);
  console.log("- Fraud Risk Score:", fraudDecision1.fraudRiskScore);
  console.log("- Fraud Flags Detected:", fraudDecision1.fraudFlags);
  console.log("- Reasons:", fraudDecision1.reasons);

  if (fraudDecision1.isVerified) throw new Error("Impostor seller was falsely verified!");
  if (!fraudDecision1.fraudFlags.includes("COMPANY_NAME_MISMATCH")) {
    throw new Error("Failed to detect COMPANY_NAME_MISMATCH fraud flag!");
  }

  // Test 5: Fraud Detection: Forged GSTIN / State Inconsistency
  console.log("\n[Test 5] Testing Fraud Detection: Forged GSTIN with Invalid State Code...");
  const forgedGstText = `
    Government of India
    Registration Certificate
    Registration Number: 99INVALIDGSTIN99
    1. Legal Name: Forged Tech
  `;

  const forgedSeller = {
    id: "test-seller-3",
    companyName: "Forged Tech",
    gstNo: "99INVALIDGSTIN99",
    state: "Karnataka",
  };

  const fraudDecision2 = await evaluateSellerDocument(forgedGstText, forgedSeller);
  console.log("- Decision isVerified:", fraudDecision2.isVerified);
  console.log("- Fraud Risk Score:", fraudDecision2.fraudRiskScore);
  console.log("- Fraud Flags Detected:", fraudDecision2.fraudFlags);

  if (fraudDecision2.isVerified) throw new Error("Forged GST was falsely verified!");
  if (
    !fraudDecision2.fraudFlags.includes("INVALID_GSTIN_FORMAT") &&
    !fraudDecision2.fraudFlags.includes("GSTIN_MISSING_ON_GST_DOC") &&
    !fraudDecision2.fraudFlags.includes("GSTIN_IDENTITY_MISMATCH")
  ) {
    throw new Error("Failed to flag invalid GSTIN or identity mismatch!");
  }

  // Test 6: IEC Exporter Verification
  console.log("\n[Test 6] Testing IEC Verified Exporter Document...");
  const iecText = `
    GOVERNMENT OF INDIA
    MINISTRY OF COMMERCE AND INDUSTRY
    DIRECTORATE GENERAL OF FOREIGN TRADE
    IMPORT EXPORT CODE (IEC) CERTIFICATE
    IEC Number: 0512345678
    1. Name of Firm: 3S Automation Exports
    2. Address: Bengaluru, Karnataka
    3. Issue Date: 10/05/2015
  `;

  const exporterSeller = {
    id: "test-seller-4",
    companyName: "3S Automation Exports",
    state: "Karnataka",
    city: "Bengaluru",
    iecCode: "0512345678",
  };

  const iecDecision = await evaluateSellerDocument(iecText, exporterSeller);
  console.log("- Decision isVerified:", iecDecision.isVerified);
  console.log("- Trust Badges Awarded:", iecDecision.badgesAwarded);
  console.log("- Trust Badge Tier:", iecDecision.trustBadgeTier);

  if (!iecDecision.isVerified || !iecDecision.badgesAwarded.includes("VERIFIED_EXPORTER")) {
    throw new Error("IEC Verified Exporter check failed");
  }

  // Test 7: GSTIN Mod-36 Checksum Forgery Detection
  console.log("\n[Test 7] Testing GSTIN Mod-36 Checksum Forgery Detection...");
  const fakeChecksumText = sampleGstText.replace("29AABCS1429B1ZQ", "29AABCS1429B1Z8");
  const checksumTestSeller = {
    id: "test-seller-5",
    companyName: "3S Automation",
    gstNo: "29AABCS1429B1Z8",
    state: "Karnataka",
  };
  const checksumDecision = await evaluateSellerDocument(fakeChecksumText, checksumTestSeller);
  console.log("- Decision isVerified:", checksumDecision.isVerified);
  console.log("- Fraud Flags Detected:", checksumDecision.fraudFlags);
  if (checksumDecision.isVerified || !checksumDecision.fraudFlags.includes("GSTIN_CHECKSUM_FAILED")) {
    throw new Error("Failed to detect GSTIN Mod-36 Checksum tampering!");
  }

  // Test 8: Anti-Scam Blacklist Marker Detection
  console.log("\n[Test 8] Testing Anti-Scam Blacklist Marker Detection...");
  const scamText = `
    Government of India
    Registration Certificate
    SAMPLE TEST DOC ONLY - FORGED SPECIMEN
    Registration Number: 29AABCS1429B1ZQ
    1. Legal Name: 3S Automation
  `;
  const scamDecision = await evaluateSellerDocument(scamText, cleanSeller);
  console.log("- Decision isVerified:", scamDecision.isVerified);
  console.log("- Fraud Flags Detected:", scamDecision.fraudFlags);
  if (scamDecision.isVerified || !scamDecision.fraudFlags.includes("SCAM_MARKER_DETECTED")) {
    throw new Error("Failed to detect scam marker in document!");
  }

  console.log("\n All AI Document Verification and Anti-Fraud tests passed successfully!");
}

runTests().catch((err) => {
  console.error("Test failed with error:", err);
  process.exit(1);
});
