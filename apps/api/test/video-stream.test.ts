import { describe, expect, it } from "vitest";
import {
  codecsOf,
  isStreamRenditions,
  masterPlaylist,
  packageStream,
  type RenditionOutput,
  StreamPackagingError,
} from "../src/media/video-stream.js";

// Sortie de FFmpeg (`-f hls -hls_segment_type fmp4 -hls_flags single_file`), contenus d'octets FICTIFS.
const init = (level: number, audio: boolean) =>
  Buffer.concat([
    Buffer.from("....ftypiso6....moov....avcC"),
    Buffer.from([1, 0x42, 0xc0, level]),
    Buffer.from(audio ? "....mp4a" : "........"),
  ]);
function rendition(width: number, segments: number[], audio = true): RenditionOutput {
  const head = init(width >= 720 ? 0x1f : 0x1e, audio);
  const lines = [
    "#EXTM3U",
    "#EXT-X-VERSION:7",
    "#EXT-X-TARGETDURATION:4",
    "#EXT-X-PLAYLIST-TYPE:VOD",
    `#EXT-X-MAP:URI="r.mp4",BYTERANGE="${String(head.length)}@0"`,
  ];
  let offset = head.length;
  for (const [index, length] of segments.entries()) {
    lines.push(`#EXTINF:${index === segments.length - 1 ? "1.000000" : "4.000000"},`);
    lines.push(`#EXT-X-BYTERANGE:${String(length)}@${String(offset)}`, "r.mp4");
    offset += length;
  }
  lines.push("#EXT-X-ENDLIST", "");
  const body = Buffer.alloc(offset - head.length, width % 256);
  return {
    width,
    height: (width * 16) / 9,
    playlist: lines.join("\n"),
    file: Buffer.concat([head, body]),
  };
}

describe("regroupement des qualités HLS", () => {
  it("un seul objet : plages décalées, URI remplacées, ordre croissant, débits mesurés", () => {
    const low = rendition(360, [400, 300, 50]);
    const high = rendition(720, [1000, 900, 100]);
    const { bytes, renditions } = packageStream([high, low]);
    expect(bytes.length).toBe(low.file.length + high.file.length);
    expect(renditions.map((r) => r.width)).toEqual([360, 720]);
    const [first, second] = renditions;
    if (!first || !second) throw new Error("qualités absentes");
    expect(second.playlist).toContain(
      `#EXT-X-MAP:URI="data",BYTERANGE="${String(init(0x1f, true).length)}@${String(low.file.length)}"`,
    );
    expect(second.playlist).not.toContain("r.mp4");
    // Chaque plage désigne bien les octets de sa qualité dans l'objet regroupé.
    for (const match of second.playlist.matchAll(/#EXT-X-BYTERANGE:(\d+)@(\d+)/g)) {
      const slice = bytes.subarray(Number(match[2]), Number(match[2]) + Number(match[1]));
      expect(slice.every((byte) => byte === 720 % 256)).toBe(true);
    }
    expect(first.bandwidth).toBe(Math.ceil((400 * 8) / 4));
    expect(first.averageBandwidth).toBe(Math.ceil(((400 + 300 + 50) * 8) / 9));
    expect(first.codecs).toBe("avc1.42c01e,mp4a.40.2");
    expect(second.codecs).toBe("avc1.42c01f,mp4a.40.2");
    expect(isStreamRenditions(renditions)).toBe(true);
  });

  it("vidéo sans son : codec vidéo seul", () => {
    expect(codecsOf(init(0x1e, false))).toBe("avc1.42c01e");
  });

  it("refuse une plage hors du fichier, une liste incomplète ou trop de qualités", () => {
    const broken = rendition(360, [400]);
    broken.playlist = broken.playlist.replace(/BYTERANGE:400@/, "BYTERANGE:99999@");
    expect(() => packageStream([broken])).toThrow(StreamPackagingError);
    const unfinished = rendition(360, [400]);
    unfinished.playlist = unfinished.playlist.replace("#EXT-X-ENDLIST", "");
    expect(() => packageStream([unfinished])).toThrow(/incomplète/);
    expect(() => packageStream([])).toThrow(StreamPackagingError);
    expect(() =>
      packageStream([360, 540, 720, 900, 1080].map((width) => rendition(width, [100]))),
    ).toThrow(StreamPackagingError);
  });

  it("liste principale : une entrée par qualité, débits, résolution et codecs", () => {
    const { renditions } = packageStream([rendition(360, [400]), rendition(540, [800])]);
    const master = masterPlaylist(renditions, (index) => `/v1/streams/t/${String(index)}.m3u8`);
    expect(master.split("\n").slice(0, 3)).toEqual([
      "#EXTM3U",
      "#EXT-X-VERSION:7",
      "#EXT-X-INDEPENDENT-SEGMENTS",
    ]);
    expect(master).toContain("RESOLUTION=360x640");
    expect(master).toContain("RESOLUTION=540x960");
    expect(master).toContain('CODECS="avc1.42c01e,mp4a.40.2"');
    expect(master).toContain("/v1/streams/t/1.m3u8");
  });

  it("données stockées inattendues : refusées avant d'être servies", () => {
    expect(isStreamRenditions([])).toBe(false);
    expect(isStreamRenditions([{ width: 360 }])).toBe(false);
    expect(
      isStreamRenditions([
        {
          width: 360,
          height: 640,
          bandwidth: 1,
          averageBandwidth: 1,
          codecs: 'avc1"\n#EXT-X-INJECT',
          playlist: "#EXTM3U\n",
        },
      ]),
    ).toBe(false);
  });
});
