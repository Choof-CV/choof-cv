import { describe, expect, it } from "vitest";
import { PUBLIC_LISTING_TEXT_VERSION as SEED_VERSION } from "../db/recette/demo-feed-seed.js";
import { PUBLIC_LISTING_TEXT_VERSION } from "../src/candidate-profile/candidate-video.schemas.js";

describe("démonstration du fil", () => {
  it("la version du texte du fil public recopiée dans le script de démo suit celle de l'API", () => {
    expect(SEED_VERSION).toBe(PUBLIC_LISTING_TEXT_VERSION);
  });
});
