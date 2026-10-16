import { HttpStatus } from "@nestjs/common";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import {
  decodeTransportFilename,
  type InspectionFailure,
  inspectPdf,
  inspectPhoto,
  PDF_TYPE,
  sanitizePdfFilename,
  stripJpegMetadata,
} from "../media/file-inspection.js";
import { ATTACHMENT_FILENAME_MAX_LENGTH, ATTACHMENT_MAX_BYTES } from "./messaging.schemas.js";

/** Fichier reçu (multipart) : nom et type sont déclarés par le client, donc non fiables. */
export interface UploadedAttachment {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

export interface CheckedAttachment {
  bytes: Buffer;
  mimeType: "application/pdf" | "image/jpeg" | "image/png" | "image/webp";
  filename: string;
}

const IMAGE_EXTENSIONS = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;

/**
 * Nom affiché d'une image jointe (jamais utilisé comme chemin : la clé de stockage est générée par le serveur).
 * Mêmes règles que le nom d'un CV (Lot 3.D) ; extension imposée par le type réel.
 */
export function imageFilename(
  raw: string | undefined,
  mimeType: keyof typeof IMAGE_EXTENSIONS,
): string {
  const extension = IMAGE_EXTENSIONS[mimeType];
  let name = decodeTransportFilename(raw ?? "").normalize("NFC");
  name = (name.split(/[\\/]/).pop() ?? "")
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/[<>:"|?*]/g, "_")
    .replace(/\s+/gu, " ")
    .trim();
  let stem = name
    .replace(/\.(jpe?g|png|webp|heic|heif)$/i, "")
    .replace(/^[. ]+/, "")
    .replace(/[. ]+$/, "");
  const max = ATTACHMENT_FILENAME_MAX_LENGTH - extension.length - 1;
  if ([...stem].length > max) stem = [...stem].slice(0, max).join("").trimEnd();
  return `${stem === "" ? "image" : stem}.${extension}`;
}

/**
 * Pièce jointe : contenu réel vérifié (signatures), jamais sur la foi du client — PDF (en-tête et fin) ou image
 * JPEG, PNG, WebP (dimensions lisibles) ; métadonnées personnelles retirées des JPEG (EXIF, dont la position GPS).
 */
export function checkAttachment(file: UploadedAttachment | undefined): CheckedAttachment {
  if (file === undefined) throw invalid("required");
  if (file.buffer.length === 0) throw invalid("empty");
  if (file.buffer.length > ATTACHMENT_MAX_BYTES) {
    throw new ProblemException(HttpStatus.PAYLOAD_TOO_LARGE, ErrorCode.PAYLOAD_TOO_LARGE);
  }
  if (file.buffer.toString("latin1", 0, 5) === "%PDF-") {
    const pdf = inspectPdf(file.buffer, file.mimetype, file.originalname);
    if (!pdf.ok) throw rejected(pdf.reason);
    return {
      bytes: file.buffer,
      mimeType: PDF_TYPE,
      filename: sanitizePdfFilename(file.originalname),
    };
  }
  const image = inspectPhoto(file.buffer, file.mimetype, file.originalname);
  if (!image.ok) throw rejected(image.reason);
  const { mimeType } = image.value;
  return {
    bytes: mimeType === "image/jpeg" ? stripJpegMetadata(file.buffer) : file.buffer,
    mimeType,
    filename: imageFilename(file.originalname, mimeType),
  };
}

function invalid(code: string): ProblemException {
  return new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, {
    errors: [{ path: "file", code }],
  });
}

/** Refus : format non pris en charge (415), contenu invalide ou incohérent (422), vide (400). */
function rejected(reason: InspectionFailure): ProblemException {
  const errors = [{ path: "file", code: reason }];
  switch (reason) {
    case "empty":
      return invalid("empty");
    case "unsupported_format":
      return new ProblemException(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        ErrorCode.UNSUPPORTED_MEDIA_TYPE,
        {
          errors,
        },
      );
    case "type_mismatch":
    case "invalid_content":
    case "dimensions":
      return new ProblemException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        ErrorCode.UNPROCESSABLE_CONTENT,
        {
          errors,
        },
      );
  }
}
