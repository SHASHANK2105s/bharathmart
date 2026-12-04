export type UpiAppId =
  | "gpay"
  | "phonepe"
  | "paytm"
  | "bhim"
  | "amazonpay"
  | "cred"
  | "whatsapp"
  | "other";

export interface UpiAppOption {
  id: UpiAppId;
  name: string;
  shortName: string;
  badgeText: string;
  bgClass: string;
  textClass: string;
  accentHex: string;
  tagline: string;
  handles: string[];
}

export const UPI_APP_OPTIONS: UpiAppOption[] = [
  {
    id: "gpay",
    name: "Google Pay",
    shortName: "GPay",
    badgeText: "G",
    bgClass: "bg-blue-600",
    textClass: "text-white",
    accentHex: "#1A73E8",
    tagline: "GPay UPI",
    handles: ["okicici", "okaxis", "oksbi", "okhdfcbank"],
  },
  {
    id: "phonepe",
    name: "PhonePe",
    shortName: "PhonePe",
    badgeText: "Pe",
    bgClass: "bg-purple-700",
    textClass: "text-white",
    accentHex: "#5F259F",
    tagline: "PhonePe UPI",
    handles: ["ybl", "ibl", "axl"],
  },
  {
    id: "paytm",
    name: "Paytm",
    shortName: "Paytm",
    badgeText: "Py",
    bgClass: "bg-sky-500",
    textClass: "text-white",
    accentHex: "#00BAF2",
    tagline: "Paytm UPI",
    handles: ["paytm", "ptsbi", "pthdfc", "ptaxis", "ptyes"],
  },
  {
    id: "bhim",
    name: "BHIM UPI",
    shortName: "BHIM",
    badgeText: "BH",
    bgClass: "bg-teal-700",
    textClass: "text-white",
    accentHex: "#00695C",
    tagline: "NPCI BHIM",
    handles: ["upi"],
  },
  {
    id: "amazonpay",
    name: "Amazon Pay",
    shortName: "Amazon Pay",
    badgeText: "a",
    bgClass: "bg-amber-500",
    textClass: "text-slate-950",
    accentHex: "#FF9900",
    tagline: "Amazon Pay UPI",
    handles: ["apl", "yapl", "rapl"],
  },
  {
    id: "cred",
    name: "CRED Pay",
    shortName: "CRED",
    badgeText: "CR",
    bgClass: "bg-zinc-900",
    textClass: "text-white",
    accentHex: "#111827",
    tagline: "CRED UPI",
    handles: ["axisb"],
  },
  {
    id: "whatsapp",
    name: "WhatsApp Pay",
    shortName: "WhatsApp",
    badgeText: "WA",
    bgClass: "bg-green-600",
    textClass: "text-white",
    accentHex: "#25D366",
    tagline: "WhatsApp UPI",
    handles: ["waicici", "waaxis", "wahdfcbank", "wasbi"],
  },
  {
    id: "other",
    name: "Other UPI Apps",
    shortName: "All UPI",
    badgeText: "UPI",
    bgClass: "bg-emerald-600",
    textClass: "text-white",
    accentHex: "#059669",
    tagline: "Navi, Slice, YONO, iMobile",
    handles: [],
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

export function getUpiAppMeta(id?: string | null): UpiAppOption {
  return UPI_APP_OPTIONS.find((a) => a.id === id) || UPI_APP_OPTIONS[UPI_APP_OPTIONS.length - 1];
}

export function detectUpiAppFromVpa(vpa?: string | null): UpiAppOption {
  const handle = (vpa || "").split("@")[1]?.toLowerCase() || "";
  if (!handle) return getUpiAppMeta("other");
  return UPI_APP_OPTIONS.find((app) => app.handles.includes(handle)) || getUpiAppMeta("other");
}

export function isLikelyMobileDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}
