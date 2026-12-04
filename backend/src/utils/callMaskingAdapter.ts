// Click-to-call number masking — gap-analysis item "Click-to-call with
// phone-number masking" (only WhatsApp-click analytics existed before this).
//
// The point of masking is that the seller's real phone number never leaves
// this file: callers pass it in, get back a masked/virtual number to show
// the buyer instead, and the real number is never logged, stored on the
// response, or sent to the client. Selected by CALL_MASKING_PROVIDER, same
// env-var-switch pattern as emailAdapter.ts/paymentAdapter.ts.
//
// Leave CALL_MASKING_PROVIDER unset (default "console") for local dev/demo —
// this logs the mapping server-side and returns a deterministic fake
// virtual number, good enough to build/test the UI against without a paid
// telephony account. Set to "exotel" for a real provider once you have an
// Exotel account with Call Mapping / number masking enabled (India-focused,
// this is the same category of service IndiaMART itself uses for this
// feature) — see https://exotel.com or a similar CPaaS provider for setup.

const provider = process.env.CALL_MASKING_PROVIDER || "console";

export function getCallMaskingProvider(): string {
  return provider;
}

export interface MaskedNumberResult {
  maskedNumber: string;
  provider: string;
}

// realPhone is the seller's actual number (never returned to the caller of
// this function's caller — see analytics.routes.ts, which discards it after
// this call). sellerId is used only to key the mapping in mock mode / with
// the real provider's call-mapping API, not shown to the buyer either.
export async function getMaskedNumber(sellerId: string, realPhone: string): Promise<MaskedNumberResult> {
  switch (provider) {
    case "exotel": {
      const sid = process.env.EXOTEL_SID;
      const token = process.env.EXOTEL_TOKEN;
      const subdomain = process.env.EXOTEL_SUBDOMAIN || "api.exotel.com";
      const virtualNumber = process.env.EXOTEL_VIRTUAL_NUMBER;
      if (!sid || !token || !virtualNumber) {
        throw new Error(
          "CALL_MASKING_PROVIDER=exotel but EXOTEL_SID / EXOTEL_TOKEN / EXOTEL_VIRTUAL_NUMBER are not set in .env"
        );
      }
      // Exotel's Call Mapping API bridges the virtual number to realPhone
      // for a session, so a buyer dialing virtualNumber gets routed to the
      // seller without ever seeing realPhone. See Exotel's "Number Masking"
      // docs for the exact endpoint/params for your account plan.
      const res = await fetch(`https://${sid}:${token}@${subdomain}/v1/Accounts/${sid}/CallMapping`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          VirtualNumber: virtualNumber,
          Number1: realPhone,
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Exotel call-mapping request failed: ${res.status} ${body}`);
      }
      return { maskedNumber: virtualNumber, provider: "exotel" };
    }
    case "console":
    default: {
      const maskedNumber = mockMaskedNumberFor(sellerId);
      // eslint-disable-next-line no-console
      console.log(`[CALL_MASK] seller=${sellerId} -> masked=${maskedNumber} (dev mode: no real telephony call placed)`);
      return { maskedNumber, provider: "console" };
    }
  }
}

// Deterministic per-seller fake virtual number for local dev — NOT a real,
// dialable number. Same seller always gets the same masked number within
// a session so the UI/analytics behave consistently, without ever deriving
// it from (or exposing) the seller's real phone.
function mockMaskedNumberFor(sellerId: string): string {
  let hash = 0;
  for (let i = 0; i < sellerId.length; i++) {
    hash = (hash * 31 + sellerId.charCodeAt(i)) >>> 0;
  }
  const suffix = String(hash % 1000000).padStart(6, "0");
  return `080-6890-${suffix.slice(0, 4)}`;
}
