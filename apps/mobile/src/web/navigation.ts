/** Active sidebar section for detail/edit routes. */
export function recruiterSection(route: string): string {
  if (
    route === "ReceivedApplications" ||
    route.startsWith("RecruiterApplication") ||
    route === "ApplicationInvitation"
  )
    return "Applications";
  if (route === "RecruiterJobDetail" || route === "RecruiterJobEditor") return "Jobs";
  if (route === "Conversation") return "Messages";
  if (route === "RecruiterSpeedMeeting" || route === "SpeedMeetingEditor")
    return "RecruiterSpeedMeetings";
  if (route === "CampaignEditor") return "RecruiterCampaigns";
  if (
    route === "RecruiterCandidateDetail" ||
    route === "InviteToApply" ||
    route === "RecruiterInvitations" ||
    route === "RecruiterCandidateDismissals"
  )
    return "Discover";
  return route;
}
