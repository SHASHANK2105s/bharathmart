// Canonical UPI app catalog, NPCI VPA validation, PSP handle recognition,
// and deep-link URI builder (Prisma-free so unit tests can import it directly).

export type UpiAppId =
  | "gpay"
  | "phonepe"
  | "paytm"
  | "bhim"
  | "amazonpay"
  | "cred"
  | "whatsapp"
  | "other";

export interface UpiAppMeta {
  id: UpiAppId;
  name: string;
  shortName: string;
  scheme: string;
  iosScheme?: string;
  handles: string[];
  accentColor: string;
  tagline: string;
}

export const UPI_APPS: UpiAppMeta[] = [
  {
    id: "gpay",
    name: "Google Pay",
    shortName: "GPay",
    scheme: "tez://upi/pay",
    iosScheme: "gpay://upi/pay",
    handles: ["okicici", "okaxis", "oksbi", "okhdfcbank"],
    accentColor: "#1A73E8",
    tagline: "Instant via Google Pay",
  },
  {
    id: "phonepe",
    name: "PhonePe",
    shortName: "PhonePe",
    scheme: "phonepe://pay",
    handles: ["ybl", "ibl", "axl"],
    accentColor: "#5F259F",
    tagline: "Pay with PhonePe",
  },
  {
    id: "paytm",
    name: "Paytm UPI",
    shortName: "Paytm",
    scheme: "paytmmp://pay",
    handles: ["paytm", "ptsbi", "pthdfc", "ptaxis", "ptyes"],
    accentColor: "#00BAF2",
    tagline: "Paytm Wallet & UPI",
  },
  {
    id: "bhim",
    name: "BHIM UPI",
    shortName: "BHIM",
    scheme: "bhim://pay",
    handles: ["upi"],
    accentColor: "#00695C",
    tagline: "NPCI Official BHIM",
  },
  {
    id: "amazonpay",
    name: "Amazon Pay UPI",
    shortName: "Amazon Pay",
    scheme: "upi://pay",
    handles: ["apl", "yapl", "rapl"],
    accentColor: "#FF9900",
    tagline: "Amazon Pay Balance & UPI",
  },
  {
    id: "cred",
    name: "CRED Pay",
    shortName: "CRED",
    scheme: "credpay://upi/pay",
    handles: ["axisb"],
    accentColor: "#111827",
    tagline: "Pay via CRED UPI",
  },
  {
    id: "whatsapp",
    name: "WhatsApp Pay",
    shortName: "WhatsApp",
    scheme: "upi://pay",
    handles: ["waicici", "waaxis", "wahdfcbank", "wasbi"],
    accentColor: "#25D366",
    tagline: "Pay inside WhatsApp",
  },
  {
    id: "other",
    name: "Other UPI Apps",
    shortName: "All UPI",
    scheme: "upi://pay",
    handles: ["icici", "hdfcbank", "sbi", "axisbank", "kotak", "indus", "federal", "barodampay", "idfcbank", "superyes", "naviaxis", "fam", "slice", "jupiteraxis"],
    accentColor: "#059669",
    tagline: "Navi, Slice, iMobile, YONO & more",
  },
];

export const POPULAR_UPI_HANDLES = [
  "@okicici",
  "@okaxis",
  "@oksbi",
  "@ybl",
  "@ibl",
  "@paytm",
  "@axl",
  "@upi",
  "@apl",
];

const HANDLE_DIRECTORY: Record<string, { appId: UpiAppId; appName: string; bankName: string }> = {
  okicici: { appId: "gpay", appName: "Google Pay", bankName: "ICICI Bank" },
  okaxis: { appId: "gpay", appName: "Google Pay", bankName: "Axis Bank" },
  oksbi: { appId: "gpay", appName: "Google Pay", bankName: "State Bank of India" },
  okhdfcbank: { appId: "gpay", appName: "Google Pay", bankName: "HDFC Bank" },
  ybl: { appId: "phonepe", appName: "PhonePe", bankName: "Yes Bank" },
  ibl: { appId: "phonepe", appName: "PhonePe", bankName: "ICICI Bank" },
  axl: { appId: "phonepe", appName: "PhonePe", bankName: "Axis Bank" },
  paytm: { appId: "paytm", appName: "Paytm", bankName: "Paytm Payments Bank" },
  ptsbi: { appId: "paytm", appName: "Paytm", bankName: "State Bank of India" },
  pthdfc: { appId: "paytm", appName: "Paytm", bankName: "HDFC Bank" },
  ptaxis: { appId: "paytm", appName: "Paytm", bankName: "Axis Bank" },
  ptyes: { appId: "paytm", appName: "Paytm", bankName: "Yes Bank" },
  upi: { appId: "bhim", appName: "BHIM UPI", bankName: "NPCI" },
  apl: { appId: "amazonpay", appName: "Amazon Pay UPI", bankName: "Axis Bank" },
  yapl: { appId: "amazonpay", appName: "Amazon Pay UPI", bankName: "Yes Bank" },
  rapl: { appId: "amazonpay", appName: "Amazon Pay UPI", bankName: "RBL Bank" },
  axisb: { appId: "cred", appName: "CRED Pay", bankName: "Axis Bank" },
  waicici: { appId: "whatsapp", appName: "WhatsApp Pay", bankName: "ICICI Bank" },
  waaxis: { appId: "whatsapp", appName: "WhatsApp Pay", bankName: "Axis Bank" },
  wahdfcbank: { appId: "whatsapp", appName: "WhatsApp Pay", bankName: "HDFC Bank" },
  wasbi: { appId: "whatsapp", appName: "WhatsApp Pay", bankName: "State Bank of India" },
  icici: { appId: "other", appName: "iMobile Pay", bankName: "ICICI Bank" },
  hdfcbank: { appId: "other", appName: "HDFC PayZapp", bankName: "HDFC Bank" },
  sbi: { appId: "other", appName: "YONO SBI", bankName: "State Bank of India" },
  axisbank: { appId: "other", appName: "Axis Mobile", bankName: "Axis Bank" },
  kotak: { appId: "other", appName: "Kotak 811", bankName: "Kotak Mahindra Bank" },
  indus: { appId: "other", appName: "IndusMobile", bankName: "IndusInd Bank" },
  federal: { appId: "other", appName: "FedMobile", bankName: "Federal Bank" },
  barodampay: { appId: "other", appName: "bob World", bankName: "Bank of Baroda" },
  idfcbank: { appId: "other", appName: "IDFC FIRST", bankName: "IDFC First Bank" },
  cnrb: { appId: "other", appName: "Canara ai1", bankName: "Canara Bank" },
  aubank: { appId: "other", appName: "AU 0101", bankName: "AU Small Finance Bank" },
  jupiteraxis: { appId: "other", appName: "Jupiter", bankName: "Axis Bank" },
  slice: { appId: "other", appName: "Slice UPI", bankName: "North East SFB" },
  naviaxis: { appId: "other", appName: "Navi UPI", bankName: "Axis Bank" },
  fam: { appId: "other", appName: "FamPay", bankName: "IDFC First Bank" },
  superyes: { appId: "other", appName: "Super.money", bankName: "Yes Bank" },
  yesbank: { appId: "other", appName: "Yes Pay", bankName: "Yes Bank" },
};

const UPI_VPA_REGEX = /^[a-z0-9][a-z0-9._-]{0,254}[a-z0-9]@[a-z0-9]{2,64}$/;

export interface UpiVpaValidationResult {
  valid: boolean;
  normalizedVpa: string;
  username?: string;
  handle?: string;
  appId?: UpiAppId;
  appName?: string;
  bankName?: string;
  knownHandle?: boolean;
  error?: string;
}

export function validateUpiVpaSyntax(rawVpa: string): UpiVpaValidationResult {
  const normalized = (rawVpa || "").trim().toLowerCase();
  if (!normalized) {
    return { valid: false, normalizedVpa: "", error: "Enter your UPI ID (e.g. name@okicici)" };
  }
  if (normalized.includes("..") || !UPI_VPA_REGEX.test(normalized)) {
    return {
      valid: false,
      normalizedVpa: normalized,
      error: "Invalid UPI ID format. Example: yourname@okicici, 9876543210@ybl, or user@paytm",
    };
  }
  const [username, handle] = normalized.split("@");
  const known = HANDLE_DIRECTORY[handle];
  return {
    valid: true,
    normalizedVpa: normalized,
    username,
    handle,
    appId: known?.appId ?? "other",
    appName: known?.appName ?? "UPI Bank App",
    bankName: known?.bankName ?? handle.toUpperCase(),
    knownHandle: Boolean(known),
  };
}

export interface BuildUpiLinksInput {
  vpa: string;
  merchantName: string;
  amount: number;
  transactionRef?: string;
  note?: string;
  appId?: UpiAppId | string;
}

export interface UpiLinksResult {
  universalUri: string;
  intentUri: string;
  appLinks: Record<UpiAppId, string> & { gpayIos: string };
}

export function buildUpiLinks(input: BuildUpiLinksInput): UpiLinksResult {
  const formattedAmount = Math.max(0, Number(input.amount) || 0).toFixed(2);
  const params = new URLSearchParams({
    pa: input.vpa.trim(),
    pn: input.merchantName.trim() || "BharathMart Marketplace",
    am: formattedAmount,
    cu: "INR",
  });
  if (input.transactionRef) {
    params.set("tr", input.transactionRef.slice(0, 35));
  }
  if (input.note) {
    params.set("tn", input.note.slice(0, 50));
  }

  const qs = params.toString();
  const universalUri = `upi://pay?${qs}`;

  const appLinks: Record<UpiAppId, string> & { gpayIos: string } = {
    gpay: `tez://upi/pay?${qs}`,
    gpayIos: `gpay://upi/pay?${qs}`,
    phonepe: `phonepe://pay?${qs}`,
    paytm: `paytmmp://pay?${qs}`,
    bhim: `bhim://pay?${qs}`,
    amazonpay: universalUri,
    cred: `credpay://upi/pay?${qs}`,
    whatsapp: universalUri,
    other: universalUri,
  };

  const selectedKey = (input.appId || "other") as UpiAppId;
  const intentUri = appLinks[selectedKey] || universalUri;

  return {
    universalUri,
    intentUri,
    appLinks,
  };
}
