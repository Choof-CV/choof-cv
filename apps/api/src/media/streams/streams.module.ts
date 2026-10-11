import { Module } from "@nestjs/common";
import { MediaModule } from "../media.module.js";
import { StreamsController } from "./streams.controller.js";
import { StreamsService } from "./streams.service.js";

/** Streaming adaptatif des CV vidéo (HLS) : liens signés et lecture des morceaux. */
@Module({
  imports: [MediaModule],
  controllers: [StreamsController],
  providers: [StreamsService],
  exports: [StreamsService],
})
export class StreamsModule {}
