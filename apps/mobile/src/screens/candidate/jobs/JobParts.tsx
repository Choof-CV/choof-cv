import { useFocusEffect } from "@react-navigation/native";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import {
  AppText,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  Loading,
  Monogram,
  SkeletonCard,
  type IconName,
} from "../../../components/index.ts";
import type { Language } from "../../../i18n/languages.ts";
import type { ApiError, ApiResult } from "../../../services/api/types.ts";
import {
  appendPage,
  APPLICATION_STATUS_TONES,
  closingSoonDays,
  describeJobsError,
  formatDate,
  jobsChangeVersion,
  publishedDaysAgo,
  type JobsErrorView,
  type JobSummary,
  type Page,
} from "../../../services/jobs/index.ts";
import { referentialLabel } from "../../../services/referentials/index.ts";
import type { MessagingErrorView } from "../../../services/messaging/messaging.ts";
import type { RecruiterErrorView } from "../../../services/recruiter/recruiter.ts";
import type { SpeedMeetingErrorView } from "../../../services/speedMeetings/speedMeetings.ts";
import { useSession } from "../../../state/SessionProvider.tsx";
import { colors, radius, shadow, spacing } from "../../../theme/tokens.ts";

/** Jeton de la session candidat et retour à la connexion si elle a expiré (401). */
export function useCandidateSession() {
  const { state, signOut } = useSession();
  const token = state.status === "signedIn" ? state.token : "";
  const onSessionExpired = useCallback(() => {
    void signOut("expired");
  }, [signOut]);
  return { token, onSessionExpired };
}

/** Traduction des libellés d'expérience (signature réduite : évite une instanciation de types trop profonde). */
type ExperienceTranslate = (
  key:
    | "jobs.experience.none"
    | "jobs.experience.beginner"
    | "jobs.experience.oneYear"
    | "jobs.experience.years",
  options?: { count: number },
) => string;

/** Expérience demandée, en clair. */
export function experienceText(t: ExperienceTranslate, years: number | null): string {
  if (years === null) return t("jobs.experience.none");
  if (years === 0) return t("jobs.experience.beginner");
  if (years === 1) return t("jobs.experience.oneYear");
  return t("jobs.experience.years", { count: years });
}

/** Erreur d'une liste : messages des offres (candidat), de l'espace recruteur ou de la messagerie. */
export type ListErrorView =
  JobsErrorView | RecruiterErrorView | MessagingErrorView | SpeedMeetingErrorView;

export type PagedState<T> =
  | { status: "loading" }
  | { status: "error"; error: ListErrorView }
  | {
      status: "ready";
      page: Page<T>;
      refreshing: boolean;
      loadingMore: boolean;
      moreError: ListErrorView | null;
    };

/**
 * Liste paginée (curseur) : premier chargement, actualisation (tirer vers le bas), page suivante en fin de
 * liste, erreurs avec « Réessayer ». Une réponse arrivée après un nouveau chargement est ignorée.
 * `fetchPage` doit être stable (`useCallback`) : un changement (ex. filtres) recharge la liste.
 * `describe` : traduction des erreurs (offres par défaut ; espace recruteur pour ses listes).
 */
export function usePagedList<T>(
  fetchPage: (cursor: string | null) => Promise<ApiResult<Page<T>>>,
  keyOf: (item: T) => string,
  onSessionExpired: () => void,
  describe: (error: ApiError) => ListErrorView = describeJobsError,
) {
  const [state, setState] = useState<PagedState<T>>({ status: "loading" });
  const generation = useRef(0);
  const current = useRef(state);
  current.current = state;

  const fail = useCallback(
    (error: ApiError) => {
      const view = describe(error);
      if (view.sessionExpired) onSessionExpired();
      return view;
    },
    [onSessionExpired, describe],
  );

  const load = useCallback(
    async (mode: "initial" | "refresh" | "silent") => {
      // Actualisation silencieuse (périodique) : seulement sur une liste déjà affichée, sans indicateur ; en cas
      // d'erreur, la liste affichée est conservée.
      if (mode === "silent" && current.current.status !== "ready") return;
      const id = ++generation.current;
      if (mode !== "silent") {
        setState((previous) =>
          mode === "refresh" && previous.status === "ready"
            ? { ...previous, refreshing: true }
            : { status: "loading" },
        );
      }
      const result = await fetchPage(null);
      if (id !== generation.current) return;
      if (!result.ok) {
        if (mode === "silent") {
          fail(result.error);
          return;
        }
        setState({ status: "error", error: fail(result.error) });
        return;
      }
      setState({
        status: "ready",
        page: result.data,
        refreshing: false,
        loadingMore: false,
        moreError: null,
      });
    },
    [fetchPage, fail],
  );

  const loadMore = useCallback(async () => {
    const snapshot = current.current;
    if (snapshot.status !== "ready" || snapshot.loadingMore || snapshot.refreshing) return;
    const cursor = snapshot.page.nextCursor;
    if (cursor === null) return;
    const id = generation.current;
    setState({ ...snapshot, loadingMore: true, moreError: null });
    const result = await fetchPage(cursor);
    if (id !== generation.current) return;
    setState((previous) => {
      if (previous.status !== "ready") return previous;
      return result.ok
        ? { ...previous, page: appendPage(previous.page, result.data, keyOf), loadingMore: false }
        : { ...previous, loadingMore: false, moreError: fail(result.error) };
    });
  }, [fetchPage, keyOf, fail]);

  useEffect(() => {
    void load("initial");
  }, [load]);

  const reload = useCallback(() => load("initial"), [load]);
  const refresh = useCallback(() => load("refresh"), [load]);
  const poll = useCallback(() => load("silent"), [load]);
  return { state, reload, refresh, loadMore, poll };
}

/** Au retour sur l'écran, recharge seulement si un favori ou une candidature a changé ailleurs. */
export function useRefreshOnChanges(refresh: () => Promise<void>) {
  const seen = useRef(jobsChangeVersion());
  useFocusEffect(
    useCallback(() => {
      const version = jobsChangeVersion();
      if (version === seen.current) return;
      seen.current = version;
      void refresh();
    }, [refresh]),
  );
}

/** Chargement (squelettes), état vide ou erreur (avec « Réessayer ») d'une liste. */
export function ListStatus<T>({
  state,
  loadingLabel,
  emptyLabel,
  onRetry,
  emptyIcon = "search",
  emptyMessage,
  emptyActionLabel,
  onEmptyAction,
  skeleton = true,
}: {
  state: PagedState<T>;
  loadingLabel: string;
  emptyLabel: string;
  onRetry: () => void;
  emptyIcon?: IconName;
  emptyMessage?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  /** Cartes squelettes pendant le premier chargement (sinon indicateur simple). */
  skeleton?: boolean;
}) {
  const { t } = useTranslation();
  if (state.status === "loading") {
    return skeleton ? (
      <View
        style={styles.skeletons}
        accessibilityRole="progressbar"
        accessibilityLabel={loadingLabel}
      >
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </View>
    ) : (
      <Loading label={loadingLabel} />
    );
  }
  if (state.status === "error") {
    return (
      <ErrorState title={t(state.error.key)} retryLabel={t("common.retry")} onRetry={onRetry} />
    );
  }
  if (state.page.items.length === 0) {
    return (
      <EmptyState
        icon={emptyIcon}
        title={emptyLabel}
        message={emptyMessage}
        actionLabel={emptyActionLabel}
        onAction={onEmptyAction}
      />
    );
  }
  return null;
}

/** Pied de liste : chargement de la page suivante, ou erreur avec « Réessayer ». */
export function ListFooter<T>({ state, onRetry }: { state: PagedState<T>; onRetry: () => void }) {
  const { t } = useTranslation();
  if (state.status !== "ready") return null;
  if (state.loadingMore) return <Loading label={t("jobs.loadingMore")} />;
  if (state.moreError !== null) {
    return (
      <ErrorState title={t(state.moreError.key)} retryLabel={t("common.retry")} onRetry={onRetry} />
    );
  }
  return null;
}

/** Traduction des libellés courts d'une carte (signature réduite, comme `ExperienceTranslate`). */
type CardTranslate = (
  key: "jobs.card.beginner" | "jobs.card.oneYearMin" | "jobs.card.yearsMin",
  options?: { count: number },
) => string;

/** Expérience demandée, en version courte pour une carte. */
function experienceShort(t: CardTranslate, years: number | null): string | null {
  if (years === null) return null;
  if (years === 0) return t("jobs.card.beginner");
  if (years === 1) return t("jobs.card.oneYearMin");
  return t("jobs.card.yearsMin", { count: years });
}

/**
 * Carte d'une offre : entreprise, intitulé, ville, contrat, expérience, télétravail, échéance ou statut de
 * candidature. Toute la carte ouvre le détail ; le favori s'enregistre sans quitter la liste.
 */
export function JobCard({
  job,
  language,
  onPress,
  onToggleFavorite,
  children,
}: {
  job: JobSummary;
  language: Language;
  onPress: () => void;
  /** Bouton favori sur la carte (fil des offres). */
  onToggleFavorite?: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const experience = experienceShort(t, job.minExperienceYears);
  const closing = closingSoonDays(job);
  const age = publishedDaysAgo(job);
  const ageLabel =
    age === null
      ? null
      : age === 0
        ? t("jobs.card.today")
        : age === 1
          ? t("jobs.card.yesterday")
          : t("jobs.card.daysAgo", { count: age });

  let foot: ReactNode = null;
  if (job.application !== null) {
    foot = (
      <Badge
        label={t("jobs.card.applied", { status: t(`jobs.status.${job.application.status}`) })}
        tone={APPLICATION_STATUS_TONES[job.application.status]}
      />
    );
  } else if (job.availability !== "OPEN") {
    foot = <Badge label={t(`jobs.card.availability.${job.availability}`)} tone="warning" />;
  } else if (closing !== null) {
    foot = (
      <Badge
        label={
          closing === 0 ? t("jobs.card.closesToday") : t("jobs.card.closesIn", { count: closing })
        }
        tone="warning"
      />
    );
  } else if (job.closesAt !== null) {
    foot = (
      <View style={styles.deadline}>
        <Icon name="calendar" size={16} color={colors.textSecondary} />
        <AppText variant="caption" tone="muted" style={styles.footText}>
          {t("jobs.card.until", { date: formatDate(job.closesAt) })}
        </AppText>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("jobs.card.open", { title: job.title })}
        onPress={onPress}
        style={({ pressed }) => [styles.body, pressed && styles.pressed]}
      >
        <View style={styles.top}>
          <Monogram name={job.company.name} />
          <View style={styles.company}>
            <AppText variant="label" numberOfLines={1}>
              {job.company.name}
            </AppText>
            {job.remotePossible || job.requiresMobility ? (
              <AppText variant="caption" tone="muted" numberOfLines={1} style={styles.footText}>
                {[
                  job.remotePossible ? t("jobs.card.remote") : null,
                  job.requiresMobility ? t("jobs.card.mobility") : null,
                ]
                  .filter((part): part is string => part !== null)
                  .join(" · ")}
              </AppText>
            ) : null}
          </View>
          {onToggleFavorite === undefined ? null : (
            <IconButton
              icon="bookmark"
              label={job.isFavorite ? t("jobs.favorite.remove") : t("jobs.favorite.add")}
              active={job.isFavorite}
              onPress={onToggleFavorite}
              style={styles.favorite}
            />
          )}
        </View>
        <AppText variant="h3" style={styles.jobTitle}>
          {job.title}
        </AppText>
        <View style={styles.facts}>
          {job.city === null ? null : (
            <FactChip icon="mapPin" label={referentialLabel(job.city, language)} />
          )}
          {job.contractType === null ? null : (
            <FactChip icon="briefcase" label={referentialLabel(job.contractType, language)} />
          )}
          {experience === null ? null : <FactChip icon="clock" label={experience} />}
        </View>
        {foot === null && ageLabel === null ? null : (
          <View style={styles.foot}>
            <View style={styles.footStart}>{foot}</View>
            {ageLabel === null ? null : (
              <AppText variant="caption" tone="muted" style={styles.footText}>
                {ageLabel}
              </AppText>
            )}
          </View>
        )}
      </Pressable>
      {children === undefined ? null : <View style={styles.extra}>{children}</View>}
    </View>
  );
}

/** Information courte avec pictogramme (ville, contrat, expérience). */
export function FactChip({
  icon,
  label,
  inverse = false,
}: {
  icon: IconName;
  label: string;
  inverse?: boolean;
}) {
  return (
    <View style={[styles.fact, inverse && styles.factGlass]}>
      <Icon
        name={icon}
        size={16}
        color={inverse ? "rgba(255, 255, 255, 0.86)" : colors.textSecondary}
      />
      <AppText variant="bodySmall" style={inverse ? styles.factInverse : styles.factText}>
        {label}
      </AppText>
    </View>
  );
}

/** Libellé et valeur d'une information (détail d'une offre ou d'une candidature). */
export function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.factBlock}>
      <AppText variant="caption" tone="muted">
        {label}
      </AppText>
      <AppText style={styles.factValue}>{value}</AppText>
    </View>
  );
}

/** Bouton secondaire de lien (ex. « Mes favoris »). */
export function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  return <Button label={label} variant="secondary" size="md" onPress={onPress} />;
}

export const jobStyles = StyleSheet.create({
  list: {
    paddingHorizontal: spacing.ml,
    paddingBottom: spacing.lg,
    gap: spacing.ms,
  },
  header: {
    gap: spacing.md,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  block: {
    gap: spacing.ms,
  },
});

const styles = StyleSheet.create({
  skeletons: {
    gap: spacing.ms,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    ...shadow.soft,
  },
  body: {
    padding: spacing.ml,
    gap: spacing.ms,
    borderRadius: radius.lg,
  },
  pressed: {
    backgroundColor: colors.surfaceMuted,
  },
  // L'intitulé du poste est l'information principale de la carte.
  jobTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "700",
  },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.ms,
  },
  company: {
    flex: 1,
    gap: 2,
  },
  favorite: {
    marginEnd: -spacing.sm,
  },
  facts: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  // Ville, contrat, expérience : pastilles grises, lisibles d'un coup d'œil.
  fact: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 30,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
  },
  // Sur la vidéo du fil : pastille translucide.
  factGlass: {
    backgroundColor: colors.glass,
  },
  factText: {
    color: colors.textSecondary,
  },
  factInverse: {
    color: "rgba(255, 255, 255, 0.86)",
  },
  foot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    paddingTop: spacing.ms,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footStart: {
    flexShrink: 1,
  },
  footText: {
    fontSize: 13,
    lineHeight: 18,
  },
  deadline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  extra: {
    paddingHorizontal: spacing.ml,
    paddingBottom: spacing.ml,
    gap: spacing.sm,
  },
  factBlock: {
    gap: 2,
  },
  factValue: {
    fontWeight: "600",
  },
});
