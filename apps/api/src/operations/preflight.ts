import type { ApiConfig } from "../config/app-config.js";

export interface PreparationCheck {
  id: string;
  ok: boolean;
  label: string;
}
/** Configuration presence only: no external accounts, devices, consent approvals or delivery claimed. */
export function preparationChecks(config: ApiConfig): PreparationCheck[] {
  return [
    {
      id: "environment",
      ok: config.nodeEnv === "production",
      label: "Mode production pour la préproduction",
    },
    {
      id: "database-tls",
      ok:
        !!config.database.ssl &&
        config.database.ssl.rejectUnauthorized === true &&
        !!config.database.sslRootCertFile,
      label: "PostgreSQL TLS avec autorité et nom du serveur vérifiés",
    },
    {
      id: "database-role",
      ok: config.database.user !== "postgres",
      label: "Rôle PostgreSQL distinct de postgres (privilèges à vérifier)",
    },
    {
      id: "media",
      ok: config.media?.endpoint.startsWith("https://") === true,
      label: "Stockage S3 HTTPS configuré (compartiment privé à vérifier)",
    },
    { id: "video", ok: !!config.videoFfmpegPath, label: "FFmpeg configuré" },
    {
      id: "email",
      ok: !!config.smtp && config.smtp.tls !== "none",
      label: "SMTP chiffré configuré (domaine et envoi réel à vérifier)",
    },
    { id: "sms", ok: !!config.twilio, label: "Twilio configuré (SMS réel à vérifier)" },
    {
      id: "ios-push",
      ok: !!config.push?.apns,
      label: "APNs configuré (build et réception iPhone à vérifier)",
    },
    {
      id: "android-push",
      ok: !!config.push?.fcm,
      label: "FCM configuré (build et réception Android à vérifier)",
    },
    {
      id: "live",
      ok: !!config.live,
      label: "LiveKit configuré (appel dans les versions installables à vérifier)",
    },
    {
      id: "documentation",
      ok: !config.openApiEnabled,
      label: "Documentation API désactivée pour exposition publique",
    },
  ];
}
