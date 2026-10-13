import { describe, expect, it } from "vitest";
import { signupSource } from "../src/auth/auth.service.js";

// Origine des inscriptions (CDC §14 « Acquisition », arbitrage A14).
describe("code de source du lien d'inscription", () => {
  it("normalisé (espaces, majuscules) ; 1 à 40 caractères a-z, 0-9, « - » et « _ »", () => {
    expect(signupSource(" Salon-Casablanca ")).toBe("salon-casablanca");
    expect(signupSource("ecole_x2026")).toBe("ecole_x2026");
    expect(signupSource("x".repeat(40))).toBe("x".repeat(40));
  });

  it("toute autre valeur est ignorée, jamais enregistrée", () => {
    expect(signupSource(undefined)).toBeNull();
    expect(signupSource("")).toBeNull();
    expect(signupSource("x".repeat(41))).toBeNull();
    expect(signupSource("-tiret")).toBeNull();
    expect(signupSource("https://exemple.test/?x=1")).toBeNull();
    expect(signupSource("salon casablanca")).toBeNull();
    expect(signupSource("omar@example.com")).toBeNull();
  });
});
