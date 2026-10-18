import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, Badge, Card, Icon, Loading, TextLink } from "../../components/index.ts";
import type { ApiError, ApiResult } from "../../services/api/types.ts";
import {
  componentOf,
  formatPoints,
  mainReasons,
  type Match,
  type MatchComponent,
  matchCode,
  type MatchReason,
  missingDataNote,
  reasonParams,
  scoreTone,
} from "../../services/matching/index.ts";
import { colors, radius, spacing } from "../../theme/tokens.ts";
import type { ListErrorView } from "../candidate/jobs/JobParts.tsx";

// Affichage du score de correspondance (CDC §8 « score explicable ») calculé par l'API : score, raisons
// principales, détail des 6 critères. Aucune règle de calcul dans l'application.

/** Texte d'une raison : critère, puis raison stable traduite (avec distance, années, compétences…). */
function useReasonText() {
  const { t } = useTranslation();
  return (item: Pick<MatchReason, "criterion" | "code">, component?: MatchComponent): string => {
    const criterion: string = t(`matching.criteria.${item.criterion}`);
    const reason: string = t(`matching.codes.${matchCode(item.code)}`, reasonParams(component));
    return t("matching.reason", { criterion, reason });
  };
}

/** Score sur 100 : nombre ET couleur (le sens ne repose jamais sur la couleur seule). */
export function ScoreBadge({ score }: { score: number }) {
  const { t } = useTranslation();
  return (
    <View accessible accessibilityLabel={t("matching.scoreA11y", { score })}>
      <Badge label={t("matching.score", { score })} tone={scoreTone(score)} icon="check" />
    </View>
  );
}

/**
 * Raisons principales (2 points forts, 1 écart au plus), sous une carte d'offre ou de candidat. `limit` : nombre
 * de raisons affichées (liste : la principale seulement ; le détail complet est sur la fiche).
 */
export function MatchSummary({
  match,
  inverse = false,
  limit,
}: {
  match: Match;
  inverse?: boolean;
  limit?: number;
}) {
  const reasonText = useReasonText();
  const reasons = mainReasons(match).slice(0, limit);
  return (
    <View style={styles.summary}>
      <ScoreBadge score={match.score} />
      {reasons.map((reason) => (
        <View key={`${reason.kind}-${reason.criterion}`} style={styles.reason}>
          <Icon
            name={reason.kind === "STRENGTH" ? "check" : "info"}
            size={16}
            color={
              inverse
                ? colors.onPrimary
                : reason.kind === "STRENGTH"
                  ? colors.success
                  : colors.textSecondary
            }
          />
          <AppText
            variant="caption"
            tone={inverse ? "inverse" : "muted"}
            numberOfLines={2}
            style={styles.flex}
          >
            {reasonText(reason, componentOf(match, reason.criterion))}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/**
 * Détail du score : les 6 critères avec leurs points sur la pondération appliquée, la raison et, pour une donnée
 * manquante, la règle convenue (offre muette : moitié des points ; profil non renseigné : 0).
 */
export function MatchBreakdown({ match }: { match: Match }) {
  const { t } = useTranslation();
  return (
    <Card title={t("matching.title")} titleAside={<ScoreBadge score={match.score} />}>
      <View style={styles.rows}>
        {match.components.map((item) => {
          const note = missingDataNote(item);
          return (
            <View
              key={item.criterion}
              style={styles.row}
              accessible
              accessibilityLabel={t("matching.componentA11y", {
                criterion: t(`matching.criteria.${item.criterion}`),
                points: formatPoints(item.points),
                weight: item.weight,
              })}
            >
              <View style={styles.rowHead}>
                <AppText variant="label" style={styles.flex}>
                  {t(`matching.criteria.${item.criterion}`)}
                </AppText>
                <AppText variant="caption" tone="muted">
                  {t("matching.points", { points: formatPoints(item.points), weight: item.weight })}
                </AppText>
              </View>
              <View style={styles.track}>
                <View style={[styles.fill, { flex: item.ratio }]} />
                <View style={{ flex: 1 - item.ratio }} />
              </View>
              <AppText variant="caption" tone="muted">
                {t(`matching.codes.${matchCode(item.code)}`, reasonParams(item))}
              </AppText>
              {note === null ? null : (
                <AppText variant="caption" tone="muted" style={styles.note}>
                  {t(note)}
                </AppText>
              )}
            </View>
          );
        })}
      </View>
      <AppText variant="caption" tone="muted" style={styles.explain}>
        {t("matching.explain")}
      </AppText>
      <AppText variant="caption" tone="muted">
        {t("matching.version", { weights: match.weightsVersion, engine: match.engineVersion })}
      </AppText>
    </Card>
  );
}

export type MatchState =
  | { status: "loading" }
  | { status: "hidden" }
  | { status: "error"; error: ListErrorView }
  | { status: "ready"; match: Match };

/**
 * Score d'une offre (candidat) ou d'une candidature (recruteur), chargé à l'ouverture. 404 : aucun score à
 * montrer (offre plus disponible) → bloc masqué, sans message d'erreur.
 */
export function useMatch(
  load: () => Promise<ApiResult<{ match: Match }>>,
  describe: (error: ApiError) => ListErrorView,
  onSessionExpired: () => void,
) {
  const [state, setState] = useState<MatchState>({ status: "loading" });
  const generation = useRef(0);
  const reload = useCallback(async () => {
    const id = ++generation.current;
    setState({ status: "loading" });
    const result = await load();
    if (id !== generation.current) return;
    if (result.ok) {
      setState({ status: "ready", match: result.data.match });
      return;
    }
    if (result.error.kind === "http" && result.error.status === 404) {
      setState({ status: "hidden" });
      return;
    }
    const view = describe(result.error);
    if (view.sessionExpired) onSessionExpired();
    setState({ status: "error", error: view });
  }, [load, describe, onSessionExpired]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { state, reload };
}

/** Bloc du score dans un écran de détail : chargement, erreur avec « Réessayer », détail. */
export function MatchPanel({ state, onRetry }: { state: MatchState; onRetry: () => void }) {
  const { t } = useTranslation();
  if (state.status === "hidden") return null;
  if (state.status === "loading") return <Loading label={t("matching.loading")} />;
  if (state.status === "error") {
    return (
      <Card title={t("matching.title")}>
        <AppText tone="muted">{t(state.error.key)}</AppText>
        <TextLink label={t("common.retry")} onPress={onRetry} />
      </Card>
    );
  }
  return <MatchBreakdown match={state.match} />;
}

/** Score affiché dans une ligne de liste (candidature reçue) : chargé à l'affichage, rien en cas d'erreur. */
export function LazyScoreBadge({ load }: { load: () => Promise<ApiResult<{ match: Match }>> }) {
  const [score, setScore] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    void load().then((result) => {
      if (active && result.ok) setScore(result.data.match.score);
    });
    return () => {
      active = false;
    };
  }, [load]);
  return score === null ? null : <ScoreBadge score={score} />;
}

const styles = StyleSheet.create({
  summary: {
    gap: spacing.xs,
  },
  reason: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.xs,
  },
  flex: {
    flex: 1,
  },
  rows: {
    gap: spacing.ms,
  },
  row: {
    gap: 4,
  },
  rowHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  track: {
    flexDirection: "row",
    height: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
    overflow: "hidden",
  },
  fill: {
    height: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  note: {
    fontStyle: "italic",
  },
  explain: {
    marginTop: spacing.ms,
  },
});
