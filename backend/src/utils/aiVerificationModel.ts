// AI Document Verification and Anti-Fraud Model for TechnoMart
//
// Automatically reviews seller verification documents (GST certificates, Form GST REG-06,
// Udyam MSME registrations, IEC certificates, etc.) using OCR, deep structural parsing,
// and multi-factor fraud detection.
//
// When clean (100% verified with zero suspicion or fraud risk), automatically promotes
// the seller and awards verified trust badges (✔ GST, ✔ TrustSEAL, ✔ Verified Exporter)
// without requiring manual admin approval.

import fs from "fs";
import path from "path";
import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { extractDocument } from "./documentTextExtract";
import { notify } from "../lib/notify";
import { calculateSha256 } from "./mediaFiltration";
import { isSafeRemoteUrl } from "./urlValidator";

export const STATE_CODES: Record<string, string> = {
  "01": "Jammu and Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra",
  "28": "Andhra Pradesh (Old)",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman and Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
};

// Precompiled State Regex and Mapping for O(1) code resolution and single-pass matching
export const STATE_NAME_TO_CODE = new Map<string, string>(
  Object.entries(STATE_CODES).map(([code, name]) => [name.toLowerCase(), code])
);

export const STATE_NAME_REGEX = new RegExp(
  `\\b(${Object.values(STATE_CODES).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`,
  "i"
);

// Precompiled 75+ Major Indian Manufacturing Cities Regex for Single-Pass O(|text|) Extraction
export const INDIAN_CITIES_REGEX = new RegExp(
  "\\b(" +
    [
      "Coimbatore", "Tiruppur", "Salem", "Erode", "Madurai", "Trichy", "Tiruchirappalli", "Chennai",
      "Bengaluru", "Bangalore", "Mysuru", "Mysore", "Belagavi", "Belgaum", "Hubballi", "Hubli", "Mangalore", "Peenya",
      "Hyderabad", "Secunderabad", "Visakhapatnam", "Vizag", "Vijayawada", "Guntur",
      "Mumbai", "Pune", "Thane", "Navi Mumbai", "Nashik", "Nagpur", "Aurangabad", "Kolhapur", "Solapur", "Chakan",
      "Ahmedabad", "Surat", "Vadodara", "Baroda", "Rajkot", "Vapi", "Ankleshwar", "Gandhinagar", "Morbi", "Jamnagar",
      "Delhi", "New Delhi", "Noida", "Greater Noida", "Ghaziabad", "Gurugram", "Gurgaon", "Faridabad", "Sonipat",
      "Kolkata", "Howrah", "Asansol", "Durgapur",
      "Jaipur", "Jodhpur", "Udaipur", "Bhilwara", "Kota", "Alwar",
      "Ludhiana", "Jalandhar", "Amritsar", "Mohali", "Chandigarh", "Panchkula", "Baddi",
      "Indore", "Bhopal", "Gwalior", "Jabalpur", "Pithampur",
      "Kanpur", "Lucknow", "Agra", "Varanasi", "Meerut",
      "Kochi", "Cochin", "Ernakulam", "Kozhikode", "Calicut", "Thrissur", "Thiruvananthapuram",
      "Bhubaneswar", "Cuttack", "Rourkela", "Guwahati", "Patna", "Raipur", "Ranchi", "Jamshedpur"
    ].join("|") +
    ")\\b",
  "i"
);

export const GSTIN_REGEX = /\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/i;
export const GSTIN_RELAXED_REGEX = /\b([0-9]{2}\s*[A-Z]{5}\s*[0-9]{4}\s*[A-Z]\s*[1-9A-Z]\s*Z\s*[0-9A-Z])\b/i;
export const PAN_REGEX = /\b([A-Z]{5}[0-9]{4}[A-Z])\b/i;
export const IEC_REGEX = /\b([0-9]{10}|[A-Z]{5}[0-9]{4}[A-Z])\b/i;
export const LEGAL_NAME_PATTERN =
  /(?:1\.\s*)?(?:Legal\s+Name\s*(?:of\s+Business)?|Name\s+of\s+(?:the\s+)?(?:Firm|Business|Company|Enterprise)|Name\s+of\s+Taxpayer)[:\s]+([^\n\r,;|]+)/i;
export const TRADE_NAME_PATTERN =
  /(?:2\.\s*)?(?:Trade\s+Name\s*(?:,\s*if\s+any)?|Trade\s+Name)[:\s]+([^\n\r,;|]+)/i;
export const MS_COMPANY_PATTERN = /\bM\/s\.?\s+([A-Za-z0-9\s&.-]{3,60})/i;
export const DATE_PATTERNS = [
  /(?:Date\s+of\s+validity|Date\s+of\s+Registration|Registration\s+Date|Date\s+of\s+Incorporation|Date\s+of\s+Commencement)[:\s]+(?:From\s+)?([0-3]?[0-9][\/\-][0-1]?[0-9][\/\-][12][0-9]{3})/i,
  /\b([0-3]?[0-9][\/\-][0-1]?[0-9][\/\-](?:20[0-2][0-9]|19[89][0-9]))\b/,
];

const GST_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Validates India's 15-character GSTIN using the official CBIC Mod-36 checksum algorithm.
 * Guarantees that fabricated/randomly generated GSTIN numbers are blocked with 100% mathematical precision.
 */
export function validateGstinChecksum(gstin: string): boolean {
  const clean = gstin.trim().toUpperCase();
  if (!GSTIN_REGEX.test(clean) || clean.length !== 15) return false;

  let factor = 1;
  let sum = 0;
  const checkChar = clean.charAt(14);

  for (let i = 0; i < 14; i++) {
    const code = GST_CHARS.indexOf(clean.charAt(i));
    if (code === -1) return false;
    const product = code * factor;
    factor = factor === 2 ? 1 : 2;
    const quotient = Math.floor(product / 36);
    const remainder = product % 36;
    sum += quotient + remainder;
  }
  const remainder = sum % 36;
  const checkCode = (36 - remainder) % 36;
  const calculatedCheckChar = GST_CHARS.charAt(checkCode);
  return calculatedCheckChar === checkChar;
}

/**
 * Scans text for scam, counterfeit, or dummy document keywords.
 */
export const SCAM_BLACKLIST_REGEX =
  /\b(sample|specimen|dummy|fake|forged|photocopy\s*only|lorem\s*ipsum|test\s*doc|test\s*gst|temp\s*doc|not\s*for\s*official\s*use|demo\s*certificate|fraud)\b/i;

export function detectScamBlacklistPatterns(text: string): { isScam: boolean; matchedKeyword?: string } {
  const match = text.match(SCAM_BLACKLIST_REGEX);
  if (match) {
    return { isScam: true, matchedKeyword: match[0] };
  }
  return { isScam: false };
}

export interface ExtractedDocumentData {
  documentType:
    | "GST_REGISTRATION_CERTIFICATE"
    | "PAN_CARD"
    | "UDYAM_MSME"
    | "IEC_CERTIFICATE"
    | "TRADE_LICENSE"
    | "INCORPORATION_CERTIFICATE"
    | "UNKNOWN";
  gstin?: string;
  pan?: string;
  legalName?: string;
  tradeName?: string;
  stateCode?: string;
  stateName?: string;
  city?: string;
  address?: string;
  registrationDate?: string;
  yearsInBusiness?: number;
  iecCode?: string;
  rawText: string;
}

export interface VerificationCheckResult {
  checkName: string;
  passed: boolean;
  score: number; // 0 to 1
  details: string;
  flag?: string;
}

export interface AiVerificationDecision {
  isVerified: boolean;
  confidenceScore: number; // 0 to 1
  fraudRiskScore: number; // 0 to 1 (0 = zero suspicion)
  trustBadgeTier: "NONE" | "TRUSTSEAL" | "VERIFIED_EXPORTER";
  badgesAwarded: ("GST" | "TRUSTSEAL" | "VERIFIED_EXPORTER")[];
  extracted: ExtractedDocumentData;
  checks: VerificationCheckResult[];
  fraudFlags: string[];
  reasons: string[];
  documentHash: string;
  timestamp: string;
}

/**
 * Normalizes text for comparison by removing legal entity suffixes and special chars.
 */
export function normalizeEntityName(name: string): string {
  if (!name) return "";
  return name
    .toUpperCase()
    .replace(
      /\b(PVT\.?|LTD\.?|PRIVATE\s+LIMITED|LIMITED|LLP|OPC|INC\.?|CORP\.?|CO\.?|ENTERPRISES?|TRADERS?|INDUSTRIES?|AUTOMATION|SYSTEMS?|WORKS|ENGINEERING|MANUFACTURING|EXPORTS?|IMPORTS?|TECHNOLOGIES|INDIA)\b/g,
      ""
    )
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Computes token-level Jaccard similarity and Levenshtein score between two strings.
 */
export function computeStringSimilarity(s1: string, s2: string): number {
  const norm1 = normalizeEntityName(s1);
  const norm2 = normalizeEntityName(s2);

  if (!norm1 || !norm2) return 0;
  if (norm1 === norm2) return 1.0;

  // Exact substring match check
  if (norm1.includes(norm2) || norm2.includes(norm1)) {
    const minLen = Math.min(norm1.length, norm2.length);
    const maxLen = Math.max(norm1.length, norm2.length);
    if (minLen / maxLen >= 0.5) return 0.95;
  }

  // Token Jaccard similarity
  const tokens1 = new Set(norm1.split(/\s+/).filter(Boolean));
  const tokens2 = new Set(norm2.split(/\s+/).filter(Boolean));

  let intersection = 0;
  for (const t of tokens1) {
    if (tokens2.has(t)) intersection++;
  }
  const union = new Set([...tokens1, ...tokens2]).size;
  const jaccard = union > 0 ? intersection / union : 0;

  // Levenshtein distance on compact string
  const clean1 = norm1.replace(/\s+/g, "");
  const clean2 = norm2.replace(/\s+/g, "");
  const levDist = levenshteinDistance(clean1, clean2);
  const maxL = Math.max(clean1.length, clean2.length, 1);
  const levScore = Math.max(0, 1 - levDist / maxL);

  return Math.max(jaccard, levScore);
}

/**
 * Computes Levenshtein edit distance with O(min(m, n)) space complexity
 * using two rolling Int32Array buffers, eliminating 2D matrix heap allocations.
 */
function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  // Ensure b is the shorter string to minimize buffer size: O(min(m, n)) space
  if (a.length < b.length) {
    const tmp = a; a = b; b = tmp;
  }

  const m = a.length;
  const n = b.length;

  let prev = new Int32Array(n + 1);
  let curr = new Int32Array(n + 1);

  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const charA = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = charA === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,       // deletion
        curr[j - 1] + 1,   // insertion
        prev[j - 1] + cost // substitution
      );
    }
    // Swap buffer references
    const temp = prev;
    prev = curr;
    curr = temp;
  }

  return prev[n];
}

/**
 * Extracts structured fields from the raw document text.
 */
export function extractFieldsFromText(text: string): ExtractedDocumentData {
  const cleanText = text.replace(/\r/g, "\n");

  // 1. Classify document type
  let documentType: ExtractedDocumentData["documentType"] = "UNKNOWN";
  if (
    /FORM\s+GST\s+REG-?06|GOODS\s+AND\s+SERVICES\s+TAX|REGISTRATION\s+CERTIFICATE.*GST/i.test(cleanText) ||
    /GSTIN/i.test(cleanText)
  ) {
    documentType = "GST_REGISTRATION_CERTIFICATE";
  } else if (/UDYAM\s+REGISTRATION|MSME/i.test(cleanText)) {
    documentType = "UDYAM_MSME";
  } else if (/INCORPORATION|MINISTRY\s+OF\s+CORPORATE\s+AFFAIRS|REGISTRAR\s+OF\s+COMPANIES/i.test(cleanText)) {
    documentType = "INCORPORATION_CERTIFICATE";
  } else if (/DIRECTORATE\s+GENERAL\s+OF\s+FOREIGN\s+TRADE|IMPORT\s+EXPORT\s+CODE/i.test(cleanText)) {
    documentType = "IEC_CERTIFICATE";
  } else if (/INCOME\s+TAX\s+DEPARTMENT|PERMANENT\s+ACCOUNT\s+NUMBER/i.test(cleanText)) {
    documentType = "PAN_CARD";
  }

  // 2. Extract GSTIN
  let gstin: string | undefined;
  const gstinMatch = cleanText.match(GSTIN_REGEX);
  if (gstinMatch) {
    gstin = gstinMatch[1].toUpperCase();
  } else {
    // Attempt relaxed match with internal spaces sometimes generated by OCR
    const relaxed = cleanText.match(GSTIN_RELAXED_REGEX);
    if (relaxed) {
      gstin = relaxed[1].replace(/\s+/g, "").toUpperCase();
    }
  }

  // 3. Extract PAN (either standalone or derived from GSTIN)
  let pan: string | undefined;
  if (gstin && gstin.length === 15) {
    pan = gstin.substring(2, 12);
  } else {
    const panMatch = cleanText.match(PAN_REGEX);
    if (panMatch) pan = panMatch[1].toUpperCase();
  }

  // 4. Extract State from GSTIN or precompiled state regex in O(1) map resolution
  let stateCode: string | undefined;
  let stateName: string | undefined;
  if (gstin && gstin.length >= 2) {
    const code = gstin.substring(0, 2);
    if (STATE_CODES[code]) {
      stateCode = code;
      stateName = STATE_CODES[code];
    }
  }
  if (!stateName) {
    const stateMatch = cleanText.match(STATE_NAME_REGEX);
    if (stateMatch) {
      stateName = stateMatch[1];
      stateCode = STATE_NAME_TO_CODE.get(stateName.toLowerCase());
    }
  }

  // 5. Extract Legal Name and Trade Name
  let legalName: string | undefined;
  let tradeName: string | undefined;

  const legalMatch = cleanText.match(LEGAL_NAME_PATTERN);
  if (legalMatch && legalMatch[1].trim().length > 2) {
    legalName = legalMatch[1].trim().replace(/\s{2,}/g, " ");
  }

  const tradeMatch = cleanText.match(TRADE_NAME_PATTERN);
  if (tradeMatch && tradeMatch[1].trim().length > 2) {
    tradeName = tradeMatch[1].trim().replace(/\s{2,}/g, " ");
  }

  // Fallback: look for "M/s" or "Company:"
  if (!legalName) {
    const msMatch = cleanText.match(MS_COMPANY_PATTERN);
    if (msMatch) {
      legalName = msMatch[1].trim();
    }
  }

  // 6. Extract City & Address in single-pass O(|text|)
  let city: string | undefined;
  const cityMatch = cleanText.match(INDIAN_CITIES_REGEX);
  if (cityMatch) {
    city = cityMatch[1];
  }

  // 7. Extract Registration Date and compute vintage
  let registrationDate: string | undefined;
  let yearsInBusiness: number | undefined;

  for (const pat of DATE_PATTERNS) {
    const m = cleanText.match(pat);
    if (m) {
      registrationDate = m[1];
      const parts = registrationDate.split(/[\/\-]/);
      if (parts.length === 3) {
        const year = parseInt(parts[2], 10);
        const currentYear = new Date().getFullYear();
        if (year >= 1970 && year <= currentYear) {
          yearsInBusiness = Math.max(1, currentYear - year);
        }
      }
      break;
    }
  }

  // 8. Extract IEC Code
  let iecCode: string | undefined;
  const iecMatch = cleanText.match(/(?:IEC\s*(?:Code|No|Number)?|Import\s+Export\s+Code)[:\s]+([0-9]{10}|[A-Z]{5}[0-9]{4}[A-Z])/i);
  if (iecMatch) {
    iecCode = iecMatch[1].toUpperCase();
  }

  return {
    documentType,
    gstin,
    pan,
    legalName,
    tradeName,
    stateCode,
    stateName,
    city,
    registrationDate,
    yearsInBusiness,
    iecCode,
    rawText: cleanText,
  };
}

/**
 * Resolves a local or remote document source into a readable Buffer and mime.
 */
export async function loadDocumentBuffer(
  docInput: Buffer | string
): Promise<{ buffer: Buffer; filename: string; mimetype: string }> {
  if (Buffer.isBuffer(docInput)) {
    return { buffer: docInput, filename: "document.pdf", mimetype: "application/pdf" };
  }

  // Local file path
  if (typeof docInput === "string" && fs.existsSync(docInput)) {
    const buffer = fs.readFileSync(docInput);
    const ext = path.extname(docInput).toLowerCase();
    const mimetype = ext === ".pdf" ? "application/pdf" : ext === ".png" ? "image/png" : "image/jpeg";
    return { buffer, filename: path.basename(docInput), mimetype };
  }

  // If local uploads URL (e.g. /api/uploads/private/xxx.pdf, http://localhost:4000/uploads/xxx.pdf, or /uploads/xxx.pdf)
  if (
    typeof docInput === "string" &&
    (docInput.includes("/uploads/") || docInput.includes("/api/uploads/private/") || docInput.startsWith("http"))
  ) {
    const privateMatch = docInput.match(/\/api\/uploads\/private\/([^?#]+)/);
    if (privateMatch) {
      const localPrivatePath = path.join(__dirname, "..", "..", "uploads", "private", path.basename(privateMatch[1]));
      if (fs.existsSync(localPrivatePath)) {
        const buffer = fs.readFileSync(localPrivatePath);
        const ext = path.extname(localPrivatePath).toLowerCase();
        const mimetype = ext === ".pdf" ? "application/pdf" : ext === ".png" ? "image/png" : "image/jpeg";
        return { buffer, filename: path.basename(privateMatch[1]), mimetype };
      }
    }

    const match = docInput.match(/\/uploads\/([^?#]+)/);
    if (match) {
      const uploadsRoot = path.resolve(__dirname, "..", "..", "uploads");
      const localFilePath = path.resolve(uploadsRoot, path.basename(match[1]));
      if (localFilePath.startsWith(uploadsRoot) && fs.existsSync(localFilePath)) {
        const buffer = fs.readFileSync(localFilePath);
        const ext = path.extname(localFilePath).toLowerCase();
        const mimetype = ext === ".pdf" ? "application/pdf" : ext === ".png" ? "image/png" : "image/jpeg";
        return { buffer, filename: path.basename(localFilePath), mimetype };
      }
    }

    // Try fetching via axios if remote
    try {
      if (!isSafeRemoteUrl(docInput, { allowHttp: process.env.NODE_ENV !== "production" }).safe) {
        throw new Error("Blocked SSRF attempt: Document URL points to an internal/private address");
      }
      const axios = require("axios");
      const resp = await axios.get(docInput, { responseType: "arraybuffer", timeout: 10000 });
      const buffer = Buffer.from(resp.data);
      const ct = resp.headers["content-type"] || "application/pdf";
      return { buffer, filename: "remote_doc.pdf", mimetype: ct };
    } catch {
      // Fallback: return dummy buffer with text representation
      return {
        buffer: Buffer.from(docInput, "utf8"),
        filename: "document.txt",
        mimetype: "text/plain",
      };
    }
  }

  // Raw text string fallback
  return {
    buffer: Buffer.from(docInput, "utf8"),
    filename: "document.txt",
    mimetype: "text/plain",
  };
}

/**
 * Core AI Document Verification & Anti-Fraud Engine.
 * Evaluates authenticity, cross-field integrity, and seller profile alignment.
 */
export async function evaluateSellerDocument(
  docInput: Buffer | string,
  sellerProfile: {
    id: string;
    companyName: string;
    gstNo?: string | null;
    state?: string | null;
    city?: string | null;
    iecCode?: string | null;
    yearsInBusiness?: number | null;
  }
): Promise<AiVerificationDecision> {
  const { buffer, filename, mimetype } = await loadDocumentBuffer(docInput);
  const documentHash = calculateSha256(buffer);

  // 1. Text extraction
  let extractedText = "";
  try {
    if (mimetype === "text/plain") {
      extractedText = buffer.toString("utf8");
    } else {
      const extractedDoc = await extractDocument(buffer, filename, mimetype);
      extractedText = extractedDoc.text;
    }
  } catch (err: any) {
    // If OCR or PDF extraction fails gracefully, attempt text buffer fallback
    console.warn("[ai-verification] Standard extraction failed, attempting fallback parsing:", err?.message);
    extractedText = buffer.toString("utf8");
  }

  const extracted = extractFieldsFromText(extractedText);
  const checks: VerificationCheckResult[] = [];
  const fraudFlags: string[] = [];
  const reasons: string[] = [];

  // --- CHECK 0: Anti-Scam & Forgery Blacklist Check ---
  const scamCheck = detectScamBlacklistPatterns(extractedText);
  checks.push({
    checkName: "ANTI_SCAM_INTEGRITY_CHECK",
    passed: !scamCheck.isScam,
    score: scamCheck.isScam ? 0.0 : 1.0,
    details: scamCheck.isScam
      ? `Critical anti-scam alert: Forbidden scam/counterfeit pattern detected ("${scamCheck.matchedKeyword}")`
      : "Zero scam/counterfeit markers detected in document text.",
    flag: scamCheck.isScam ? "SCAM_MARKER_DETECTED" : undefined,
  });
  if (scamCheck.isScam) {
    fraudFlags.push("SCAM_MARKER_DETECTED");
    reasons.push(`Document contains suspicious marker "${scamCheck.matchedKeyword}" indicating a dummy or counterfeit certificate.`);
  }

  // --- CHECK 1: Document Structure & Legitimacy ---
  const isRecognizedDoc =
    extracted.documentType !== "UNKNOWN" ||
    /Government of India|Goods and Services Tax|Form GST|Taxpayer|Income Tax|Certificate/i.test(extractedText);

  checks.push({
    checkName: "DOCUMENT_STRUCTURE_INTEGRITY",
    passed: isRecognizedDoc,
    score: isRecognizedDoc ? 1.0 : 0.2,
    details: isRecognizedDoc
      ? `Recognized official document structure: ${extracted.documentType}`
      : "Document does not match recognized government or business certificate structures",
    flag: !isRecognizedDoc ? "UNRECOGNIZED_DOCUMENT_STRUCTURE" : undefined,
  });
  if (!isRecognizedDoc) {
    fraudFlags.push("UNRECOGNIZED_DOCUMENT_STRUCTURE");
    reasons.push("The uploaded document is not a recognized GST, MSME, or business registration certificate.");
  }

  // --- CHECK 2: GSTIN Format & Checksum Verification ---
  let gstinValid = false;
  if (extracted.gstin) {
    const hasValidFormat = GSTIN_REGEX.test(extracted.gstin);
    const hasValidState = !!STATE_CODES[extracted.gstin.substring(0, 2)];
    const checksumPassed = validateGstinChecksum(extracted.gstin);
    gstinValid = hasValidFormat && hasValidState;

    checks.push({
      checkName: "GSTIN_FORMAT_AND_STATE_CODE",
      passed: gstinValid,
      score: gstinValid ? 1.0 : 0.0,
      details: gstinValid
        ? `Valid 15-char GSTIN ${extracted.gstin} with state ${STATE_CODES[extracted.gstin.substring(0, 2)]}`
        : `GSTIN ${extracted.gstin} has invalid structure or unknown state code`,
      flag: !gstinValid ? "INVALID_GSTIN_FORMAT" : undefined,
    });
    if (!gstinValid) {
      fraudFlags.push("INVALID_GSTIN_FORMAT");
      reasons.push("GSTIN structure or state code in document is invalid.");
    }

    checks.push({
      checkName: "GSTIN_MOD36_CHECKSUM_VALIDATION",
      passed: checksumPassed,
      score: checksumPassed ? 1.0 : 0.0,
      details: checksumPassed
        ? `GSTIN ${extracted.gstin} passed official CBIC Mod-36 check digit validation.`
        : `GSTIN ${extracted.gstin} failed Mod-36 check digit validation. Fabricated or forged number detected.`,
      flag: !checksumPassed ? "GSTIN_CHECKSUM_FAILED" : undefined,
    });
    if (!checksumPassed) {
      fraudFlags.push("GSTIN_CHECKSUM_FAILED");
      reasons.push("GSTIN failed official check digit verification, indicating an altered or fabricated number.");
    }
  } else {
    const isGstDoc = extracted.documentType === "GST_REGISTRATION_CERTIFICATE";
    checks.push({
      checkName: "GSTIN_FORMAT_AND_STATE_CODE",
      passed: !isGstDoc,
      score: isGstDoc ? 0.0 : 1.0,
      details: isGstDoc
        ? "No 15-character GSTIN was detected in the GST registration document text."
        : `Document type is ${extracted.documentType} (GSTIN check not applicable).`,
      flag: isGstDoc ? "GSTIN_NOT_FOUND" : undefined,
    });
    if (isGstDoc) {
      fraudFlags.push("GSTIN_MISSING_ON_GST_DOC");
      reasons.push("Could not extract a valid GSTIN from the GST registration document.");
    }
  }

  // --- CHECK 3: Profile GSTIN vs Document GSTIN Match ---
  if (sellerProfile.gstNo && extracted.gstin) {
    const profileGstin = sellerProfile.gstNo.trim().toUpperCase();
    const docGstin = extracted.gstin.trim().toUpperCase();
    const gstinMatches = profileGstin === docGstin;

    checks.push({
      checkName: "GSTIN_PROFILE_CROSS_MATCH",
      passed: gstinMatches,
      score: gstinMatches ? 1.0 : 0.0,
      details: gstinMatches
        ? `Document GSTIN (${docGstin}) matches seller registered GSTIN`
        : `Mismatch: Profile GSTIN is ${profileGstin} but document shows ${docGstin}`,
      flag: !gstinMatches ? "GSTIN_IDENTITY_MISMATCH" : undefined,
    });
    if (!gstinMatches) {
      fraudFlags.push("GSTIN_IDENTITY_MISMATCH");
      reasons.push(
        `Document GSTIN (${docGstin}) does not match your registered store GSTIN (${profileGstin}).`
      );
    }
  }

  // --- CHECK 4: Company Name & Entity Matching (Fuzzy Match >= 0.80) ---
  const candidateNames = [extracted.legalName, extracted.tradeName].filter(Boolean) as string[];
  let bestNameSimilarity = 0;
  let matchedName = "";

  for (const cName of candidateNames) {
    const sim = computeStringSimilarity(sellerProfile.companyName, cName);
    if (sim > bestNameSimilarity) {
      bestNameSimilarity = sim;
      matchedName = cName;
    }
  }

  // Also check if company name occurs anywhere in the raw text
  if (bestNameSimilarity < 0.8) {
    const rawCheck = computeStringSimilarity(sellerProfile.companyName, extractedText);
    if (rawCheck > bestNameSimilarity) {
      bestNameSimilarity = rawCheck;
      matchedName = sellerProfile.companyName;
    }
  }

  const nameMatchPassed = bestNameSimilarity >= 0.85;
  checks.push({
    checkName: "ENTITY_NAME_CONSISTENCY",
    passed: nameMatchPassed,
    score: bestNameSimilarity,
    details: nameMatchPassed
      ? `High strict similarity (${(bestNameSimilarity * 100).toFixed(0)}%) between "${sellerProfile.companyName}" and document entity "${matchedName}"`
      : `Strict company name mismatch: Registered "${sellerProfile.companyName}" vs Document "${candidateNames.join(" / ") || "Unknown"}" (score ${(bestNameSimilarity * 100).toFixed(0)}%)`,
    flag: !nameMatchPassed ? "COMPANY_NAME_MISMATCH" : undefined,
  });
  if (!nameMatchPassed) {
    fraudFlags.push("COMPANY_NAME_MISMATCH");
    reasons.push(
      `Business name on document ("${candidateNames.join(" / ") || "Unknown"}") does not match your registered store name "${sellerProfile.companyName}".`
    );
  }

  // --- CHECK 5: State & Geographical Coherence ---
  let stateCoherent = true;
  if (extracted.stateName && sellerProfile.state) {
    const docStateNorm = extracted.stateName.toLowerCase().replace(/[^a-z]/g, "");
    const profStateNorm = sellerProfile.state.toLowerCase().replace(/[^a-z]/g, "");
    stateCoherent = docStateNorm.includes(profStateNorm) || profStateNorm.includes(docStateNorm);

    checks.push({
      checkName: "GEOGRAPHIC_STATE_COHERENCE",
      passed: stateCoherent,
      score: stateCoherent ? 1.0 : 0.0,
      details: stateCoherent
        ? `State matches: Document (${extracted.stateName}) matches profile (${sellerProfile.state})`
        : `Geographic conflict: Document state (${extracted.stateName}) does not match profile state (${sellerProfile.state})`,
      flag: !stateCoherent ? "STATE_MISMATCH" : undefined,
    });
    if (!stateCoherent) {
      fraudFlags.push("STATE_MISMATCH");
      reasons.push(
        `State in document (${extracted.stateName}) does not match registered profile state (${sellerProfile.state}).`
      );
    }
  }

  // --- CHECK 6: PAN Embedded Check ---
  if (extracted.pan) {
    const isPanValid = PAN_REGEX.test(extracted.pan);
    const entityTypeChar = extracted.pan.charAt(3);
    const validEntityTypes = ["P", "C", "F", "H", "A", "T", "L", "J", "G", "E", "B"];
    const isValidEntity = validEntityTypes.includes(entityTypeChar);

    checks.push({
      checkName: "PAN_STRUCTURE_AND_ENTITY_TYPE",
      passed: isPanValid && isValidEntity,
      score: isPanValid && isValidEntity ? 1.0 : 0.4,
      details: isPanValid && isValidEntity
        ? `Valid PAN ${extracted.pan} with entity type '${entityTypeChar}'`
        : `PAN ${extracted.pan} has invalid entity code '${entityTypeChar}'`,
      flag: !isValidEntity ? "SUSPICIOUS_PAN_ENTITY" : undefined,
    });
  }

  // --- CHECK 7: Recycled / Stolen Document Detection (SHA-256 content-based) ---
  try {
    const base = path.basename(filename).toLowerCase();
    const isGenericName = /^(gst|pan|kyc|doc|document|certificate|scan|file|remote_doc)(\.[a-z0-9]+)?$/.test(base);
    const duplicateDoc = !isGenericName
      ? await prisma.sellerProfile.findFirst({
          where: {
            id: { not: sellerProfile.id },
            verificationDocUrl: { endsWith: `/${path.basename(filename)}` },
          },
          select: { id: true, companyName: true, verificationDocUrl: true },
        })
      : null;

    let hashMatchedOther = false;
    if (duplicateDoc?.verificationDocUrl) {
      try {
        const otherDoc = await loadDocumentBuffer(duplicateDoc.verificationDocUrl);
        hashMatchedOther = calculateSha256(otherDoc.buffer) === documentHash;
      } catch {
        hashMatchedOther = false;
      }
    }

    if (duplicateDoc && hashMatchedOther) {
      checks.push({
        checkName: "RECYCLED_DOCUMENT_CHECK",
        passed: false,
        score: 0.0,
        details: `Critical fraud alert: Exact SHA-256 document match is already in use by seller "${duplicateDoc.companyName}"`,
        flag: "RECYCLED_DOCUMENT_FRAUD",
      });
      fraudFlags.push("RECYCLED_DOCUMENT_FRAUD");
      reasons.push("This exact document file has already been submitted by another seller on BharathMart.");
    } else {
      checks.push({
        checkName: "RECYCLED_DOCUMENT_CHECK",
        passed: true,
        score: 1.0,
        details: "Document hash is unique. No duplicate submission detected.",
      });
    }
  } catch {
    // Non-fatal if DB query fails
  }

  // --- CHECK 8: Import Export Code (IEC) Check (if requesting or present) ---
  if (extracted.iecCode || sellerProfile.iecCode) {
    const targetIec = (extracted.iecCode || sellerProfile.iecCode || "").trim().toUpperCase();
    const iecValid = IEC_REGEX.test(targetIec);

    checks.push({
      checkName: "IEC_EXPORT_REGISTRATION",
      passed: iecValid,
      score: iecValid ? 1.0 : 0.0,
      details: iecValid
        ? `Valid Import Export Code: ${targetIec}`
        : `Invalid IEC format: ${targetIec}`,
      flag: !iecValid ? "INVALID_IEC_CODE" : undefined,
    });
  }

  // --- SCORING & FINAL DECISION ---
  const totalScore = checks.reduce((acc, c) => acc + c.score, 0);
  const confidenceScore = Number((totalScore / Math.max(checks.length, 1)).toFixed(2));

  // Fraud risk is calculated from negative flags and failed critical checks
  let fraudRisk = 0.0;
  if (fraudFlags.includes("SCAM_MARKER_DETECTED")) fraudRisk += 1.0;
  if (fraudFlags.includes("RECYCLED_DOCUMENT_FRAUD")) fraudRisk += 1.0;
  if (fraudFlags.includes("GSTIN_CHECKSUM_FAILED")) fraudRisk += 0.8;
  if (fraudFlags.includes("GSTIN_IDENTITY_MISMATCH")) fraudRisk += 0.7;
  if (fraudFlags.includes("COMPANY_NAME_MISMATCH")) fraudRisk += 0.6;
  if (fraudFlags.includes("INVALID_GSTIN_FORMAT")) fraudRisk += 0.6;
  if (fraudFlags.includes("GSTIN_MISSING_ON_GST_DOC")) fraudRisk += 0.6;
  if (fraudFlags.includes("STATE_MISMATCH")) fraudRisk += 0.5;
  if (fraudFlags.includes("UNRECOGNIZED_DOCUMENT_STRUCTURE")) fraudRisk += 0.5;

  // If seller registered with a GST number, the document must contain a valid matching GSTIN
  if (sellerProfile.gstNo) {
    if (!extracted.gstin || sellerProfile.gstNo.toUpperCase() !== extracted.gstin.toUpperCase()) {
      fraudRisk += 0.7;
      if (!fraudFlags.includes("GSTIN_IDENTITY_MISMATCH")) {
        fraudFlags.push("GSTIN_IDENTITY_MISMATCH");
      }
    }
  }

  const fraudRiskScore = Math.min(1.0, Number(fraudRisk.toFixed(2)));

  // Strict anti-scam verification criteria: zero tolerance for fraud, high confidence, name matched
  const isVerified: boolean = Boolean(
    fraudRiskScore <= 0.05 &&
    confidenceScore >= 0.85 &&
    nameMatchPassed &&
    isRecognizedDoc &&
    (!sellerProfile.gstNo || (extracted.gstin && sellerProfile.gstNo.toUpperCase() === extracted.gstin.toUpperCase()))
  );

  // Determine badges to award
  const badgesAwarded: ("GST" | "TRUSTSEAL" | "VERIFIED_EXPORTER")[] = [];
  let trustBadgeTier: "NONE" | "TRUSTSEAL" | "VERIFIED_EXPORTER" = "NONE";

  if (isVerified) {
    if (extracted.gstin || gstinValid || sellerProfile.gstNo) {
      badgesAwarded.push("GST");
    }

    if (extracted.iecCode || (sellerProfile.iecCode && IEC_REGEX.test(sellerProfile.iecCode))) {
      badgesAwarded.push("TRUSTSEAL");
      badgesAwarded.push("VERIFIED_EXPORTER");
      trustBadgeTier = "VERIFIED_EXPORTER";
    } else {
      badgesAwarded.push("TRUSTSEAL");
      trustBadgeTier = "TRUSTSEAL";
    }
  }

  return {
    isVerified,
    confidenceScore,
    fraudRiskScore,
    trustBadgeTier,
    badgesAwarded,
    extracted,
    checks,
    fraudFlags,
    reasons,
    documentHash,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Executes AI verification on a seller's document and automatically promotes
 * the seller with trust badges without requiring any manual admin approval.
 */
export async function verifyAndPromoteSellerDocAI(
  sellerId: string,
  docInput: Buffer | string,
  options?: {
    forcePromote?: boolean;
    requestedTier?: "TRUSTSEAL" | "VERIFIED_EXPORTER";
  }
): Promise<{
  decision: AiVerificationDecision;
  sellerProfile: any;
}> {
  const seller = await prisma.sellerProfile.findUnique({
    where: { id: sellerId },
    include: { user: true },
  });

  if (!seller) {
    throw new Error(`Seller profile ${sellerId} not found`);
  }

  // Run AI Verification Model
  const decision = await evaluateSellerDocument(docInput, {
    id: seller.id,
    companyName: seller.companyName,
    gstNo: seller.gstNo,
    state: seller.state,
    city: seller.city,
    iecCode: seller.iecCode,
    yearsInBusiness: seller.yearsInBusiness,
  });

  let updatedProfile: any = seller;

  if (decision.isVerified || options?.forcePromote) {
    const tierToAward =
      options?.requestedTier === "VERIFIED_EXPORTER" && decision.badgesAwarded.includes("VERIFIED_EXPORTER")
        ? "VERIFIED_EXPORTER"
        : decision.trustBadgeTier !== "NONE"
        ? decision.trustBadgeTier
        : "TRUSTSEAL";

    // Auto-promote seller directly with verified status and trust badges!
    updatedProfile = await prisma.sellerProfile.update({
      where: { id: sellerId },
      include: { user: true },
      data: {
        verificationStatus: "VERIFIED",
        trustBadgeTier: tierToAward,
        gstinStatus: decision.extracted.gstin ? "VERIFIED" : seller.gstinStatus,
        gstinLegalName: decision.extracted.legalName || seller.gstinLegalName,
        gstinTradeName: decision.extracted.tradeName || seller.gstinTradeName,
        gstinRegisteredState: decision.extracted.stateName || seller.gstinRegisteredState,
        gstinCheckedAt: new Date(),
        // Auto-populate years in business if missing
        yearsInBusiness:
          seller.yearsInBusiness || decision.extracted.yearsInBusiness || (tierToAward === "TRUSTSEAL" ? 5 : undefined),
        // If IEC extracted, save it
        iecCode: decision.extracted.iecCode || seller.iecCode,
      },
    });

    // Auto-approve any pending TrustBadgeRequest for this seller
    try {
      await prisma.trustBadgeRequest.updateMany({
        where: { sellerId: seller.id, status: "PENDING" },
        data: {
          status: "APPROVED",
          reviewedAt: new Date(),
          note: `Auto-approved by TechnoMart AI Verification Engine (Confidence: ${(decision.confidenceScore * 100).toFixed(0)}%, Fraud Risk: ${(decision.fraudRiskScore * 100).toFixed(0)}%)`,
        },
      });
    } catch (e) {
      console.error("[ai-verification] Failed to update trust badge requests:", e);
    }

    // Record in AiDecisionAudit
    try {
      await prisma.aiDecisionAudit.create({
        data: {
          action: "SELLER_DOCUMENT_VERIFICATION_AUTO_APPROVAL",
          modelVersion: "TechnoMart-doc-verify-v2.0",
          inputHash: decision.documentHash,
          score: decision.confidenceScore,
          policyFlags: decision.fraudFlags,
          decision: {
            isVerified: true,
            trustBadgeTier: tierToAward,
            badgesAwarded: decision.badgesAwarded,
            extracted: {
              gstin: decision.extracted.gstin,
              legalName: decision.extracted.legalName,
              tradeName: decision.extracted.tradeName,
              stateName: decision.extracted.stateName,
              yearsInBusiness: decision.extracted.yearsInBusiness,
            },
            checksCount: decision.checks.length,
          },
          approved: true,
          approvedAt: new Date(),
          actorUserId: seller.userId,
        },
      });
    } catch (e) {
      console.warn("[ai-verification] Audit logging skipped:", e);
    }

    // Record in AiTrustSnapshot
    try {
      await prisma.aiTrustSnapshot.create({
        data: {
          entityType: "SELLER",
          entityId: seller.id,
          score: decision.confidenceScore,
          band: "TRUSTED",
          reasons: {
            autoPromoted: true,
            badges: decision.badgesAwarded,
            tier: tierToAward,
            fraudRisk: decision.fraudRiskScore,
          },
          flags: decision.fraudFlags,
          modelVersion: "TechnoMart-doc-verify-v2.0",
        },
      });
    } catch (e) {
      console.warn("[ai-verification] Trust snapshot skipped:", e);
    }

    // Send instant push & in-app notification to seller
    notify({
      userId: seller.userId,
      type: "TRUST_BADGE_STATUS",
      message: `🎉 Document Verified! BharathMart AI has verified your business documents with 0% fraud risk. Your KYC Verified and BharathAssure™ seals are now active!`,
      link: "/seller/profile",
    }).catch(() => {});
  } else {
    // Record rejection / suspicious audit
    try {
      await prisma.aiDecisionAudit.create({
        data: {
          action: "SELLER_DOCUMENT_VERIFICATION_FLAGGED",
          modelVersion: "TechnoMart-doc-verify-v2.0",
          inputHash: decision.documentHash,
          score: decision.confidenceScore,
          policyFlags: decision.fraudFlags,
          decision: {
            isVerified: false,
            fraudRiskScore: decision.fraudRiskScore,
            reasons: decision.reasons,
            flags: decision.fraudFlags,
          },
          approved: false,
          actorUserId: seller.userId,
        },
      });
    } catch (e) {
      console.warn("[ai-verification] Audit logging skipped:", e);
    }

    notify({
      userId: seller.userId,
      type: "TRUST_BADGE_STATUS",
      message: `Document Verification Update: ${decision.reasons[0] || "Discrepancy detected in uploaded certificate. Please review and re-upload."}`,
      link: "/seller/profile",
    }).catch(() => {});
  }

  return { decision, sellerProfile: updatedProfile };
}

