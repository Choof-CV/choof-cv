import { createHmac, randomBytes, randomUUID } from "node:crypto";
import {
  Inject,
  Injectable,
  Optional,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import { tap } from "rxjs";
import type { AuthenticatedRequest } from "../auth/session.guard.js";
import { AnalyticsStore, clientInfo } from "./analytics.store.js";

/** Observed successful API operations, not distinct users, first actions or business KPI formulas. */
export const ANALYTICS_OPERATIONS: Readonly<Record<string, string>> = {
  "IdentityController.verify": "registration_verified",
  "IdentityController.login": "login",
  "AuthController.verify": "registration_verified",
  "AuthController.login": "login",
  // Recherches (§14 « Engagement : … recherches ») : comptées seulement avec un mot-clé ou un filtre.
  "CandidateJobsController.search": "job_search",
  "RecruiterDiscoveryController.search": "candidate_search",
  "CandidateFavoritesController.add": "favorite_added",
  "RecruiterDiscoveryController.addFavorite": "favorite_added",
  "CandidateProfileController.save": "profile_saved",
  "CandidateVideoController.create": "video_upload",
  "CandidateVideoController.replaceMedia": "video_upload",
  "CandidateVideoController.publish": "video_publish",
  "CandidateJobsController.detail": "offer_view",
  "CandidateApplicationsController.apply": "application_submission",
  "RecruiterInvitationsController.inviteToApply": "invitation_sent",
  "RecruiterInvitationsController.inviteToInterview": "invitation_sent",
  "CandidateConversationsController.send": "message_sent",
  "RecruiterConversationsController.send": "message_sent",
  "CandidateConversationsController.sendAttachment": "message_sent",
  "RecruiterConversationsController.sendAttachment": "message_sent",
  "CandidateSpeedMeetingsController.act:register": "speed_meeting_registration",
  "CandidateSpeedMeetingsController.act:check-in": "speed_meeting_check_in",
  "AdminVideoCvsController.approve": "moderation_action",
  "AdminVideoCvsController.refuse": "moderation_action",
  "AdminCompaniesController.verify": "moderation_action",
  "AdminCompaniesController.reject": "moderation_action",
  "AdminCompaniesController.restrict": "moderation_action",
  "AdminUsersController.suspend": "moderation_action",
  "AdminUsersController.reactivate": "moderation_action",
  "AdminJobsController.remove": "moderation_action",
  "AdminSpeedMeetingsController.remove": "moderation_action",
  "AdminReportsController.resolve": "moderation_action",
  "AdminReportsController.dismiss": "moderation_action",
};
export interface OperationEvent {
  id: string;
  action: string;
  version: 1;
  occurredAt: string;
  actor: string | null;
  actorScope: "api-process";
  outcome: "success" | "failure";
  context: { operation: string };
}
/** Process-scoped HMAC: no identity, credential, URL, message or legal content enters the event. */
export function operationEvent(
  operation: string,
  outcome: "success" | "failure",
  userId: string | undefined,
  key: Buffer,
): OperationEvent | null {
  const action = ANALYTICS_OPERATIONS[operation];
  if (!action || (outcome === "failure" && !action.startsWith("video_"))) return null;
  return {
    id: randomUUID(),
    action,
    version: 1,
    occurredAt: new Date().toISOString(),
    actor: userId ? createHmac("sha256", key).update(userId).digest("hex") : null,
    actorScope: "api-process",
    outcome,
    context: { operation },
  };
}
/** Opérations de liste comptées comme recherche seulement si un mot-clé ou un filtre est donné. */
const SEARCHES = new Set(["CandidateJobsController.search", "RecruiterDiscoveryController.search"]);
const PAGING = new Set(["cursor", "limit"]);
export function isFilteredSearch(query: Record<string, unknown> | undefined): boolean {
  return Object.entries(query ?? {}).some(
    ([key, value]) => !PAGING.has(key) && value !== undefined && value !== "",
  );
}

@Injectable()
export class AnalyticsInterceptor implements NestInterceptor {
  private readonly key = randomBytes(32);
  constructor(
    @Inject(PinoLogger) private readonly logger: PinoLogger,
    @Optional() @Inject(AnalyticsStore) private readonly store?: AnalyticsStore,
  ) {}
  intercept(context: ExecutionContext, next: CallHandler) {
    let operation = `${context.getClass().name}.${context.getHandler().name}`;
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (operation === "CandidateSpeedMeetingsController.act")
      operation += `:${request.params["action"]}`;
    if (SEARCHES.has(operation) && !isFilteredSearch(request.query as Record<string, unknown>)) {
      return next.handle();
    }
    const emit = (outcome: "success" | "failure", response?: unknown) => {
      let userId = request.auth?.user.id;
      if (
        [
          "AuthController.verify",
          "AuthController.login",
          "IdentityController.verify",
          "IdentityController.login",
        ].includes(operation) &&
        typeof response === "object" &&
        response !== null &&
        ("user" in response || "account" in response)
      ) {
        const user =
          "user" in response ? response.user : "account" in response ? response.account : undefined;
        if (
          typeof user === "object" &&
          user !== null &&
          "id" in user &&
          typeof user.id === "string"
        )
          userId = user.id;
      }
      const event = operationEvent(operation, outcome, userId, this.key);
      if (event) {
        // Base de l'API (pseudonyme stable, §13) ; écriture sans attente, jamais bloquante.
        try {
          this.store?.record({
            action: event.action,
            version: event.version,
            outcome,
            operation,
            userId,
            client: clientInfo(request.headers),
          });
        } catch {
          /* Telemetry must never alter a business result. */
        }
        try {
          this.logger.info({ analytics: event }, "product_operation");
        } catch {
          /* Telemetry must never alter a business result. */
        }
      }
    };
    return next.handle().pipe(
      tap({
        next: (response: unknown) => emit("success", response),
        error: () => emit("failure"),
      }),
    );
  }
}
