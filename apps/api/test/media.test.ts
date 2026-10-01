import { describe, expect, it } from "vitest";
import { loadApiConfig } from "../src/config/app-config.js";
import {
  declaredTypeMatches,
  detectImageType,
  inspectPdf,
  inspectPhoto,
  MEDIA_LIMITS,
  sanitizePdfFilename,
  stripJpegMetadata,
} from "../src/media/file-inspection.js";
import { MediaStorageError } from "../src/media/media-storage.js";
import { S3MediaStorage } from "../src/media/s3-media-storage.js";
import {
  EXIF_MARKER,
  gif,
  jpeg,
  jpegWithoutSof,
  pdf,
  png,
  truncatedPdf,
  webpVp8,
  webpVp8l,
  webpVp8x,
} from "./media-fixtures.js";

describe("photo : contenu réel vérifié (signatures), jamais le type déclaré seul", () => {
  it("JPEG, PNG et WebP (VP8, VP8L, VP8X) : type et dimensions lus dans les en-têtes", () => {
    const cases: [Buffer, string, number, number][] = [
      [jpeg(640, 480), "image/jpeg", 640, 480],
      [png(300, 200), "image/png", 300, 200],
      [webpVp8(320, 240), "image/webp", 320, 240],
      [webpVp8l(1000, 1500), "image/webp", 1000, 1500],
      [webpVp8x(4000, 3000), "image/webp", 4000, 3000],
    ];
    for (const [bytes, mimeType, width, height] of cases) {
      expect(inspectPhoto(bytes, undefined, undefined)).toEqual({
        ok: true,
        value: { mimeType, width, height },
      });
    }
  });

  it("vide, format non pris en charge (GIF, PDF, texte) : refusés", () => {
    expect(inspectPhoto(Buffer.alloc(0), "image/png", "a.png")).toEqual({
      ok: false,
      reason: "empty",
    });
    for (const bytes of [gif(), pdf(), Buffer.from("bonjour")]) {
      expect(inspectPhoto(bytes, "image/png", "photo.png")).toEqual({
        ok: false,
        reason: "unsupported_format",
      });
    }
    expect(detectImageType(Buffer.from([0xff, 0xd8]))).toBeNull();
  });

  it("type ou extension déclarés incohérents avec le contenu : refusés", () => {
    const content = png(100, 100);
    expect(inspectPhoto(content, "image/jpeg", "photo.png")).toMatchObject({
      reason: "type_mismatch",
    });
    expect(inspectPhoto(content, "image/png", "photo.jpg")).toMatchObject({
      reason: "type_mismatch",
    });
    expect(inspectPhoto(content, "image/png", "photo.exe")).toMatchObject({
      reason: "type_mismatch",
    });
    expect(inspectPhoto(content, "text/plain", "photo")).toMatchObject({ reason: "type_mismatch" });
    // Type neutre ou absent, sans extension, alias : le contenu fait foi.
    expect(inspectPhoto(content, "application/octet-stream", "photo").ok).toBe(true);
    expect(inspectPhoto(jpeg(100, 100), "image/jpg", "IMG_0001.JPEG").ok).toBe(true);
    expect(
      declaredTypeMatches("image/png", "image/png; charset=binary", "C:\\dossier\\a.PNG"),
    ).toBe(true);
  });

  it("dimensions hors limites ou illisibles : refusées", () => {
    expect(inspectPhoto(png(10, 10), undefined, undefined)).toMatchObject({ reason: "dimensions" });
    expect(inspectPhoto(png(64, 10_001), undefined, undefined)).toMatchObject({
      reason: "dimensions",
    });
    expect(inspectPhoto(png(8000, 8000), undefined, undefined)).toMatchObject({
      reason: "dimensions",
    });
    expect(inspectPhoto(png(64, 64), undefined, undefined).ok).toBe(true);
    expect(inspectPhoto(jpegWithoutSof(), undefined, undefined)).toMatchObject({
      reason: "invalid_content",
    });
    expect(inspectPhoto(png(0, 100), undefined, undefined)).toMatchObject({
      reason: "invalid_content",
    });
  });

  it("JPEG : métadonnées EXIF (position GPS) et commentaires retirés, image conservée", () => {
    const original = jpeg(640, 480, { exif: true });
    expect(original.toString("latin1")).toContain(EXIF_MARKER);
    const stripped = stripJpegMetadata(original);
    expect(stripped.toString("latin1")).not.toContain("Exif");
    expect(stripped.toString("latin1")).not.toContain("commentaire test");
    expect(stripped.toString("latin1")).toContain("JFIF");
    expect(inspectPhoto(stripped, "image/jpeg", "photo.jpg")).toEqual({
      ok: true,
      value: { mimeType: "image/jpeg", width: 640, height: 480 },
    });
    // Fin du fichier (données compressées) intacte.
    expect(stripped.subarray(-34)).toEqual(original.subarray(-34));
  });
});

describe("CV : PDF vérifié par son contenu", () => {
  it("PDF valide accepté ; nom et type déclarés cohérents", () => {
    expect(inspectPdf(pdf(), "application/pdf", "cv.pdf")).toEqual({
      ok: true,
      value: { mimeType: "application/pdf" },
    });
    expect(inspectPdf(pdf(), "application/octet-stream", "CV Final").ok).toBe(true);
  });

  it("image renommée en .pdf, type trompeur, texte, vide : refusés", () => {
    expect(inspectPdf(png(100, 100), "application/pdf", "cv.pdf")).toMatchObject({
      reason: "unsupported_format",
    });
    expect(inspectPdf(Buffer.from("Mon CV"), "application/pdf", "cv.pdf")).toMatchObject({
      reason: "unsupported_format",
    });
    expect(inspectPdf(Buffer.alloc(0), "application/pdf", "cv.pdf")).toMatchObject({
      reason: "empty",
    });
    expect(inspectPdf(pdf(), "image/png", "cv.pdf")).toMatchObject({ reason: "type_mismatch" });
    expect(inspectPdf(pdf(), "application/pdf", "cv.docx")).toMatchObject({
      reason: "type_mismatch",
    });
  });

  it("PDF tronqué (sans marqueur de fin) : contenu invalide", () => {
    expect(inspectPdf(truncatedPdf(), "application/pdf", "cv.pdf")).toMatchObject({
      reason: "invalid_content",
    });
  });

  it("nom affiché nettoyé : jamais un chemin, sans caractère de contrôle ni inversion d'écriture", () => {
    expect(sanitizePdfFilename("../../etc/passwd")).toBe("passwd.pdf");
    expect(sanitizePdfFilename("C:\\Users\\test\\CV Élodie  Test.PDF")).toBe("CV Élodie Test.pdf");
    expect(sanitizePdfFilename("cv\u202Efdp.exe")).toBe("cvfdp.exe.pdf");
    expect(sanitizePdfFilename("a<b>:c|d?e*.pdf")).toBe("a_b__c_d_e_.pdf");
    expect(sanitizePdfFilename("cv\u0000\u0007.pdf")).toBe("cv.pdf");
    expect(sanitizePdfFilename(".pdf")).toBe("cv.pdf");
    expect(sanitizePdfFilename(" . .PDF ")).toBe("cv.pdf");
    expect(sanitizePdfFilename(undefined)).toBe("cv.pdf");
    expect(sanitizePdfFilename("سيرة ذاتية.pdf")).toBe("سيرة ذاتية.pdf");
    // Noms encodés par le fetch d'Expo (application mobile) : décodés ; séquence invalide : nom conservé.
    expect(sanitizePdfFilename("CV%20%C3%89lodie%20Test.pdf")).toBe("CV Élodie Test.pdf");
    expect(sanitizePdfFilename("..%2F..%2Fetc%2Fpasswd.pdf")).toBe("passwd.pdf");
    expect(sanitizePdfFilename("remise 100%.pdf")).toBe("remise 100%.pdf");
    const long = sanitizePdfFilename(`${"x".repeat(300)}.pdf`);
    expect(long).toHaveLength(MEDIA_LIMITS.cvFilenameMaxLength);
    expect(long.endsWith(".pdf")).toBe(true);
  });
});

describe("client S3 (signature AWS SigV4, sans SDK)", () => {
  it("vecteur officiel AWS (GetObject, exemple de la documentation SigV4 S3)", () => {
    const storage = new S3MediaStorage(
      {
        endpoint: "https://examplebucket.s3.amazonaws.com",
        region: "us-east-1",
        bucket: "examplebucket",
        accessKeyId: "AKIAIOSFODNN7EXAMPLE",
        secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      },
      fetch,
      () => new Date("2013-05-24T00:00:00Z"),
    );
    const headers = storage.sign(
      "GET",
      new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
      Buffer.alloc(0),
      { Range: "bytes=0-9" },
    );
    expect(headers["authorization"]).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
  });

  const config = {
    endpoint: "http://s3.test",
    region: "us-east-1",
    bucket: "b",
    accessKeyId: "AK",
    secretAccessKey: "SECRET-TEST",
  };
  const KEY = "candidate-media/0b6f0f5e-1111-4222-8333-944455556666";

  it("requêtes : adressage par chemin, corps signé ; 404 → null ; erreur sans secret", async () => {
    const calls: { url: string; method: string }[] = [];
    const responses = [
      new Response(null, { status: 200 }),
      new Response(null, { status: 404 }),
      new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 }),
    ];
    const fake: typeof fetch = (input, init) => {
      calls.push({ url: String(input), method: String(init?.method) });
      return Promise.resolve(responses.shift() ?? new Response(null, { status: 500 }));
    };
    const storage = new S3MediaStorage(config, fake);
    await storage.put(KEY, Buffer.from("x"), "image/png");
    expect(await storage.get(KEY)).toBeNull();
    const error = await storage.delete(KEY).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MediaStorageError);
    expect(String(error)).toContain("AccessDenied");
    expect(String(error)).not.toContain("SECRET-TEST");
    expect(calls).toEqual([
      { url: `http://s3.test/b/${KEY}`, method: "PUT" },
      { url: `http://s3.test/b/${KEY}`, method: "GET" },
      { url: `http://s3.test/b/${KEY}`, method: "DELETE" },
    ]);
  });

  it("clé non générée par le serveur (chemin, nom de fichier) : refusée avant tout appel", async () => {
    const storage = new S3MediaStorage(config, () => Promise.reject(new Error("aucun appel")));
    for (const key of ["../secret", "candidate-media/cv.pdf", "candidate-media/../../x"]) {
      await expect(storage.get(key)).rejects.toThrow("clé de stockage invalide");
    }
  });
});

describe("configuration du stockage (MEDIA_S3_*)", () => {
  const base = { DATABASE_PASSWORD_FILE: "/secrets/db" };
  const secrets: Record<string, string> = {
    "/secrets/db": "pw",
    "/secrets/ak": "ACCESS\n",
    "/secrets/sk": "SECRET\n",
    "/secrets/empty": " ",
  };
  const read = (path: string) => {
    const value = secrets[path];
    if (value === undefined) throw new Error("ENOENT");
    return value;
  };

  it("facultative : sans MEDIA_S3_ENDPOINT, aucun stockage (routes de fichiers : 503)", () => {
    expect(loadApiConfig(base, read).media).toBeUndefined();
  });

  it("complète : clés lues depuis des fichiers hors dépôt", () => {
    const config = loadApiConfig(
      {
        ...base,
        MEDIA_S3_ENDPOINT: "http://127.0.0.1:8333",
        MEDIA_S3_BUCKET: "choofcv-dev",
        MEDIA_S3_ACCESS_KEY_FILE: "/secrets/ak",
        MEDIA_S3_SECRET_KEY_FILE: "/secrets/sk",
      },
      read,
    );
    expect(config.media).toEqual({
      endpoint: "http://127.0.0.1:8333",
      region: "us-east-1",
      bucket: "choofcv-dev",
      accessKeyId: "ACCESS",
      secretAccessKey: "SECRET",
    });
  });

  it("incomplète, illisible, vide ou adresse invalide : refus explicite, sans afficher de secret", () => {
    const env = { ...base, MEDIA_S3_ENDPOINT: "http://127.0.0.1:8333", MEDIA_S3_BUCKET: "b" };
    expect(() => loadApiConfig(env, read)).toThrow(/MEDIA_S3_ACCESS_KEY_FILE/);
    expect(() =>
      loadApiConfig(
        { ...env, MEDIA_S3_ACCESS_KEY_FILE: "/absent", MEDIA_S3_SECRET_KEY_FILE: "/secrets/sk" },
        read,
      ),
    ).toThrow("MEDIA_S3_ACCESS_KEY_FILE is not readable");
    expect(() =>
      loadApiConfig(
        {
          ...env,
          MEDIA_S3_ACCESS_KEY_FILE: "/secrets/ak",
          MEDIA_S3_SECRET_KEY_FILE: "/secrets/empty",
        },
        read,
      ),
    ).toThrow("MEDIA_S3_SECRET_KEY_FILE is empty");
    expect(() => loadApiConfig({ ...base, MEDIA_S3_ENDPOINT: "ftp://x" }, read)).toThrow(
      /MEDIA_S3_ENDPOINT/,
    );
  });
});
