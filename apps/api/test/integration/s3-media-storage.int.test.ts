import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MediaStorageError } from "../../src/media/media-storage.js";
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Client S3 minimal (signature SigV4 maison) contre un SeaweedFS JETABLE, même image que le développement.

describe("stockage S3 des fichiers privés (SeaweedFS, Testcontainers)", () => {
  let s3: StartedS3 | undefined;
  const storage = () => {
    if (!s3) throw new Error("S3 non démarré");
    return new S3MediaStorage(s3.config);
  };
  const key = () => `candidate-media/${randomUUID()}`;

  beforeAll(async () => {
    s3 = await startS3();
  });

  afterAll(async () => {
    await s3?.container.stop();
  });

  it("écrit, relit, remplace et supprime un objet (octets identiques)", async () => {
    const k = key();
    const bytes = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x10]);
    await storage().put(k, bytes, "application/pdf");
    expect(await storage().get(k)).toEqual(bytes);
    const other = Buffer.from("remplacement");
    await storage().put(k, other, "application/pdf");
    expect(await storage().get(k)).toEqual(other);
    await storage().delete(k);
    expect(await storage().get(k)).toBeNull();
  });

  it("objet absent : lecture null, suppression sans erreur", async () => {
    expect(await storage().get(key())).toBeNull();
    await expect(storage().delete(key())).resolves.toBeUndefined();
  });

  it("clé secrète erronée, bucket non autorisé, service injoignable : MediaStorageError sans secret", async () => {
    if (!s3) throw new Error("S3 non démarré");
    const wrongSecret = new S3MediaStorage({ ...s3.config, secretAccessKey: "mauvaise-cle" });
    const denied = await wrongSecret
      .put(key(), Buffer.from("x"), "text/plain")
      .catch((e: unknown) => e);
    expect(denied).toBeInstanceOf(MediaStorageError);
    expect(String(denied)).not.toContain(s3.config.secretAccessKey);
    const otherBucket = new S3MediaStorage({ ...s3.config, bucket: "autre-bucket" });
    await expect(otherBucket.put(key(), Buffer.from("x"), "text/plain")).rejects.toBeInstanceOf(
      MediaStorageError,
    );
    const unreachable = new S3MediaStorage({ ...s3.config, endpoint: "http://127.0.0.1:1" });
    await expect(unreachable.get(key())).rejects.toBeInstanceOf(MediaStorageError);
  });

  it("accès anonyme refusé : l'objet n'est lisible qu'avec une signature valide", async () => {
    if (!s3) throw new Error("S3 non démarré");
    const k = key();
    await storage().put(k, Buffer.from("privé"), "text/plain");
    const anonymous = await fetch(`${s3.config.endpoint}/${s3.config.bucket}/${k}`);
    expect(anonymous.status).toBe(403);
    await storage().delete(k);
  });
});
