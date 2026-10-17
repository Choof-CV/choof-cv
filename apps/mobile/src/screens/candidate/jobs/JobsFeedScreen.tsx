import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import {
  AppText,
  BottomSheet,
  Button,
  Chip,
  ChipRow,
  IconButton,
  LargeHeader,
  SearchBar,
  SegmentedControl,
  useToast,
} from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  activeFilterCount,
  describeJobsError,
  EMPTY_FILTERS,
  type JobFilters,
  jobsApi,
  type JobSummary,
  markJobsChanged,
  type Page,
} from "../../../services/jobs/index.ts";
import type { ApiResult } from "../../../services/api/types.ts";
import { type Match, matchingApi } from "../../../services/matching/index.ts";
import { MatchSummary } from "../../matching/MatchParts.tsx";
import { BannerStrip } from "../../account/BannerStrip.tsx";
import { CandidateSpeedMeetingsFeed } from "../../speedMeetings/CandidateSpeedMeetingsFeed.tsx";
import { referentialLabel } from "../../../services/referentials/index.ts";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { colors, spacing } from "../../../theme/tokens.ts";
import { JobFiltersPanel } from "./JobFiltersPanel.tsx";
import {
  JobCard,
  ListFooter,
  ListStatus,
  useCandidateSession,
  usePagedList,
  useRefreshOnChanges,
} from "./JobParts.tsx";
import { SpeedMeetingsButton } from "../../speedMeetings/SpeedMeetingsButton.tsx";
import { NotificationsBell } from "../../notifications/NotificationsBell.tsx";

/** Offre du fil ; score de correspondance pour une offre recommandée (§8), `null` dans la recherche. */
interface FeedItem {
  job: JobSummary;
  match: Match | null;
}
type Mode = "recommended" | "all" | "speed";
const keyOf = (item: FeedItem) => item.job.id;
/** Choix de compatibilité minimale du mode « Pour vous » (non défini : toutes les offres recommandées). */
const MIN_SCORES = [undefined, 50, 70] as const;

/** Page de recherche → éléments du fil sans score. */
function withoutMatch(result: ApiResult<Page<JobSummary>>): ApiResult<Page<FeedItem>> {
  if (!result.ok) return result;
  return {
    ...result,
    data: {
      items: result.data.items.map((job) => ({ job, match: null })),
      nextCursor: result.data.nextCursor,
    },
  };
}

/**
 * Fil des offres du candidat (CDC §6.4, §8) : « Pour vous » (offres recommandées par le score explicable du
 * matching, avec ses raisons principales) ou toutes les offres disponibles, les plus récentes d'abord ; recherche
 * par mot-clé et filtres (bascule vers toutes les offres), favoris, pagination, actualisation, états vide,
 * chargement et erreur.
 */
export function JobsFeedScreen() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { showToast } = useToast();
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<JobFilters>(EMPTY_FILTERS);
  const [draft, setDraft] = useState<JobFilters>(EMPTY_FILTERS);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("recommended");
  /** Compatibilité minimale des offres recommandées (filtre du candidat ; non défini : toutes). */
  const [minScore, setMinScore] = useState<number | undefined>(undefined);
  /** Favoris changés depuis la liste (affichage immédiat, avant tout rechargement). */
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});

  // Mot-clé appliqué après une pause de saisie (2 caractères au moins, ou recherche vidée).
  useEffect(() => {
    const term = query.trim();
    if (term.length === 1) return;
    const timer = setTimeout(() => {
      setFilters((current) => (current.q === term ? current : { ...current, q: term }));
      // Une recherche porte sur toutes les offres (les recommandations n'ont pas de mot-clé).
      if (term.length >= 2) setMode("all");
    }, 400);
    return () => clearTimeout(timer);
  }, [query]);

  const fetchPage = useCallback(
    async (cursor: string | null): Promise<ApiResult<Page<FeedItem>>> =>
      mode === "recommended" || mode === "speed"
        ? matchingApi.recommendations(token, cursor, mode === "recommended" ? minScore : undefined)
        : withoutMatch(await jobsApi.search(token, filters, cursor)),
    [token, filters, mode, minScore],
  );
  const { state, reload, refresh, loadMore } = usePagedList(fetchPage, keyOf, onSessionExpired);
  useRefreshOnChanges(refresh);

  const openFilters = () => {
    setDraft(filters);
    setSheetOpen(true);
  };
  const clearAll = () => {
    setQuery("");
    setFilters(EMPTY_FILTERS);
  };

  const toggleFavorite = async (job: JobSummary) => {
    const next = !job.isFavorite;
    setFavorites((current) => ({ ...current, [job.id]: next }));
    const result = next
      ? await jobsApi.addFavorite(token, job.id)
      : await jobsApi.removeFavorite(token, job.id);
    if (!result.ok) {
      setFavorites((current) => ({ ...current, [job.id]: !next }));
      const view = describeJobsError(result.error);
      if (view.sessionExpired) onSessionExpired();
      showToast(t(view.key), { icon: "alert" });
      return;
    }
    markJobsChanged();
    showToast(next ? t("jobs.favorite.added") : t("jobs.favorite.removed"), {
      icon: next ? "bookmark" : "check",
    });
  };

  const count = activeFilterCount(filters);
  const recommended = mode === "recommended";
  const searching = !recommended && (filters.q.length >= 2 || count > 0);
  const items =
    state.status === "ready"
      ? state.page.items.map((item) =>
          item.job.id in favorites
            ? { ...item, job: { ...item.job, isFavorite: favorites[item.job.id] === true } }
            : item,
        )
      : [];
  const applyFilters = (next: JobFilters) => {
    setFilters(next);
    setMode("all");
  };

  const modeControl = (
    <View style={styles.mode}>
      <SegmentedControl
        label={t("matching.feed.label")}
        options={[
          { value: "recommended", label: t("matching.feed.recommended") },
          { value: "all", label: t("matching.feed.all") },
          { value: "speed", label: t("speedMeetings.feed.segment"), accent: "speedMeeting" },
        ]}
        value={mode}
        onChange={setMode}
      />
    </View>
  );

  const header = (
    <View style={styles.header}>
      <LargeHeader
        eyebrow={t("jobs.eyebrow")}
        title={t("navigation.tabs.jobs")}
        actionsAbove
        right={
          <View style={styles.headerActions}>
            <SpeedMeetingsButton active={mode === "speed"} onPress={() => setMode("speed")} />
            <IconButton
              icon="video"
              variant="tinted"
              size={48}
              label={t("liveEvents.title")}
              onPress={() => navigation.navigate("LiveEvents")}
            />
            <IconButton
              icon="briefcase"
              variant="tinted"
              size={48}
              label={t("campaigns.title")}
              onPress={() => navigation.navigate("CandidateCampaigns")}
            />
            <NotificationsBell />
            <IconButton
              icon="bookmark"
              variant="tinted"
              size={48}
              label={t("jobs.favoritesLink")}
              onPress={() => navigation.navigate("Favorites")}
            />
          </View>
        }
      />
      <View style={styles.search}>
        <SearchBar
          label={t("jobs.searchLabel")}
          placeholder={t("jobs.searchPlaceholder")}
          value={query}
          onChangeText={setQuery}
          maxLength={64}
          onSubmitEditing={() =>
            setFilters((current) => ({
              ...current,
              q: query.trim().length >= 2 ? query.trim() : "",
            }))
          }
        />
      </View>
      <BannerStrip />
      {modeControl}
      <ChipRow>
        <Chip
          label={t("jobs.filters.toggle")}
          icon="sliders"
          active={count > 0}
          count={count}
          onPress={openFilters}
        />
        <Chip
          label={
            filters.city === null
              ? t("jobs.filters.city")
              : referentialLabel(filters.city, language)
          }
          active={filters.city !== null}
          dropdown
          onPress={openFilters}
        />
        <Chip
          label={t("jobs.filters.contract")}
          active={filters.contractTypeId !== null}
          dropdown
          onPress={openFilters}
        />
        <Chip
          label={
            filters.maxExperienceYears === null
              ? t("jobs.filters.experienceShort")
              : filters.maxExperienceYears === 0
                ? t("jobs.filters.beginner")
                : t("jobs.filters.upTo", { count: filters.maxExperienceYears })
          }
          active={filters.maxExperienceYears !== null}
          dropdown
          onPress={openFilters}
        />
        <Chip
          label={
            filters.occupation === null
              ? t("jobs.filters.occupation")
              : referentialLabel(filters.occupation, language)
          }
          active={filters.occupation !== null}
          dropdown
          onPress={openFilters}
        />
        <Chip
          label={t("jobs.filters.remoteShort")}
          active={filters.remoteOnly}
          onPress={() => applyFilters({ ...filters, remoteOnly: !filters.remoteOnly })}
        />
      </ChipRow>
      {recommended ? (
        // Compatibilité minimale (demande de Choof CV du 16/10/2026) : score calculé par l'API, jamais la popularité.
        <ChipRow>
          {MIN_SCORES.map((value) => (
            <Chip
              key={String(value)}
              label={
                value === undefined
                  ? t("matching.feed.anyScore")
                  : t("matching.feed.minScore", { score: value })
              }
              active={minScore === value}
              onPress={() => setMinScore(value)}
            />
          ))}
        </ChipRow>
      ) : null}
      {state.status === "ready" && state.page.items.length > 0 ? (
        <View style={styles.listHead}>
          <AppText variant="label">
            {recommended
              ? t("matching.feed.title")
              : searching
                ? t("jobs.results")
                : t("jobs.recent")}
          </AppText>
          {recommended ? (
            <AppText variant="caption" tone="muted">
              {t("matching.feed.hint")}
            </AppText>
          ) : null}
        </View>
      ) : null}
      <View style={styles.status}>
        <ListStatus
          state={state}
          loadingLabel={t("jobs.loading")}
          emptyLabel={
            recommended
              ? t("matching.feed.empty")
              : searching
                ? t("jobs.empty")
                : t("jobs.emptyFeed")
          }
          emptyMessage={
            recommended ? t("matching.feed.emptyHint") : searching ? t("jobs.emptyHint") : undefined
          }
          emptyActionLabel={
            recommended ? t("matching.feed.all") : searching ? t("jobs.clearSearch") : undefined
          }
          onEmptyAction={recommended ? () => setMode("all") : searching ? clearAll : undefined}
          onRetry={() => void reload()}
        />
      </View>
    </View>
  );

  if (mode === "speed") {
    return (
      <View style={styles.screen}>
        <CandidateSpeedMeetingsFeed
          header={
            <View style={styles.header}>
              <LargeHeader
                eyebrow={t("jobs.eyebrow")}
                title={t("navigation.tabs.jobs")}
                right={
                  <View style={styles.headerActions}>
                    <SpeedMeetingsButton active onPress={() => setMode("speed")} />
                    <NotificationsBell />
                  </View>
                }
              />
              {modeControl}
            </View>
          }
        />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <FlatList
        data={items}
        keyExtractor={keyOf}
        renderItem={({ item }) => (
          <View style={styles.item}>
            <JobCard
              job={item.job}
              language={language}
              onPress={() => navigation.navigate("JobDetail", { jobId: item.job.id })}
              onToggleFavorite={() => void toggleFavorite(item.job)}
            >
              {item.match === null ? undefined : <MatchSummary match={item.match} />}
            </JobCard>
          </View>
        )}
        ListHeaderComponent={header}
        ListFooterComponent={<ListFooter state={state} onRetry={() => void loadMore()} />}
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl
            refreshing={state.status === "ready" && state.refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.primary}
          />
        }
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      />
      <BottomSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={t("jobs.filters.title")}
        footer={
          <>
            <Button
              label={t("jobs.filters.reset")}
              variant="tertiary"
              size="md"
              onPress={() => setDraft({ ...EMPTY_FILTERS, q: filters.q })}
            />
            <Button
              label={t("jobs.filters.apply")}
              style={styles.apply}
              onPress={() => {
                applyFilters({ ...draft, q: filters.q });
                setSheetOpen(false);
              }}
            />
          </>
        }
      >
        <JobFiltersPanel token={token} language={language} value={draft} onChange={setDraft} />
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingBottom: spacing.lg,
  },
  header: {
    paddingBottom: spacing.ms,
  },
  headerActions: {
    flexDirection: "row",
    // Espace entre les boutons d'en-tête (demande de Choof CV du 16/10/2026).
    gap: spacing.ms,
  },
  search: {
    paddingHorizontal: spacing.ml,
    paddingBottom: spacing.ms,
  },
  mode: {
    paddingHorizontal: spacing.ml,
    paddingBottom: spacing.ms,
  },
  listHead: {
    paddingHorizontal: spacing.ml,
    paddingTop: spacing.ml,
  },
  status: {
    paddingHorizontal: spacing.ml,
    paddingTop: spacing.ms,
  },
  item: {
    paddingHorizontal: spacing.ml,
    paddingBottom: spacing.ms,
  },
  apply: {
    flex: 1,
  },
});
