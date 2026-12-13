// Week 11: how approved emails leave the system.
//   SmtpMailer    Gmail SMTP with an App Password (EMAIL_USER / EMAIL_PASSWORD in .env)
//   OutboxMailer  no email set up: saves the email as a .eml file in data/outbox instead
// Every send or save is written to data/email/audit.jsonl without the body, and with
// recipients hashed (domain kept), so there's a record of what went out.
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

export interface OutgoingEmail { to: string[]; subject: string; text: string }
export interface SendResult { mode: "sent" | "saved"; id: string; where?: string }
export interface Mailer { send(e: OutgoingEmail): Promise<SendResult> }

const EMAIL_RE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,24}$/;
export const isEmail = (s: string) => EMAIL_RE.test(s) && !s.includes("..");

// No header injection: one line, no control characters, capped
export function safeHeader(s: string, max = 150): string {
  return s.replace(/[\r\n\t\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export function maskEmail(e: string): string {
  const [u, d] = e.split("@");
  return `${u.slice(0, 1)}***@${d}`;
}

function validate(e: OutgoingEmail): OutgoingEmail {
  if (!e.to.length || e.to.length > 3) throw new Error("An email needs 1 to 3 recipients");
  for (const t of e.to) if (!isEmail(t)) throw new Error(`Not a valid email address: ${t}`);
  return { to: e.to, subject: safeHeader(e.subject) || "(no subject)", text: e.text.slice(0, 20_000) };
}

export async function audit(entry: Record<string, unknown>, dir = path.resolve(process.env.EMAIL_AUDIT_DIR || "data/email")) {
  try {
    await mkdir(dir, { recursive: true });
    await appendFile(path.join(dir, "audit.jsonl"), JSON.stringify({ ts: new Date().toISOString(), ...entry }) + "\n");
  } catch { /* never block a reply on the audit log */ }
}

const hashAddr = (a: string) => `${createHash("sha256").update(a.toLowerCase()).digest("hex").slice(0, 10)}@${a.split("@")[1]}`;

export class OutboxMailer implements Mailer {
  constructor(private dir = path.resolve(process.env.OUTBOX_DIR || "data/outbox"), private from = process.env.EMAIL_USER || "idx-assistant@localhost") {}
  async send(raw: OutgoingEmail): Promise<SendResult> {
    const e = validate(raw);
    await mkdir(this.dir, { recursive: true });
    const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${Math.random().toString(36).slice(2, 7)}`;
    const file = path.join(this.dir, `${id}.eml`);
    const eml = [`From: ${this.from}`, `To: ${e.to.join(", ")}`, `Subject: ${e.subject}`, `Date: ${new Date().toUTCString()}`,
      "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "", e.text].join("\r\n");
    await writeFile(file, eml);
    await audit({ mode: "saved", id, to: e.to.map(hashAddr), subjectChars: e.subject.length });
    return { mode: "saved", id, where: path.relative(process.cwd(), file) };
  }
}

export class SmtpMailer implements Mailer {
  constructor(private user = process.env.EMAIL_USER!, private pass = process.env.EMAIL_PASSWORD!) {}
  async send(raw: OutgoingEmail): Promise<SendResult> {
    const e = validate(raw);
    const nodemailer = (await import("nodemailer")).default;
    const t = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com", port: Number(process.env.SMTP_PORT || 465), secure: true,
      auth: { user: this.user, pass: this.pass },
    });
    const info = await t.sendMail({ from: this.user, to: e.to, subject: e.subject, text: e.text });
    await audit({ mode: "sent", id: info.messageId, to: e.to.map(hashAddr), subjectChars: e.subject.length });
    return { mode: "sent", id: String(info.messageId) };
  }
}

export function liveMailer(): Mailer {
  const ok = (v?: string) => Boolean(v && !/your_|^$/.test(v));
  return ok(process.env.EMAIL_USER) && ok(process.env.EMAIL_PASSWORD) ? new SmtpMailer() : new OutboxMailer();
}
