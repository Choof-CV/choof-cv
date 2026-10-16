import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { AppText, Button } from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import {
  describeSpeedMeetingError,
  type RecruiterSpeedMeeting,
  speedMeetingsApi,
  speedMeetingsChangeVersion,
} from "../../services/speedMeetings/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { colors, spacing } from "../../theme/tokens.ts";
import {
  ListFooter,
  ListStatus,
  useCandidateSession,
  usePagedList,
} from "../candidate/jobs/JobParts.tsx";
import { SpeedMeetingCard } from "./SpeedMeetingParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "RecruiterSpeedMeetings">;
const keyOf = (meeting: RecruiterSpeedMeeting) => meeting.id;

/** Speed Meetings de l'entreprise (CDC §9.4) : événements, inscrits et places ; création. */
export function RecruiterSpeedMeetingsScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const [seen, setSeen] = useState(speedMeetingsChangeVersion());
  const fetchPage = useCallback(
    (cursor: string | null) => speedMeetingsApi.list(token, cursor),
    [token],
  );
  const { state, reload, refresh, loadMore } = usePagedList(
    fetchPage,
    keyOf,
    onSessionExpired,
    describeSpeedMeetingError,
  );

  useFocusEffect(
    useCallback(() => {
      const version = speedMeetingsChangeVersion();
      if (version !== seen) {
        setSeen(version);
        void refresh();
      }
    }, [refresh, seen]),
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Button
          label={t("speedMeetings.recruiter.create")}
          size="sm"
          icon="plus"
          onPress={() => navigation.navigate("SpeedMeetingEditor", {})}
        />
      ),
    });
  }, [navigation, t]);

  return (
    <FlatList
      style={styles.screen}
      data={state.status === "ready" ? state.page.items : []}
      keyExtractor={keyOf}
      renderItem={({ item }) => (
        <View style={styles.item}>
          <SpeedMeetingCard
            meeting={item}
            language={language}
            onPress={() =>
              navigation.navigate("RecruiterSpeedMeeting", { speedMeetingId: item.id })
            }
          >
            <AppText variant="caption" tone="muted">
              {t("speedMeetings.recruiter.summary", {
                confirmed: item.dashboard.confirmed,
                waitlisted: item.dashboard.waitlisted,
                invited: item.dashboard.invited,
              })}
            </AppText>
          </SpeedMeetingCard>
        </View>
      )}
      ListHeaderComponent={
        <View style={styles.pad}>
          <AppText tone="muted">{t("speedMeetings.recruiter.hint")}</AppText>
          <ListStatus
            state={state}
            loadingLabel={t("speedMeetings.feed.loading")}
            emptyLabel={t("speedMeetings.recruiter.empty")}
            emptyActionLabel={t("speedMeetings.recruiter.create")}
            onEmptyAction={() => navigation.navigate("SpeedMeetingEditor", {})}
            onRetry={() => void reload()}
          />
        </View>
      }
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
    />
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingVertical: spacing.ms,
  },
  pad: {
    paddingHorizontal: spacing.ml,
    gap: spacing.ms,
    paddingBottom: spacing.ms,
  },
  item: {
    paddingHorizontal: spacing.ml,
    paddingBottom: spacing.ms,
  },
});
