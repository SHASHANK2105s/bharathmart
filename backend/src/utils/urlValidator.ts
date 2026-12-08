import dns from "dns/promises";
import net from "net";
import { URL } from "url";

/**
 * Enterprise SSRF (Server-Side Request Forgery) & URL Safety Guard
 * Validates outgoing URLs statically and via DNS resolution to block internal network
 * services, loopback interfaces, IPv4-mapped IPv6 bypasses, cloud metadata endpoints,
 * and internal Docker/Kubernetes service hostnames.
 */

const PRIVATE_IP_PATTERNS = [
  /^127\./, // Loopback 127.0.0.0/8
  /^10\./, // Private 10.0.0.0/8
  /^172\.(1[6-9]|2[0-9]|3[0-1])\./, // Private 172.16.0.0/12
  /^192\.168\./, // Private 192.168.0.0/16
  /^169\.254\./, // Link-local / Cloud metadata 169.254.0.0/16
  /^0\./, // Current network 0.0.0.0/8
  /^100\.(6[4-9]|[7-9][0-9]|1[0-1][0-9]|12[0-7])\./, // Carrier-grade NAT 100.64.0.0/10
  /^192\.0\.0\./, // IETF Protocol Assignments
  /^198\.1[89]\./, // Benchmarking 198.18.0.0/15
  /^192\.0\.2\./, // TEST-NET-1
  /^198\.51\.100\./, // TEST-NET-2
  /^203\.0\.113\./, // TEST-NET-3
  /^(22[4-9]|23[0-9]|24[0-9]|25[0-5])\./, // Multicast / Reserved 224.0.0.0/4+
];

const BLOCKED_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "127.0.0.1",
  "::1",
  "[::1]",
  "0.0.0.0",
  "metadata.google.internal",
  "metadata",
  "instance-data",
  // Compose / Kubernetes internal service names
  "postgres",
  "redis",
  "clamav",
  "backend",
  "frontend",
  "ai-recommendation",
  "ai-search",
  "ai-production",
  "ai-core",
]);

export interface UrlValidationResult {
  safe: boolean;
  reason?: string;
  sanitizedUrl?: string;
}

export function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 dotted form (e.g., ::ffff:127.0.0.1)
  if (ip.startsWith("::ffff:")) {
    const tail = ip.slice(7);
    if (net.isIPv4(tail)) {
      return isBlockedIp(tail);
    }
    // Handle IPv4-mapped IPv6 compact hex form (e.g., ::ffff:7f00:1)
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isBlockedIp(v4);
    }
    return true;
  }

  if (net.isIPv4(ip)) {
    return PRIVATE_IP_PATTERNS.some((pattern) => pattern.test(ip));
  }

  if (net.isIPv6(ip)) {
    const normalized = ip.split("%")[0];
    if (
      normalized === "::1" ||
      normalized === "::" ||
      normalized.startsWith("fe8") ||
      normalized.startsWith("fe9") ||
      normalized.startsWith("fea") ||
      normalized.startsWith("feb") ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("ff")
    ) {
      return true;
    }
    return false;
  }

  return true;
}

export function isSafeRemoteUrl(
  rawUrl: string,
  options: { allowHttp?: boolean } = {}
): UrlValidationResult {
  if (!rawUrl || typeof rawUrl !== "string") {
    return { safe: false, reason: "URL must be a non-empty string" };
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length > 2048) {
    return { safe: false, reason: "URL exceeds maximum allowed length (2048 characters)" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { safe: false, reason: "Invalid URL syntax" };
  }

  const isHttps = parsed.protocol === "https:";
  const isHttp = parsed.protocol === "http:";
  if (!isHttps && !isHttp) {
    return {
      safe: false,
      reason: `Unsupported protocol '${parsed.protocol}'. Only HTTPS (and HTTP where enabled) is allowed.`,
    };
  }

  if (process.env.NODE_ENV === "production" && !isHttps && !options.allowHttp) {
    return {
      safe: false,
      reason: "Insecure HTTP is rejected in production. Please use HTTPS.",
    };
  }

  if (parsed.username || parsed.password) {
    return { safe: false, reason: "URLs containing embedded userinfo/credentials are rejected" };
  }

  const hostname = parsed.hostname.toLowerCase().trim().replace(/\.$/, "");
  if (!hostname) {
    return { safe: false, reason: "URL hostname is empty" };
  }

  if (BLOCKED_HOSTS.has(hostname) || hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname.endsWith(".localhost")) {
    return {
      safe: false,
      reason: `Access to internal host '${hostname}' is strictly prohibited.`,
    };
  }

  // Reject decimal/octal/hex single-integer or non-canonical IP literals (e.g., 2130706433, 0x7f000001)
  if (/^\d+$/.test(hostname) || /^0x[0-9a-f]+$/i.test(hostname)) {
    return { safe: false, reason: "Numeric/hex integer IP hosts are rejected" };
  }

  const unbracketed = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(unbracketed) && isBlockedIp(unbracketed)) {
    return {
      safe: false,
      reason: `Access to private or loopback IP '${hostname}' is strictly prohibited.`,
    };
  }

  return { safe: true, sanitizedUrl: parsed.toString() };
}

/**
 * Full async SSRF validator including DNS resolution against internal/metadata CIDRs.
 */
export async function isSafeRemoteUrlAsync(
  rawUrl: string,
  options: { allowHttp?: boolean } = {}
): Promise<UrlValidationResult> {
  const staticCheck = isSafeRemoteUrl(rawUrl, options);
  if (!staticCheck.safe || !staticCheck.sanitizedUrl) return staticCheck;

  const parsed = new URL(staticCheck.sanitizedUrl);
  const hostname = parsed.hostname.toLowerCase().trim().replace(/^\[|\]$/g, "");

  if (net.isIP(hostname)) {
    return isBlockedIp(hostname)
      ? { safe: false, reason: `Access to private IP '${hostname}' is prohibited.` }
      : staticCheck;
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      return { safe: false, reason: `Hostname '${hostname}' failed DNS resolution.` };
    }
    for (const rec of records) {
      if (isBlockedIp(rec.address)) {
        return { safe: false, reason: `Hostname '${hostname}' resolves to private/internal IP '${rec.address}'.` };
      }
    }
    return staticCheck;
  } catch {
    return { safe: false, reason: `Hostname '${hostname}' could not be resolved safely.` };
  }
}

/**
 * Shared validator for buyer/seller media/document URLs:
 * allows server-hosted `/uploads/...` paths (without traversal) or valid http(s) URLs.
 */
export function isSafeMediaOrUploadUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (trimmed.startsWith("/uploads/") || trimmed.startsWith("/api/uploads/private/")) {
    return !trimmed.includes("..") && !/[\r\n\0]/.test(trimmed);
  }
  return isSafeRemoteUrl(trimmed, { allowHttp: true }).safe;
}
