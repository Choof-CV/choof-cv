import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";

export const WORKER_HEARTBEAT_MS = 60_000;

/**
 * Cycle de vie du worker. Au LOT 03, aucun traitement n'est branché (files de travaux :
 * LOT 09, O-027) : un battement de niveau `debug` maintient le processus actif jusqu'à son arrêt.
 */
@Injectable()
export class WorkerLifecycleService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(WorkerLifecycleService.name);
  private heartbeat: NodeJS.Timeout | undefined;

  onApplicationBootstrap(): void {
    this.heartbeat = setInterval(() => this.logger.debug("worker heartbeat"), WORKER_HEARTBEAT_MS);
    this.logger.log("worker ready (no job processor at LOT 03)");
  }

  onApplicationShutdown(signal?: string): void {
    clearInterval(this.heartbeat);
    this.heartbeat = undefined;
    this.logger.log(`worker stopped${signal ? ` (${signal})` : ""}`);
  }

  get running(): boolean {
    return this.heartbeat !== undefined;
  }
}
