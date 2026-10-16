import { it } from "node:test";
import assert from "node:assert/strict";
import { recruiterSection } from "./navigation.ts";
import { recruiterWebLinking } from "./linking.ts";
it("keeps candidate and authenticated screens out of the signed-out web router", () => {
  const publicScreens = recruiterWebLinking(false).config?.screens;
  assert.ok(publicScreens?.Login);
  assert.equal(publicScreens?.Recruiter, undefined);
  assert.equal(publicScreens?.Candidate, undefined);
  const privateScreens = recruiterWebLinking(true).config?.screens;
  assert.ok(privateScreens?.RecruiterTeam);
  assert.equal(privateScreens?.Candidate, undefined);
  assert.equal(privateScreens?.Login, undefined);
});
it("keeps the parent section selected on detail routes", () => {
  assert.equal(recruiterSection("RecruiterJobEditor"), "Jobs");
  assert.equal(recruiterSection("ReceivedApplications"), "Applications");
  assert.equal(recruiterSection("Conversation"), "Messages");
  assert.equal(recruiterSection("RecruiterSpeedMeeting"), "RecruiterSpeedMeetings");
  assert.equal(recruiterSection("CampaignEditor"), "RecruiterCampaigns");
  assert.equal(recruiterSection("RecruiterTeam"), "RecruiterTeam");
});
