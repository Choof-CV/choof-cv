import { GenericContainer, type StartedTestContainer, Wait } from "testcontainers";
import type { SmtpConfig } from "../../src/config/app-config.js";

/**
 * Image Mailpit des tests d'intégration : identique à celle de compose.mailpit.yaml (D-042, D-043, D-044),
 * épinglée par empreinte. La cohérence avec compose.mailpit.yaml est vérifiée par test/mailpit-image.test.ts.
 */
export const MAILPIT_TEST_IMAGE =
  "docker.io/axllent/mailpit:v1.31.2@sha256:45e5823c8e8f4b948f62e7fac4558490b36992e25f4a8e9e8a8647eecba35624";

export interface MailpitMessage {
  to: string[];
  subject: string;
  text: string;
}

export interface StartedMailpit {
  container: StartedTestContainer;
  /** SMTP sans chiffrement : serveur JETABLE local uniquement (refusé en production par la configuration). */
  smtp: SmtpConfig;
  /** Messages reçus par une adresse, du plus ancien au plus récent (API HTTP de Mailpit). */
  messagesTo(address: string): Promise<MailpitMessage[]>;
}

interface Summary {
  ID: string;
  To: { Address: string }[];
  Subject: string;
}

/** Serveur SMTP JETABLE : les messages restent dans le conteneur, aucun relais vers l'extérieur. */
export async function startMailpit(): Promise<StartedMailpit> {
  const container = await new GenericContainer(MAILPIT_TEST_IMAGE)
    .withEnvironment({ MP_DISABLE_VERSION_CHECK: "true" })
    .withExposedPorts(1025, 8025)
    .withWaitStrategy(Wait.forHttp("/readyz", 8025).forStatusCode(200))
    .withStartupTimeout(120_000)
    .start();
  const api = `http://${container.getHost()}:${String(container.getMappedPort(8025))}/api/v1`;
  const json = async <T>(path: string): Promise<T> => {
    const response = await fetch(`${api}${path}`);
    if (!response.ok) throw new Error(`Mailpit ${path} : ${String(response.status)}`);
    return (await response.json()) as T;
  };
  return {
    container,
    smtp: {
      host: container.getHost(),
      port: container.getMappedPort(1025),
      tls: "none",
      from: "Choof CV <no-reply@choofcv.test>",
    },
    async messagesTo(address) {
      const { messages } = await json<{ messages: Summary[] }>("/messages?limit=200");
      const mine = messages
        .filter((message) => message.To.some((to) => to.Address === address))
        .reverse();
      return Promise.all(
        mine.map(async (message) => ({
          to: message.To.map((to) => to.Address),
          subject: message.Subject,
          text: (await json<{ Text: string }>(`/message/${message.ID}`)).Text,
        })),
      );
    },
  };
}
