import { HttpStatus } from "@nestjs/common";
import type { AuthenticatedSession } from "./auth.service.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";

/** A moderation decision always identifies the authenticated member of staff. */
export function staffOf(session: AuthenticatedSession) {
  const role = session.user.role;
  if (role !== "ADMIN" && role !== "MODERATOR")
    throw new ProblemException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN);
  return { userId: session.user.id, role };
}
