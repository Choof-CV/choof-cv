import {
  Controller,
  Get,
  Header,
  Headers,
  HttpStatus,
  Inject,
  Param,
  Res,
  StreamableFile,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import type { Response } from "express";
import { ErrorCode } from "../../common/errors/problem-details.js";
import { ProblemException } from "../../common/errors/problem.exception.js";
import { parseRange } from "../../candidate-profile/candidate-video.service.js";
import { HLS_CONTENT_TYPE, StreamsService } from "./streams.service.js";

const NO_STORE = "private, no-store";

/**
 * Listes par qualité et morceaux d'un streaming HLS, par lien signé à durée limitée (sans session : le lecteur
 * vidéo ne la transmet pas toujours aux requêtes de morceaux). Les liens sont émis par les routes authentifiées
 * `…/video/stream.m3u8`, après leurs contrôles d'accès.
 */
@ApiExcludeController()
@Controller("streams")
export class StreamsController {
  constructor(@Inject(StreamsService) private readonly streams: StreamsService) {}

  @Get(":token/:file")
  @Header("Cache-Control", NO_STORE)
  async file(
    @Param("token") token: string,
    @Param("file") file: string,
    @Headers("range") range: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile | string> {
    const variant = /^([0-3])\.m3u8$/.exec(file);
    if (variant?.[1] !== undefined) {
      response.type(HLS_CONTENT_TYPE);
      return this.streams.variant(token, Number(variant[1]));
    }
    if (file !== "data") throw new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
    const content = await this.streams.data(token, (size) => parseRange(range, size));
    response.setHeader("Accept-Ranges", "bytes");
    if (content.range !== null) {
      response.status(HttpStatus.PARTIAL_CONTENT);
      response.setHeader(
        "Content-Range",
        `bytes ${String(content.range.start)}-${String(content.range.end)}/${String(content.size)}`,
      );
    }
    return new StreamableFile(content.bytes, { type: "video/mp4", length: content.bytes.length });
  }
}
