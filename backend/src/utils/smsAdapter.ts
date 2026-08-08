// SMS adapter for OTP delivery, selected by SMS_PROVIDER. Same pattern as
// storageAdapter.ts: one file, env-var switch, real SDK calls commented in
// and ready to enable.
//
// Leave SMS_PROVIDER unset (default "console") to log OTPs to the server
// console instead of actually texting them — good enough for a dev/demo
// environment, and exactly what otp.ts already did before this file
// existed. Set to "twilio" or "msg91" once you have credentials.

const provider = process.env.SMS_PROVIDER || "console";

export interface SmsResult {
  ok: boolean;
  provider: string;
  reference?: string;
}

export async function sendSms(to: string, message: string): Promise<SmsResult> {
  switch (provider) {
    case "twilio": {
      // import twilio from "twilio";
      // const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
      // const sent = await client.messages.create({
      //   to,
      //   from: process.env.TWILIO_FROM_NUMBER,
      //   body: message,
      // });
      // return { ok: true, provider: "twilio", reference: sent.sid };
      throw new Error("SMS_PROVIDER=twilio requires Twilio credentials — see the commented block in smsAdapter.ts");
    }
    case "msg91": {
      // const res = await fetch("https://api.msg91.com/api/v5/otp", {
      //   method: "POST",
      //   headers: { "Content-Type": "application/json", authkey: process.env.MSG91_AUTH_KEY! },
      //   body: JSON.stringify({ mobile: to, message, sender: process.env.MSG91_SENDER_ID }),
      // });
      // if (!res.ok) throw new Error(`MSG91 request failed: ${res.status}`);
      // return { ok: true, provider: "msg91" };
      throw new Error("SMS_PROVIDER=msg91 requires MSG91 credentials — see the commented block in smsAdapter.ts");
    }
    case "console":
    default: {
      // eslint-disable-next-line no-console
      console.log(`[SMS] ${to} -> ${message} (dev mode: not actually sent)`);
      return { ok: true, provider: "console" };
    }
  }
}
