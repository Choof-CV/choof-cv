import { useFocusEffect } from "@react-navigation/native";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText, Button, ErrorState, Loading } from "../../../components/index.ts";
import type { Language } from "../../../i18n/languages.ts";
import type { ApiResult } from "../../../services/api/types.ts";
import {
  appendPage,
  describeJobsError,
  jobsChangeVersion,
  type JobsErrorView,
  type JobSummary,
  type Page,
} from "../../../services/jobs/index.ts";
import { referentialLabel } from "../../../services/referentials/index.ts";
import { useSession } from "../../../state/SessionProvider.tsx";
import { colors, radius, spacing } from "../../../theme/tokens.ts";

/** Jeton de la session candidat et retour à la connexion si elle a expiré (401). */
export function useCandidateSession() {
  const { state, signOut } = useSession();
  const token = state.status === "signedIn" ? state.token : "";
  const onSessionExpired = useCallback(() => {
    void signOut();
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

export type PagedState<T> =
  | { status: "loading" }
  | { status: "error"; error: JobsErrorView }
  | {
      status: "ready";
      page: Page<T>;
      refreshing: boolean;
      loadingMore: boolean;
      moreError: JobsErrorView | null;
    };

/**
 * Liste paginée (curseur) : premier chargement, actualisation (tirer vers le bas), page suivante en fin de
 * liste, erreurs avec « Réessayer ». Une réponse arrivée après un nouveau chargement est ignorée.
 * `fetchPage` doit être stable (`useCallback`) : un changement (ex. filtres) recharge la liste.
 */
export function usePagedList<T>(
  fetchPage: (cursor: string | null) => Promise<ApiResult<Page<T>>>,
  keyOf: (item: T) => string,
  onSessionExpired: () => void,
) {
  const [state, setState] = useState<PagedState<T>>({ status: "loading" });
  const generation = useRef(0);
  const current = useRef(state);
  current.current = state;

  const fail = useCallback(
    (error: Parameters<typeof describeJobsError>[0]) => {
      const view = describeJobsError(error);
      if (view.sessionExpired) onSessionExpired();
      return view;
    },
    [onSessionExpired],
  );

  const load = useCallback(
    async (mode: "initial" | "refresh") => {
      const id = ++generation.current;
      setState((previous) =>
        mode === "refresh" && previous.status === "ready"
          ? { ...previous, refreshing: true }
          : { status: "loading" },
      );
      const result = await fetchPage(null);
      if (id !== generation.current) return;
      if (!result.ok) {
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
  return { state, reload, refresh, loadMore };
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

/** État vide, chargement ou erreur (avec « Réessayer ») d'une liste. */
export function ListStatus<T>({
  state,
  loadingLabel,
  emptyLabel,
  onRetry,
}: {
  state: PagedState<T>;
  loadingLabel: string;
  emptyLabel: string;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  if (state.status === "loading") return <Loading label={loadingLabel} />;
  if (state.status === "error") {
    return (
      <ErrorState title={t(state.error.key)} retryLabel={t("common.retry")} onRetry={onRetry} />
    );
  }
  if (state.page.items.length === 0) {
    return (
      <AppText tone="muted" style={styles.empty}>
        {emptyLabel}
      </AppText>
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

/**
 * Carte d'une offre : intitulé, entreprise, localisation, contrat, expérience, télétravail et mobilité,
 * favori, état de la candidature. Toute la carte ouvre le détail.
 */
export function JobCard({
  job,
  language,
  onPress,
  children,
}: {
  job: JobSummary;
  language: Language;
  onPress: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const facts = [
    job.city === null ? null : referentialLabel(job.city, language),
    job.contractType === null ? null : referentialLabel(job.contractType, language),
    experienceText(t, job.minExperienceYears),
  ].filter((fact): fact is string => fact !== null);
  const badges = [
    job.remotePossible ? t("jobs.card.remote") : null,
    job.requiresMobility ? t("jobs.card.mobility") : null,
  ].filter((badge): badge is string => badge !== null);
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("jobs.card.open", { title: job.title })}
        onPress={onPress}
        style={({ pressed }) => [styles.cardBody, pressed && styles.pressed]}
      >
        <View style={styles.titleRow}>
          <AppText variant="subtitle" style={styles.title}>
            {job.title}
          </AppText>
          {job.isFavorite ? (
            <AppText variant="caption" tone="muted">
              {t("jobs.card.favorite")}
            </AppText>
          ) : null}
        </View>
        <AppText variant="label">{job.company.name}</AppText>
        <AppText tone="muted">{facts.join(" · ")}</AppText>
        {badges.length === 0 ? null : (
          <AppText variant="caption" tone="muted">
            {badges.join(" · ")}
          </AppText>
        )}
        {job.availability === "OPEN" ? null : (
          <AppText variant="caption" tone="danger">
            {t(`jobs.availability.${job.availability}`)}
          </AppText>
        )}
        {job.application === null ? null : (
          <AppText variant="caption" tone="success">
            {t("jobs.card.applied", { status: t(`jobs.status.${job.application.status}`) })}
          </AppText>
        )}
      </Pressable>
      {children}
    </View>
  );
}

/** Libellé et valeur d'une information (détail d'une offre ou d'une candidature). */
export function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <AppText variant="label">{label}</AppText>
      <AppText>{value}</AppText>
    </View>
  );
}

/** Bouton secondaire de lien (ex. « Mes favoris »). */
export function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  return <Button label={label} variant="secondary" onPress={onPress} />;
}

export const jobStyles = StyleSheet.create({
  list: {
    padding: spacing.md,
    gap: spacing.md,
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
    gap: spacing.sm,
  },
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardBody: {
    gap: spacing.xs,
  },
  pressed: {
    opacity: 0.7,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  title: {
    flex: 1,
  },
  empty: {
    textAlign: "center",
    paddingVertical: spacing.lg,
  },
  fact: {
    gap: spacing.xs,
  },
});
