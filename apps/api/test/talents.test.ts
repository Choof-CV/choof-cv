import { describe, expect, it } from "vitest";
import { ConfigError, loadApiConfig } from "../src/config/app-config.js";
import { publicTalentSchema, talentsQuerySchema } from "../src/talents/talents.schemas.js";
import { publicTalentView } from "../src/talents/talents.service.js";

const secret = () => "mot-de-passe-de-test\n";

describe("fil public des CV vidéo", () => {
  it("vue publique : présentation réduite, sans clé de stockage, nom de famille ni identifiant de compte", () => {
    const view = publicTalentView({
      video_cv_id: "00000000-0000-4000-8000-000000000001",
      video_title: "Développeuse web",
      duration_ms: 45_000,
      width: 1080,
      height: 1920,
      video_key: "candidate-media/secret-video",
      video_mime: "video/mp4",
      video_size_bytes: "1000",
      thumbnail_key: "candidate-media/secret-thumbnail",
      thumbnail_mime: "image/jpeg",
      has_stream: true,
      has_subtitles: false,
      occupation: null,
      video_skills: [],
      published_at: new Date("2026-10-15T10:00:00.000Z"),
      first_name: "Salma",
      headline: null,
      city: null,
      availability: "IMMEDIATE",
      available_from: null,
      work_types: ["FULL_TIME"],
    });
    expect(publicTalentSchema.safeParse(view).success).toBe(true);
    expect(JSON.stringify(view)).not.toContain("candidate-media");
    expect(Object.keys(view.candidate)).not.toContain("lastName");
  });

  it("pagination bornée : 5 par défaut, 10 au plus, paramètre inconnu refusé", () => {
    expect(talentsQuerySchema.parse({}).limit).toBe(5);
    expect(talentsQuerySchema.safeParse({ limit: "11" }).success).toBe(false);
    expect(talentsQuerySchema.safeParse({ q: "react" }).success).toBe(false);
  });

  it("TRUST_PROXY_HOPS : absent par défaut, borné, pour l'adresse réelle derrière un reverse proxy", () => {
    expect(loadApiConfig({ DATABASE_PASSWORD_FILE: "/pw" }, secret).trustProxyHops).toBeUndefined();
    expect(
      loadApiConfig({ DATABASE_PASSWORD_FILE: "/pw", TRUST_PROXY_HOPS: "1" }, secret)
        .trustProxyHops,
    ).toBe(1);
    expect(() =>
      loadApiConfig({ DATABASE_PASSWORD_FILE: "/pw", TRUST_PROXY_HOPS: "9" }, secret),
    ).toThrow(ConfigError);
  });
});
