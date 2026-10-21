import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import type { RecruiterIdentity } from "../auth/recruiter-identity.js";
import { redactText } from "../common/errors/redaction.js";
import { type ApiConfig, APP_CONFIG } from "../config/app-config.js";
import { computeMatch, type OfferFeatures } from "./matching.engine.js";
import { MatchingRepository, weightsOf } from "./matching.repository.js";
import type { TalentDigestFrequency, TalentDigestSettings } from "./matching.schemas.js";
import { BEST_MATCH_OFFERS } from "./matching.service.js";
import { type DueDigestRow, TalentDigestRepository } from "./talent-digest.repository.js";

/** Score minimal d'un talent « compatible » (même seuil que le filtre « 50 % et plus » du fil candidat). */
export const TALENT_DIGEST_MIN_SCORE = 50;
/** Nouveaux CV vidéo examinés au plus par recruteur et par période (calcul borné). */
export const TALENT_DIGEST_CANDIDATES = 200;
/** Recruteurs examinés au plus par passage. */
export const TALENT_DIGEST_BATCH = 100;
/** Hors tests : un passage toutes les 10 minutes (une période commence à 9 h, heure du Maroc). */
export const TALENT_DIGEST_INTERVAL_MS = 10 * 60_000;
/** Première période d'un recruteur : les CV vidéo publiés depuis une semaine, ou un jour. */
const firstWindowMs = (frequency: Exclude<TalentDigestFrequency, "OFF">) =>
  (frequency === "DAILY" ? 1 : 7) * 24 * 3600_000;

/**
 * « Nouveaux talents pour vous » (D-074, demande de Choof CV du 21/10/2026) : à la fréquence choisie par le
 * recruteur, les CV vidéo publiés depuis le dernier examen et compatibles (score ≥ 50) avec les offres ouvertes de
 * son entreprise — ou, sans offre ouverte, avec le profil de l'entreprise (D-069) — font l'objet d'une notification
 * dans l'application et d'un push (nombre seulement). Moteur explicable du §8 : aucune vue, aucun favori, aucune
 * popularité. Sans nouveau talent compatible : aucune notification, la période est marquée examinée.
 */
@Injectable()
export class TalentDigests implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(TalentDigests.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(TalentDigestRepository) private readonly digests: TalentDigestRepository,
    @Inject(MatchingRepository) private readonly matching: MatchingRepository,
    @Inject(APP_CONFIG) private readonly config: ApiConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.nodeEnv === "test" || this.config.backgroundJobsEnabled === false) return;
    this.timer = setInterval(() => {
      void this.sendDue().catch((error: unknown) => {
        this.logger.error(
          `nouveaux talents : ${error instanceof Error ? redactText(error.message) : "erreur"}`,
        );
      });
    }, TALENT_DIGEST_INTERVAL_MS);
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  async settings(recruiter: RecruiterIdentity): Promise<TalentDigestSettings> {
    return { frequency: await this.digests.frequency(recruiter.userId) };
  }

  async setSettings(
    recruiter: RecruiterIdentity,
    input: TalentDigestSettings,
  ): Promise<TalentDigestSettings> {
    await this.digests.setFrequency(recruiter.userId, input.frequency);
    return this.settings(recruiter);
  }

  /** Un passage à l'instant `now` : renvoie le nombre de notifications envoyées et de périodes examinées. */
  async sendDue(now: Date = new Date()): Promise<{ sent: number; checked: number }> {
    let sent = 0;
    let checked = 0;
    for (const row of await this.digests.due(now, TALENT_DIGEST_BATCH)) {
      const outcome = await this.digests.transaction(async (db) => {
        const locked = await this.digests.lock(db, row.recruiter_user_id);
        // Période déjà examinée par un autre processus entre la sélection et le verrou.
        if (locked.checked_at?.getTime() !== row.checked_at?.getTime()) return "skipped";
        const digest = await this.compute(row, now);
        if (digest !== null) {
          await this.digests.notify(db, {
            recruiterUserId: row.recruiter_user_id,
            companyId: row.company_id,
            ...digest,
          });
        }
        await this.digests.markChecked(db, row.recruiter_user_id, now);
        return digest === null ? "checked" : "sent";
      });
      if (outcome !== "skipped") checked += 1;
      if (outcome === "sent") sent += 1;
    }
    return { sent, checked };
  }

  /**
   * Nouveaux talents compatibles de la période : nombre, et offre pour laquelle le plus pertinent est proposé
   * (`null` : classement par le profil de l'entreprise). `null` : aucun.
   */
  private async compute(
    row: DueDigestRow,
    now: Date,
  ): Promise<{ count: number; jobOfferId: string | null } | null> {
    const since = row.checked_at ?? new Date(now.getTime() - firstWindowMs(row.frequency));
    const ids = await this.digests.newTalents(
      row.company_id,
      row.recruiter_user_id,
      since,
      now,
      TALENT_DIGEST_CANDIDATES,
    );
    if (ids.length === 0) return null;
    const offers = await this.matching.openCompanyOffers(row.company_id, BEST_MATCH_OFFERS);
    const references: { id: string | null; features: OfferFeatures }[] = [];
    if (offers.length > 0) {
      const features = await this.matching.offerFeatures(offers.map((offer) => offer.id));
      for (const offer of offers) {
        const found = features.get(offer.id);
        if (found !== undefined) references.push({ id: offer.id, features: found });
      }
    } else {
      const profile = await this.matching.companyProfileFeatures(row.company_id);
      if (profile !== undefined) references.push({ id: null, features: profile });
    }
    if (references.length === 0) return null;
    const weights = weightsOf(await this.matching.currentWeights());
    let count = 0;
    let top: { score: number; offerId: string | null } | undefined;
    for (const [, candidate] of await this.matching.candidateFeatures(ids)) {
      let best: { score: number; offerId: string | null } | undefined;
      for (const reference of references) {
        const { score } = computeMatch(candidate, reference.features, weights);
        if (best === undefined || score > best.score) best = { score, offerId: reference.id };
      }
      if (best === undefined || best.score < TALENT_DIGEST_MIN_SCORE) continue;
      count += 1;
      if (top === undefined || best.score > top.score) top = best;
    }
    return count === 0 || top === undefined ? null : { count, jobOfferId: top.offerId };
  }
}
