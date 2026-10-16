// Inspection du CONTENU réel des fichiers envoyés (Lot 3.D), sans dépendance ni décodage d'image : seules
// les signatures et les en-têtes sont lus. Le type déclaré par le client (MIME, extension) n'est jamais
// pris pour argent comptant ; il doit seulement être cohérent avec le contenu.

export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];
export const PDF_TYPE = "application/pdf";

/** Limites (documentées dans docs/database/candidate-profile.md). */
export const MEDIA_LIMITS = {
  photoMaxBytes: 5 * 1024 * 1024,
  photoMinSide: 64,
  photoMaxSide: 10_000,
  photoMaxPixels: 50_000_000,
  cvMaxBytes: 10 * 1024 * 1024,
  cvFilenameMaxLength: 150,
} as const;

/** Motif de refus, traduit en réponse HTTP par le service. */
export type InspectionFailure =
  "empty" | "unsupported_format" | "type_mismatch" | "invalid_content" | "dimensions";

export type Inspection<T> = { ok: true; value: T } | { ok: false; reason: InspectionFailure };

const EXTENSIONS: Record<PhotoType | typeof PDF_TYPE, readonly string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "application/pdf": ["pdf"],
};
/** Types déclarés acceptés pour un contenu donné (alias courants inclus). */
const DECLARED_ALIASES: Record<PhotoType | typeof PDF_TYPE, readonly string[]> = {
  "image/jpeg": ["image/jpeg", "image/jpg", "image/pjpeg"],
  "image/png": ["image/png"],
  "image/webp": ["image/webp"],
  "application/pdf": ["application/pdf", "application/x-pdf"],
};
/** Types déclarés neutres : le client ne connaît pas le type, seul le contenu fait foi. */
const NEUTRAL_TYPES = ["", "application/octet-stream", "binary/octet-stream"];

/**
 * Le type et l'extension déclarés par le client sont cohérents avec le type détecté : type déclaré neutre ou
 * alias du type détecté ; extension absente ou propre au type détecté (`photo.png` contenant un JPEG, ou
 * `cv.exe` contenant un PDF, sont refusés).
 */
export function declaredTypeMatches(
  detected: PhotoType | typeof PDF_TYPE,
  declaredMime: string | undefined,
  filename: string | undefined,
): boolean {
  const mime = (declaredMime ?? "").toLowerCase().split(";")[0]?.trim() ?? "";
  if (!NEUTRAL_TYPES.includes(mime) && !DECLARED_ALIASES[detected].includes(mime)) {
    return false;
  }
  const base = (filename ?? "").split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return true;
  return EXTENSIONS[detected].includes(base.slice(dot + 1).toLowerCase());
}

// Images.

export interface ImageInfo {
  mimeType: PhotoType;
  width: number;
  height: number;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Marqueurs SOF (début de trame) JPEG portant les dimensions ; C4, C8 et CC n'en sont pas. */
const JPEG_SOF = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function jpegDimensions(bytes: Buffer): { width: number; height: number } | null {
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xff) {
      offset += 1; // octet de remplissage
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2; // marqueurs sans longueur
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // fin d'image ou données avant tout SOF
    const length = bytes.readUInt16BE(offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) return null;
    if (JPEG_SOF.has(marker)) {
      if (length < 7) return null;
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}

function pngDimensions(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 24 || bytes.toString("latin1", 12, 16) !== "IHDR") return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function webpDimensions(bytes: Buffer): { width: number; height: number } | null {
  const chunk = bytes.toString("latin1", 12, 16);
  if (chunk === "VP8 ") {
    if (bytes.length < 30) return null;
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === "VP8L") {
    if (bytes.length < 25 || bytes[20] !== 0x2f) return null;
    const b0 = bytes[21] ?? 0;
    const b1 = bytes[22] ?? 0;
    const b2 = bytes[23] ?? 0;
    const b3 = bytes[24] ?? 0;
    return {
      width: 1 + (((b1 & 0x3f) << 8) | b0),
      height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
    };
  }
  if (chunk === "VP8X") {
    if (bytes.length < 30) return null;
    return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
  }
  return null;
}

/** Type réel d'une image d'après sa signature ; `null` si ce n'est ni JPEG, ni PNG, ni WebP. */
export function detectImageType(bytes: Buffer): PhotoType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return "image/png";
  if (
    bytes.length >= 12 &&
    bytes.toString("latin1", 0, 4) === "RIFF" &&
    bytes.toString("latin1", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

/** Photo de profil : type réel autorisé, dimensions lisibles et dans les limites. */
export function inspectPhoto(
  bytes: Buffer,
  declaredMime: string | undefined,
  filename: string | undefined,
): Inspection<ImageInfo> {
  if (bytes.length === 0) return { ok: false, reason: "empty" };
  const mimeType = detectImageType(bytes);
  if (mimeType === null) return { ok: false, reason: "unsupported_format" };
  if (!declaredTypeMatches(mimeType, declaredMime, filename)) {
    return { ok: false, reason: "type_mismatch" };
  }
  const size =
    mimeType === "image/jpeg"
      ? jpegDimensions(bytes)
      : mimeType === "image/png"
        ? pngDimensions(bytes)
        : webpDimensions(bytes);
  if (size === null || size.width === 0 || size.height === 0) {
    return { ok: false, reason: "invalid_content" };
  }
  const { width, height } = size;
  if (
    Math.min(width, height) < MEDIA_LIMITS.photoMinSide ||
    Math.max(width, height) > MEDIA_LIMITS.photoMaxSide ||
    width * height > MEDIA_LIMITS.photoMaxPixels
  ) {
    return { ok: false, reason: "dimensions" };
  }
  return { ok: true, value: { mimeType, width, height } };
}

/**
 * JPEG sans métadonnées personnelles : segments APP1 (EXIF, dont la position GPS, et XMP), APP13 (IPTC) et
 * commentaires retirés ; image, tables, APP0 (JFIF), APP2 (profil ICC) et APP14 (Adobe) conservés tels quels.
 * L'orientation EXIF disparaît avec APP1 : l'application envoie une image déjà redressée (recadrage).
 */
export function stripJpegMetadata(bytes: Buffer): Buffer {
  const parts: Buffer[] = [bytes.subarray(0, 2)];
  let offset = 2;
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xda || marker === 0xd9) break; // début des données compressées : copie intégrale
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(bytes.subarray(offset, offset + 2)); // marqueurs sans longueur
      offset += 2;
      continue;
    }
    const length = bytes.readUInt16BE(offset + 2);
    const end = offset + 2 + length;
    if (length < 2 || end > bytes.length) break;
    if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) {
      parts.push(bytes.subarray(offset, end));
    }
    offset = end;
  }
  parts.push(bytes.subarray(offset));
  return Buffer.concat(parts);
}

// PDF.

/**
 * CV : contenu PDF (en-tête `%PDF-x.y` au début du fichier, marqueur de fin `%%EOF` dans les derniers
 * octets). Le contenu n'est ni analysé, ni interprété, ni indexé.
 */
export function inspectPdf(
  bytes: Buffer,
  declaredMime: string | undefined,
  filename: string | undefined,
): Inspection<{ mimeType: typeof PDF_TYPE }> {
  if (bytes.length === 0) return { ok: false, reason: "empty" };
  if (!/^%PDF-\d\.\d/.test(bytes.toString("latin1", 0, 8))) {
    return { ok: false, reason: "unsupported_format" };
  }
  if (!declaredTypeMatches(PDF_TYPE, declaredMime, filename)) {
    return { ok: false, reason: "type_mismatch" };
  }
  if (!bytes.toString("latin1", Math.max(0, bytes.length - 1024)).includes("%%EOF")) {
    return { ok: false, reason: "invalid_content" };
  }
  return { ok: true, value: { mimeType: PDF_TYPE } };
}

/**
 * Nom de fichier tel qu'envoyé par l'application : le `fetch` d'Expo (SDK 57) encode le nom de chaque pièce
 * multipart (`encodeURIComponent` : « CV Élodie.pdf » → « CV%20%C3%89lodie.pdf »). Décodé s'il contient une
 * séquence `%XX` décodable ; sinon conservé tel quel (nom envoyé par un autre client).
 */
export function decodeTransportFilename(raw: string): string {
  if (!/%[0-9A-Fa-f]{2}/.test(raw)) return raw;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Nom de CV affiché (jamais utilisé comme chemin : la clé de stockage est générée par le serveur). Dernier
 * segment du nom seulement ; caractères de contrôle et de mise en forme (dont les inversions de sens
 * d'écriture) retirés ; caractères réservés des systèmes de fichiers remplacés ; extension `.pdf` imposée.
 */
export function sanitizePdfFilename(raw: string | undefined): string {
  let name = decodeTransportFilename(raw ?? "").normalize("NFC");
  name = name.split(/[\\/]/).pop() ?? "";
  name = name
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/[<>:"|?*]/g, "_")
    .replace(/\s+/gu, " ")
    .trim();
  // Extension retirée puis points de début (fichier « caché ») et de fin : `.pdf` seul devient `cv.pdf`.
  let stem = name
    .replace(/\.pdf$/i, "")
    .replace(/^[. ]+/, "")
    .replace(/[. ]+$/, "");
  const max = MEDIA_LIMITS.cvFilenameMaxLength - 4;
  if ([...stem].length > max) stem = [...stem].slice(0, max).join("").trimEnd();
  return `${stem === "" ? "cv" : stem}.pdf`;
}
