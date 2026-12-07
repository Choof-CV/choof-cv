import { useFocusEffect, useIsFocused } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useRef, useState } from "react";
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
  Button,
  EmptyState,
  Icon,
  IconButton,
  Loading,
  Logo,
  Scrim,
  useToast,
} from "../../components/index.ts";
import { LANGUAGE_ENDONYMS, LANGUAGES } from "../../i18n/languages.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { videoState } from "../../services/discovery/discovery.ts";
import { describeRecruiterError } from "../../services/recruiter/recruiter.ts";
import { referentialLabel } from "../../services/referentials/index.ts";
import { type PublicTalent, talentsApi } from "../../services/talents/index.ts";
import type { Subtitles } from "../../services/videoCv/subtitles.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { colors, spacing, statusBarStyle } from "../../theme/tokens.ts";
import { ListFooter, usePagedList } from "../candidate/jobs/JobParts.tsx";
import { FeedVideo } from "../recruiter/discovery/FeedVideo.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "GuestTalents">;
const keyOf = (item: PublicTalent) => item.id;
const noSession = () => {};

/**
 * Sous-titres d'un talent du fil public, chargés seulement s'ils existent et que la vidéo est lue. Échec : vidéo
 * sans sous-titres, sans message (la lecture n'en dépend pas).
 */
function usePublicSubtitles(talent: PublicTalent | undefined, enabled: boolean): Subtitles | null {
  const [loaded, setLoaded] = useState<{ id: string; value: Subtitles | null } | null>(null);
  const id = talent?.id ?? null;
  const wanted = enabled && talent?.video.hasSubtitles === true;
  const ready = id !== null && loaded?.id === id;
  useEffect(() => {
    if (id === null || !wanted || ready) return;
    let cancelled = false;
    void talentsApi.subtitles(id).then((result) => {
      if (!cancelled) setLoaded({ id, value: result.ok ? result.data.subtitles : null });
    });
    return () => {
      cancelled = true;
    };
  }, [id, wanted, ready]);
  return ready ? (loaded?.value ?? null) : null;
}

/**
 * Accueil sans compte (ajout du 08/10/2026, CDC §5 « format TikTok ») : les CV vidéo que les candidats ont choisi
 * de partager publiquement défilent en plein écran, une vidéo par geste vertical ; la suivante est préchargée, la
 * lecture s'arrête hors de l'écran. Regarder, son, pause, sous-titres et langue sans compte ; signaler, enregistrer,
 * contacter ou voir le profil complet passent par la connexion (espace recruteur vérifié).
 */
export function GuestTalentsScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const { language, setLanguage } = useLanguage();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const list = useRef<FlatList<PublicTalent>>(null);
  const [height, setHeight] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(Platform.OS === "web");
  const fetchPage = useCallback((cursor: string | null) => talentsApi.search(cursor), []);
  const { state, reload, refresh, loadMore } = usePagedList(
    fetchPage,
    keyOf,
    noSession,
    describeRecruiterError,
  );
  useFocusEffect(
    useCallback(() => {
      StatusBar.setBarStyle("light-content");
      return () => StatusBar.setBarStyle(statusBarStyle);
    }, []),
  );
  useEffect(() => {
    setPaused(false);
  }, [activeIndex]);
  useEffect(() => {
    setActiveIndex(0);
  }, [height]);
  const viewability = useRef({ itemVisiblePercentThreshold: 60 }).current;
  const onViewable = useRef(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const visible = viewableItems.find((item) => item.isViewable && item.index !== null);
    if (visible?.index !== null && visible?.index !== undefined) setActiveIndex(visible.index);
  }).current;
  const items = state.status === "ready" ? state.page.items : [];
  const subtitles = usePublicSubtitles(items[activeIndex], focused && !paused);
  const otherLanguage = LANGUAGES.find((code) => code !== language) ?? language;
  const resetAndRefresh = () => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
    setActiveIndex(0);
    setPaused(false);
    void refresh();
  };
  const signInToReport = () => {
    showToast(t("guestTalents.reportNeedsAccount"), { icon: "flag" });
    navigation.navigate("Login");
  };
  // Mêmes icônes que le fil recruteur ; profil, enregistrer, inviter, rechercher et filtrer demandent un compte.
  const signInForAction = () => {
    showToast(t("guestTalents.actionNeedsAccount"), { icon: "lock" });
    navigation.navigate("Login");
  };
  // « Masquer » sans compte : passe simplement à la vidéo suivante.
  const skip = (index: number) => {
    if (index + 1 < items.length) list.current?.scrollToIndex({ index: index + 1, animated: true });
  };

  return (
    <View style={styles.screen} onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
      {state.status === "loading" ? (
        <View style={styles.status}>
          <Loading inverse label={t("guestTalents.loading")} />
        </View>
      ) : state.status === "error" ? (
        <View style={styles.status}>
          <EmptyState
            inverse
            icon="alert"
            title={t(state.error.key)}
            actionLabel={t("common.retry")}
            onAction={() => void reload()}
          />
        </View>
      ) : items.length === 0 ? (
        <View style={styles.status}>
          <EmptyState
            inverse
            icon="video"
            title={t("guestTalents.empty")}
            message={t("guestTalents.emptyHint")}
            actionLabel={t("guestTalents.join")}
            onAction={() => navigation.navigate("Welcome")}
          />
        </View>
      ) : height === 0 ? null : (
        <FlatList
          ref={list}
          key={height}
          data={items}
          keyExtractor={keyOf}
          pagingEnabled
          snapToInterval={height}
          snapToAlignment="start"
          disableIntervalMomentum
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
          viewabilityConfig={viewability}
          onViewableItemsChanged={onViewable}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          windowSize={3}
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={1}
          extraData={{ activeIndex, paused, muted, focused, subtitles }}
          refreshControl={
            <RefreshControl
              refreshing={state.refreshing}
              onRefresh={resetAndRefresh}
              tintColor={colors.onVideo}
            />
          }
          ListFooterComponent={<ListFooter state={state} onRetry={() => void loadMore()} />}
          renderItem={({ item, index }) => {
            const uri = talentsApi.playbackUrl(item);
            const active = index === activeIndex;
            const mode = focused ? videoState(index, activeIndex) : "idle";
            const job =
              item.video.occupation === null
                ? item.video.title
                : referentialLabel(item.video.occupation, language);
            return (
              <View style={[styles.page, { height }]}>
                {uri === null ? null : (
                  <FeedVideo
                    uri={uri}
                    token={null}
                    state={mode}
                    paused={active && paused}
                    muted={muted}
                    label={t("discovery.videoOf", { name: item.candidate.firstName })}
                    subtitles={active ? subtitles : null}
                  />
                )}
                <Pressable
                  style={StyleSheet.absoluteFill}
                  onPress={() => setPaused((current) => !current)}
                  accessibilityRole="button"
                  accessibilityLabel={active && paused ? t("discovery.play") : t("discovery.pause")}
                >
                  {active && paused ? (
                    <View style={styles.center}>
                      <Icon name="play" size={54} color={colors.onVideo} />
                    </View>
                  ) : null}
                </Pressable>
                <Scrim style={styles.bottomShade} toOpacity={0.85} />
                <View
                  style={[styles.caption, { paddingBottom: insets.bottom + 64 }]}
                  pointerEvents="box-none"
                >
                  <AppText variant="h2" tone="inverse" numberOfLines={1}>
                    {item.candidate.firstName}
                  </AppText>
                  <AppText variant="label" tone="inverse" numberOfLines={2}>
                    {item.candidate.headline ?? job}
                  </AppText>
                  <AppText variant="caption" tone="inverse" numberOfLines={2}>
                    {[
                      item.candidate.headline === null ? null : job,
                      item.candidate.city === null
                        ? null
                        : referentialLabel(item.candidate.city, language),
                      item.candidate.availability === "IMMEDIATE"
                        ? t("guestTalents.availableNow")
                        : null,
                    ]
                      .filter((part): part is string => part !== null)
                      .join(" · ")}
                  </AppText>
                  {item.video.skills.length === 0 ? null : (
                    <AppText variant="caption" tone="inverse" numberOfLines={1}>
                      {item.video.skills
                        .slice(0, 3)
                        .map((skill) => referentialLabel(skill, language))
                        .join(" · ")}
                    </AppText>
                  )}
                </View>
                <View style={[styles.side, { bottom: insets.bottom + 72 }]}>
                  <IconButton
                    size={48}
                    icon="user"
                    variant="glass"
                    label={t("discovery.profileShort")}
                    onPress={signInForAction}
                  />
                  <IconButton
                    size={48}
                    icon="bookmark"
                    variant="glass"
                    label={t("discovery.saveShort")}
                    onPress={signInForAction}
                  />
                  <IconButton
                    size={48}
                    icon="send"
                    variant="light"
                    label={t("discovery.inviteShort")}
                    onPress={signInForAction}
                  />
                  <IconButton
                    size={48}
                    icon="eyeOff"
                    variant="glass"
                    label={t("discovery.dismiss", { name: item.candidate.firstName })}
                    onPress={() => skip(index)}
                  />
                  <IconButton
                    size={48}
                    icon={muted ? "volumeX" : "volume"}
                    variant="glass"
                    label={muted ? t("discovery.unmute") : t("discovery.mute")}
                    onPress={() => setMuted((current) => !current)}
                  />
                  <IconButton
                    size={48}
                    icon="flag"
                    variant="glass"
                    label={t("guestTalents.report")}
                    onPress={signInToReport}
                  />
                </View>
              </View>
            );
          }}
        />
      )}
      <Scrim
        style={[styles.topShade, { height: insets.top + 100 }]}
        fromOpacity={0.7}
        toOpacity={0}
      />
      <View
        style={[styles.header, { paddingTop: insets.top + spacing.sm }]}
        pointerEvents="box-none"
      >
        <View style={styles.brand}>
          <Logo size={30} />
          <AppText variant="h1" tone="inverse" accessibilityRole="header">
            {t("guestTalents.title")}
          </AppText>
        </View>
        <View style={styles.headerActions}>
          <IconButton
            size={36}
            icon="search"
            variant="glass"
            label={t("discovery.searchLabel")}
            onPress={signInForAction}
          />
          <IconButton
            size={36}
            icon="sliders"
            variant="glass"
            label={t("jobs.filters.toggle")}
            onPress={signInForAction}
          />
          <Button
            label={t("welcome.signIn")}
            variant="glass"
            size="sm"
            onPress={() => navigation.navigate("Login")}
          />
        </View>
      </View>
      <View
        style={[styles.bottom, { paddingBottom: insets.bottom + spacing.sm }]}
        pointerEvents="box-none"
      >
        <AppText variant="caption" tone="inverse" style={styles.hint}>
          {t("guestTalents.swipe")}
        </AppText>
        <Button
          label={LANGUAGE_ENDONYMS[otherLanguage]}
          variant="glass"
          size="sm"
          onPress={() => void setLanguage(otherLanguage)}
        />
        <Button
          label={t("guestTalents.join")}
          variant="glass"
          size="sm"
          onPress={() => navigation.navigate("Welcome")}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.video },
  status: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: 110,
  },
  page: { width: "100%", overflow: "hidden" },
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  topShade: { position: "absolute", top: 0, start: 0, end: 0 },
  bottomShade: { position: "absolute", bottom: 0, start: 0, end: 0, height: "35%" },
  header: {
    position: "absolute",
    top: 0,
    start: 0,
    end: 0,
    paddingHorizontal: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  brand: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  headerActions: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  caption: { position: "absolute", bottom: 0, start: spacing.md, end: 70, gap: spacing.xs },
  side: { position: "absolute", end: spacing.md, gap: spacing.sm },
  bottom: {
    position: "absolute",
    bottom: 0,
    start: 0,
    end: 0,
    paddingHorizontal: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  hint: { flex: 1, opacity: 0.85 },
});
