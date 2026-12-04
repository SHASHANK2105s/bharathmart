import assert from "assert";
import {
  BankVerificationEngine,
  validateIfscFormat,
  validateAccountStructure,
  matchBeneficiaryName,
  validatePanAgainstGstin,
} from "./utils/bankVerificationEngine";

async function runBankVerificationTests() {
  console.log("=== Testing BharathMart Bank Verification & Anti-Financial Fraud Engine ===");

  // --- Test 1: Authentic Verified Business Bank Account ---
  console.log("\n[Test 1] Testing Clean, Authentic Business Bank Account Verification...");
  const authenticResult = await BankVerificationEngine.verifySellerBankAccountStrictly({
    accountHolderName: "3S AUTOMATION PRIVATE LIMITED",
    accountNumber: "50200012345678",
    ifscCode: "HDFC0001234",
    panNumber: "AABCS1429B",
    businessType: "private_limited",
    sellerContext: {
      companyName: "3S Automation",
      userName: "Rajesh Kumar",
      gstNo: "29AABCS1429B1ZQ",
      verificationStatus: "VERIFIED",
    },
  });

  console.log("- Decision Status:", authenticResult.status);
  console.log("- Confidence Score:", authenticResult.confidenceScore);
  console.log("- Fraud Risk Score:", authenticResult.fraudRiskScore);
  console.log("- Bank Name:", authenticResult.details.bankName);
  console.log("- Beneficiary Match %:", authenticResult.details.beneficiaryNameMatchPercent);
  assert.strictEqual(authenticResult.isValid, true);
  assert.strictEqual(authenticResult.status, "VERIFIED");
  assert(authenticResult.confidenceScore >= 0.95);
  assert(authenticResult.fraudRiskScore <= 0.05);
  assert(authenticResult.details.beneficiaryNameMatchPercent >= 85);
  assert.strictEqual(authenticResult.details.panGstinMatched, true);
  assert.strictEqual(authenticResult.details.pennyDropVerified, true);

  // --- Test 2: Financial Fraud — Third-Party Money Mule Diversion ---
  console.log("\n[Test 2] Testing Third-Party Money Mule Diversion Detection...");
  const muleResult = await BankVerificationEngine.verifySellerBankAccountStrictly({
    accountHolderName: "Vikram Unknown Thirdparty",
    accountNumber: "50200012345678",
    ifscCode: "HDFC0001234",
    sellerContext: {
      companyName: "3S Automation",
      userName: "Rajesh Kumar",
      gstNo: "29AABCS1429B1ZQ",
    },
  });

  console.log("- Decision Status:", muleResult.status);
  console.log("- Fraud Flags:", muleResult.fraudFlags);
  console.log("- Fraud Risk Score:", muleResult.fraudRiskScore);
  assert.strictEqual(muleResult.isValid, false);
  assert.strictEqual(muleResult.status, "REJECTED");
  assert(muleResult.fraudFlags.includes("BENEFICIARY_NAME_MISMATCH"));
  assert(muleResult.fraudRiskScore >= 0.7);

  // --- Test 3: Financial Fraud — Malformed / Invalid IFSC Code ---
  console.log("\n[Test 3] Testing Malformed IFSC Code (5th char must be 0)...");
  const badIfsc1 = validateIfscFormat("HDFC1001234");
  const badIfsc2 = validateIfscFormat("INVALID_IFSC");
  const goodIfsc = validateIfscFormat("SBIN0001234");

  console.log("- HDFC1001234 Valid:", badIfsc1.valid);
  console.log("- SBIN0001234 Valid:", goodIfsc.valid, `(${goodIfsc.bankName})`);
  assert.strictEqual(badIfsc1.valid, false);
  assert.strictEqual(badIfsc2.valid, false);
  assert.strictEqual(goodIfsc.valid, true);
  assert.strictEqual(goodIfsc.bankName, "State Bank of India");

  // --- Test 4: Financial Fraud — Repetitive / Dummy Account Numbers ---
  console.log("\n[Test 4] Testing Dummy / Repetitive Account Number Structure...");
  const dummyAcc1 = validateAccountStructure("11111111111111", "HDFC");
  const dummyAcc2 = validateAccountStructure("00000000000000", "SBIN");
  const dummyAcc3 = validateAccountStructure("12345", "HDFC"); // too short
  const validAcc = validateAccountStructure("50200012345678", "HDFC");

  console.log("- 11111111111111 Valid:", dummyAcc1.valid, `(Flag: ${dummyAcc1.flag})`);
  console.log("- 12345 (5 digits) Valid:", dummyAcc3.valid, `(Flag: ${dummyAcc3.flag})`);
  console.log("- 50200012345678 Valid:", validAcc.valid);
  assert.strictEqual(dummyAcc1.valid, false);
  assert.strictEqual(dummyAcc2.valid, false);
  assert.strictEqual(dummyAcc3.valid, false);
  assert.strictEqual(validAcc.valid, true);

  // --- Test 5: Financial Fraud — Tax / PAN vs Store GSTIN Mismatch ---
  console.log("\n[Test 5] Testing Submitted PAN vs Official Store GSTIN Cross-Check...");
  // GSTIN 29AABCS1429B1ZQ contains PAN AABCS1429B
  const panMismatch = validatePanAgainstGstin("XYZPK9999Q", "29AABCS1429B1ZQ");
  const panMatch = validatePanAgainstGstin("AABCS1429B", "29AABCS1429B1ZQ");

  console.log("- Mismatched PAN Valid:", panMismatch.valid);
  console.log("- Matched PAN Valid:", panMatch.valid);
  assert.strictEqual(panMismatch.valid, false);
  assert.strictEqual(panMatch.valid, true);

  // --- Test 6: Proprietorship Name Matching (Owner vs Store Trade Name) ---
  console.log("\n[Test 6] Testing Proprietorship Name Matching (Individual Name with Business)...");
  const matchProprietor = matchBeneficiaryName("Rajesh Kumar", {
    companyName: "Rajesh Kumar Enterprises",
    userName: "Rajesh Kumar",
  });
  console.log("- Match %:", matchProprietor.matchPercent);
  console.log("- Matched Field:", matchProprietor.matchedField);
  assert(matchProprietor.isMatch);
  assert(matchProprietor.matchPercent >= 85);

  console.log("\n All Bank Verification & Anti-Financial Fraud tests passed successfully!");
}

runBankVerificationTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});

