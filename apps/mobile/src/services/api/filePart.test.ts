import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filePart } from "./filePart.ts";

describe("pièce de fichier multipart (fetch d'Expo SDK 57)", () => {
  it("nom et type repris du sélecteur, contenu lu à l'envoi depuis l'uri ; aucun champ `uri`", async () => {
    const reads: string[] = [];
    const part = filePart(
      {
        uri: "file:///cache/DocumentPicker/cv.pdf",
        name: "CV Élodie.pdf",
        mimeType: "application/pdf",
        size: 3,
      },
      (uri) => {
        reads.push(uri);
        return Promise.resolve(new Uint8Array([37, 80, 68]));
      },
    );
    assert.equal(part.name, "CV Élodie.pdf");
    assert.equal(part.type, "application/pdf");
    // Le format React Native `{ uri, name, type }` est refusé par le fetch d'Expo : il ne doit plus être produit.
    assert.equal("uri" in part, false);
    assert.deepEqual(reads, []);
    assert.deepEqual([...(await part.bytes())], [37, 80, 68]);
    assert.deepEqual(reads, ["file:///cache/DocumentPicker/cv.pdf"]);
  });
});
