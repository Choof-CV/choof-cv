import { describe, expect, it } from "vitest";
import { talentDigestSchema } from "../src/matching/matching.schemas.js";
import type { PendingPush } from "../src/notifications/notifications.repository.js";
import { pushMessageFor } from "../src/notifications/push-dispatcher.js";

// « Nouveaux talents pour vous » (D-074) : réglage du recruteur et texte du push.

const pending: PendingPush = {
  id: "6f1c1b0e-8a7b-4c39-9f0e-2c1d3b4a5e6f",
  user_id: "0e0b5b6a-1c2d-4e3f-8a9b-0c1d2e3f4a5b",
  type: "TALENT_DIGEST",
  data: { count: 3 },
  conversation_id: null,
  invitation_id: null,
  speed_meeting_id: null,
  push_attempts: 0,
  push_allowed: true,
};

describe("nouveaux talents pour vous", () => {
  it("push : nombre de nouveaux profils seulement, jamais un nom ; rien sans nouveau profil", () => {
    expect(pushMessageFor(pending)).toEqual({
      title: "Nouveaux talents pour vous",
      body: "3 nouveaux profils correspondent à votre entreprise sur Choof CV.",
      data: { notificationId: pending.id, type: "TALENT_DIGEST" },
    });
    expect(pushMessageFor({ ...pending, data: { count: 1 } })?.body).toBe(
      "1 nouveau profil correspond à votre entreprise sur Choof CV.",
    );
    expect(pushMessageFor({ ...pending, data: { count: 0 } })).toBeNull();
    expect(pushMessageFor({ ...pending, data: {} })).toBeNull();
  });

  it("fréquence : chaque semaine, chaque jour ou jamais ; tout autre champ refusé", () => {
    for (const frequency of ["WEEKLY", "DAILY", "OFF"]) {
      expect(talentDigestSchema.parse({ frequency })).toEqual({ frequency });
    }
    expect(talentDigestSchema.safeParse({ frequency: "HOURLY" }).success).toBe(false);
    expect(talentDigestSchema.safeParse({}).success).toBe(false);
    expect(talentDigestSchema.safeParse({ frequency: "DAILY", hour: 8 }).success).toBe(false);
  });
});
