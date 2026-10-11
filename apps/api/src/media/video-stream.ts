/**
 * Streaming adaptatif (CDC §12.1, §12.2) : HLS en fMP4, une qualité par fichier (`-hls_flags single_file`), puis
 * toutes les qualités concaténées dans UN objet de stockage. Chaque liste de lecture désigne des plages d'octets
 * de cet objet (`#EXT-X-BYTERANGE`) ; ses URI sont remplacées par `data`, résolu par le serveur.
 */

/** URI des morceaux et de l'en-tête d'initialisation dans les listes de lecture stockées. */
export const STREAM_DATA_URI = "data";
export const MAX_RENDITIONS = 4;

export interface StreamRendition {
  width: number;
  height: number;
  /** Débit de pointe (bits/s) : plus gros morceau rapporté à sa durée. */
  bandwidth: number;
  /** Débit moyen (bits/s) sur toute la vidéo. */
  averageBandwidth: number;
  codecs: string;
  /** Liste de lecture HLS de cette qualité, plages d'octets dans l'objet regroupé. */
  playlist: string;
}

export interface PackagedStream {
  bytes: Buffer;
  renditions: StreamRendition[];
}

export interface RenditionOutput {
  width: number;
  height: number;
  /** Liste de lecture produite par FFmpeg (`single_file`, fMP4). */
  playlist: string;
  /** Fichier fMP4 unique de cette qualité. */
  file: Buffer;
}

export class StreamPackagingError extends Error {
  override readonly name = "StreamPackagingError";
}

const RANGE = /^(\d+)@(\d+)$/;

function range(text: string, size: number): { length: number; offset: number } {
  const match = RANGE.exec(text);
  if (match === null) throw new StreamPackagingError(`plage d'octets invalide : ${text}`);
  const length = Number(match[1]);
  const offset = Number(match[2]);
  if (length <= 0 || offset + length > size)
    throw new StreamPackagingError("plage hors du fichier");
  return { length, offset };
}

/** Codecs RFC 6381 lus dans l'en-tête d'initialisation (boîte `avcC` : profil, compatibilité, niveau). */
export function codecsOf(init: Buffer): string {
  const avcc = init.indexOf("avcC");
  if (avcc === -1 || avcc + 8 > init.length) throw new StreamPackagingError("vidéo H.264 attendue");
  const hex = (value: number | undefined) => (value ?? 0).toString(16).padStart(2, "0");
  const video = `avc1.${hex(init[avcc + 5])}${hex(init[avcc + 6])}${hex(init[avcc + 7])}`;
  return init.includes("mp4a") ? `${video},mp4a.40.2` : video;
}

/** Une qualité : plages décalées de `base`, URI remplacées, débits mesurés. */
function rewrite(output: RenditionOutput, base: number): Omit<StreamRendition, "width" | "height"> {
  const size = output.file.length;
  const lines = output.playlist.split(/\r?\n/);
  if (lines[0] !== "#EXTM3U") throw new StreamPackagingError("liste de lecture invalide");
  const result: string[] = [];
  let init: { length: number; offset: number } | undefined;
  let pendingDuration: number | undefined;
  let pendingRange: { length: number; offset: number } | undefined;
  let segments = 0;
  let totalBytes = 0;
  let totalSeconds = 0;
  let peak = 0;
  for (const line of lines) {
    if (line.startsWith("#EXT-X-MAP:")) {
      const match = /BYTERANGE="([^"]+)"/.exec(line);
      if (match?.[1] === undefined) throw new StreamPackagingError("en-tête sans plage d'octets");
      init = range(match[1], size);
      result.push(
        `#EXT-X-MAP:URI="${STREAM_DATA_URI}",BYTERANGE="${String(init.length)}@${String(init.offset + base)}"`,
      );
    } else if (line.startsWith("#EXTINF:")) {
      pendingDuration = Number.parseFloat(line.slice("#EXTINF:".length));
      if (!(pendingDuration > 0)) throw new StreamPackagingError("durée de morceau invalide");
      result.push(line);
    } else if (line.startsWith("#EXT-X-BYTERANGE:")) {
      pendingRange = range(line.slice("#EXT-X-BYTERANGE:".length), size);
      result.push(
        `#EXT-X-BYTERANGE:${String(pendingRange.length)}@${String(pendingRange.offset + base)}`,
      );
    } else if (line !== "" && !line.startsWith("#")) {
      if (pendingDuration === undefined || pendingRange === undefined) {
        throw new StreamPackagingError("morceau sans durée ou sans plage");
      }
      segments += 1;
      totalBytes += pendingRange.length;
      totalSeconds += pendingDuration;
      peak = Math.max(peak, (pendingRange.length * 8) / pendingDuration);
      pendingDuration = undefined;
      pendingRange = undefined;
      result.push(STREAM_DATA_URI);
    } else {
      result.push(line);
    }
  }
  if (init === undefined || segments === 0 || !lines.includes("#EXT-X-ENDLIST")) {
    throw new StreamPackagingError("liste de lecture incomplète");
  }
  return {
    bandwidth: Math.ceil(peak),
    averageBandwidth: Math.ceil((totalBytes * 8) / totalSeconds),
    codecs: codecsOf(output.file.subarray(init.offset, init.offset + init.length)),
    playlist: result.join("\n").replace(/\n*$/, "\n"),
  };
}

/** Regroupe les qualités (de la plus légère à la plus lourde) dans un seul objet. */
export function packageStream(outputs: RenditionOutput[]): PackagedStream {
  if (outputs.length === 0 || outputs.length > MAX_RENDITIONS) {
    throw new StreamPackagingError("nombre de qualités invalide");
  }
  const ordered = [...outputs].sort((a, b) => a.width - b.width);
  const renditions: StreamRendition[] = [];
  let base = 0;
  for (const output of ordered) {
    renditions.push({ width: output.width, height: output.height, ...rewrite(output, base) });
    base += output.file.length;
  }
  return { bytes: Buffer.concat(ordered.map((output) => output.file)), renditions };
}

/** Liste principale : une entrée par qualité, `variantUri(i)` désignant la liste de la qualité `i`. */
export function masterPlaylist(
  renditions: readonly StreamRendition[],
  variantUri: (index: number) => string,
): string {
  const lines = ["#EXTM3U", "#EXT-X-VERSION:7", "#EXT-X-INDEPENDENT-SEGMENTS"];
  renditions.forEach((rendition, index) => {
    lines.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${String(rendition.bandwidth)},AVERAGE-BANDWIDTH=${String(
        rendition.averageBandwidth,
      )},RESOLUTION=${String(rendition.width)}x${String(rendition.height)},CODECS="${rendition.codecs}"`,
      variantUri(index),
    );
  });
  return `${lines.join("\n")}\n`;
}

/** Contrôle d'une liste stockée (JSON) avant de la servir. */
export function isStreamRenditions(value: unknown): value is StreamRendition[] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= MAX_RENDITIONS &&
    value.every(
      (item: unknown) =>
        typeof item === "object" &&
        item !== null &&
        Number.isSafeInteger((item as StreamRendition).width) &&
        Number.isSafeInteger((item as StreamRendition).height) &&
        Number.isSafeInteger((item as StreamRendition).bandwidth) &&
        Number.isSafeInteger((item as StreamRendition).averageBandwidth) &&
        typeof (item as StreamRendition).codecs === "string" &&
        /^[a-z0-9.,]+$/.test((item as StreamRendition).codecs) &&
        typeof (item as StreamRendition).playlist === "string" &&
        (item as StreamRendition).playlist.startsWith("#EXTM3U"),
    )
  );
}
