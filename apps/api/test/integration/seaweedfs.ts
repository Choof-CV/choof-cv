import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { GenericContainer, type StartedTestContainer, Wait } from "testcontainers";
import { S3MediaStorage, type S3StorageConfig } from "../../src/media/s3-media-storage.js";

/**
 * Image SeaweedFS des tests d'intégration : identique à celle de compose.s3.yaml (D-041, D-043, D-044),
 * épinglée par empreinte. La cohérence avec compose.s3.yaml est vérifiée par test/s3-image.test.ts.
 */
export const SEAWEEDFS_TEST_IMAGE =
  "docker.io/chrislusf/seaweedfs:4.47@sha256:f83509b0721dfd8e2e07faf76c0a899f67a8a889c89abe2fa0a5227ba1320362";

const BUCKET = "choofcv-it";

export interface StartedS3 {
  container: StartedTestContainer;
  config: S3StorageConfig;
}

/**
 * Stockage S3 JETABLE (SeaweedFS `weed mini`, même image que le développement local) : bucket de test,
 * identité limitée à ce bucket, clés aléatoires générées pour le test. Aucun accès anonyme.
 */
export async function startS3(): Promise<StartedS3> {
  const accessKeyId = randomBytes(10).toString("hex").toUpperCase();
  const secretAccessKey = randomBytes(20).toString("hex");
  const s3Config = {
    identities: [
      {
        name: "choofcv-it",
        credentials: [{ accessKey: accessKeyId, secretKey: secretAccessKey }],
        actions: [`Read:${BUCKET}`, `List:${BUCKET}`, `Write:${BUCKET}`, `Tagging:${BUCKET}`],
      },
    ],
  };
  const container = await new GenericContainer(SEAWEEDFS_TEST_IMAGE)
    .withCommand([
      "mini",
      "-dir=/data",
      "-s3.config=/etc/choofcv/s3.json",
      `-bucket=${BUCKET}`,
      "-s3.autoCreateBucket=false",
      "-s3.iam=false",
      "-webdav=false",
      "-admin.ui=false",
      "-s3.port.iceberg=0",
      "-s3.port.lance=0",
    ])
    .withCopyContentToContainer([
      { content: JSON.stringify(s3Config), target: "/etc/choofcv/s3.json", mode: 0o644 },
    ])
    .withExposedPorts(8333)
    .withWaitStrategy(Wait.forHttp("/healthz", 8333).forStatusCode(200))
    .withStartupTimeout(120_000)
    .start();
  const config: S3StorageConfig = {
    endpoint: `http://${container.getHost()}:${String(container.getMappedPort(8333))}`,
    region: "us-east-1",
    bucket: BUCKET,
    accessKeyId,
    secretAccessKey,
  };
  // `/healthz` répond avant la création du bucket et le chargement des identités : attente d'une écriture
  // signée réussie (objet témoin supprimé ensuite).
  const probe = new S3MediaStorage(config);
  const key = `candidate-media/${randomUUID()}`;
  for (let attempt = 1; ; attempt += 1) {
    try {
      await probe.put(key, Buffer.from("ok"), "text/plain");
      await probe.delete(key);
      break;
    } catch (error) {
      if (attempt >= 60) {
        await container.stop();
        throw error;
      }
      await sleep(500);
    }
  }
  return { container, config };
}
