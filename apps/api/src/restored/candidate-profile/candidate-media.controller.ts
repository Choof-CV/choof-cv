import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Put,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBody, ApiConsumes, ApiProduces, ApiResponse, ApiTags } from "@nestjs/swagger";
import { CandidateOnly } from "../auth/candidate-only.decorator.js";
import { type CandidateIdentity, CurrentCandidate } from "../auth/candidate-ownership.js";
import { PROBLEM_CONTENT_TYPE } from "../common/errors/problem-details.js";
import { MEDIA_LIMITS, PHOTO_TYPES, PDF_TYPE } from "../media/file-inspection.js";
import { PROBLEM_DETAILS_REF } from "../openapi/openapi.js";
import {
  CandidateMediaService,
  type CvView,
  type PhotoView,
  type UploadedMedia,
} from "./candidate-media.service.js";

/**
 * Multipart : un seul fichier (champ `file`), aucun autre champ — un `candidateId`, `userId`, `ownerId` ou
 * `profileOwnerId` envoyé à côté est refusé (400). Taille limitée pendant la réception (413) ; noms de
 * fichiers décodés en UTF-8.
 */
const upload = (maxBytes: number) =>
  FileInterceptor("file", {
    limits: { fileSize: maxBytes, files: 1, fields: 0, parts: 1, headerPairs: 20 },
    defParamCharset: "utf8",
  } as Parameters<typeof FileInterceptor>[1]);

const problem = (status: number, description: string) =>
  ApiResponse({
    status,
    description,
    content: { [PROBLEM_CONTENT_TYPE]: { schema: PROBLEM_DETAILS_REF } },
  });
const fileBody = (description: string) =>
  ApiBody({
    description,
    schema: {
      type: "object",
      required: ["file"],
      properties: { file: { type: "string", format: "binary" } },
    },
  });

const photoSchema = {
  type: "object",
  nullable: true,
  properties: {
    mimeType: { type: "string", enum: [...PHOTO_TYPES] },
    sizeBytes: { type: "integer" },
    width: { type: "integer" },
    height: { type: "integer" },
    createdAt: { type: "string" },
    updatedAt: { type: "string" },
  },
};
const cvSchema = {
  type: "object",
  nullable: true,
  properties: {
    filename: { type: "string" },
    mimeType: { type: "string", enum: [PDF_TYPE] },
    sizeBytes: { type: "integer" },
    createdAt: { type: "string" },
    updatedAt: { type: "string" },
  },
};

/** `filename*` (RFC 6266 / 8187) et repli ASCII sans guillemet ni caractère non ASCII. */
function attachment(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/**
 * Photo de profil et CV PDF du candidat connecté (`/v1/candidate/profile/{photo,cv}`, CDC §6.2). Aucun
 * identifiant de candidat : toujours les fichiers du compte de la session. Fichiers privés : servis
 * uniquement par ces routes authentifiées (jamais d'adresse publique), sans mise en cache partagée.
 */
@ApiTags("candidate")
@Controller("candidate/profile")
@CandidateOnly()
@problem(
  HttpStatus.SERVICE_UNAVAILABLE,
  "SERVICE_UNAVAILABLE : stockage indisponible ou non configuré",
)
export class CandidateMediaController {
  constructor(@Inject(CandidateMediaService) private readonly media: CandidateMediaService) {}

  // Photo.

  @Get("photo")
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Photo de profil (métadonnées) ; `photo: null` si aucune",
    schema: { type: "object", properties: { photo: photoSchema } },
  })
  async photo(
    @CurrentCandidate() candidate: CandidateIdentity,
  ): Promise<{ photo: PhotoView | null }> {
    return { photo: await this.media.getPhoto(candidate) };
  }

  @Get("photo/content")
  @Header("Cache-Control", "private, no-store")
  @ApiProduces(...PHOTO_TYPES)
  @ApiResponse({ status: HttpStatus.OK, description: "Image de la photo de profil" })
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : aucune photo")
  async photoContent(@CurrentCandidate() candidate: CandidateIdentity): Promise<StreamableFile> {
    const content = await this.media.content(candidate, "PROFILE_PHOTO");
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: "inline",
    });
  }

  /** PUT : ajout ou remplacement de la photo (l'ancienne n'est supprimée qu'après succès du remplacement). */
  @Put("photo")
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(upload(MEDIA_LIMITS.photoMaxBytes))
  @ApiConsumes("multipart/form-data")
  @fileBody("JPEG, PNG ou WebP ; 5 Mio au plus ; 64 à 10 000 pixels de côté")
  @ApiResponse({
    status: HttpStatus.OK,
    description: "Photo enregistrée",
    schema: { type: "object", properties: { photo: photoSchema } },
  })
  @problem(
    HttpStatus.BAD_REQUEST,
    "VALIDATION_FAILED (fichier absent ou vide) ; BAD_REQUEST (champ en trop)",
  )
  @problem(HttpStatus.CONFLICT, "CONFLICT : profil de base à créer d'abord (profile.required)")
  @problem(HttpStatus.PAYLOAD_TOO_LARGE, "PAYLOAD_TOO_LARGE : fichier trop volumineux")
  @problem(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "UNSUPPORTED_MEDIA_TYPE : format non pris en charge")
  @problem(
    HttpStatus.UNPROCESSABLE_ENTITY,
    "UNPROCESSABLE_CONTENT : type déclaré incohérent, contenu invalide ou dimensions hors limites",
  )
  async savePhoto(
    @CurrentCandidate() candidate: CandidateIdentity,
    @UploadedFile() file: UploadedMedia | undefined,
  ): Promise<{ photo: PhotoView }> {
    return { photo: await this.media.savePhoto(candidate, file) };
  }

  @Delete("photo")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "Photo supprimée" })
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : aucune photo")
  async removePhoto(@CurrentCandidate() candidate: CandidateIdentity): Promise<void> {
    await this.media.remove(candidate, "PROFILE_PHOTO");
  }

  // CV PDF.

  @Get("cv")
  @ApiResponse({
    status: HttpStatus.OK,
    description: "CV PDF (métadonnées) ; `cv: null` si aucun",
    schema: { type: "object", properties: { cv: cvSchema } },
  })
  async cv(@CurrentCandidate() candidate: CandidateIdentity): Promise<{ cv: CvView | null }> {
    return { cv: await this.media.getCv(candidate) };
  }

  @Get("cv/content")
  @Header("Cache-Control", "private, no-store")
  @ApiProduces(PDF_TYPE)
  @ApiResponse({ status: HttpStatus.OK, description: "Fichier PDF (téléchargement)" })
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : aucun CV")
  async cvContent(@CurrentCandidate() candidate: CandidateIdentity): Promise<StreamableFile> {
    const content = await this.media.content(candidate, "CV_PDF");
    return new StreamableFile(content.bytes, {
      type: content.mimeType,
      length: content.bytes.length,
      disposition: attachment(content.filename ?? "cv.pdf"),
    });
  }

  /** PUT : ajout ou remplacement du CV (l'ancien n'est supprimé qu'après succès du remplacement). */
  @Put("cv")
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(upload(MEDIA_LIMITS.cvMaxBytes))
  @ApiConsumes("multipart/form-data")
  @fileBody("PDF ; 10 Mio au plus")
  @ApiResponse({
    status: HttpStatus.OK,
    description: "CV enregistré",
    schema: { type: "object", properties: { cv: cvSchema } },
  })
  @problem(
    HttpStatus.BAD_REQUEST,
    "VALIDATION_FAILED (fichier absent ou vide) ; BAD_REQUEST (champ en trop)",
  )
  @problem(HttpStatus.CONFLICT, "CONFLICT : profil de base à créer d'abord (profile.required)")
  @problem(HttpStatus.PAYLOAD_TOO_LARGE, "PAYLOAD_TOO_LARGE : fichier trop volumineux")
  @problem(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    "UNSUPPORTED_MEDIA_TYPE : le contenu n'est pas un PDF",
  )
  @problem(
    HttpStatus.UNPROCESSABLE_ENTITY,
    "UNPROCESSABLE_CONTENT : type déclaré incohérent ou PDF invalide",
  )
  async saveCv(
    @CurrentCandidate() candidate: CandidateIdentity,
    @UploadedFile() file: UploadedMedia | undefined,
  ): Promise<{ cv: CvView }> {
    return { cv: await this.media.saveCv(candidate, file) };
  }

  @Delete("cv")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: "CV supprimé" })
  @problem(HttpStatus.NOT_FOUND, "NOT_FOUND : aucun CV")
  async removeCv(@CurrentCandidate() candidate: CandidateIdentity): Promise<void> {
    await this.media.remove(candidate, "CV_PDF");
  }
}
