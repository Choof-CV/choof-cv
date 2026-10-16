import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";
import type { ApiConfig } from "../config/app-config.js";
import type { LiveProvider, LiveRoom } from "./live-provider.js";

/** Server-held credentials; the room admits exactly the two authorized interview roles. */
export class LiveKitProvider implements LiveProvider {
  readonly available = true;
  readonly name = "livekit";
  private readonly rooms: RoomServiceClient;
  constructor(private readonly config: NonNullable<ApiConfig["livekit"]>) {
    const http = new URL(config.url);
    http.protocol = http.protocol === "wss:" ? "https:" : "http:";
    this.rooms = new RoomServiceClient(http.toString(), config.apiKey, config.apiSecret);
  }
  private roomId(eventId: string, registrationId: string) {
    return `choofcv_${eventId}_${registrationId}`;
  }
  async roomFor(
    eventId: string,
    registrationId: string,
    participant: "COMPANY" | "CANDIDATE",
  ): Promise<LiveRoom> {
    const id = this.roomId(eventId, registrationId);
    await this.rooms.createRoom({
      name: id,
      maxParticipants: 2,
      emptyTimeout: 60,
      departureTimeout: 20,
    });
    const token = new AccessToken(this.config.apiKey, this.config.apiSecret, {
      identity: participant.toLowerCase(),
      ttl: 120,
    });
    token.addGrant({
      roomJoin: true,
      room: id,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
      canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE],
    });
    return { id, token: await token.toJwt(), serverUrl: this.config.url };
  }
  async closeRoom(eventId: string, registrationId: string) {
    try {
      await this.rooms.deleteRoom(this.roomId(eventId, registrationId));
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "not_found"
      )
        return;
      throw new Error("Live room closure unavailable", { cause: error });
    }
  }
}
