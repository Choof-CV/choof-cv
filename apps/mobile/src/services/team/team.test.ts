import assert from "node:assert/strict";
import { test } from "node:test";
import { isTeam, isTeamShare, memberName } from "./team.ts";

test("isTeam et isTeamShare : formes contrôlées", () => {
  const member = {
    userId: "u1",
    firstName: "Rita",
    lastName: "Recrute",
    jobTitle: "RH",
    isRepresentative: true,
    isMe: true,
  };
  assert.equal(isTeam({ members: [member], invitations: [], canManage: true }), true);
  assert.equal(
    isTeam({ members: [{ ...member, isMe: "oui" }], invitations: [], canManage: true }),
    false,
  );
  const share = {
    id: "s1",
    videoCvId: "v1",
    candidate: { firstName: "Alice", lastName: "Test", headline: null },
    from: "Rita Recrute",
    to: "Karim Collègue",
    note: null,
    createdAt: "2026-10-13T10:00:00.000Z",
    read: false,
  };
  assert.equal(isTeamShare(share), true);
  assert.equal(isTeamShare({ ...share, candidate: null }), false);
});

test("memberName : prénom et nom, sinon « Recruteur »", () => {
  assert.equal(memberName({ firstName: "Karim", lastName: "Collègue" }), "Karim Collègue");
  assert.equal(memberName({ firstName: null, lastName: null }), "Recruteur");
});
