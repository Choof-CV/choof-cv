import { z } from "zod";
import { loadApiConfig, readSecretFile } from "./config/app-config.js";
import { Database } from "./database/database.js";
import { IdentityService } from "./identity/service.js";
import { LocalVerificationDelivery } from "./identity/delivery.js";
import { emailSchema, passwordSchema } from "./identity/model.js";
import { reportFatal } from "./bootstrap/fatal.js";
async function bootstrapAdmin() {
  const config = loadApiConfig();
  if (!config.identity) throw new Error("AUTH_ENABLED=true required");
  const email = emailSchema.parse(process.env.AUTH_ADMIN_EMAIL);
  const password = passwordSchema.parse(
    readSecretFile(z.string().min(1).parse(process.env.AUTH_ADMIN_PASSWORD_FILE)).trim(),
  );
  const db = new Database(config.database);
  try {
    await new IdentityService(
      db,
      config.identity.key,
      new LocalVerificationDelivery(config.identity.outboxDirectory),
    ).createAdmin(
      email,
      password,
      "Personnel CHOOF CV",
      z.enum(["admin", "moderator"]).default("admin").parse(process.env.AUTH_STAFF_ROLE),
    );
    process.stdout.write(
      "Administrator created; credentials remain in the configured secret file.\n",
    );
  } finally {
    await db.onApplicationShutdown();
  }
}
bootstrapAdmin().catch((error: unknown) => reportFatal("choofcv-bootstrap-admin", error));
