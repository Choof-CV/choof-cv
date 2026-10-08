import { describe, expect, it } from "vitest";
import { parseCreate, STAFF_PASSWORD_MIN_LENGTH } from "../db/staff.js";

// Création des comptes d'administration en ligne de commande (Lot 3.K) : arguments stricts.
describe("db/staff.ts create", () => {
  it("rôle d'administration, adresse en minuscules, fichier du mot de passe", () => {
    expect(
      parseCreate([
        "--role",
        "ADMIN",
        "--email",
        " Admin@Example.com ",
        "--password-file",
        "/run/secret",
      ]),
    ).toEqual({ role: "ADMIN", email: "admin@example.com", passwordFile: "/run/secret" });
    expect(
      parseCreate(["--email", "m@example.com", "--role", "MODERATOR", "--password-file", "f"])
        ?.role,
    ).toBe("MODERATOR");
  });

  it("refus : rôle public ou inconnu, adresse invalide, argument manquant, en double ou inconnu", () => {
    for (const args of [
      ["--role", "CANDIDATE", "--email", "a@example.com", "--password-file", "f"],
      ["--role", "ROOT", "--email", "a@example.com", "--password-file", "f"],
      ["--role", "ADMIN", "--email", "pas-une-adresse", "--password-file", "f"],
      ["--role", "ADMIN", "--email", "a@example.com"],
      ["--role", "ADMIN", "--role", "ADMIN", "--email", "a@example.com", "--password-file", "f"],
      ["--role", "ADMIN", "--email", "a@example.com", "--password", "secret"],
      ["--role", "ADMIN", "--email", "a@example.com", "--password-file"],
    ]) {
      expect(parseCreate(args), args.join(" ")).toBeNull();
    }
    expect(STAFF_PASSWORD_MIN_LENGTH).toBeGreaterThanOrEqual(12);
  });
});
