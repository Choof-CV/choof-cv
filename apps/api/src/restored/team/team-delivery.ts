import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const TEAM_DELIVERY = Symbol("TEAM_DELIVERY");
export interface TeamMessage {
  id: string;
  to: string;
  companyName: string;
  expiresAt: string;
  language: "fr" | "ar";
}
export interface TeamDelivery {
  send(message: TeamMessage): Promise<void>;
}
/** Même transport local que les e-mails de vérification ; pas de relais externe. */
export class LocalTeamDelivery implements TeamDelivery {
  constructor(
    private readonly options: {
      delivery: "outbox" | "mailpit";
      outboxDirectory: string;
      mailpitUrl: string;
    },
  ) {}
  async send(message: TeamMessage) {
    const subject =
      message.language === "ar"
        ? "دعوة للانضمام إلى فريق CHOOF CV"
        : "Invitation à rejoindre une équipe CHOOF CV";
    const text =
      message.language === "ar"
        ? `تدعوك شركة ${message.companyName} للانضمام إلى فريق التوظيف.\nسجّل الدخول أو أنشئ حساب مسؤول توظيف بهذا البريد وأكّده. افتح المؤسسة ← الفريق، ثم اقبل الدعوة.\nتنتهي الدعوة: ${message.expiresAt}\nالمرجع: ${message.id}`
        : `${message.companyName} vous invite à rejoindre son équipe de recrutement.\nConnectez-vous ou créez un compte recruteur avec cette adresse e-mail et vérifiez-la. Ouvrez Entreprise → Équipe, puis acceptez l’invitation.\nExpiration : ${message.expiresAt}\nRéférence : ${message.id}`;
    if (this.options.delivery === "outbox") {
      await mkdir(this.options.outboxDirectory, { recursive: true });
      await writeFile(
        join(this.options.outboxDirectory, `team-${message.id}.json`),
        JSON.stringify({ ...message, purpose: "team", subject, text }),
        { mode: 0o600 },
      );
      return;
    }
    const url = new URL(this.options.mailpitUrl);
    if (
      url.protocol !== "http:" ||
      !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      url.username ||
      url.password
    )
      throw new Error("Team delivery requires local Mailpit");
    const response = await fetch(new URL("/api/v1/send", url), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        From: { Email: "team@choofcv.example", Name: "CHOOF CV" },
        To: [{ Email: message.to }],
        Subject: subject,
        Text: text,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("Team delivery unavailable");
  }
}
