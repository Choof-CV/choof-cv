import {
  adminLiveEventSchema,
  campaignViewSchema,
  adminUserSchema,
  adminUserDetailSchema,
  adminCompanySchema,
  adminCompanyDetailSchema,
  adminVideoSchema,
  adminVideoDetailSchema,
  adminReportSchema,
  adminReportDetailSchema,
  adminJobSchema,
  skillProposalSchema,
  adminDataRequestSchema,
  type Schema,
  type StaffRole,
} from "./contracts.ts";
import type { Field } from "./ui.tsx";

export interface Resource {
  id: string;
  title: string;
  path: string;
  envelope?: string;
  roles: StaffRole[];
  schema: Schema<unknown>;
  detail?: Schema<unknown>;
  columns: string[];
  filters: Field[];
}
const both: StaffRole[] = ["ADMIN", "MODERATOR"];
export const RESOURCES: Resource[] = [
  {
    id: "campaigns",
    title: "Annonces professionnelles",
    path: "/v1/admin/campaigns",
    envelope: "campaign",
    roles: both,
    schema: campaignViewSchema,
    columns: ["title", "company", "kind", "sponsored", "status", "endsAt"],
    filters: [{ name: "companyId", label: "Identifiant de l’entreprise" }],
  },
  {
    id: "users",
    title: "Utilisateurs",
    path: "/v1/admin/users",
    envelope: "user",
    roles: ["ADMIN"],
    schema: adminUserSchema,
    detail: adminUserDetailSchema,
    columns: ["name", "email", "role", "status", "verifiedAt"],
    filters: [
      { name: "q", label: "Nom, e-mail ou téléphone" },
      {
        name: "role",
        label: "Rôle",
        type: "select",
        options: ["", "CANDIDATE", "RECRUITER", "ADMIN", "MODERATOR"],
      },
      {
        name: "status",
        label: "État",
        type: "select",
        options: ["", "ACTIVE", "PENDING_VERIFICATION", "SUSPENDED", "DELETION_PENDING"],
      },
    ],
  },
  {
    id: "companies",
    title: "Entreprises",
    path: "/v1/admin/companies",
    envelope: "company",
    roles: ["ADMIN"],
    schema: adminCompanySchema,
    detail: adminCompanyDetailSchema,
    columns: ["name", "verificationStatus", "city", "offers"],
    filters: [
      { name: "q", label: "Rechercher une entreprise" },
      {
        name: "verificationStatus",
        label: "Vérification",
        type: "select",
        options: ["", "PENDING", "VERIFIED", "REJECTED", "RESTRICTED"],
      },
    ],
  },
  {
    id: "video-cvs",
    title: "Modération vidéo",
    path: "/v1/admin/video-cvs",
    envelope: "videoCv",
    roles: both,
    schema: adminVideoSchema,
    detail: adminVideoDetailSchema,
    columns: ["title", "candidate", "status", "pendingReview", "openReports"],
    filters: [
      { name: "queue", label: "File", type: "select", options: ["pending", "all"] },
      {
        name: "status",
        label: "État",
        type: "select",
        options: ["", "PUBLISHED", "DRAFT", "PROCESSING", "REFUSED", "ARCHIVED"],
      },
    ],
  },
  {
    id: "reports",
    title: "Signalements",
    path: "/v1/admin/reports",
    envelope: "report",
    roles: both,
    schema: adminReportSchema,
    detail: adminReportDetailSchema,
    columns: ["targetType", "category", "urgency", "status", "createdAt"],
    filters: [
      { name: "state", label: "Traitement", type: "select", options: ["open", "closed", "all"] },
      {
        name: "targetType",
        label: "Objet",
        type: "select",
        options: [
          "",
          "MESSAGE",
          "CONVERSATION",
          "VIDEO_CV",
          "SPEED_MEETING",
          "JOB_OFFER",
          "COMPANY",
          "CAMPAIGN",
          "LIVE_EVENT",
        ],
      },
      { name: "urgency", label: "Urgence", type: "select", options: ["", "LOW", "NORMAL", "HIGH"] },
    ],
  },
  {
    id: "jobs",
    title: "Offres",
    path: "/v1/admin/jobs",
    envelope: "job",
    roles: both,
    schema: adminJobSchema,
    detail: adminJobSchema,
    columns: ["title", "company", "status", "applications", "removal"],
    filters: [
      { name: "q", label: "Rechercher une offre" },
      { name: "companyId", label: "Identifiant de l’entreprise" },
      {
        name: "status",
        label: "État",
        type: "select",
        options: ["", "DRAFT", "PUBLISHED", "PAUSED", "CLOSED", "ARCHIVED"],
      },
    ],
  },
  {
    id: "live-events",
    title: "Directs",
    path: "/v1/admin/live-events",
    envelope: "liveEvent",
    roles: both,
    schema: adminLiveEventSchema,
    detail: adminLiveEventSchema,
    columns: ["title", "kind", "status", "scheduledAt", "openReports"],
    filters: [
      {
        name: "status",
        label: "État",
        type: "select",
        options: ["", "SCHEDULED", "LIVE", "ENDED", "CANCELLED", "REMOVED"],
      },
    ],
  },
  {
    id: "skill-proposals",
    title: "Compétences proposées",
    path: "/v1/admin/skill-proposals",
    envelope: "proposal",
    roles: both,
    schema: skillProposalSchema,
    columns: ["label", "candidate", "status", "createdAt"],
    filters: [
      {
        name: "status",
        label: "État",
        type: "select",
        options: ["PENDING", "APPROVED", "REJECTED"],
      },
    ],
  },
  {
    id: "data-requests",
    title: "Demandes de données",
    path: "/v1/admin/data-requests",
    envelope: "request",
    roles: ["ADMIN"],
    schema: adminDataRequestSchema,
    columns: ["kind", "email", "status", "createdAt", "handledAt"],
    filters: [
      { name: "kind", label: "Demande", type: "select", options: ["", "EXPORT", "DELETION"] },
      {
        name: "status",
        label: "État",
        type: "select",
        options: ["", "PENDING", "COMPLETED", "CANCELLED"],
      },
    ],
  },
];
export function canAccess(role: StaffRole, id: string): boolean {
  const resource = RESOURCES.find((r) => r.id === id);
  if (resource) return resource.roles.includes(role);
  return (
    ["dashboard", "staff", "speed-meeting-moderation"].includes(id) ||
    (role === "ADMIN" && ["referentials", "content", "settings"].includes(id))
  );
}
export function allowedActions(
  resource: string,
  item: Record<string, unknown>,
  selfId: string,
): string[] {
  switch (resource) {
    case "campaigns":
    case "live-events":
      return item["status"] !== "REMOVED" ? ["remove"] : [];
    case "users":
      return item["id"] === selfId
        ? []
        : item["status"] === "ACTIVE" && item["role"] !== "ADMIN"
          ? ["suspend"]
          : item["status"] === "SUSPENDED"
            ? ["reactivate"]
            : [];
    case "companies":
      return ["verify", "reject", "restrict"];
    case "video-cvs": {
      // Fil public sans compte : retrait motivé (même avant un partage), ou levée d'un retrait.
      const listing = item["publicListing"] as { blockedReason: string | null } | undefined;
      const publicFeed =
        listing === undefined
          ? []
          : listing.blockedReason === null
            ? ["public-listing/remove"]
            : ["public-listing/restore"];
      return [...(item["status"] === "PUBLISHED" ? ["approve", "refuse"] : []), ...publicFeed];
    }
    case "reports":
      return item["status"] === "OPEN"
        ? ["review", "resolve", "dismiss"]
        : item["status"] === "IN_REVIEW"
          ? ["resolve", "dismiss"]
          : [];
    case "jobs":
      return item["status"] !== "DRAFT" && item["removal"] === null ? ["remove"] : [];
    case "skill-proposals":
      return item["status"] === "PENDING" ? ["approve", "reject"] : [];
    case "data-requests":
      return item["kind"] === "DELETION" && item["status"] === "PENDING"
        ? item["userId"] === null
          ? ["erase"]
          : ["cancel", "erase"]
        : [];
    default:
      return [];
  }
}
