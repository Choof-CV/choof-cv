import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBody, ApiConsumes, ApiResponse, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { CandidateOnly } from "../auth/candidate-only.decorator.js";
import { type CandidateIdentity, CurrentCandidate } from "../auth/candidate-ownership.js";
import { CurrentRecruiter, type RecruiterIdentity } from "../auth/recruiter-identity.js";
import { RecruiterOnly } from "../auth/recruiter-only.decorator.js";
import { pageSchema } from "../candidate-jobs/pagination.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { ZodValidationPipe } from "../common/validation/zod-validation.pipe.js";
import { PROBLEM_DETAILS_REF, zodToOpenApi } from "../openapi/openapi.js";
import type { UploadedAttachment } from "./attachments.js";
import {
  ATTACHMENT_MAX_BYTES,
  candidateOpenSchema,
  conversationSchema,
  type ConversationView,
  conversationsQuerySchema,
  messageInputSchema,
  messageSchema,
  type MessageView,
  messagesQuerySchema,
  recruiterOpenSchema,
  reportInputSchema,
  reportSchema,
  type ReportView,
} from "./messaging.schemas.js";
import type { Party } from "./messaging.repository.js";
import { MessagingService } from "./messaging.service.js";

/** Réponses propres à un compte : jamais de cache partagé ni conservé. */
const NO_STORE = "private, no-store";

const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });
const ok = (schema: z.ZodType, description: string, status: number = HttpStatus.OK) =>
  ApiResponse({ status, description, schema: zodToOpenApi(schema) });

/** Multipart : un seul fichier (champ `file`), aucun autre champ ; taille limitée pendant la réception (413). */
const upload = FileInterceptor("file", {
  limits: { fileSize: ATTACHMENT_MAX_BYTES, files: 1, fields: 0, parts: 1, headerPairs: 20 },
  defParamCharset: "utf8",
} as Parameters<typeof FileInterceptor>[1]);

/** `filename*` (RFC 6266 / 8187) et repli ASCII sans guillemet ni caractère non ASCII. */
function attachmentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

const one = z.object({ conversation: conversationSchema });
const opened = z.object({ conversation: conversationSchema, created: z.boolean() });
const messageOne = z.object({ message: messageSchema });
const reportOne = z.object({ report: reportSchema });
type One = { conversation: ConversationView };
type Opened = { conversation: ConversationView; created: boolean };
type Page<T> = { items: T[]; nextCursor: string | null };

const closed =
  "CONFLICT : conversation fermée — blocage (blocked, unavailable), candidature retirée (application_withdrawn), invitation close (invitation_closed) ; en attente d'une première réponse (awaiting_reply)";
const limited =
  "TOO_MANY_REQUESTS : limite anti-spam (message_rate_limit, extension retryAfterSeconds)";

@ApiTags("candidate")
@Controller("candidate")
@CandidateOnly()
export class CandidateConversationsController {
  constructor(@Inject(MessagingService) private readonly service: MessagingService) {}

  @Get("conversations")
  @Header("Cache-Control", NO_STORE)
  @ok(pageSchema(conversationSchema), "Conversations actives (ou archivées : archived=true)")
  @problem(
    HttpStatus.BAD_REQUEST,
    "VALIDATION_FAILED : paramètre invalide ou inconnu, curseur illisible",
  )
  async list(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Query(new ZodValidationPipe(conversationsQuerySchema))
    query: z.output<typeof conversationsQuerySchema>,
  ): Promise<Page<ConversationView>> {
    return this.service.list(this.service.candidateParty(candidate), query);
  }

  @Post("conversations")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(candidateOpenSchema) })
  @ok(opened, "Conversation de la candidature (créée, ou existante : created=false)")
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : candidature absente ou d'un autre candidat")
  @problem(HttpStatus.CONFLICT, "CONFLICT : candidature retirée, blocage (blocked, unavailable)")
  @problem(
    HttpStatus.TOO_MANY_REQUESTS,
    "TOO_MANY_REQUESTS : conversation_daily_limit (retryAfterSeconds)",
  )
  async open(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Body(new ZodValidationPipe(candidateOpenSchema)) body: z.output<typeof candidateOpenSchema>,
  ): Promise<Opened> {
    return this.service.openForCandidate(candidate, body.applicationId);
  }

  @Get("conversations/:id")
  @Header("Cache-Control", NO_STORE)
  @ok(one, "Conversation")
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : conversation absente ou d'une autre partie")
  async get(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<One> {
    return { conversation: await this.service.get(this.service.candidateParty(candidate), id) };
  }

  @Get("conversations/:id/messages")
  @Header("Cache-Control", NO_STORE)
  @ok(pageSchema(messageSchema), "Messages, du plus récent au plus ancien")
  async messages(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(messagesQuerySchema)) query: z.output<typeof messagesQuerySchema>,
  ): Promise<Page<MessageView>> {
    return this.service.messages(this.service.candidateParty(candidate), id, query);
  }

  @Post("conversations/:id/messages")
  @ApiBody({ schema: zodToOpenApi(messageInputSchema) })
  @ok(messageOne, "Message envoyé", HttpStatus.CREATED)
  @problem(HttpStatus.CONFLICT, closed)
  @problem(HttpStatus.TOO_MANY_REQUESTS, limited)
  async send(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(messageInputSchema)) body: z.output<typeof messageInputSchema>,
  ): Promise<{ message: MessageView }> {
    return {
      message: await this.service.sendText(this.service.candidateParty(candidate), id, body.body),
    };
  }

  @Post("conversations/:id/attachments")
  @UseInterceptors(upload)
  @ApiConsumes("multipart/form-data")
  @ok(messageOne, "Pièce jointe envoyée", HttpStatus.CREATED)
  @problem(HttpStatus.PAYLOAD_TOO_LARGE, "PAYLOAD_TOO_LARGE : 5 Mio au plus")
  @problem(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    "UNSUPPORTED_MEDIA_TYPE : ni PDF, ni JPEG, PNG ou WebP",
  )
  @problem(
    HttpStatus.UNPROCESSABLE_ENTITY,
    "UNPROCESSABLE_CONTENT : type incohérent ou contenu invalide",
  )
  @problem(HttpStatus.CONFLICT, closed)
  @problem(HttpStatus.TOO_MANY_REQUESTS, limited)
  async sendAttachment(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedAttachment | undefined,
  ): Promise<{ message: MessageView }> {
    return {
      message: await this.service.sendAttachment(this.service.candidateParty(candidate), id, file),
    };
  }

  @Get("conversations/:id/messages/:messageId/attachment")
  @Header("Cache-Control", NO_STORE)
  @ApiResponse({ status: HttpStatus.OK, description: "Pièce jointe (participants uniquement)" })
  async attachment(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("messageId", ParseUUIDPipe) messageId: string,
  ): Promise<StreamableFile> {
    const content = await this.service.attachment(
      this.service.candidateParty(candidate),
      id,
      messageId,
    );
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: attachmentDisposition(content.filename),
    });
  }

  @Post("conversations/:id/read")
  @HttpCode(HttpStatus.OK)
  @ok(one, "Conversation lue")
  async read(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<One> {
    return {
      conversation: await this.service.markRead(this.service.candidateParty(candidate), id),
    };
  }

  @Post("conversations/:id/archive")
  @HttpCode(HttpStatus.OK)
  @ok(one, "Conversation archivée (ressort à l'arrivée d'un message)")
  async archive(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<One> {
    return {
      conversation: await this.service.setArchived(
        this.service.candidateParty(candidate),
        id,
        true,
      ),
    };
  }

  @Post("conversations/:id/unarchive")
  @HttpCode(HttpStatus.OK)
  @ok(one, "Conversation désarchivée")
  async unarchive(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<One> {
    return {
      conversation: await this.service.setArchived(
        this.service.candidateParty(candidate),
        id,
        false,
      ),
    };
  }

  @Post("conversations/:id/block")
  @HttpCode(HttpStatus.OK)
  @ok(
    one,
    "Entreprise bloquée : plus de message, de conversation ni d'invitation ; absent de son fil",
  )
  async block(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<One> {
    return { conversation: await this.service.block(this.service.candidateParty(candidate), id) };
  }

  @Delete("conversations/:id/block")
  @ok(one, "Blocage levé")
  async unblock(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<One> {
    return { conversation: await this.service.unblock(this.service.candidateParty(candidate), id) };
  }

  @Post("reports")
  @ApiBody({ schema: zodToOpenApi(reportInputSchema) })
  @ok(reportOne, "Signalement enregistré (preuve figée)", HttpStatus.CREATED)
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : objet absent ou hors de vos conversations")
  @problem(HttpStatus.CONFLICT, "CONFLICT : signalement déjà en cours (already_reported)")
  @problem(
    HttpStatus.TOO_MANY_REQUESTS,
    "TOO_MANY_REQUESTS : report_daily_limit (retryAfterSeconds)",
  )
  async report(
    @CurrentCandidate() candidate: CandidateIdentity,
    @Body(new ZodValidationPipe(reportInputSchema)) body: z.output<typeof reportInputSchema>,
  ): Promise<{ report: ReportView }> {
    return { report: await this.service.report(this.service.candidateParty(candidate), body) };
  }
}

@ApiTags("recruiter")
@Controller("recruiter")
@RecruiterOnly()
@problem(HttpStatus.CONFLICT, "CONFLICT : entreprise à créer d'abord (company.required)")
export class RecruiterConversationsController {
  constructor(@Inject(MessagingService) private readonly service: MessagingService) {}

  /** Entreprise du recruteur connecté (`company_members`) ; 409 tant qu'elle n'est pas créée. */
  private party(recruiter: RecruiterIdentity): Promise<Party> {
    return this.service.companyParty(recruiter);
  }

  @Get("conversations")
  @Header("Cache-Control", NO_STORE)
  @ok(
    pageSchema(conversationSchema),
    "Conversations de l'entreprise (ou archivées : archived=true)",
  )
  async list(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Query(new ZodValidationPipe(conversationsQuerySchema))
    query: z.output<typeof conversationsQuerySchema>,
  ): Promise<Page<ConversationView>> {
    return this.service.list(await this.party(recruiter), query);
  }

  @Post("conversations")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(recruiterOpenSchema) })
  @ok(
    opened,
    "Conversation d'une candidature reçue ou d'une invitation envoyée (created=false si existante)",
  )
  @problem(
    HttpStatus.NOT_FOUND,
    "NOT_FOUND : candidature ou invitation absente ou d'une autre entreprise",
  )
  @problem(HttpStatus.CONFLICT, "CONFLICT : candidature retirée, invitation close, blocage")
  @problem(
    HttpStatus.TOO_MANY_REQUESTS,
    "TOO_MANY_REQUESTS : conversation_daily_limit (retryAfterSeconds)",
  )
  async open(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Body(new ZodValidationPipe(recruiterOpenSchema)) body: z.output<typeof recruiterOpenSchema>,
  ): Promise<Opened> {
    return this.service.openForCompany(recruiter, body);
  }

  @Get("conversations/:id")
  @Header("Cache-Control", NO_STORE)
  @ok(one, "Conversation")
  async get(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<One> {
    return { conversation: await this.service.get(await this.party(recruiter), id) };
  }

  @Get("conversations/:id/messages")
  @Header("Cache-Control", NO_STORE)
  @ok(pageSchema(messageSchema), "Messages, du plus récent au plus ancien")
  async messages(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(messagesQuerySchema)) query: z.output<typeof messagesQuerySchema>,
  ): Promise<Page<MessageView>> {
    return this.service.messages(await this.party(recruiter), id, query);
  }

  @Post("conversations/:id/messages")
  @ApiBody({ schema: zodToOpenApi(messageInputSchema) })
  @ok(messageOne, "Message envoyé", HttpStatus.CREATED)
  @problem(HttpStatus.CONFLICT, closed)
  @problem(HttpStatus.TOO_MANY_REQUESTS, limited)
  async send(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(messageInputSchema)) body: z.output<typeof messageInputSchema>,
  ): Promise<{ message: MessageView }> {
    return { message: await this.service.sendText(await this.party(recruiter), id, body.body) };
  }

  @Post("conversations/:id/attachments")
  @UseInterceptors(upload)
  @ApiConsumes("multipart/form-data")
  @ok(messageOne, "Pièce jointe envoyée", HttpStatus.CREATED)
  @problem(HttpStatus.PAYLOAD_TOO_LARGE, "PAYLOAD_TOO_LARGE : 5 Mio au plus")
  @problem(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    "UNSUPPORTED_MEDIA_TYPE : ni PDF, ni JPEG, PNG ou WebP",
  )
  @problem(
    HttpStatus.UNPROCESSABLE_ENTITY,
    "UNPROCESSABLE_CONTENT : type incohérent ou contenu invalide",
  )
  @problem(HttpStatus.CONFLICT, closed)
  @problem(HttpStatus.TOO_MANY_REQUESTS, limited)
  async sendAttachment(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedAttachment | undefined,
  ): Promise<{ message: MessageView }> {
    return { message: await this.service.sendAttachment(await this.party(recruiter), id, file) };
  }

  @Get("conversations/:id/messages/:messageId/attachment")
  @Header("Cache-Control", NO_STORE)
  @ApiResponse({ status: HttpStatus.OK, description: "Pièce jointe (participants uniquement)" })
  async attachment(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("messageId", ParseUUIDPipe) messageId: string,
  ): Promise<StreamableFile> {
    const content = await this.service.attachment(await this.party(recruiter), id, messageId);
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: attachmentDisposition(content.filename),
    });
  }

  @Post("conversations/:id/read")
  @HttpCode(HttpStatus.OK)
  @ok(one, "Conversation lue")
  async read(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<One> {
    return { conversation: await this.service.markRead(await this.party(recruiter), id) };
  }

  @Post("conversations/:id/archive")
  @HttpCode(HttpStatus.OK)
  @ok(one, "Conversation archivée")
  async archive(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<One> {
    return { conversation: await this.service.setArchived(await this.party(recruiter), id, true) };
  }

  @Post("conversations/:id/unarchive")
  @HttpCode(HttpStatus.OK)
  @ok(one, "Conversation désarchivée")
  async unarchive(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<One> {
    return { conversation: await this.service.setArchived(await this.party(recruiter), id, false) };
  }

  @Post("conversations/:id/block")
  @HttpCode(HttpStatus.OK)
  @ok(one, "Candidat bloqué : plus de message, de conversation ni d'invitation ; absent du fil")
  async block(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<One> {
    return { conversation: await this.service.block(await this.party(recruiter), id) };
  }

  @Delete("conversations/:id/block")
  @ok(one, "Blocage levé")
  async unblock(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<One> {
    return { conversation: await this.service.unblock(await this.party(recruiter), id) };
  }

  @Post("reports")
  @ApiBody({ schema: zodToOpenApi(reportInputSchema) })
  @ok(reportOne, "Signalement enregistré (preuve figée)", HttpStatus.CREATED)
  @problem(
    HttpStatus.NOT_FOUND,
    "NOT_FOUND : objet absent, hors de vos conversations ou non visible",
  )
  @problem(HttpStatus.CONFLICT, "CONFLICT : signalement déjà en cours (already_reported)")
  @problem(
    HttpStatus.TOO_MANY_REQUESTS,
    "TOO_MANY_REQUESTS : report_daily_limit (retryAfterSeconds)",
  )
  async report(
    @CurrentRecruiter() recruiter: RecruiterIdentity,
    @Body(new ZodValidationPipe(reportInputSchema)) body: z.output<typeof reportInputSchema>,
  ): Promise<{ report: ReportView }> {
    return { report: await this.service.report(await this.party(recruiter), body) };
  }
}
