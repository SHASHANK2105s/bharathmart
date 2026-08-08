// Email adapter for transactional email (order confirmations, etc.), selected
// by EMAIL_PROVIDER. Same pattern as storageAdapter.ts/smsAdapter.ts: one
// file, env-var switch, real SDK calls commented in and ready to enable.
//
// Leave EMAIL_PROVIDER unset (default "console") to log emails to the server
// console instead of actually sending them — good enough for a dev/demo
// environment. Set to "sendgrid" or "smtp" once you have credentials.

const provider = process.env.EMAIL_PROVIDER || "console";

export interface EmailResult {
  ok: boolean;
  provider: string;
  reference?: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  switch (provider) {
    case "sendgrid": {
      // import sgMail from "@sendgrid/mail";
      // sgMail.setApiKey(process.env.SENDGRID_API_KEY!);
      // const [sent] = await sgMail.send({
      //   to: message.to,
      //   from: process.env.SENDGRID_FROM_EMAIL!,
      //   subject: message.subject,
      //   text: message.text,
      //   html: message.html ?? message.text,
      // });
      // return { ok: true, provider: "sendgrid", reference: sent.headers["x-message-id"] };
      throw new Error("EMAIL_PROVIDER=sendgrid requires SendGrid credentials — see the commented block in emailAdapter.ts");
    }
    case "smtp": {
      // import nodemailer from "nodemailer";
      // const transport = nodemailer.createTransport({
      //   host: process.env.SMTP_HOST,
      //   port: Number(process.env.SMTP_PORT || 587),
      //   auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      // });
      // const sent = await transport.sendMail({
      //   to: message.to,
      //   from: process.env.SMTP_FROM_EMAIL,
      //   subject: message.subject,
      //   text: message.text,
      //   html: message.html ?? message.text,
      // });
      // return { ok: true, provider: "smtp", reference: sent.messageId };
      throw new Error("EMAIL_PROVIDER=smtp requires SMTP credentials — see the commented block in emailAdapter.ts");
    }
    case "console":
    default: {
      // eslint-disable-next-line no-console
      console.log(`[EMAIL] to=${message.to} subject="${message.subject}" (dev mode: not actually sent)`);
      // eslint-disable-next-line no-console
      console.log(`[EMAIL] body: ${message.text}`);
      return { ok: true, provider: "console" };
    }
  }
}
