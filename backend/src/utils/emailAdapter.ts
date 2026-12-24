// Email adapter for transactional email — used for order confirmations,
// password resets, and BharathMart verification OTP delivery.
// Supports: "smtp" (Gmail, Brevo, custom SMTP), "resend" (REST), "sendgrid" (REST),
// and "console" (dev/demo fallback). Selected dynamically via EMAIL_PROVIDER in .env.

export interface EmailResult {
  ok: boolean;
  provider: string;
  reference?: string;
  error?: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

// Dynamically evaluates configured provider so changes to process.env are picked up immediately
export function getEmailProvider(): string {
  const envProv = (process.env.EMAIL_PROVIDER || "").toLowerCase().trim();
  const hasResend = Boolean(process.env.RESEND_API_KEY);
  const hasSendGrid = Boolean(process.env.SENDGRID_API_KEY);
  const hasSmtp = Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);

  // If explicit provider is set (other than the Blueprint "console" placeholder), honor it.
  if (envProv && envProv !== "console") return envProv;
  // Auto-upgrade from "console" placeholder whenever real mail credentials are configured
  // (e.g. admin added RESEND_API_KEY or SMTP_USER/SMTP_PASS in Render Dashboard without changing EMAIL_PROVIDER).
  if (hasResend) return "resend";
  if (hasSendGrid) return "sendgrid";
  if (hasSmtp) return "smtp";
  return envProv || "console";
}

// Cached SMTP transporter
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let smtpTransport: any = null;
let lastSmtpConfig = "";

function getSmtpTransport() {
  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const port = Number(process.env.SMTP_PORT || 587);

  if (!user || !pass) {
    return null;
  }

  const currentConfigKey = `${host}:${port}:${user}:${pass ? "set" : "unset"}`;
  if (smtpTransport && lastSmtpConfig === currentConfigKey) {
    return smtpTransport;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const nodemailer = require("nodemailer");

    smtpTransport = nodemailer.createTransport({
      host,
      port,
      secure: port === 465, // 465 = implicit SSL/TLS, 587/25 = STARTTLS
      auth: { user, pass },
      pool: true,
      maxConnections: 3,
      maxMessages: 100,
      connectionTimeout: 6000, // 6s connection timeout to prevent event loop stalls
      greetingTimeout: 5000,   // 5s greeting timeout
      socketTimeout: 8000,     // 8s socket timeout
      tls: {
        rejectUnauthorized: true,
      },
    });

    lastSmtpConfig = currentConfigKey;
    return smtpTransport;
  } catch (err: any) {
    // eslint-disable-next-line no-console
    console.error("[EMAIL] Failed to initialize nodemailer transport:", err?.message || err);
    return null;
  }
}

/**
 * Robust, crash-proof transactional email dispatch.
 * Guaranteed never to throw an unhandled exception or crash the Node.js process.
 */
export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  const provider = getEmailProvider();

  try {
    switch (provider) {
      case "resend": {
        const apiKey = process.env.RESEND_API_KEY;
        const from = process.env.RESEND_FROM_EMAIL || "BharathMart <onboarding@resend.dev>";
        if (!apiKey) {
          // eslint-disable-next-line no-console
          console.warn("[EMAIL] EMAIL_PROVIDER=resend but RESEND_API_KEY is not set. Falling back gracefully.");
          return { ok: false, provider: "resend_unconfigured", error: "RESEND_API_KEY is not configured" };
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 7000);

        try {
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from,
              to: [message.to],
              subject: message.subject,
              text: message.text,
              html: message.html ?? message.text.replace(/\n/g, "<br>"),
            }),
            signal: controller.signal,
          });

          const data = (await res.json().catch(() => ({}))) as any;
          if (!res.ok) {
            const errMsg = data.message || JSON.stringify(data);
            // eslint-disable-next-line no-console
            console.error(`[EMAIL] Resend request failed (${res.status}): ${errMsg}`);
            return { ok: false, provider: "resend", error: `Resend HTTP ${res.status}: ${errMsg}` };
          }

          // eslint-disable-next-line no-console
          console.log(`[EMAIL] Resend successfully dispatched to ${message.to}, id=${data.id}`);
          return { ok: true, provider: "resend", reference: data.id };
        } finally {
          clearTimeout(timeoutId);
        }
      }

      case "sendgrid": {
        const apiKey = process.env.SENDGRID_API_KEY;
        const from = process.env.SENDGRID_FROM_EMAIL;
        if (!apiKey || !from) {
          // eslint-disable-next-line no-console
          console.warn("[EMAIL] EMAIL_PROVIDER=sendgrid but SENDGRID_API_KEY / SENDGRID_FROM_EMAIL are missing.");
          return { ok: false, provider: "sendgrid_unconfigured", error: "SendGrid credentials missing" };
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 7000);

        try {
          const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
            method: "POST",
            headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              personalizations: [{ to: [{ email: message.to }] }],
              from: { email: from },
              subject: message.subject,
              content: [
                { type: "text/plain", value: message.text },
                { type: "text/html", value: message.html ?? message.text.replace(/\n/g, "<br>") },
              ],
            }),
            signal: controller.signal,
          });

          if (!res.ok) {
            const body = await res.text().catch(() => "");
            // eslint-disable-next-line no-console
            console.error(`[EMAIL] SendGrid request failed (${res.status}): ${body}`);
            return { ok: false, provider: "sendgrid", error: `SendGrid HTTP ${res.status}: ${body}` };
          }

          const ref = res.headers.get("x-message-id") ?? undefined;
          // eslint-disable-next-line no-console
          console.log(`[EMAIL] SendGrid successfully dispatched to ${message.to}, id=${ref}`);
          return { ok: true, provider: "sendgrid", reference: ref };
        } finally {
          clearTimeout(timeoutId);
        }
      }

      case "smtp": {
        const user = process.env.SMTP_USER;
        const pass = process.env.SMTP_PASS;
        if (!user || !pass) {
          if (process.env.NODE_ENV !== "production") {
            // eslint-disable-next-line no-console
            console.warn(
              `[EMAIL] SMTP credentials not fully configured (user=${user || "none"}, pass=${pass ? "set" : "missing"}). Logging email to console dev mode.`
            );
            // eslint-disable-next-line no-console
            console.log(`[EMAIL-DEV] to=${message.to} subject="${message.subject}" body:\n${message.text}`);
          } else {
            // eslint-disable-next-line no-console
            console.error(`[EMAIL] SMTP credentials incomplete in production (to=${message.to}).`);
          }
          return { ok: false, provider: "smtp_unconfigured", error: "SMTP credentials not configured" };
        }

        const transport = getSmtpTransport();
        if (!transport) {
          return { ok: false, provider: "smtp_unconfigured", error: "SMTP transport could not be initialized" };
        }

        const from = process.env.SMTP_FROM_EMAIL || `"BharathMart Security" <${user}>`;
        try {
          const sent = await transport.sendMail({
            to: message.to,
            from,
            subject: message.subject,
            text: message.text,
            html: message.html ?? message.text.replace(/\n/g, "<br>"),
          });

          // eslint-disable-next-line no-console
          console.log(
            `[EMAIL] smtp accepted=${JSON.stringify(sent.accepted)} rejected=${JSON.stringify(sent.rejected)} messageId=${sent.messageId} response="${sent.response}"`
          );
          return { ok: true, provider: "smtp", reference: sent.messageId };
        } catch (smtpErr: any) {
          // eslint-disable-next-line no-console
          console.error(`[EMAIL] SMTP delivery failed:`, smtpErr?.message || smtpErr);
          return { ok: false, provider: "smtp_error", error: smtpErr?.message || String(smtpErr) };
        }
      }

      case "console":
      default: {
        if (process.env.NODE_ENV === "production") {
          // eslint-disable-next-line no-console
          console.error(`[EMAIL] Console transport cannot deliver emails in production (to=${message.to}).`);
          return { ok: false, provider: "unconfigured", error: "Real EMAIL_PROVIDER required in production" };
        }
        // eslint-disable-next-line no-console
        console.log(`[EMAIL] to=${message.to} subject="${message.subject}" (dev mode: not actually sent)`);
        // eslint-disable-next-line no-console
        console.log(`[EMAIL] body: ${message.text}`);
        return { ok: true, provider: "console" };
      }
    }
  } catch (err: any) {
    // Top-level crash guard
    // eslint-disable-next-line no-console
    console.error(`[EMAIL] Unexpected failure during dispatch to ${message.to}:`, err?.message || err);
    return { ok: false, provider: provider || "email_error", error: err?.message || String(err) };
  }
}
