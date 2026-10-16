import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
export const messageSchema = z.object({
  id: z.uuid(),
  to: z.email(),
  purpose: z.enum(["verify", "reset"]),
  code: z.string().regex(/^\d{6}$/),
  language: z.enum(["fr", "ar"]),
});
export type VerificationMessage = z.infer<typeof messageSchema>;
export interface VerificationDelivery {
  send(message: VerificationMessage): Promise<void>;
}
/** Local delivery for test accounts only: never sends to an external mailbox. */
export class LocalVerificationDelivery implements VerificationDelivery {
  constructor(private readonly directory: string) {}
  async send(message: VerificationMessage) {
    await mkdir(this.directory, { recursive: true });
    await writeFile(join(this.directory, `${message.id}.json`), JSON.stringify(message), {
      mode: 0o600,
    });
  }
}
/** Captures e-mail in the existing local Mailpit instance; no external delivery or relay. */
export class MailpitVerificationDelivery implements VerificationDelivery {
  constructor(private readonly baseUrl: string) {
    const url = new URL(baseUrl);
    if (
      url.protocol !== "http:" ||
      !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      url.username ||
      url.password
    )
      throw new Error("Mailpit delivery requires a local URL");
  }
  async send(message: VerificationMessage) {
    const subject = message.language === "ar" ? "رمز التحقق CHOOF CV" : "Votre code CHOOF CV";
    const text =
      message.language === "ar"
        ? `رمزك: ${message.code}\nصالح لمدة 10 دقائق.\n${message.id}`
        : `Votre code : ${message.code}\nValable 10 minutes.\nRéférence : ${message.id}`;
    const response = await fetch(new URL("/api/v1/send", this.baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        From: { Email: "verification@choofcv.example", Name: "CHOOF CV" },
        To: [{ Email: message.to }],
        Subject: subject,
        Text: text,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("Local verification delivery unavailable");
  }
}
