import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
  type ViewToken,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, Button, Input } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  activeDiscoveryFilterCount,
  type DiscoveryCandidate,
  discoveryApi,
  type DiscoveryFilters,
  EMPTY_DISCOVERY_FILTERS,
  mainSkills,
  videoState,
  withFavorite,
} from "../../../services/discovery/index.ts";
import { describeRecruiterError } from "../../../services/recruiter/index.ts";
import { referentialLabel } from "../../../services/referentials/index.ts";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { colors, radius, spacing } from "../../../theme/tokens.ts";
import {
  ListFooter,
  ListStatus,
  useCandidateSession,
  usePagedList,
} from "../../candidate/jobs/JobParts.tsx";
import { candidateAvailability, candidateExperience } from "./CandidateParts.tsx";
import { DiscoveryFiltersPanel } from "./DiscoveryFiltersPanel.tsx";
import { FeedVideo } from "./FeedVideo.tsx";

const keyOf = (item: DiscoveryCandidate) => item.id;

/**
 * Fil de découverte des candidats (CDC §7.2) : CV vidéo verticaux plein écran, défilement page par page, lecture
 * de la vidéo à l'écran (la suivante préchargée), informations principales (métier, ville, compétences,
 * disponibilité, expérience), favori, profil complet ; recherche et filtres (§7.3) ; pagination.
 */
export function DiscoveryFeedScreen() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [draft, setDraft] = useState<DiscoveryFilters>(EMPTY_DISCOVERY_FILTERS);
  const [filters, setFilters] = useState<DiscoveryFilters>(EMPTY_DISCOVERY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [height, setHeight] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});
  const [favoriteError, setFavoriteError] = useState<string | null>(null);

  const fetchPage = useCallback(
    (cursor: string | null) => discoveryApi.search(token, filters, cursor),
    [token, filters],
  );
  const { state, reload, refresh, loadMore } = usePagedList(fetchPage, keyOf, onSessionExpired);

  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const first = viewableItems.find((item) => item.isViewable);
    if (first?.index !== undefined && first.index !== null) setActiveIndex(first.index);
  }).current;

  const apply = (next: DiscoveryFilters) => {
    setDraft(next);
    setFilters(next);
    setFavorites({});
    setActiveIndex(0);
    setShowFilters(false);
  };

  const toggleFavorite = async (item: DiscoveryCandidate, current: boolean) => {
    setFavoriteError(null);
    const result = current
      ? await discoveryApi.removeFavorite(token, item.id)
      : await discoveryApi.addFavorite(token, item.id);
    if (!result.ok) {
      const view = describeRecruiterError(result.error);
      if (view.sessionExpired) onSessionExpired();
      setFavoriteError(t(view.key));
      return;
    }
    setFavorites((previous) => ({ ...previous, [item.id]: !current }));
  };

  const count = activeDiscoveryFilterCount(draft);
  const items =
    state.status === "ready"
      ? Object.entries(favorites).reduce(
          (list, [id, isFavorite]) => withFavorite(list, id, isFavorite),
          state.page.items,
        )
      : [];

  return (
    <SafeAreaView style={styles.safeArea} edges={["left", "right"]}>
      <View style={styles.bar}>
        <View style={styles.search}>
          <Input
            label={t("discovery.searchLabel")}
            placeholder={t("discovery.searchPlaceholder")}
            value={draft.q}
            onChangeText={(q) => setDraft({ ...draft, q })}
            onSubmitEditing={() => apply(draft)}
            returnKeyType="search"
            autoCorrect={false}
            maxLength={64}
          />
        </View>
        <View style={styles.actions}>
          <Button label={t("jobs.search")} onPress={() => apply(draft)} />
          <Button
            label={
              count === 0 ? t("jobs.filters.toggle") : t("jobs.filters.toggleActive", { count })
            }
            variant="secondary"
            selected={showFilters}
            onPress={() => setShowFilters(!showFilters)}
          />
          <Button
            label={t("discovery.favorites")}
            variant="secondary"
            onPress={() => navigation.navigate("RecruiterCandidateFavorites")}
          />
          <Button
            label={t("invitations.sentLink")}
            variant="secondary"
            onPress={() => navigation.navigate("RecruiterInvitations")}
          />
        </View>
        {favoriteError === null ? null : (
          <AppText tone="danger" accessibilityRole="alert">
            {favoriteError}
          </AppText>
        )}
      </View>

      {showFilters ? (
        <DiscoveryFiltersPanel
          token={token}
          language={language}
          value={draft}
          onChange={setDraft}
          onApply={() => apply(draft)}
          onReset={() => apply(EMPTY_DISCOVERY_FILTERS)}
        />
      ) : (
        <View style={styles.feed} onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
          {state.status !== "ready" || state.page.items.length === 0 ? (
            <View style={styles.status}>
              <ListStatus
                state={state}
                loadingLabel={t("discovery.loading")}
                emptyLabel={
                  activeDiscoveryFilterCount(filters) > 0 || filters.q.trim() !== ""
                    ? t("discovery.empty")
                    : t("discovery.emptyFeed")
                }
                onRetry={() => void reload()}
              />
            </View>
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
              refreshControl={
                <RefreshControl
                  refreshing={state.refreshing}
                  onRefresh={() => {
                    setFavorites({});
                    void refresh();
                  }}
                  tintColor={colors.onPrimary}
                />
              }
              ListFooterComponent={<ListFooter state={state} onRetry={() => void loadMore()} />}
              renderItem={({ item, index }) => {
                const videoUrl = discoveryApi.mediaUrl(item.id, "video");
                const facts = [
                  item.candidate.city === null
                    ? null
                    : referentialLabel(item.candidate.city, language),
                  candidateExperience(t, item.candidate.experienceYears),
                  candidateAvailability(
                    t,
                    item.candidate.availability,
                    item.candidate.availableFrom,
                  ),
                ].filter((fact): fact is string => fact !== null);
                return (
                  <View style={[styles.page, { height }]}>
                    {videoUrl === null ? null : (
                      <FeedVideo
                        uri={videoUrl}
                        token={token}
                        state={videoState(index, activeIndex)}
                        label={t("discovery.videoOf", { name: item.candidate.firstName })}
                      />
                    )}
                    <View style={styles.overlay}>
                      <AppText variant="subtitle" tone="inverse">
                        {`${item.candidate.firstName} ${item.candidate.lastName}`}
                      </AppText>
                      <AppText variant="label" tone="inverse">
                        {item.video.occupation === null
                          ? (item.candidate.headline ?? item.video.title)
                          : referentialLabel(item.video.occupation, language)}
                      </AppText>
                      <AppText tone="inverse">{facts.join(" · ")}</AppText>
                      <AppText variant="caption" tone="inverse">
                        {mainSkills(item)
                          .map((skill) => referentialLabel(skill, language))
                          .join(" · ")}
                      </AppText>
                      <View style={styles.overlayActions}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ selected: item.isFavorite }}
                          onPress={() => void toggleFavorite(item, item.isFavorite)}
                          style={styles.pill}
                        >
                          <AppText variant="label" tone="inverse">
                            {item.isFavorite ? t("discovery.saved") : t("discovery.save")}
                          </AppText>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() =>
                            navigation.navigate("RecruiterCandidateDetail", { videoCvId: item.id })
                          }
                          style={styles.pill}
                        >
                          <AppText variant="label" tone="inverse">
                            {t("discovery.viewProfile")}
                          </AppText>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                );
              }}
            />
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  bar: {
    padding: spacing.sm,
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  search: {
    gap: spacing.xs,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  feed: {
    flex: 1,
    backgroundColor: colors.text,
  },
  status: {
    flex: 1,
    padding: spacing.md,
    backgroundColor: colors.background,
  },
  page: {
    width: "100%",
    justifyContent: "flex-end",
  },
  overlay: {
    padding: spacing.md,
    gap: spacing.xs,
    backgroundColor: "rgba(17, 24, 39, 0.55)",
  },
  overlayActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  pill: {
    borderColor: colors.onPrimary,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
});
