import { Body, Controller, HttpCode, HttpStatus, Inject, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiBody, ApiResponse, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { zodToOpenApi } from "../openapi/openapi.js";
import type { AuthenticatedSession } from "./auth.service.js";
import { isMediaLinkPath, MEDIA_LINK_MAX_PATHS, MediaLinksService } from "./media-links.js";
import { CurrentSession, SessionGuard } from "./session.guard.js";

export const mediaLinksSchema = z.strictObject({
  paths: z.array(z.string().max(300)).min(1).max(MEDIA_LINK_MAX_PATHS),
});
const linksResponseSchema = z.object({
  links: z.array(z.object({ path: z.string(), url: z.string(), expiresAt: z.string() })),
});

/**
 * Liens de fichiers privés à durée limitée (CDC §11) pour la session connectée : chaque lien ne vaut que pour
 * une adresse, en lecture, une heure. Aucun droit n'est accordé ici : à l'usage, la route du fichier applique
 * ses contrôles habituels avec cette session.
 */
@ApiTags("auth")
@ApiBearerAuth()
@Controller("media-links")
@UseGuards(SessionGuard)
export class MediaLinksController {
  constructor(@Inject(MediaLinksService) private readonly links: MediaLinksService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(mediaLinksSchema) })
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Liens signés, valables une heure",
    schema: zodToOpenApi(linksResponseSchema),
  })
  async issue(
    @CurrentSession() session: AuthenticatedSession,
    @Body(new ZodValidationPipe(mediaLinksSchema)) body: z.output<typeof mediaLinksSchema>,
  ): Promise<z.infer<typeof linksResponseSchema>> {
    const refused = body.paths.findIndex((path) => !isMediaLinkPath(path));
    if (refused !== -1) {
      throw new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, {
        errors: [{ path: `paths.${String(refused)}`, code: "not_a_media_path" }],
      });
    }
    return {
      links: await Promise.all(
        body.paths.map(async (path) => ({
          path,
          ...(await this.links.issue(session.sessionId, path)),
        })),
      ),
    };
  }
}
