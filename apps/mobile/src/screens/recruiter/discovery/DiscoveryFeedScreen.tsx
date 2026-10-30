import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useCandidateSubtitles } from "./useCandidateSubtitles.ts";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  FlatList,
  Pressable,
  RefreshControl,
  StatusBar,
  StyleSheet,
  View,
  type ListViewToken,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AppText,
  BottomSheet,
  Button,
  EmptyState,
  Icon,
  IconButton,
  Loading,
  Scrim,
  SearchBar,
  TextLink,
  useToast,
} from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  activeDiscoveryFilterCount,
  availableByError,
  confirmedFavoriteStates,
  type DiscoveryCandidate,
  discoveryApi,
  type DiscoveryFilters,
  EMPTY_DISCOVERY_FILTERS,
  formatClock,
  mainSkills,
  rememberFavorite,
  videoState,
  withFavorite,
} from "../../../services/discovery/index.ts";
import type { ApiResult } from "../../../services/api/types.ts";
import type { Page } from "../../../services/jobs/index.ts";
import {
  type BestCandidatesPage,
  type Match,
  matchingApi,
} from "../../../services/matching/index.ts";
import {
  describeRecruiterError,
  needsCompany,
  recruiterApi,
  type RecruiterJob,
} from "../../../services/recruiter/index.ts";
import { referentialLabel } from "../../../services/referentials/index.ts";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { colors, radius, spacing, statusBarStyle } from "../../../theme/tokens.ts";
import { ListFooter, useCandidateSession, usePagedList } from "../../candidate/jobs/JobParts.tsx";
import { candidateAvailability, candidateExperience } from "./CandidateParts.tsx";
import { DiscoveryFiltersPanel } from "./DiscoveryFiltersPanel.tsx";
import { FeedVideo } from "./FeedVideo.tsx";
import { MatchSummary, ScoreBadge } from "../../matching/MatchParts.tsx";
import { SpeedMeetingsButton } from "../../speedMeetings/SpeedMeetingsButton.tsx";
import { useNotificationCounts } from "../../../state/NotificationsProvider.tsx";

/**
 * Pourquoi le candidat est proposé (classement par meilleure correspondance) : pour une offre ouverte de
 * l'entreprise, ou selon le profil de l'entreprise quand elle n'a aucune offre ouverte.
 */
type Proposal = { kind: "offer"; title: string } | { kind: "company" };

/** Candidat du fil ; score de correspondance quand le fil est classé par pertinence (§8). */
type FeedItem = DiscoveryCandidate & { match: Match | null; proposedFor: Proposal | null };
const keyOf = (item: FeedItem) => item.id;

/**
 * Ordre du fil : meilleure correspondance avec toutes les offres ouvertes (par défaut, demande de Choof CV du
 * 16/10/2026), pertinence pour une offre choisie, ou publications récentes. Jamais par vues ni popularité.
 */
type Ranking = { kind: "best" } | { kind: "offer"; id: string; title: string } | { kind: "recent" };
const BEST: Ranking = { kind: "best" };

function asFeed(result: ApiResult<Page<DiscoveryCandidate>>): ApiResult<Page<FeedItem>> {
  if (!result.ok) return result;
  return {
    ...result,
    data: {
      items: result.data.items.map((item) => ({ ...item, match: null, proposedFor: null })),
      nextCursor: result.data.nextCursor,
    },
  };
}

/** Progression de la vidéo à l'écran, diffusée sans re-rendre tout le fil. */
function createProgressStore() {
  let value = { current: 0, duration: 0 };
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (current: number, duration: number) => {
      value = { current, duration };
      listeners.forEach((listener) => listener());
    },
    reset: () => {
      value = { current: 0, duration: 0 };
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
type ProgressStore = ReturnType<typeof createProgressStore>;

/**
 * Fil de découverte des candidats (CDC §7.2) : CV vidéo verticaux plein écran, défilement page par page, lecture
 * de la vidéo à l'écran (la suivante préchargée), pause au toucher, son, progression ; informations principales
 * (métier, ville, compétences, disponibilité, expérience) ; enregistrer, profil complet, inviter à postuler ;
 * recherche et filtres (§7.3) en surimpression ; pagination. Tri par pertinence pour une offre de l'entreprise
 * (§8) : score et raisons principales sur chaque candidat ; TOUS les profils visibles restent affichés, score 0
 * compris (§8 « sans masquer totalement les autres profils »).
 */
export function DiscoveryFeedScreen() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const insets = useSafeAreaInsets();
  const { token, onSessionExpired } = useCandidateSession();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { showToast } = useToast();
  const [filters, setFilters] = useState<DiscoveryFilters>(EMPTY_DISCOVERY_FILTERS);
  const [draft, setDraft] = useState<DiscoveryFilters>(EMPTY_DISCOVERY_FILTERS);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [height, setHeight] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [focused, setFocused] = useState(true);
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});
  /** Profils ignorés pendant la session du fil (retirés de l'affichage ; l'API les exclut ensuite). */
  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});
  const [ranking, setRanking] = useState<Ranking>(BEST);
  /** Base du classement par meilleure correspondance ; rien de connu sur l'entreprise : fil par date. */
  const basis = useRef<BestCandidatesPage["basis"]>("OPEN_OFFERS");
  const noOpenOffer = () => basis.current === "NO_OPEN_OFFER";
  const [offersOpen, setOffersOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const { counts } = useNotificationCounts();
  const [offers, setOffers] = useState<RecruiterJob[] | null>(null);
  const progress = useRef(createProgressStore()).current;

  // Barre d'état claire sur la vidéo ; la lecture s'arrête quand l'onglet n'est plus affiché.
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      StatusBar.setBarStyle("light-content");
      // Favoris modifiés depuis le profil d'un candidat ou la liste des favoris : affichage aligné sur l'API.
      setFavorites((previous) => ({ ...previous, ...confirmedFavoriteStates() }));
      return () => {
        setFocused(false);
        StatusBar.setBarStyle(statusBarStyle);
      };
    }, []),
  );

  // Mot-clé appliqué après une pause de saisie (2 caractères au moins, ou recherche vidée).
  useEffect(() => {
    const term = query.trim();
    if (term.length === 1) return;
    const timer = setTimeout(() => {
      setFilters((current) => (current.q === term ? current : { ...current, q: term }));
    }, 400);
    return () => clearTimeout(timer);
  }, [query]);

  const fetchPage = useCallback(
    async (cursor: string | null): Promise<ApiResult<Page<FeedItem>>> => {
      if (ranking.kind === "offer") {
        const result = await matchingApi.relevantCandidates(token, ranking.id, filters, cursor);
        if (!result.ok) return result;
        return {
          ...result,
          data: {
            items: result.data.items.map((item) => ({
              ...item.candidate,
              match: item.match,
              proposedFor: null,
            })),
            nextCursor: result.data.nextCursor,
          },
        };
      }
      if (ranking.kind === "best" && (cursor === null || basis.current !== "NO_OPEN_OFFER")) {
        const result = await matchingApi.bestCandidates(token, filters, cursor);
        if (!result.ok) return result;
        basis.current = result.data.basis;
        if (result.data.basis !== "NO_OPEN_OFFER") {
          return {
            ...result,
            data: {
              items: result.data.items.map((item) => ({
                ...item.candidate,
                match: item.match,
                proposedFor:
                  item.offer === null
                    ? ({ kind: "company" } as const)
                    : ({ kind: "offer", title: item.offer.title } as const),
              })),
              nextCursor: result.data.nextCursor,
            },
          };
        }
      }
      return asFeed(await discoveryApi.search(token, filters, cursor));
    },
    [token, filters, ranking],
  );
  const { state, reload, refresh, loadMore } = usePagedList(
    fetchPage,
    keyOf,
    onSessionExpired,
    describeRecruiterError,
  );

  // Un profil rétabli depuis les profils ignorés doit revenir dans le fil au retour.
  const hasFocusedFeed = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedFeed.current) {
        hasFocusedFeed.current = true;
        return;
      }
      setDismissed({});
      setActiveIndex(0);
      void refresh();
    }, [refresh]),
  );
  // Retour depuis la fiche entreprise : le fil refusé faute d'entreprise est redemandé à l'API, qui décide.
  const waitingForCompany = state.status === "error" && needsCompany(state.error.key);
  useFocusEffect(
    useCallback(() => {
      if (waitingForCompany) void reload();
    }, [waitingForCompany, reload]),
  );

  useEffect(() => {
    setActiveIndex(0);
    setFavorites({});
    setDismissed({});
  }, [filters, ranking]);

  // Offres de l'entreprise proposées pour le tri par pertinence (non archivées), chargées à l'ouverture du choix.
  const openOffers = async () => {
    setOffersOpen(true);
    setOffers(null);
    const result = await recruiterApi.jobs(token);
    if (!result.ok) {
      setOffersOpen(false);
      const view = describeRecruiterError(result.error);
      if (view.sessionExpired) onSessionExpired();
      showToast(t(view.key), { icon: "alert" });
      return;
    }
    setOffers(result.data.items.filter((job) => job.status !== "ARCHIVED"));
  };
  useEffect(() => {
    setPaused(false);
    progress.reset();
  }, [activeIndex, progress]);

  const onViewable = useRef(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const first = viewableItems.find((item) => item.isViewable);
    if (first?.index !== undefined && first.index !== null) setActiveIndex(first.index);
  }).current;

  // « Ignorer » (§7.2) : retiré aussitôt de l'écran ; rétablissable depuis « Profils ignorés ».
  const dismiss = async (item: FeedItem) => {
    setDismissed((previous) => ({ ...previous, [item.id]: true }));
    const result = await discoveryApi.dismiss(token, item.id);
    if (!result.ok) {
      setDismissed((previous) =>
        Object.fromEntries(Object.entries(previous).filter(([id]) => id !== item.id)),
      );
      const view = describeRecruiterError(result.error);
      if (view.sessionExpired) onSessionExpired();
      showToast(t(view.key), { icon: "alert" });
      return;
    }
    showToast(t("discovery.dismissedToast", { name: item.candidate.firstName }), {
      icon: "eyeOff",
    });
  };

  const toggleFavorite = async (item: FeedItem) => {
    const next = !item.isFavorite;
    setFavorites((previous) => ({ ...previous, [item.id]: next }));
    const result = next
      ? await discoveryApi.addFavorite(token, item.id)
      : await discoveryApi.removeFavorite(token, item.id);
    if (!result.ok) {
      setFavorites((previous) => ({ ...previous, [item.id]: !next }));
      const view = describeRecruiterError(result.error);
      if (view.sessionExpired) onSessionExpired();
      showToast(t(view.key), { icon: "alert" });
      return;
    }
    rememberFavorite(item.id, next);
    showToast(
      next
        ? t("discovery.savedToast", { name: item.candidate.firstName })
        : t("discovery.removedToast"),
      {
        icon: next ? "bookmark" : "check",
      },
    );
  };

  const count = activeDiscoveryFilterCount(filters);
  const searching = filters.q.length >= 2 || count > 0;
  const items =
    state.status === "ready"
      ? Object.entries(favorites)
          .reduce((list, [id, isFavorite]) => withFavorite(list, id, isFavorite), state.page.items)
          .filter((item) => dismissed[item.id] !== true)
      : [];
  // Vue du profil à l'écran (anti-répétition côté API, O-051) : une fois par affichage dans le fil. Les vues
  // n'interviennent jamais dans le classement par correspondance.
  const activeId = focused && ranking.kind !== "offer" ? items[activeIndex]?.id : undefined;
  useEffect(() => {
    if (activeId === undefined) return;
    const timer = setTimeout(() => void discoveryApi.recordView(token, activeId), 2000);
    return () => clearTimeout(timer);
  }, [activeId, token]);
  const resetAll = () => {
    setQuery("");
    setFilters(EMPTY_DISCOVERY_FILTERS);
    setSearchOpen(false);
  };
  const subtitle = [
    ranking.kind === "offer"
      ? t("matching.relevance.offerFor", { title: ranking.title })
      : ranking.kind === "best" && !noOpenOffer() && state.status === "ready"
        ? basis.current === "COMPANY_PROFILE"
          ? t("matching.relevance.companySubtitle")
          : t("matching.relevance.bestSubtitle")
        : searching
          ? t("discovery.filtered")
          : t("discovery.subtitle"),
    count > 0 ? t("discovery.filtersCount", { count }) : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");

  let status: ReactNode = null;
  if (state.status === "loading") {
    status = <Loading inverse label={t("discovery.loading")} />;
  } else if (state.status === "error" && needsCompany(state.error.key)) {
    // Recruteur sans fiche entreprise : l'API refuse le fil (409) ; on l'oriente vers sa création.
    status = (
      <EmptyState
        inverse
        icon="building"
        title={t("recruiter.company.createTitle")}
        message={t("recruiter.jobs.companyFirst")}
        actionLabel={t("recruiter.jobs.toCompany")}
        onAction={() => navigation.navigate("Recruiter", { screen: "Profile" })}
      />
    );
  } else if (state.status === "error") {
    // Offre de référence devenue introuvable (archivée) : retour au fil chronologique.
    const lostOffer = ranking.kind === "offer" && state.error.key === "recruiter.errors.notFound";
    status = (
      <EmptyState
        inverse
        icon="alert"
        title={t(state.error.key)}
        actionLabel={lostOffer ? t("matching.relevance.best") : t("common.retry")}
        onAction={lostOffer ? () => setRanking(BEST) : () => void reload()}
      />
    );
  } else if (state.page.items.length === 0) {
    status = (
      <EmptyState
        inverse
        icon="search"
        title={searching ? t("discovery.empty") : t("discovery.emptyFeed")}
        message={searching ? t("discovery.emptyHint") : undefined}
        actionLabel={
          searching
            ? t("jobs.clearSearch")
            : t(filters.includeSeen ? "common.retry" : "discovery.showSeen")
        }
        onAction={
          searching
            ? resetAll
            : filters.includeSeen
              ? () => void reload()
              : () => setFilters((current) => ({ ...current, includeSeen: true }))
        }
      />
    );
  }

  return (
    <View style={styles.screen} onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
      {status !== null ? (
        <View style={[styles.status, { paddingTop: insets.top + 64 }]}>{status}</View>
      ) : height === 0 ? null : (
        <FlatList
          data={items}
          keyExtractor={keyOf}
          pagingEnabled
          showsVerticalScrollIndicator={false}
          snapToInterval={height}
          decelerationRate="fast"
          windowSize={3}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={1}
          extraData={{ activeIndex, paused, muted, focused }}
          refreshControl={
            <RefreshControl
              refreshing={state.status === "ready" && state.refreshing}
              onRefresh={() => {
                setFavorites({});
                void refresh();
              }}
              tintColor={colors.onVideo}
            />
          }
          ListFooterComponent={<ListFooter state={state} onRetry={() => void loadMore()} />}
          renderItem={({ item, index }) => (
            <Reel
              item={item}
              height={height}
              videoMode={
                focused
                  ? videoState(index, activeIndex)
                  : index === activeIndex
                    ? "preload"
                    : "idle"
              }
              active={index === activeIndex}
              paused={paused}
              muted={muted}
              token={token}
              progress={progress}
              onTogglePause={() => setPaused((current) => !current)}
              onToggleMute={() => setMuted((current) => !current)}
              onToggleFavorite={() => void toggleFavorite(item)}
              onDismiss={() => void dismiss(item)}
              match={item.match}
              proposedFor={item.proposedFor}
              onProfile={() =>
                navigation.navigate("RecruiterCandidateDetail", { videoCvId: item.id })
              }
              onInvite={() =>
                navigation.navigate("InviteToApply", {
                  videoCvId: item.id,
                  name: `${item.candidate.firstName} ${item.candidate.lastName}`,
                })
              }
              labels={{
                experience: candidateExperience(t, item.candidate.experienceYears),
                availability: candidateAvailability(
                  t,
                  item.candidate.availability,
                  item.candidate.availableFrom,
                ),
                occupation:
                  item.video.occupation === null
                    ? (item.candidate.headline ?? item.video.title)
                    : referentialLabel(item.video.occupation, language),
                city:
                  item.candidate.city === null
                    ? null
                    : referentialLabel(item.candidate.city, language),
                skills: mainSkills(item).map((skill) => referentialLabel(skill, language)),
              }}
            />
          )}
        />
      )}

      {/* En-tête en surimpression : titre, recherche, filtres, profils enregistrés, invitations envoyées. */}
      <Scrim
        style={[styles.topShade, { height: insets.top + 110 }]}
        fromOpacity={0.7}
        toOpacity={0}
      />
      <View style={[styles.top, { paddingTop: insets.top + spacing.xs }]}>
        <View style={styles.titles}>
          <AppText variant="h2" tone="inverse" accessibilityRole="header">
            {t("navigation.tabs.discover")}
          </AppText>
          <AppText variant="caption" tone="inverse" style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </AppText>
        </View>
        {/* Une seule rangée sur la vidéo (demande de Choof CV du 17/10/2026 : moins de texte et de boutons) ;
            les actions secondaires sont regroupées dans « Plus ». */}
        <View style={styles.topActions}>
          <SpeedMeetingsButton
            variant="glass"
            onPress={() => navigation.navigate("RecruiterSpeedMeetings")}
          />
          <IconButton
            size={48}
            icon="search"
            variant="glass"
            label={t("discovery.searchLabel")}
            onPress={() => setSearchOpen(true)}
          />
          <IconButton
            size={48}
            icon="sliders"
            variant="glass"
            label={t("jobs.filters.toggle")}
            count={count}
            onPress={() => {
              setDraft(filters);
              setSheetOpen(true);
            }}
          />
          <IconButton
            size={48}
            icon="more"
            variant="glass"
            label={t("discovery.more")}
            count={counts.unread > 0 ? counts.unread : undefined}
            onPress={() => setMoreOpen(true)}
          />
        </View>
      </View>

      <BottomSheet
        visible={moreOpen}
        onClose={() => setMoreOpen(false)}
        title={t("discovery.more")}
      >
        {(
          [
            ["briefcase", t("matching.relevance.label"), () => void openOffers()],
            ["video", t("liveEvents.title"), () => navigation.navigate("LiveEvents")],
            [
              "bookmark",
              t("discovery.favorites"),
              () => navigation.navigate("RecruiterCandidateFavorites"),
            ],
            ["send", t("invitations.sentLink"), () => navigation.navigate("RecruiterInvitations")],
            [
              "bell",
              counts.unread > 0
                ? `${t("notifications.bell")} (${String(counts.unread)})`
                : t("notifications.bell"),
              () => navigation.navigate("Notifications"),
            ],
          ] as const
        ).map(([icon, label, open]) => (
          <Button
            key={icon}
            label={label}
            icon={icon}
            variant="secondary"
            onPress={() => {
              setMoreOpen(false);
              open();
            }}
          />
        ))}
      </BottomSheet>

      {searchOpen ? (
        <View style={[styles.searchPanel, { paddingTop: insets.top + spacing.sm }]}>
          <View style={styles.searchRow}>
            <View style={styles.flex}>
              <SearchBar
                dark
                autoFocus
                label={t("discovery.searchLabel")}
                placeholder={t("discovery.searchPlaceholder")}
                value={query}
                onChangeText={setQuery}
                maxLength={64}
                onSubmitEditing={() => setSearchOpen(false)}
              />
            </View>
            <TextLink inverse label={t("common.close")} onPress={() => setSearchOpen(false)} />
          </View>
        </View>
      ) : null}

      <BottomSheet
        visible={offersOpen}
        onClose={() => setOffersOpen(false)}
        title={t("matching.relevance.label")}
      >
        <AppText variant="bodySmall" tone="muted">
          {`${t("matching.relevance.bestHint")} ${t("matching.relevance.allVisible")}`}
        </AppText>
        <Button
          label={t("matching.relevance.best")}
          variant={ranking.kind === "best" ? "primary" : "secondary"}
          icon="check"
          onPress={() => {
            setRanking(BEST);
            setOffersOpen(false);
          }}
        />
        <Button
          label={t("matching.relevance.recent")}
          variant={ranking.kind === "recent" ? "primary" : "secondary"}
          onPress={() => {
            setRanking({ kind: "recent" });
            setOffersOpen(false);
          }}
        />
        <AppText variant="label" tone="muted">
          {t("matching.relevance.pickTitle")}
        </AppText>
        {offers === null ? (
          <Loading label={t("matching.relevance.loadingOffers")} />
        ) : offers.length === 0 ? (
          <AppText tone="muted">{t("matching.relevance.noOffers")}</AppText>
        ) : (
          offers.map((job) => (
            <Button
              key={job.id}
              label={job.title}
              variant={ranking.kind === "offer" && ranking.id === job.id ? "primary" : "secondary"}
              onPress={() => {
                setRanking({ kind: "offer", id: job.id, title: job.title });
                setOffersOpen(false);
              }}
            />
          ))
        )}
      </BottomSheet>

      <BottomSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={t("discovery.filtersTitle")}
        footer={
          <>
            <Button
              label={t("jobs.filters.reset")}
              variant="tertiary"
              size="md"
              onPress={() => setDraft({ ...EMPTY_DISCOVERY_FILTERS, q: filters.q })}
            />
            <Button
              label={t("jobs.filters.apply")}
              style={styles.flex}
              disabled={availableByError(draft.availableBy)}
              onPress={() => {
                setFilters({ ...draft, q: filters.q });
                setSheetOpen(false);
              }}
            />
          </>
        }
      >
        <View style={styles.objective}>
          <Icon name="info" size={18} color={colors.info} />
          <AppText variant="bodySmall" style={styles.objectiveText}>
            {t("discovery.objectiveCriteria")}
          </AppText>
        </View>
        <DiscoveryFiltersPanel
          token={token}
          language={language}
          value={draft}
          onChange={setDraft}
        />
      </BottomSheet>
    </View>
  );
}

interface ReelLabels {
  experience: string;
  availability: string | null;
  occupation: string;
  city: string | null;
  skills: string[];
}

/** Une page du fil : vidéo plein écran, informations objectives, actions, progression et son. */
function Reel({
  item,
  height,
  videoMode,
  active,
  paused,
  muted,
  token,
  progress,
  onTogglePause,
  onToggleMute,
  onToggleFavorite,
  onDismiss,
  match,
  proposedFor,
  onProfile,
  onInvite,
  labels,
}: {
  item: DiscoveryCandidate;
  match: Match | null;
  /** Pourquoi le candidat est proposé (classement par meilleure correspondance). */
  proposedFor: Proposal | null;
  height: number;
  videoMode: "play" | "preload" | "idle";
  active: boolean;
  paused: boolean;
  muted: boolean;
  token: string;
  progress: ProgressStore;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onToggleFavorite: () => void;
  onDismiss: () => void;
  onProfile: () => void;
  onInvite: () => void;
  labels: ReelLabels;
}) {
  const { t } = useTranslation();
  const videoUrl = discoveryApi.playbackUrl(item);
  const subtitles = useCandidateSubtitles(token, item, videoMode === "play");
  const name = `${item.candidate.firstName} ${item.candidate.lastName}`;
  /** Raisons du score dépliées (« Pourquoi ? »). */
  const [why, setWhy] = useState(false);
  return (
    <View style={[styles.page, { height }]}>
      {videoUrl === null ? null : (
        <FeedVideo
          uri={videoUrl}
          token={token}
          state={videoMode}
          paused={active && paused}
          muted={muted}
          label={t("discovery.videoOf", { name: item.candidate.firstName })}
          onProgress={active ? progress.set : undefined}
          subtitles={subtitles}
        />
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={paused && active ? t("discovery.play") : t("discovery.pause")}
        onPress={onTogglePause}
        style={StyleSheet.absoluteFill}
      >
        {active && paused ? (
          <View style={styles.centerIcon}>
            <View style={styles.playCircle}>
              <Icon name="play" size={34} color={colors.onVideo} style={styles.playGlyph} />
            </View>
          </View>
        ) : null}
      </Pressable>
      <Scrim style={styles.bottomShade} mid={{ offset: 0.55, opacity: 0.78 }} toOpacity={0.95} />
      {/* Actions en colonne sur le côté, à la manière des grandes applications vidéo : la vidéo reste visible. */}
      <View style={styles.side} pointerEvents="box-none">
        <IconButton
          size={48}
          icon="user"
          variant="glass"
          label={t("discovery.profileShort")}
          onPress={onProfile}
        />
        <IconButton
          size={48}
          icon="bookmark"
          variant="glass"
          active={item.isFavorite}
          label={item.isFavorite ? t("discovery.savedShort") : t("discovery.saveShort")}
          onPress={onToggleFavorite}
        />
        <IconButton
          size={48}
          icon="send"
          variant="light"
          label={t("discovery.inviteShort")}
          onPress={onInvite}
        />
        <IconButton
          size={48}
          icon="eyeOff"
          variant="glass"
          label={t("discovery.dismiss", { name })}
          onPress={onDismiss}
        />
        <IconButton
          size={48}
          icon={muted ? "volumeX" : "volume"}
          variant="glass"
          label={muted ? t("discovery.unmute") : t("discovery.mute")}
          onPress={onToggleMute}
        />
      </View>
      {/* L'essentiel seulement (demande de Choof CV du 17/10/2026 : moins de texte sur les vidéos) : nom, métier,
          une ligne d'informations ; compétences et raisons du score dans le profil ou sous « Pourquoi ? ». */}
      <View style={styles.info} pointerEvents="box-none">
        <AppText variant="h2" tone="inverse" numberOfLines={1}>
          {name}
        </AppText>
        <AppText tone="inverse" style={styles.occupation} numberOfLines={1}>
          {labels.occupation}
        </AppText>
        <AppText variant="caption" tone="inverse" style={styles.metaLine} numberOfLines={1}>
          {[labels.city, labels.experience, labels.availability]
            .filter((part): part is string => part !== null)
            .join(" · ")}
        </AppText>
        {match === null ? null : why ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: true }}
            onPress={() => setWhy(false)}
          >
            <MatchSummary match={match} inverse />
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: false }}
            accessibilityLabel={t("discovery.why")}
            onPress={() => setWhy(true)}
            style={styles.matchLine}
          >
            <ScoreBadge score={match.score} />
            <AppText variant="caption" tone="inverse" numberOfLines={1} style={styles.flexShrink}>
              {proposedFor === null
                ? t("discovery.why")
                : proposedFor.kind === "offer"
                  ? t("matching.relevance.proposedFor", { title: proposedFor.title })
                  : t("matching.relevance.proposedForCompany")}
            </AppText>
            <Icon name="info" size={16} color={colors.onVideo} />
          </Pressable>
        )}
        {active ? <ProgressBar store={progress} fallback={item.video.durationMs / 1000} /> : null}
      </View>
    </View>
  );
}

/** Barre de progression et temps « 0:23 / 0:58 » de la vidéo à l'écran. */
function ProgressBar({ store, fallback }: { store: ProgressStore; fallback: number }) {
  const [value, setValue] = useState(store.get());
  useEffect(() => store.subscribe(() => setValue(store.get())), [store]);
  const duration = value.duration > 0 ? value.duration : fallback;
  const ratio = duration > 0 ? Math.min(1, value.current / duration) : 0;
  return (
    <View style={styles.progress}>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${ratio * 100}%` }]} />
      </View>
      <AppText variant="caption" tone="inverse" style={styles.time}>
        {`${formatClock(value.current)} / ${formatClock(duration)}`}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.video,
  },
  flex: {
    flex: 1,
  },
  status: {
    flex: 1,
    justifyContent: "center",
  },
  page: {
    width: "100%",
    justifyContent: "flex-end",
    overflow: "hidden",
  },
  topShade: {
    position: "absolute",
    top: 0,
    start: 0,
    end: 0,
  },
  top: {
    position: "absolute",
    top: 0,
    start: 0,
    end: 0,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    paddingStart: spacing.ml,
    paddingEnd: spacing.ms,
  },
  titles: {
    flex: 1,
  },
  topActions: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  subtitle: {
    opacity: 0.8,
    fontSize: 13,
  },
  searchPanel: {
    position: "absolute",
    top: 0,
    start: 0,
    end: 0,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    backgroundColor: "rgba(0, 0, 0, 0.9)",
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.ms,
  },
  centerIcon: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 120,
  },
  playCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  playGlyph: {
    marginStart: 4,
  },
  bottomShade: {
    position: "absolute",
    start: 0,
    end: 0,
    bottom: 0,
    height: "42%",
  },
  // Colonne d'actions à droite ; le texte s'arrête avant elle.
  side: {
    position: "absolute",
    end: spacing.ms,
    bottom: 92,
    gap: spacing.ms,
    alignItems: "center",
  },
  info: {
    paddingStart: spacing.ml,
    paddingEnd: 48 + spacing.ms * 2,
    paddingBottom: spacing.md,
    gap: 6,
    alignItems: "flex-start",
  },
  occupation: {
    fontWeight: "600",
  },
  metaLine: {
    opacity: 0.85,
  },
  matchLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: 2,
  },
  flexShrink: {
    flexShrink: 1,
  },
  progress: {
    alignSelf: "stretch",
    marginEnd: -(48 + spacing.ms),
    marginTop: spacing.xs,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  track: {
    flex: 1,
    height: 3,
    borderRadius: radius.pill,
    backgroundColor: "rgba(255, 255, 255, 0.25)",
    overflow: "hidden",
  },
  fill: {
    height: "100%",
    backgroundColor: colors.onVideo,
  },
  time: {
    fontVariant: ["tabular-nums"],
    fontWeight: "600",
    opacity: 0.85,
  },
  objective: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.ms,
    borderRadius: radius.md,
    backgroundColor: colors.infoTint,
  },
  objectiveText: {
    flex: 1,
    color: colors.text,
  },
});
