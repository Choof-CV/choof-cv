import { RECRUITER_WEB } from "../../../web/portalMode.ts";
import { TeamShareSheet } from "../team/TeamShareSheet.tsx";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  FlatList,
  Platform,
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
  Badge,
  BottomSheet,
  Button,
  EmptyState,
  Icon,
  IconButton,
  Loading,
  Scrim,
  SearchBar,
  Tag,
  TagList,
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
import { type Match, matchingApi } from "../../../services/matching/index.ts";
import {
  describeRecruiterError,
  needsCompany,
  recruiterApi,
  type RecruiterJob,
} from "../../../services/recruiter/index.ts";
import { referentialLabel } from "../../../services/referentials/index.ts";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { colors, radius, spacing } from "../../../theme/tokens.ts";
import {
  FactChip,
  ListFooter,
  useCandidateSession,
  usePagedList,
} from "../../candidate/jobs/JobParts.tsx";
import { candidateAvailability, candidateExperience } from "./CandidateParts.tsx";
import { DiscoveryFiltersPanel } from "./DiscoveryFiltersPanel.tsx";
import { FeedVideo } from "./FeedVideo.tsx";
import { MatchSummary } from "../../matching/MatchParts.tsx";
import { SpeedMeetingsButton } from "../../speedMeetings/SpeedMeetingsButton.tsx";
import { NotificationsBell } from "../../notifications/NotificationsBell.tsx";

/** Candidat du fil ; score de correspondance quand le fil est trié par pertinence pour une offre (§8). */
type FeedItem = DiscoveryCandidate & { match: Match | null };
const keyOf = (item: FeedItem) => item.id;

/** Offre de référence du tri par pertinence. */
interface RelevanceOffer {
  id: string;
  title: string;
}

function asFeed(result: ApiResult<Page<DiscoveryCandidate>>): ApiResult<Page<FeedItem>> {
  if (!result.ok) return result;
  return {
    ...result,
    data: {
      items: result.data.items.map((item) => ({ ...item, match: null })),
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
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [height, setHeight] = useState(0);
  const webList = useRef<FlatList<FeedItem>>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(Platform.OS === "web");
  const [focused, setFocused] = useState(true);
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});
  /** Profils ignorés pendant la session du fil (retirés de l'affichage ; l'API les exclut ensuite). */
  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});
  const [relevance, setRelevance] = useState<RelevanceOffer | null>(null);
  const [offersOpen, setOffersOpen] = useState(false);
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
        StatusBar.setBarStyle("dark-content");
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
    async (cursor: string | null): Promise<ApiResult<Page<FeedItem>>> =>
      relevance === null
        ? asFeed(await discoveryApi.search(token, filters, cursor))
        : matchingApi.relevantCandidates(token, relevance.id, filters, cursor).then((result) =>
            result.ok
              ? {
                  ...result,
                  data: {
                    items: result.data.items.map((item) => ({
                      ...item.candidate,
                      match: item.match,
                    })),
                    nextCursor: result.data.nextCursor,
                  },
                }
              : result,
          ),
    [token, filters, relevance],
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
  }, [filters, relevance]);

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
  // Vue du profil à l'écran (anti-répétition côté API, O-051) : une fois par affichage dans le fil.
  const activeId = focused && relevance === null ? items[activeIndex]?.id : undefined;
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
    relevance !== null
      ? t("matching.relevance.offerFor", { title: relevance.title })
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
    const lostOffer = relevance !== null && state.error.key === "recruiter.errors.notFound";
    status = (
      <EmptyState
        inverse
        icon="alert"
        title={t(state.error.key)}
        actionLabel={lostOffer ? t("matching.relevance.recent") : t("common.retry")}
        onAction={lostOffer ? () => setRelevance(null) : () => void reload()}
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
          ref={webList}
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
              tintColor={colors.onPrimary}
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
              onShare={() => {
                setPaused(true);
                setSharingId(item.id);
              }}
              match={item.match}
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
        style={[styles.topShade, { height: insets.top + 150 }]}
        fromOpacity={0.7}
        toOpacity={0}
      />
      <View style={[styles.top, { paddingTop: insets.top + spacing.xs }]}>
        <View style={styles.titles}>
          <AppText variant="h1" tone="inverse" accessibilityRole="header">
            {t("navigation.tabs.discover")}
          </AppText>
          <AppText variant="caption" tone="inverse" style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </AppText>
        </View>
        <View style={styles.topActions}>
          <SpeedMeetingsButton
            variant="glass"
            onPress={() => navigation.navigate("RecruiterSpeedMeetings")}
          />
          <IconButton
            icon="briefcase"
            variant="glass"
            label={t("matching.relevance.chooseOffer")}
            active={relevance !== null}
            onPress={() => void openOffers()}
          />
          <IconButton
            icon="search"
            variant="glass"
            label={t("discovery.searchLabel")}
            onPress={() => setSearchOpen(true)}
          />
          <IconButton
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
            icon="bookmark"
            variant="glass"
            label={t("discovery.favorites")}
            onPress={() => navigation.navigate("RecruiterCandidateFavorites")}
          />
          <IconButton
            icon="send"
            variant="glass"
            label={t("invitations.sentLink")}
            onPress={() => navigation.navigate("RecruiterInvitations")}
          />
          <IconButton
            icon="inbox"
            variant="glass"
            label={t("team.shares")}
            onPress={() => navigation.navigate("RecruiterTeamShares")}
          />
          <NotificationsBell variant="glass" />
        </View>
      </View>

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

      {RECRUITER_WEB && items.length > 1 ? (
        <View style={styles.webPaging}>
          <IconButton
            variant="glass"
            icon="chevronLeft"
            label={t("webRecruiter.previous")}
            disabled={activeIndex === 0}
            onPress={() =>
              webList.current?.scrollToOffset({
                offset: height * Math.max(0, activeIndex - 1),
                animated: true,
              })
            }
          />
          <IconButton
            variant="glass"
            icon="chevronRight"
            label={t("webRecruiter.next")}
            disabled={activeIndex >= items.length - 1}
            onPress={() =>
              webList.current?.scrollToOffset({
                offset: height * Math.min(items.length - 1, activeIndex + 1),
                animated: true,
              })
            }
          />
        </View>
      ) : null}
      <TeamShareSheet videoCvId={sharingId} onClose={() => setSharingId(null)} />
      <BottomSheet
        visible={offersOpen}
        onClose={() => setOffersOpen(false)}
        title={t("matching.relevance.pickTitle")}
      >
        <AppText variant="bodySmall" tone="muted">
          {t("matching.relevance.allVisible")}
        </AppText>
        <Button
          label={t("matching.relevance.recent")}
          variant={relevance === null ? "primary" : "secondary"}
          onPress={() => {
            setRelevance(null);
            setOffersOpen(false);
          }}
        />
        {offers === null ? (
          <Loading label={t("matching.relevance.loadingOffers")} />
        ) : offers.length === 0 ? (
          <AppText tone="muted">{t("matching.relevance.noOffers")}</AppText>
        ) : (
          offers.map((job) => (
            <Button
              key={job.id}
              label={job.title}
              variant={relevance?.id === job.id ? "primary" : "secondary"}
              onPress={() => {
                setRelevance({ id: job.id, title: job.title });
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
  onShare,
  match,
  onProfile,
  onInvite,
  labels,
}: {
  item: DiscoveryCandidate;
  match: Match | null;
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
  onShare: () => void;
  onProfile: () => void;
  onInvite: () => void;
  labels: ReelLabels;
}) {
  const { t } = useTranslation();
  const videoUrl = discoveryApi.mediaUrl(item.id, "video");
  const name = `${item.candidate.firstName} ${item.candidate.lastName}`;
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
              <Icon name="play" size={34} color={colors.onPrimary} style={styles.playGlyph} />
            </View>
          </View>
        ) : null}
      </Pressable>
      <Scrim style={styles.bottomShade} mid={{ offset: 0.55, opacity: 0.78 }} toOpacity={0.95} />
      <View style={styles.info} pointerEvents="box-none">
        {labels.availability === null ? null : (
          <Badge
            label={labels.availability}
            tone={item.candidate.availability === "IMMEDIATE" ? "accentSolid" : "glass"}
          />
        )}
        <AppText variant="h1" tone="inverse" numberOfLines={1}>
          {name}
        </AppText>
        <AppText tone="inverse" style={styles.occupation} numberOfLines={2}>
          {labels.occupation}
        </AppText>
        <View style={styles.meta}>
          {labels.city === null ? null : <FactChip icon="mapPin" label={labels.city} inverse />}
          <FactChip icon="briefcase" label={labels.experience} inverse />
        </View>
        {labels.skills.length === 0 ? null : (
          <TagList>
            {labels.skills.map((skill) => (
              <Tag key={skill} label={skill} kind="glass" />
            ))}
          </TagList>
        )}
        {match === null ? null : <MatchSummary match={match} inverse />}
        <View style={styles.actions}>
          <Button
            label={item.isFavorite ? t("discovery.savedShort") : t("discovery.saveShort")}
            variant={item.isFavorite ? "light" : "glass"}
            size="md"
            icon="bookmark"
            onPress={onToggleFavorite}
            style={styles.action}
          />
          <Button
            label={t("discovery.profileShort")}
            variant="glass"
            size="md"
            icon="user"
            onPress={onProfile}
            style={styles.action}
          />
          <Button
            label={t("discovery.inviteShort")}
            size="md"
            icon="send"
            onPress={onInvite}
            style={styles.actionMain}
          />
        </View>
        <View style={styles.progressRow}>
          {active ? (
            <ProgressBar store={progress} fallback={item.video.durationMs / 1000} />
          ) : (
            <View style={styles.flex} />
          )}
          <IconButton
            icon="send"
            variant="glass"
            size={36}
            label={t("team.share")}
            onPress={onShare}
          />
          <IconButton
            icon="eyeOff"
            variant="glass"
            size={36}
            label={t("discovery.dismiss", { name })}
            onPress={onDismiss}
          />
          <IconButton
            icon={muted ? "volumeX" : "volume"}
            variant="glass"
            size={36}
            label={muted ? t("discovery.unmute") : t("discovery.mute")}
            onPress={onToggleMute}
          />
        </View>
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
  webPaging: { position: "absolute", end: spacing.ms, top: "44%", gap: spacing.sm },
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
    flexDirection: "column",
    alignItems: "stretch",
    gap: 6,
    paddingStart: spacing.ml,
    paddingEnd: spacing.ms,
  },
  titles: {
    flexShrink: 0,
  },
  topActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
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
    backgroundColor: "rgba(11, 13, 20, 0.9)",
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
    backgroundColor: "rgba(11, 13, 20, 0.5)",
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
    height: "62%",
  },
  info: {
    paddingHorizontal: spacing.ml,
    paddingBottom: spacing.md,
    gap: 10,
    alignItems: "flex-start",
  },
  occupation: {
    fontWeight: "600",
    marginTop: -6,
  },
  meta: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 14,
    rowGap: 4,
  },
  actions: {
    flexDirection: "row",
    gap: spacing.sm,
    alignSelf: "stretch",
    marginTop: spacing.xs,
  },
  action: {
    flex: 1,
    paddingHorizontal: spacing.sm,
  },
  actionMain: {
    flex: 1.2,
    paddingHorizontal: spacing.sm,
  },
  progressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    alignSelf: "stretch",
  },
  progress: {
    flex: 1,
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
    backgroundColor: colors.onPrimary,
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
    color: "#0B5566",
  },
});
