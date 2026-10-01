import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { directionRequest } from "./direction.ts";

describe("sens d'écriture demandé à I18nManager", () => {
  it("arabe depuis un affichage LTR : RTL autorisé et forcé (puis rechargement)", () => {
    assert.deepEqual(directionRequest(false, "ar"), { allowRTL: true, forceRTL: true });
  });

  it("français depuis un affichage RTL : RTL interdit et non forcé (retour au LTR)", () => {
    assert.deepEqual(directionRequest(true, "fr"), { allowRTL: false, forceRTL: false });
  });

  it("sens déjà correct : aucune demande, donc aucun rechargement", () => {
    assert.equal(directionRequest(true, "ar"), null);
    assert.equal(directionRequest(false, "fr"), null);
  });
});
