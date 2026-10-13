import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyDirection, directionRequest } from "./direction.ts";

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

it("réapplique FR après AR avant redémarrage, sans laisser de RTL en attente", () => {
  const settings = { allowRTL: false, forceRTL: false };
  const manager = {
    isRTL: false,
    allowRTL: (value: boolean) => {
      settings.allowRTL = value;
    },
    forceRTL: (value: boolean) => {
      settings.forceRTL = value;
    },
  };
  assert.equal(applyDirection(manager, "ar"), true);
  assert.deepEqual(settings, { allowRTL: true, forceRTL: true });
  assert.equal(applyDirection(manager, "fr"), false);
  assert.deepEqual(settings, { allowRTL: false, forceRTL: false });
  manager.isRTL = true;
  assert.equal(applyDirection(manager, "fr"), true);
  assert.equal(applyDirection(manager, "ar"), false);
  assert.deepEqual(settings, { allowRTL: true, forceRTL: true });
});
