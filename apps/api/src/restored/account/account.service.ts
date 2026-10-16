import { IdentityAdministrationStore } from "../identity-administration.store.js";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { AuthenticatedSession } from "../auth/auth.service.js";
import { toPage } from "../candidate-jobs/pagination.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { AccountRepository, type DataRequestRow } from "./account.repository.js";
import type {
  AdminDataRequestsQuery,
  AdminDataRequestView,
  DataRequestView,
  Preferences,
} from "./account.schemas.js";

type Page<T> = { items: T[]; nextCursor: string | null };
const iso = (value: Date | null) => (value === null ? null : value.toISOString());

function requestView(row: DataRequestRow): DataRequestView {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    handledAt: iso(row.handled_at),
  };
}

function adminView(row: DataRequestRow): AdminDataRequestView {
  return {
    ...requestView(row),
    userId: row.user_id,
    userRole: row.user_role,
    email: row.email,
    phone: row.phone,
    note: row.note,
  };
}

/** Comptes publics seulement : les comptes d'administration ne sont pas concernés par ces demandes. */
function publicRole(session: AuthenticatedSession): "CANDIDATE" | "RECRUITER" {
  const role = session.user.role;
  if (role !== "CANDIDATE" && role !== "RECRUITER") {
    throw new ProblemException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN);
  }
  return role;
}

/**
 * Compte de la session (Lot 10) : langue (§6.1, §13) ; droits sur les données (§11) : copie des données remise
 * immédiatement et tracée ; demande de suppression confirmée par le mot de passe, tracée, compte aussitôt inactif.
 * Effacement définitif explicite par un administrateur ; dossiers avec obligations de conservation laissés en attente.
 */
@Injectable()
export class AccountService {
  constructor(
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(IdentityAdministrationStore)
    private readonly currentIdentity: IdentityAdministrationStore,
  ) {}

  async preferences(session: AuthenticatedSession): Promise<Preferences> {
    const found = await this.accounts.preferences(session.user.id);
    if (found === undefined) throw new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
    return found;
  }

  async setPreferences(session: AuthenticatedSession, input: Preferences): Promise<Preferences> {
    await this.accounts.setPreferences(session.user.id, input);
    return this.preferences(session);
  }

  async export(session: AuthenticatedSession): Promise<Record<string, unknown>> {
    const role = publicRole(session);
    const { data, request } = await this.accounts.transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const data = {
        ...(await this.accounts.export(session.user.id, role, db)),
        ...(await this.currentIdentity.export(db, session.user.id)),
      };
      const request = await this.accounts.insertRequest(db, {
        userId: session.user.id,
        role,
        kind: "EXPORT",
      });
      return { data, request };
    });
    return {
      format: "choofcv-export-v1",
      exportedAt: request.created_at.toISOString(),
      requestId: request.id,
      ...data,
    };
  }

  async requestDeletion(session: AuthenticatedSession, password: string): Promise<DataRequestView> {
    const role = publicRole(session);
    const row = await this.accounts.transaction(async (db) => {
      const user = await this.accounts.lockUser(db, session.user.id);
      if (user === undefined) throw new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
      if (!(await this.currentIdentity.confirmPassword(db, session.user.id, password))) {
        throw new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, {
          errors: [{ path: "password", code: "invalid_password" }],
        });
      }
      const request = await this.accounts.insertRequest(db, {
        userId: session.user.id,
        role,
        kind: "DELETION",
      });
      await this.accounts.markDeletionPending(db, session.user.id);
      return request;
    });
    return requestView(row);
  }

  async requests(session: AuthenticatedSession): Promise<DataRequestView[]> {
    publicRole(session);
    return (await this.accounts.requestsOf(session.user.id)).map(requestView);
  }

  // Administration (ADMIN).

  async adminRequests(query: AdminDataRequestsQuery): Promise<Page<AdminDataRequestView>> {
    return toPage(await this.accounts.requests(query), query.limit, adminView);
  }

  /** Annulation d'une demande de suppression en cours, à la demande de l'utilisateur : compte réactivé. */
  async cancel(
    staff: { userId: string; role: "ADMIN" | "MODERATOR" },
    id: string,
    reason: string,
  ): Promise<AdminDataRequestView> {
    await this.accounts.transaction(async (db) => {
      const request = await this.accounts.lockRequest(db, id);
      if (request === undefined)
        throw new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
      if (request.kind !== "DELETION" || request.status !== "PENDING" || request.user_id === null) {
        throw new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, {
          errors: [{ path: "status", code: "invalid_status" }],
        });
      }
      await this.accounts.cancelDeletion(db, {
        id,
        userId: request.user_id,
        staffUserId: staff.userId,
        staffRole: staff.role,
        reason,
      });
    });
    const row = await this.accounts.findRequest(id);
    if (row === undefined) throw new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
    return adminView(row);
  }
}
