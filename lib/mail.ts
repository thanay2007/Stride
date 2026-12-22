import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { root } from "./db";
import nodemailer from "nodemailer";

// Local test mail never passes through an HTTP route.
export async function deliver(to: string, subject: string, text: string) {
  const smtp = process.env.SMTP_URL;
  if (smtp) {
    if (
      !process.env.MAIL_FROM ||
      !process.env.STORE_ORIGIN?.startsWith("https://")
    )
      throw Error("Configure MAIL_FROM and HTTPS STORE_ORIGIN");
    await nodemailer
      .createTransport(smtp)
      .sendMail({ from: process.env.MAIL_FROM, to, subject, text });
    return;
  }
  const dir = root + "/outbox";
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(
    dir + "/" + Date.now() + "-" + randomUUID() + ".txt",
    ["To: " + to, "Subject: " + subject, "", text].join("\n"),
    { mode: 0o600 },
  );
}
export function storeOrigin(req: Request) {
  if (process.env.STORE_ORIGIN) return new URL(process.env.STORE_ORIGIN).origin;
  const port = new URL(req.url).port;
  return "http://127.0.0.1" + (port ? ":" + port : "");
}
