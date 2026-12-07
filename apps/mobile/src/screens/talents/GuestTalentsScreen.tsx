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
  Scrim,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { videoState } from "../../services/discovery/discovery.ts";
import { describeRecruiterError } from "../../services/recruiter/recruiter.ts";
import { referentialLabel } from "../../services/referentials/index.ts";
import { talentsApi, type PublicTalent } from "../../services/talents/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { colors, spacing } from "../../theme/tokens.ts";
import { ListFooter, usePagedList } from "../candidate/jobs/JobParts.tsx";
import { FeedVideo } from "../recruiter/discovery/FeedVideo.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "GuestTalents">;
const keyOf = (item: PublicTalent) => item.id;
const noSession = () => {};

/** First screen without an account: one video per vertical swipe. */
export function GuestTalentsScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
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
      return () => StatusBar.setBarStyle("dark-content");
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
  const resetAndRefresh = () => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
    setActiveIndex(0);
    setPaused(false);
    void refresh();
  };

  return (
    <View style={styles.screen} onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
      {state.status === "loading" ? (
        <View style={styles.status}>
          <Loading inverse label={t("discovery.loading")} />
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
            actionLabel={t("common.retry")}
            onAction={() => void reload()}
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
          extraData={{ activeIndex, paused, muted, focused }}
          refreshControl={
            <RefreshControl
              refreshing={state.refreshing}
              onRefresh={resetAndRefresh}
              tintColor={colors.onPrimary}
            />
          }
          ListFooterComponent={<ListFooter state={state} onRetry={() => void loadMore()} />}
          renderItem={({ item, index }) => {
            const uri = talentsApi.videoUrl(item.id);
            const active = index === activeIndex;
            const mode = focused ? videoState(index, activeIndex) : "idle";
            return (
              <View style={[styles.page, { height }]}>
                {uri === null ? null : (
                  <FeedVideo
                    uri={uri}
                    state={mode}
                    paused={active && paused}
                    muted={muted}
                    label={t("discovery.videoOf", { name: item.firstName })}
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
                      <Icon name="play" size={54} color={colors.onPrimary} />
                    </View>
                  ) : null}
                </Pressable>
                <Scrim style={styles.bottomShade} toOpacity={0.85} />
                <View
                  style={[styles.caption, { paddingBottom: insets.bottom + 52 }]}
                  pointerEvents="box-none"
                >
                  <AppText variant="h2" tone="inverse" numberOfLines={1}>
                    {item.firstName}
                  </AppText>
                  <AppText variant="label" tone="inverse" numberOfLines={2}>
                    {item.occupation === null
                      ? item.title
                      : referentialLabel(item.occupation, language)}
                  </AppText>
                  {item.city === null ? null : (
                    <AppText variant="caption" tone="inverse">
                      {referentialLabel(item.city, language)}
                    </AppText>
                  )}
                </View>
                <View style={[styles.side, { bottom: insets.bottom + 60 }]}>
                  <IconButton
                    icon={muted ? "volumeX" : "volume"}
                    variant="glass"
                    label={muted ? t("discovery.unmute") : t("discovery.mute")}
                    onPress={() => setMuted((current) => !current)}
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
        <AppText variant="h1" tone="inverse" accessibilityRole="header">
          {t("navigation.tabs.discover")}
        </AppText>
        <Button
          label={t("welcome.signIn")}
          variant="glass"
          size="sm"
          onPress={() => navigation.navigate("Login")}
        />
      </View>
      <View
        style={[styles.bottom, { paddingBottom: insets.bottom + spacing.sm }]}
        pointerEvents="box-none"
      >
        <AppText variant="caption" tone="inverse" style={styles.hint}>
          {t("guestTalents.swipe")}
        </AppText>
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
  bottomShade: { position: "absolute", bottom: 0, start: 0, end: 0, height: "30%" },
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
  caption: { position: "absolute", bottom: 0, start: spacing.md, end: 70, gap: spacing.xs },
  side: { position: "absolute", end: spacing.md },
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
