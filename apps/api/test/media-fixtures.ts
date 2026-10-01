// Fichiers de TEST synthétiques (Lot 3.D) : en-têtes réels des formats, contenu factice. Aucune image ni
// aucun document réel.

const u16be = (value: number) => Buffer.from([(value >> 8) & 0xff, value & 0xff]);
const u32be = (value: number) => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value);
  return buffer;
};

function pngChunk(type: string, data: Buffer): Buffer {
  // CRC non vérifié par l'API (seule la signature et l'en-tête IHDR sont lus) : valeur factice.
  return Buffer.concat([u32be(data.length), Buffer.from(type, "latin1"), data, u32be(0)]);
}

/** PNG : signature, IHDR (dimensions), IDAT factice, IEND. `padding` : octets supplémentaires (taille). */
export function png(width: number, height: number, padding = 0): Buffer {
  const ihdr = Buffer.concat([u32be(width), u32be(height), Buffer.from([8, 2, 0, 0, 0])]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", Buffer.alloc(16 + padding, 0x78)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function jpegSegment(marker: number, data: Buffer): Buffer {
  return Buffer.concat([Buffer.from([0xff, marker]), u16be(data.length + 2), data]);
}

/** Métadonnées EXIF factices, dont une « position GPS » : doivent disparaître du fichier stocké. */
export const EXIF_MARKER = "Exif\0\0GPSLatitude=TEST";

/** JPEG : SOI, APP0 (JFIF), APP1 (EXIF) facultatif, SOF0 (dimensions), SOS, données factices, EOI. */
export function jpeg(width: number, height: number, options: { exif?: boolean } = {}): Buffer {
  const sof = Buffer.concat([
    Buffer.from([8]),
    u16be(height),
    u16be(width),
    Buffer.from([3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]),
  ]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")),
    ...(options.exif === true ? [jpegSegment(0xe1, Buffer.from(EXIF_MARKER, "latin1"))] : []),
    jpegSegment(0xfe, Buffer.from("commentaire test", "latin1")),
    jpegSegment(0xc0, sof),
    jpegSegment(0xda, Buffer.from([3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0])),
    Buffer.alloc(32, 0x55),
    Buffer.from([0xff, 0xd9]),
  ]);
}

/** JPEG tronqué : aucun segment de dimensions (SOF) avant les données. */
export function jpegWithoutSof(): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")),
    Buffer.from([0xff, 0xd9]),
  ]);
}

function riff(chunk: string, data: Buffer): Buffer {
  const body = Buffer.concat([
    Buffer.from("WEBP", "latin1"),
    Buffer.from(chunk, "latin1"),
    Buffer.alloc(4),
    data,
  ]);
  body.writeUInt32LE(data.length, 8);
  const header = Buffer.from("RIFF\0\0\0\0", "latin1");
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

/** WebP étendu (VP8X) : dimensions sur 24 bits. */
export function webpVp8x(width: number, height: number): Buffer {
  const data = Buffer.alloc(10);
  data.writeUIntLE(width - 1, 4, 3);
  data.writeUIntLE(height - 1, 7, 3);
  return riff("VP8X", data);
}

/** WebP avec perte (VP8) : code de démarrage 9D 01 2A puis dimensions sur 14 bits. */
export function webpVp8(width: number, height: number): Buffer {
  const data = Buffer.concat([
    Buffer.from([0x10, 0x02, 0x00, 0x9d, 0x01, 0x2a]),
    Buffer.alloc(4),
    Buffer.alloc(8),
  ]);
  data.writeUInt16LE(width, 6);
  data.writeUInt16LE(height, 8);
  return riff("VP8 ", data);
}

/** WebP sans perte (VP8L) : signature 0x2F puis dimensions (moins un) sur 14 bits. */
export function webpVp8l(width: number, height: number): Buffer {
  const w = width - 1;
  const h = height - 1;
  const data = Buffer.from([
    0x2f,
    w & 0xff,
    ((w >> 8) & 0x3f) | ((h & 0x03) << 6),
    (h >> 2) & 0xff,
    (h >> 10) & 0x0f,
    0,
    0,
    0,
  ]);
  return riff("VP8L", data);
}

export const gif = () => Buffer.from("GIF89a\x40\x00\x40\x00\x00\x00\x00;", "latin1");

/** PDF minimal : en-tête, un objet, marqueur de fin. */
export function pdf(padding = 0): Buffer {
  return Buffer.concat([
    Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n", "latin1"),
    Buffer.alloc(padding, 0x20),
    Buffer.from("trailer\n<< /Root 1 0 R >>\n%%EOF\n", "latin1"),
  ]);
}

/** Début de PDF sans marqueur de fin (fichier tronqué). */
export const truncatedPdf = () => Buffer.from("%PDF-1.4\n1 0 obj\n<< >>\n", "latin1");

// Vidéos (Lot 3.E) : conteneurs ISO BMFF (MP4 / MOV) synthétiques, structure réelle, données factices.

function box(type: string, ...payload: Buffer[]): Buffer {
  const body = Buffer.concat(payload);
  return Buffer.concat([u32be(body.length + 8), Buffer.from(type, "latin1"), body]);
}

const ONE = 0x10000;
const MATRICES: Record<0 | 90 | 180 | 270, number[]> = {
  0: [ONE, 0, 0, 0, ONE, 0, 0, 0, 0x40000000],
  90: [0, ONE, 0, -ONE, 0, 0, 0, 0, 0x40000000],
  180: [-ONE, 0, 0, 0, -ONE, 0, 0, 0, 0x40000000],
  270: [0, -ONE, 0, ONE, 0, 0, 0, 0, 0x40000000],
};

function matrix(rotation: 0 | 90 | 180 | 270): Buffer {
  const buffer = Buffer.alloc(36);
  MATRICES[rotation].forEach((value, index) => buffer.writeInt32BE(value, index * 4));
  return buffer;
}

export interface Mp4Options {
  /** Durée en millisecondes (échelle de temps 1000). */
  durationMs?: number;
  /** Dimensions ENREGISTRÉES de la piste (avant rotation). */
  width?: number;
  height?: number;
  rotation?: 0 | 90 | 180 | 270;
  brand?: string;
  /** Marques compatibles (défaut : la marque principale, `iso2`, `mp41`). */
  compatibleBrands?: string[];
  /** Type de piste (`vide` pour une vidéo, `soun` pour un son seul). */
  handler?: string;
  mdatBytes?: number;
  /** `mvhd` et `tkhd` en version 1 (champs 64 bits). */
  version1?: boolean;
  withMoov?: boolean;
}

/** Vidéo MP4 (ou MOV avec la marque `qt  `) : `ftyp`, `moov` (mvhd, trak/tkhd, mdia/hdlr), `mdat`. */
export function mp4(options: Mp4Options = {}): Buffer {
  const {
    durationMs = 45_000,
    width = 1080,
    height = 1920,
    rotation = 0,
    brand = "isom",
    handler = "vide",
    mdatBytes = 4096,
    version1 = false,
    withMoov = true,
  } = options;
  const compatible = options.compatibleBrands ?? [brand, "iso2", "mp41"];
  const ftyp = box(
    "ftyp",
    Buffer.from(brand, "latin1"),
    u32be(0x200),
    Buffer.from(compatible.join(""), "latin1"),
  );
  const mvhd = version1
    ? box(
        "mvhd",
        Buffer.from([1, 0, 0, 0]),
        Buffer.alloc(16),
        u32be(1000),
        (() => {
          const d = Buffer.alloc(8);
          d.writeBigUInt64BE(BigInt(durationMs));
          return d;
        })(),
        Buffer.alloc(80),
      )
    : box(
        "mvhd",
        Buffer.from([0, 0, 0, 0]),
        Buffer.alloc(8),
        u32be(1000),
        u32be(durationMs),
        Buffer.alloc(80),
      );
  const tkhdHead = version1
    ? Buffer.concat([
        Buffer.from([1, 0, 0, 3]),
        Buffer.alloc(16),
        u32be(1),
        Buffer.alloc(4),
        Buffer.alloc(8),
      ])
    : Buffer.concat([
        Buffer.from([0, 0, 0, 3]),
        Buffer.alloc(8),
        u32be(1),
        Buffer.alloc(4),
        u32be(durationMs),
      ]);
  const tkhd = box(
    "tkhd",
    tkhdHead,
    Buffer.alloc(8),
    Buffer.alloc(8),
    matrix(rotation),
    u32be(width * ONE),
    u32be(height * ONE),
  );
  const hdlr = box(
    "hdlr",
    Buffer.alloc(8),
    Buffer.from(handler, "latin1"),
    Buffer.alloc(12),
    Buffer.from([0]),
  );
  const trak = box("trak", tkhd, box("mdia", hdlr));
  const moov = box("moov", mvhd, trak);
  const mdat = box("mdat", Buffer.alloc(mdatBytes, 0x42));
  return Buffer.concat(withMoov ? [ftyp, mdat, moov] : [ftyp, mdat]);
}
