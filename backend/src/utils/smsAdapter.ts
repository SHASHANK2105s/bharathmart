// Multi-Gateway SMS Adapter for Real Cellular OTP Delivery
// Supports: Fast2SMS, 2Factor.in, Twilio, and MSG91 for real Indian & Global SMS delivery

export interface SmsSendResult {
  sent: boolean;
  provider: "fast2sms" | "2factor" | "twilio" | "msg91" | "console";
  reference?: string;
  error?: string;
}

export function toE164(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  return `+${digits}`;
}

export function toClean10Digit(phone: string): string {
  return phone.replace(/\D/g, "").slice(-10);
}

/**
 * Dispatch real cellular SMS to customer's mobile phone
 */
export async function sendRealSmsOtp(phone: string, code: string): Promise<SmsSendResult> {
  const clean10 = toClean10Digit(phone);
  const e164 = toE164(phone);
  const plainNumberWithCountryCode = `91${clean10}`;

  // ================= 1. Fast2SMS (Instant Indian SMS Gateway) =================
  const fast2smsKey = process.env.FAST2SMS_API_KEY;
  if (fast2smsKey) {
    try {
      console.log(`[SMS] Sending real OTP via Fast2SMS to +91 ${clean10}...`);
      const response = await fetch("https://www.fast2sms.com/dev/bulkV2", {
        method: "POST",
        headers: {
          authorization: fast2smsKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          route: "otp",
          variables_values: code,
          numbers: clean10,
        }),
      });

      const data: any = await response.json();
      if (data && (data.return === true || data.status_code === 200)) {
        console.log(`[SMS] Fast2SMS delivered to +91 ${clean10}:`, data.request_id || "OK");
        return {
          sent: true,
          provider: "fast2sms",
          reference: data.request_id || "sent",
        };
      }
      console.warn(`[SMS] Fast2SMS returned response:`, data);
      return {
        sent: false,
        provider: "fast2sms",
        error: Array.isArray(data?.message) ? data.message.join(", ") : String(data?.message || "Failed"),
      };
    } catch (err: any) {
      console.error(`[SMS] Fast2SMS dispatch exception:`, err.message);
    }
  }

  // ================= 2. 2Factor.in (Specialized Indian OTP Delivery) =================
  const twoFactorKey = process.env.TWOFACTOR_API_KEY || process.env.TWO_FACTOR_API_KEY;
  if (twoFactorKey) {
    try {
      console.log(`[SMS] Sending real OTP via 2Factor.in to +91 ${clean10}...`);
      const url = `https://2factor.in/v1/${twoFactorKey}/SMS/${plainNumberWithCountryCode}/${code}/OTPSMS`;
      const response = await fetch(url, { method: "GET" });
      const data: any = await response.json();

      if (data && data.Status === "Success") {
        console.log(`[SMS] 2Factor delivered to +91 ${clean10}: session ${data.Details}`);
        return {
          sent: true,
          provider: "2factor",
          reference: data.Details,
        };
      }
      console.warn(`[SMS] 2Factor returned response:`, data);
      return {
        sent: false,
        provider: "2factor",
        error: data?.Details || "2Factor delivery failed",
      };
    } catch (err: any) {
      console.error(`[SMS] 2Factor dispatch exception:`, err.message);
    }
  }

  // ================= 3. Twilio (Global SMS Gateway) =================
  const twilioSid = process.env.TWILIO_ACCOUNT_SID;
  const twilioToken = process.env.TWILIO_AUTH_TOKEN;
  const twilioFrom = process.env.TWILIO_PHONE_NUMBER;
  if (twilioSid && twilioToken && twilioFrom) {
    try {
      console.log(`[SMS] Sending real OTP via Twilio to ${e164}...`);
      const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString("base64");
      const body = new URLSearchParams({
        To: e164,
        From: twilioFrom,
        Body: `Your BharathMart verification code is ${code}. Valid for 5 minutes.`,
      });

      const response = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: body.toString(),
        }
      );

      const data: any = await response.json();
      if (response.ok && data.sid) {
        console.log(`[SMS] Twilio delivered to ${e164}: SID ${data.sid}`);
        return {
          sent: true,
          provider: "twilio",
          reference: data.sid,
        };
      }
      console.warn(`[SMS] Twilio returned response:`, data);
      return {
        sent: false,
        provider: "twilio",
        error: data?.message || "Twilio delivery failed",
      };
    } catch (err: any) {
      console.error(`[SMS] Twilio dispatch exception:`, err.message);
    }
  }

  // ================= 4. MSG91 (Indian Enterprise SMS) =================
  const msg91Key = process.env.MSG91_AUTH_KEY;
  const msg91Sender = process.env.MSG91_SENDER_ID;
  if (msg91Key && msg91Sender) {
    try {
      console.log(`[SMS] Sending real OTP via MSG91 to ${plainNumberWithCountryCode}...`);
      const response = await fetch("https://api.msg91.com/api/v5/otp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          authkey: msg91Key,
        },
        body: JSON.stringify({
          mobile: plainNumberWithCountryCode,
          otp: code,
          sender: msg91Sender,
          otp_expiry: 5,
        }),
      });

      const data: any = await response.json();
      if (response.ok && data.type === "success") {
        console.log(`[SMS] MSG91 delivered to ${plainNumberWithCountryCode}:`, data.request_id || "OK");
        return {
          sent: true,
          provider: "msg91",
          reference: data.request_id,
        };
      }
      console.warn(`[SMS] MSG91 returned response:`, data);
      return {
        sent: false,
        provider: "msg91",
        error: data?.message || "MSG91 delivery failed",
      };
    } catch (err: any) {
      console.error(`[SMS] MSG91 dispatch exception:`, err.message);
    }
  }

  // ================= 5. Unconfigured Gateway (Simulation/Console) =================
  console.log(`[SMS] (No SMS provider active) Code ${code} generated for +91 ${clean10}`);
  return {
    sent: false,
    provider: "console",
    error: "No SMS gateway API key configured on server",
  };
}


