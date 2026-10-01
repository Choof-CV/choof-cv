// Inspection du CONTENU réel d'une vidéo (Lot 3.E) : conteneur ISO BMFF (MP4, MOV), lu sans décodage ni
// dépendance. Seules les boîtes de structure sont lues : `ftyp` (type), `moov/mvhd` (durée), `trak/tkhd`
// (dimensions et rotation) et `mdia/hdlr` (piste vidéo). Le type déclaré par le client doit être cohérent.

export const VIDEO_TYPES = ["video/mp4", "video/quicktime"] as const;
export type VideoType = (typeof VIDEO_TYPES)[number];

/**
 * Plafond technique d'un envoi de vidéo par l'API (100 Mio) : l'envoi transite aujourd'hui par l'API ;
 * l'envoi reprenable direct vers le point d'ingestion relève de D-012 (à valider).
 */
export const VIDEO_MAX_BYTES = 100 * 1024 * 1024;
/** Tolérance sur la durée maximale (fin d'enregistrement au plus près de la limite). */
export const DURATION_TOLERANCE_MS = 1000;

export interface VideoInfo {
  mimeType: VideoType;
  durationMs: number;
  /** Dimensions d'affichage (rotation appliquée). */
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
}

export type VideoFailure =
  "empty" | "unsupported_format" | "type_mismatch" | "invalid_content" | "duration" | "orientation";

export type VideoInspection = { ok: true; value: VideoInfo } | { ok: false; reason: VideoFailure };

interface Box {
  type: string;
  start: number;
  /** Début du contenu (après l'en-tête). */
  body: number;
  end: number;
}

/** Boîtes enfants de [from, to[ ; `null` si la structure est incohérente. */
function boxes(bytes: Buffer, from: number, to: number): Box[] | null {
  const found: Box[] = [];
  let offset = from;
  while (offset + 8 <= to) {
    let size = bytes.readUInt32BE(offset);
    const type = bytes.toString("latin1", offset + 4, offset + 8);
    let header = 8;
    if (size === 1) {
      if (offset + 16 > to) return null;
      const large = bytes.readBigUInt64BE(offset + 8);
      if (large > BigInt(Number.MAX_SAFE_INTEGER)) return null;
      size = Number(large);
      header = 16;
    } else if (size === 0) {
      size = to - offset;
    }
    if (size < header || offset + size > to) return null;
    found.push({ type, start: offset, body: offset + header, end: offset + size });
    offset += size;
  }
  return found;
}

const child = (bytes: Buffer, parent: Box, type: string) =>
  boxes(bytes, parent.body, parent.end)?.find((box) => box.type === type);

const MP4_BRANDS = ["isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "dash"];
const QUICKTIME_BRAND = "qt  ";

/** Durée (ms) d'après `mvhd` ; `null` si illisible. */
function movieDuration(bytes: Buffer, mvhd: Box): number | null {
  const version = bytes[mvhd.body];
  const fields = mvhd.body + 4;
  let timescale: number;
  let duration: number;
  if (version === 1) {
    if (fields + 28 > mvhd.end) return null;
    timescale = bytes.readUInt32BE(fields + 16);
    duration = Number(bytes.readBigUInt64BE(fields + 20));
  } else {
    if (fields + 16 > mvhd.end) return null;
    timescale = bytes.readUInt32BE(fields + 8);
    duration = bytes.readUInt32BE(fields + 12);
  }
  if (timescale === 0 || duration === 0) return null;
  return Math.round((duration / timescale) * 1000);
}

/** Dimensions et rotation d'une piste vidéo d'après `tkhd` (matrice de transformation). */
function trackGeometry(
  bytes: Buffer,
  tkhd: Box,
): { width: number; height: number; rotation: VideoInfo["rotation"] } | null {
  const version = bytes[tkhd.body];
  // version, drapeaux, dates, identifiant, réservé, durée, réservé, couche, groupe, volume, réservé.
  const matrix = tkhd.body + 4 + (version === 1 ? 32 : 20) + 16;
  if (matrix + 44 > tkhd.end) return null;
  const a = bytes.readInt32BE(matrix);
  const b = bytes.readInt32BE(matrix + 4);
  const c = bytes.readInt32BE(matrix + 12);
  const d = bytes.readInt32BE(matrix + 16);
  const width = Math.round(bytes.readUInt32BE(matrix + 36) / 65536);
  const height = Math.round(bytes.readUInt32BE(matrix + 40) / 65536);
  const ONE = 65536;
  let rotation: VideoInfo["rotation"] = 0;
  if (a === 0 && b === ONE && c === -ONE && d === 0) rotation = 90;
  else if (a === -ONE && b === 0 && c === 0 && d === -ONE) rotation = 180;
  else if (a === 0 && b === -ONE && c === ONE && d === 0) rotation = 270;
  return { width, height, rotation };
}

/** Structure et métadonnées d'une vidéo MP4 / MOV, sans contrôle de limites. */
export function probeVideo(bytes: Buffer): VideoInspection {
  if (bytes.length === 0) return { ok: false, reason: "empty" };
  if (bytes.length < 12 || bytes.toString("latin1", 4, 8) !== "ftyp") {
    return { ok: false, reason: "unsupported_format" };
  }
  const top = boxes(bytes, 0, bytes.length);
  const ftyp = top?.[0];
  if (top === null || top === undefined || ftyp === undefined || ftyp.end - ftyp.body < 8) {
    return { ok: false, reason: "invalid_content" };
  }
  const brands = [bytes.toString("latin1", ftyp.body, ftyp.body + 4)];
  for (let offset = ftyp.body + 8; offset + 4 <= ftyp.end; offset += 4) {
    brands.push(bytes.toString("latin1", offset, offset + 4));
  }
  const mimeType: VideoType | null =
    brands[0] === QUICKTIME_BRAND
      ? "video/quicktime"
      : brands.some((brand) => MP4_BRANDS.includes(brand))
        ? "video/mp4"
        : brands.includes(QUICKTIME_BRAND)
          ? "video/quicktime"
          : null;
  if (mimeType === null) return { ok: false, reason: "unsupported_format" };

  const moov = top.find((box) => box.type === "moov");
  const mdat = top.find((box) => box.type === "mdat");
  if (moov === undefined || mdat === undefined || mdat.end - mdat.body === 0) {
    return { ok: false, reason: "invalid_content" };
  }
  const mvhd = child(bytes, moov, "mvhd");
  const durationMs = mvhd === undefined ? null : movieDuration(bytes, mvhd);
  if (durationMs === null) return { ok: false, reason: "invalid_content" };

  for (const trak of boxes(bytes, moov.body, moov.end)?.filter((box) => box.type === "trak") ??
    []) {
    const mdia = child(bytes, trak, "mdia");
    const hdlr = mdia === undefined ? undefined : child(bytes, mdia, "hdlr");
    if (hdlr === undefined || hdlr.body + 12 > hdlr.end) continue;
    if (bytes.toString("latin1", hdlr.body + 8, hdlr.body + 12) !== "vide") continue;
    const tkhd = child(bytes, trak, "tkhd");
    const geometry = tkhd === undefined ? null : trackGeometry(bytes, tkhd);
    if (geometry === null || geometry.width === 0 || geometry.height === 0) {
      return { ok: false, reason: "invalid_content" };
    }
    const swap = geometry.rotation === 90 || geometry.rotation === 270;
    return {
      ok: true,
      value: {
        mimeType,
        durationMs,
        width: swap ? geometry.height : geometry.width,
        height: swap ? geometry.width : geometry.height,
        rotation: geometry.rotation,
      },
    };
  }
  return { ok: false, reason: "invalid_content" };
}

export interface VideoLimits {
  minDurationSeconds: number;
  maxDurationSeconds: number;
}

/**
 * Vidéo de CV : contenu MP4/MOV réel, type et extension déclarés cohérents, durée dans les limites
 * configurées, format vertical (hauteur supérieure à la largeur, cible 9:16 ; vidéos paysage : O-010).
 */
export function inspectVideo(
  bytes: Buffer,
  declaredMime: string | undefined,
  filename: string | undefined,
  limits: VideoLimits,
): VideoInspection {
  const probed = probeVideo(bytes);
  if (!probed.ok) return probed;
  const { value } = probed;
  if (!videoTypeMatches(declaredMime, filename)) {
    return { ok: false, reason: "type_mismatch" };
  }
  if (
    value.durationMs < limits.minDurationSeconds * 1000 ||
    value.durationMs > limits.maxDurationSeconds * 1000 + DURATION_TOLERANCE_MS
  ) {
    return { ok: false, reason: "duration" };
  }
  if (value.height <= value.width) return { ok: false, reason: "orientation" };
  return probed;
}

/** MP4 et MOV partagent la même structure : les types et extensions des deux familles sont acceptés. */
function videoTypeMatches(declaredMime: string | undefined, filename: string | undefined): boolean {
  const mime = (declaredMime ?? "").toLowerCase().split(";")[0]?.trim() ?? "";
  const family = ["video/mp4", "video/quicktime", "video/x-m4v", "video/mov"];
  const neutral = ["", "application/octet-stream", "binary/octet-stream"];
  if (!neutral.includes(mime) && !family.includes(mime)) return false;
  const base = (filename ?? "").split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return true;
  return ["mp4", "m4v", "mov"].includes(base.slice(dot + 1).toLowerCase());
}
