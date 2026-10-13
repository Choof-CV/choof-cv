// Optional local headless browser verification. Fixtures live only in request interception.
// No production fallback, API mutation, account provisioning or database seed.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const modulePath = process.env.ADMIN_PLAYWRIGHT_MODULE;
const { chromium } = await import(modulePath ? pathToFileURL(modulePath).href : "playwright-core");
const browser = await chromium.launch({
  headless: true,
  ...(process.env.ADMIN_BROWSER_EXECUTABLE
    ? { executablePath: process.env.ADMIN_BROWSER_EXECUTABLE }
    : {}),
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const id = "11111111-1111-4111-8111-111111111111";
const candidateId = "22222222-2222-4222-8222-222222222222";
const now = "2026-10-05T12:00:00Z";
let role = "ADMIN";
const staff = () => ({ id, role, email: "staff@example.test", phone: null, createdAt: now });
let user = {
  id: candidateId,
  role: "CANDIDATE",
  status: "ACTIVE",
  email: "candidate@example.test",
  phone: null,
  name: "Test Candidate",
  company: null,
  suspendedAt: null,
  suspensionReason: null,
  verifiedAt: now,
  createdAt: now,
  activity: { applications: 1, videoCvs: 1, reportsFiled: 0, reportsReceived: 1 },
  history: [],
};
let company = {
  id: candidateId,
  name: "Test Company",
  verificationStatus: "PENDING",
  verificationReason: null,
  verifiedAt: null,
  decidedAt: null,
  sector: null,
  city: null,
  sizeRange: null,
  description: "Test-only company",
  websiteUrl: null,
  socialUrls: [],
  representative: null,
  offers: { published: 1, total: 1 },
  createdAt: now,
  history: [],
};
let video = {
  id: candidateId,
  status: "PUBLISHED",
  title: "Test Video",
  candidate: { userId: candidateId, firstName: "Test", lastName: "Candidate" },
  durationMs: 30000,
  mimeType: "video/mp4",
  publishedAt: now,
  reviewedAt: null,
  pendingReview: true,
  openReports: 0,
  refusalReason: null,
  moderationReason: null,
  createdAt: now,
  reports: [],
  history: [],
};
let report = {
  id: candidateId,
  targetType: "VIDEO_CV",
  targetId: candidateId,
  category: "SPAM",
  urgency: "LOW",
  status: "OPEN",
  description: "Test-only report",
  reporter: null,
  decision: null,
  decisionReason: null,
  handledAt: null,
  createdAt: now,
  evidence: {
    body: "Test evidence <script>attack</script> token=private-test-secret",
    sessionToken: "private-test-token",
  },
  concerned: { candidateUserId: candidateId, companyId: null, videoCvId: candidateId },
  history: [],
};
const stats = {
  generatedAt: now,
  accounts: {
    byRoleAndStatus: { CANDIDATE: { ACTIVE: 1 } },
    registeredLast30Days: 1,
    verificationRate: 1,
    originLast30Days: {
      byPlatform: { ios: 1, android: 0, unknown: 0 },
      bySource: [{ source: "salon-casablanca", registrations: 1, verified: 1 }],
    },
  },
  activation: {
    candidatesWithProfile: 1,
    candidatesWithPublishedVideo: 1,
    candidatesWithApplication: 1,
    recruitersWithCompany: 1,
    companiesVerified: 0,
    companiesWithPublishedOffer: 1,
    recruitersWithSavedProfile: 1,
  },
  videos: { PUBLISHED: 1 },
  offers: { PUBLISHED: 1 },
  applications: { SENT: 1 },
  recruitment: {
    applicationsViewed: 0,
    shortlisted: 0,
    interviews: 0,
    hired: 0,
    speedMeetingDecisions: {},
  },
  engagement: {
    messagesLast30Days: 0,
    jobFavorites: 1,
    candidateFavorites: 1,
    videoViewsLast30Days: 1,
    searchesLast30Days: 2,
    activeUsersLast7Days: 3,
    returningUsersLast7Days: 1,
  },
  moderation: {
    reports: { OPEN: 1 },
    averageHandlingHours: null,
    videosRefused: 0,
    accountsSuspended: 0,
    deletionRequestsPending: 0,
    offersRemoved: 0,
    speedMeetingsRemoved: 0,
  },
  technical: {
    apiErrorsLast7Days: 0,
    mobileErrorsLast7Days: 0,
    videoProcessingFailures: 0,
    videoFailureRate: null,
    responseTimes: {
      requestsLast7Days: 120,
      medianMs: 100,
      p95Ms: 500,
      over2sRate: 0.0083,
      serverErrorRate: 0,
      uploadsLast7Days: 2,
      uploadP95Ms: 5000,
      slowestOperations: [
        {
          operation: "RecruiterDiscoveryController.feed",
          requests: 20,
          averageMs: 240,
          p95Ms: 750,
          over2sRate: 0,
        },
      ],
    },
    availability: { last7Days: 0.9986, observedSince: "2026-10-12T00:00:00Z" },
  },
};
const settings = {
  videoCv: { minDurationSeconds: 30, maxDurationSeconds: 90 },
  messaging: {
    maxMessagesPerMinute: 20,
    maxUnansweredMessages: 5,
    maxNewConversationsPerDay: 20,
    maxReportsPerDay: 20,
  },
  recruiter: { unverifiedMaxOpenOffers: null, dailyInvitationLimit: 20 },
  app: { minVersionIos: null, minVersionAndroid: null },
};
const weights = {
  version: 1,
  skills: 30,
  occupation: 20,
  location: 15,
  experience: 15,
  availability: 10,
  languagesEducation: 10,
  reason: null,
  createdByUserId: null,
  createdAt: now,
};
const mutations = [];
let meeting = {
  id: candidateId,
  status: "PUBLISHED",
  title: "Test Meeting",
  description: null,
  city: {
    id,
    code: "TEST_CITY",
    labelFr: "Test City",
    labelAr: "test-only supplied label",
    regionId: id,
  },
  mode: "IN_PERSON",
  address: "Test-only address",
  access: "PUBLIC",
  urgent: false,
  date: "2026-10-05",
  startTime: "12:00",
  endTime: "13:00",
  startsAt: now,
  endsAt: "2026-10-05T13:00:00Z",
  interviewMinutes: 10,
  places: 5,
  placesLeft: 5,
  criteria: {
    occupation: null,
    region: null,
    minExperienceYears: null,
    skills: [],
    availableByEvent: false,
  },
  cancelReason: null,
  jobOffer: null,
  visioUrl: null,
  alertReach: null,
  alert: null,
  dashboard: {
    confirmed: 0,
    waitlisted: 0,
    invited: 0,
    declined: 0,
    cancelled: 0,
    checkedIn: 0,
    inInterview: 0,
    done: 0,
    noShow: 0,
    decisions: { SHORTLISTED: 0, FURTHER_INTERVIEW: 0, HIRED: 0, REJECTED: 0, TO_REVIEW: 0 },
  },
  removal: null,
  publishedAt: now,
  openedAt: null,
  closedAt: null,
  cancelledAt: null,
  createdAt: now,
  updatedAt: now,
  company: { id, name: "Test Company", verificationStatus: "VERIFIED" },
  openReports: 0,
  history: [],
};
const unexpected = [];
const errors = [];
let erasureCalls = 0;
let deletionRequest = {
  id: candidateId,
  userId: candidateId,
  userRole: "CANDIDATE",
  email: "synthetic@example.test",
  phone: null,
  kind: "DELETION",
  status: "PENDING",
  createdAt: now,
  handledAt: null,
  note: null,
};
let listFailure = false;
page.on("pageerror", (e) => errors.push(e.message));
await page.route("**/v1/**", async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname;
  const method = request.method();
  const fulfill = (body, status = 200) =>
    route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  if (path === "/v1/auth/login")
    return fulfill({
      session: { token: "synthetic-browser-session", expiresAt: now },
      user: staff(),
    });
  if (path === "/v1/auth/me") return fulfill({ user: staff() });
  if (path === "/v1/auth/logout") return route.fulfill({ status: 204 });
  assert.equal(request.headers()["authorization"], "Bearer synthetic-browser-session");
  if (method === "POST" || method === "PUT") {
    const body = request.postDataJSON();
    mutations.push({ path, body });
    if (path === `/v1/admin/data-requests/${candidateId}/erase`) {
      assert.equal(body.confirmRequestId, candidateId);
      erasureCalls++;
      deletionRequest = {
        ...deletionRequest,
        userId: null,
        email: null,
        status: erasureCalls === 1 ? "PENDING" : "COMPLETED",
        handledAt: erasureCalls === 1 ? null : now,
      };
      return fulfill({ completed: erasureCalls > 1, pendingMedia: erasureCalls === 1 ? 2 : 0 });
    }
    if (path.endsWith("/suspend")) {
      user = { ...user, status: "SUSPENDED", suspensionReason: body.reason, suspendedAt: now };
      return fulfill({ user });
    }
    if (path.endsWith("/reactivate")) {
      user = { ...user, status: "ACTIVE", suspensionReason: null, suspendedAt: null };
      return fulfill({ user });
    }
    if (path.endsWith("/verify")) {
      company = { ...company, verificationStatus: "VERIFIED", verifiedAt: now };
      return fulfill({ company });
    }
    if (path === `/v1/admin/video-cvs/${candidateId}/approve`) {
      video = { ...video, reviewedAt: now, pendingReview: false };
      return fulfill({ videoCv: video });
    }
    if (path.endsWith("/resolve")) {
      report = {
        ...report,
        status: "RESOLVED",
        decision: body.decision,
        decisionReason: body.reason,
        handledAt: now,
      };
      return fulfill({ report });
    }
    if (path.endsWith("/review")) {
      assert.equal(body, null);
      report = { ...report, status: "IN_REVIEW" };
      return fulfill({ report });
    }
    if (path === "/v1/admin/settings") return fulfill(body);
    if (path === `/v1/admin/speed-meetings/${candidateId}/remove`) {
      meeting = { ...meeting, status: "REMOVED", removal: { reason: body.reason, removedAt: now } };
      return fulfill({ speedMeeting: meeting });
    }
  }
  if (path === "/v1/admin/stats") return fulfill(stats);
  if (path === `/v1/admin/speed-meetings/${candidateId}`) return fulfill({ speedMeeting: meeting });
  if (path === "/v1/admin/settings") return fulfill(settings);
  if (path === "/v1/admin/matching/weights")
    return fulfill({ current: weights, history: [weights] });
  if (path === "/v1/admin/users")
    return listFailure
      ? fulfill({ code: "SERVICE_UNAVAILABLE", status: 503 }, 503)
      : fulfill({
          items: url.searchParams.has("cursor") ? [] : [user],
          nextCursor: url.searchParams.has("cursor") ? null : "test-cursor",
        });
  if (path === `/v1/admin/users/${candidateId}`) return fulfill({ user });
  if (path.startsWith("/v1/admin/content/consents/")) return fulfill({ items: [] });
  if (path === "/v1/admin/companies") return fulfill({ items: [company], nextCursor: null });
  if (path === `/v1/admin/companies/${candidateId}`) return fulfill({ company });
  if (path === "/v1/admin/video-cvs") return fulfill({ items: [video], nextCursor: null });
  if (path === `/v1/admin/video-cvs/${candidateId}`) return fulfill({ videoCv: video });
  if (path.endsWith("/video")) return fulfill({ code: "SERVICE_UNAVAILABLE", status: 503 }, 503);
  if (path === "/v1/admin/reports")
    return fulfill({ items: report.status === "RESOLVED" ? [] : [report], nextCursor: null });
  if (path === `/v1/admin/reports/${candidateId}`) return fulfill({ report });
  if (path === "/v1/admin/data-requests")
    return fulfill({ items: [deletionRequest], nextCursor: null });
  if (["/v1/admin/jobs", "/v1/admin/skill-proposals"].includes(path))
    return fulfill({ items: [], nextCursor: null });
  if (
    path.startsWith("/v1/admin/referentials/") ||
    ["/v1/admin/content/pages", "/v1/admin/content/banners", "/v1/admin/content/versions"].includes(
      path,
    )
  )
    return fulfill({ items: [] });
  unexpected.push({ path, method });
  return fulfill({ code: "NOT_FOUND", status: 404 }, 404);
});
async function login() {
  await page.getByLabel("E-mail ou téléphone").fill("staff@example.test");
  await page.getByLabel("Mot de passe").fill("test-only-password");
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await page.getByRole("heading", { name: "Tableau de bord", exact: true }).waitFor();
}
async function go(name) {
  await page.getByRole("link", { name, exact: true }).click();
  await page.getByRole("heading", { name, exact: true }).waitFor();
}
try {
  await page.goto(process.env.ADMIN_BROWSER_URL ?? "http://127.0.0.1:4173/");
  await login();
  await page.getByText("Inscriptions · 30 jours", { exact: true }).waitFor();
  await mkdir("dist/browser-evidence", { recursive: true });
  await page.screenshot({ path: "dist/browser-evidence/dashboard-desktop.png", fullPage: true });
  await go("Utilisateurs");
  await page.getByRole("button", { name: "Inspecter Test Candidate", exact: true }).click();
  await page.getByRole("button", { name: "Suspendre", exact: true }).waitFor();
  await page.getByRole("button", { name: "Suspendre", exact: true }).click();
  await page.getByRole("dialog").waitFor();
  assert.equal(mutations.length, 0);
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  assert.equal(mutations.length, 0);
  await page.getByRole("button", { name: "Suspendre", exact: true }).click();
  await page.getByLabel("Motif *", { exact: true }).fill("Test-only moderation reason");
  await page.getByRole("button", { name: "Confirmer", exact: true }).click();
  await page.getByText("Opération enregistrée.", { exact: true }).waitFor();
  assert.equal(mutations[0].body.reason, "Test-only moderation reason");
  await page.getByRole("button", { name: "Suivant", exact: true }).click();
  await page.getByText("Aucun résultat.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Précédent", exact: true }).click();
  await page.getByRole("button", { name: "Inspecter Test Candidate", exact: true }).click();
  await page.getByRole("button", { name: "Réactiver", exact: true }).waitFor();
  await page.setViewportSize({ width: 820, height: 1100 });
  await page.screenshot({ path: "dist/browser-evidence/users-tablet.png", fullPage: true });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );
  await go("Entreprises");
  await page.getByRole("button", { name: "Inspecter Test Company", exact: true }).click();
  await page.getByRole("button", { name: "Vérifier", exact: true }).click();
  await page.getByRole("button", { name: "Confirmer", exact: true }).click();
  await page.getByText("Opération enregistrée.", { exact: true }).waitFor();
  await go("Modération vidéo");
  await page.getByRole("button", { name: "Inspecter Test Video", exact: true }).click();
  await page.getByText("Lecture privée indisponible.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Approuver", exact: true }).click();
  await page.getByRole("button", { name: "Confirmer", exact: true }).click();
  await page.getByText("Opération enregistrée.", { exact: true }).waitFor();
  await go("Signalements");
  await page.getByRole("button", { name: `Inspecter ${candidateId}`, exact: true }).click();
  await page.getByRole("button", { name: "Clore avec décision", exact: true }).waitFor();
  assert.equal((await page.locator("body").innerText()).includes("private-test-secret"), false);
  assert.equal((await page.locator("body").innerText()).includes("private-test-token"), false);
  await page.getByRole("button", { name: "Prendre en charge", exact: true }).click();
  await page.getByRole("button", { name: "Confirmer", exact: true }).click();
  await page.getByText("Opération enregistrée.", { exact: true }).waitFor();
  await page.getByRole("button", { name: `Inspecter ${candidateId}`, exact: true }).click();
  await page.getByRole("button", { name: "Clore avec décision", exact: true }).waitFor();
  await page.getByRole("button", { name: "Clore avec décision", exact: true }).click();
  await page.getByLabel("Motif *", { exact: true }).fill("Test-only closure reason");
  await page.getByRole("button", { name: "Confirmer", exact: true }).click();
  await page.getByText("Opération enregistrée.", { exact: true }).waitFor();
  await go("Référentiels");
  await page.getByText("Aucune référence.", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Ajouter une référence", exact: true }).click();
  await page.getByLabel("Libellé arabe approuvé *", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await go("Événements signalés");
  await page.getByLabel("Identifiant de l’événement", { exact: true }).fill(candidateId);
  await page.getByRole("button", { name: "Inspecter l’événement", exact: true }).click();
  await page.getByRole("heading", { name: "Test Meeting", exact: true }).waitFor();
  await page.getByRole("button", { name: "Retirer l’événement", exact: true }).click();
  await page.getByLabel("Motif *", { exact: true }).fill("Test-only event removal reason");
  await page.getByRole("button", { name: "Confirmer", exact: true }).click();
  await page.getByText("Test-only event removal reason", { exact: true }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Retirer l’événement", exact: true }).count(),
    0,
  );
  await go("Contenus");
  await page.getByRole("heading", { name: "CGU", exact: true }).waitFor();
  assert.ok(await page.getByText("Contenu approuvé non fourni", { exact: true }).count());
  await go("Paramètres");
  await page
    .getByRole("heading", { name: "Pondérations du matching · version 1", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Vérifier et enregistrer", exact: true }).first().click();
  await page.getByRole("dialog").waitFor();
  assert.equal(mutations.length, 6);
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await go("Demandes de données");
  await page.getByRole("button", { name: `Inspecter ${candidateId}`, exact: true }).click();
  await page
    .getByRole("button", { name: "Effacer définitivement / reprendre l’effacement", exact: true })
    .click();
  await page.getByLabel("Identifiant de demande *", { exact: false }).fill(id);
  await page.getByRole("button", { name: "Confirmer", exact: true }).click();
  await page
    .getByText("L’identifiant de confirmation ne correspond pas.", { exact: true })
    .waitFor();
  assert.equal(erasureCalls, 0);
  await page.getByLabel("Identifiant de demande *", { exact: false }).fill(candidateId);
  await page.getByRole("button", { name: "Confirmer", exact: true }).click();
  await page
    .getByText("Effacement des médias en attente (2). Reprenez l’opération pour réessayer.", {
      exact: true,
    })
    .waitFor();
  await page.getByRole("button", { name: `Inspecter ${candidateId}`, exact: true }).click();
  assert.equal(
    await page
      .getByRole("button", { name: "Annuler la demande de suppression", exact: true })
      .count(),
    0,
  );
  await page
    .getByRole("button", { name: "Effacer définitivement / reprendre l’effacement", exact: true })
    .click();
  await page.getByLabel("Identifiant de demande *", { exact: false }).fill(candidateId);
  await page.getByRole("button", { name: "Confirmer", exact: true }).click();
  await page.getByText("Données applicatives et médias effacés.", { exact: true }).waitFor();
  assert.equal(erasureCalls, 2);
  await go("Utilisateurs");
  listFailure = true;
  await page.getByRole("button", { name: "Actualiser", exact: true }).click();
  await page.getByText("Service indisponible. Réessayez plus tard.", { exact: true }).waitFor();
  listFailure = false;
  await page.getByRole("button", { name: "Réessayer", exact: true }).click();
  await page.getByRole("button", { name: "Inspecter Test Candidate", exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("link", { name: "Tableau de bord", exact: true }).waitFor();
  await page.screenshot({ path: "dist/browser-evidence/navigation-mobile.png", fullPage: true });
  await page.getByRole("button", { name: "Déconnexion", exact: true }).click();
  await page.getByRole("heading", { name: "Connexion du personnel", exact: true }).waitFor();
  role = "MODERATOR";
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("http://127.0.0.1:4173/");
  await login();
  assert.equal(await page.getByRole("link", { name: "Utilisateurs", exact: true }).count(), 0);
  await page.goto("http://127.0.0.1:4173/#/settings");
  await page
    .getByText("Cette page n’existe pas ou n’est pas autorisée pour votre rôle.", { exact: true })
    .waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  console.log(
    "Browser smoke passed: admin login, dashboard, user suspension/cancel/reactivation state, pagination, company verification, video moderation/media error, report evidence/closure, references, content gaps, settings confirmation, error/retry, responsive widths, logout and moderator direct-route denial. All API responses were intercepted test fixtures; this is not staging/provider acceptance.",
  );
} finally {
  await browser.close();
}
