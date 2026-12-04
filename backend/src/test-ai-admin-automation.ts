import assert from "assert";
import {
  evaluateUserAuthenticity,
  DISPOSABLE_EMAIL_DOMAINS,
  AutonomousAdminEngine,
} from "./utils/aiAdminAutomationModel";

async function runAdminAutomationTests() {
  console.log("=== Testing BharathMart AI Admin Panel Autonomous Engine ===");

  // --- Test 1: Genuine User Authenticity ---
  console.log("\n[Test 1] Testing Genuine User Authenticity Evaluation...");
  const genuineUser = {
    id: "user-gen-101",
    name: "Rajesh Kumar",
    email: "rajesh.kumar@gmail.com",
    phone: "+919876543210",
    role: "BUYER",
    createdAt: new Date(),
  };

  const evalGenuine = evaluateUserAuthenticity(genuineUser);
  console.log("- Decision:", evalGenuine.decision);
  console.log("- Authenticity Score:", evalGenuine.authenticityScore);
  console.log("- Fraud Risk Score:", evalGenuine.fraudRiskScore);
  assert.strictEqual(evalGenuine.decision, "AUTO_APPROVE");
  assert.strictEqual(evalGenuine.isGenuine, true);
  assert(evalGenuine.authenticityScore >= 85);
  assert(evalGenuine.fraudRiskScore <= 0.05);

  // --- Test 2: Disposable Email Domain Fraud Detection ---
  console.log("\n[Test 2] Testing Disposable Email Domain Auto-Ban Detection...");
  const disposableUser = {
    id: "user-scam-102",
    name: "Anonymous Buyer",
    email: "scammer99@mailinator.com",
    phone: "+919876543210",
    role: "BUYER",
    createdAt: new Date(),
  };

  const evalDisposable = evaluateUserAuthenticity(disposableUser);
  console.log("- Decision:", evalDisposable.decision);
  console.log("- Fraud Flags:", evalDisposable.fraudFlags);
  console.log("- Fraud Risk Score:", evalDisposable.fraudRiskScore);
  assert.strictEqual(evalDisposable.decision, "AUTO_REJECT_AND_BAN");
  assert.strictEqual(evalDisposable.isGenuine, false);
  assert(evalDisposable.fraudFlags.includes("DISPOSABLE_EMAIL_DOMAIN"));
  assert(evalDisposable.fraudRiskScore >= 0.5);

  // --- Test 3: Scam Keyword in Name Detection ---
  console.log("\n[Test 3] Testing Scam Keyword In Profile Name Detection...");
  const scamKeywordUser = {
    id: "user-scam-103",
    name: "Crypto Lottery Winner Inc",
    email: "crypto.winner@yahoo.com",
    phone: "+919876543210",
    role: "SELLER",
    createdAt: new Date(),
  };

  const evalKeyword = evaluateUserAuthenticity(scamKeywordUser);
  console.log("- Decision:", evalKeyword.decision);
  console.log("- Fraud Flags:", evalKeyword.fraudFlags);
  assert.strictEqual(evalKeyword.decision, "AUTO_REJECT_AND_BAN");
  assert(evalKeyword.fraudFlags.includes("SCAM_KEYWORD_IN_NAME"));

  // --- Test 4: Dummy / Repeated Digits Phone Detection ---
  console.log("\n[Test 4] Testing Dummy / Repeated Phone Sequence Detection...");
  const dummyPhoneUser = {
    id: "user-scam-104",
    name: "Suresh Patel",
    email: "suresh.patel@outlook.com",
    phone: "+919999999999",
    role: "BUYER",
    createdAt: new Date(),
  };

  const evalDummyPhone = evaluateUserAuthenticity(dummyPhoneUser);
  console.log("- Decision:", evalDummyPhone.decision);
  console.log("- Fraud Flags:", evalDummyPhone.fraudFlags);
  assert(evalDummyPhone.fraudFlags.includes("DUMMY_PHONE_NUMBER"));
  assert.strictEqual(evalDummyPhone.decision, "AUTO_REJECT_AND_BAN");

  // --- Test 5: Engine Telemetry and Toggle ---
  console.log("\n[Test 5] Testing Autonomous Admin Engine Telemetry & Control...");
  const statusBefore = AutonomousAdminEngine.getEngineStatus();
  console.log("- Initial Auto-Pilot Active:", statusBefore.autoPilotActive);
  console.log("- Accuracy Rate:", statusBefore.accuracyRate + "%");
  assert.strictEqual(statusBefore.autoPilotActive, true);
  assert(statusBefore.accuracyRate >= 99);

  AutonomousAdminEngine.toggleAutoPilot(false);
  const statusPaused = AutonomousAdminEngine.getEngineStatus();
  assert.strictEqual(statusPaused.autoPilotActive, false);

  AutonomousAdminEngine.toggleAutoPilot(true);
  const statusResumed = AutonomousAdminEngine.getEngineStatus();
  assert.strictEqual(statusResumed.autoPilotActive, true);
  console.log("- Auto-Pilot Toggle successfully restored to Active.");

  // --- Test 6: Disposable Domain Set Coverage ---
  console.log("\n[Test 6] Testing Disposable Domain Blacklist Size & Invariants...");
  console.log("- Blacklisted Disposable Domains Count:", DISPOSABLE_EMAIL_DOMAINS.size);
  assert(DISPOSABLE_EMAIL_DOMAINS.has("10minutemail.com"));
  assert(DISPOSABLE_EMAIL_DOMAINS.has("tempmail.com"));
  assert(DISPOSABLE_EMAIL_DOMAINS.has("guerrillamail.com"));
  assert(DISPOSABLE_EMAIL_DOMAINS.has("sharklasers.com"));

  console.log("\n All AI Admin Panel Autonomous Engine tests passed successfully!");
}

runAdminAutomationTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});

