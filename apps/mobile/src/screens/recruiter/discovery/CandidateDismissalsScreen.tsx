import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { AppText, Button, Card, useToast } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import { discoveryApi, type DismissedCandidate } from "../../../services/discovery/index.ts";
import { formatDate } from "../../../services/jobs/index.ts";
import { describeRecruiterError } from "../../../services/recruiter/index.ts";
import { referentialLabel } from "../../../services/referentials/index.ts";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { colors, spacing } from "../../../theme/tokens.ts";
import {
  ListFooter,
  ListStatus,
  useCandidateSession,
  usePagedList,
} from "../../candidate/jobs/JobParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "RecruiterCandidateDismissals">;
const keyOf = (item: DismissedCandidate) => item.candidate.id;

/** Profils ignorés par le recruteur (§7.2 « ignorer ») : retirés de son fil, rétablissables. */
export function CandidateDismissalsScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const { showToast } = useToast();
  const [restoring, setRestoring] = useState<string | null>(null);
  const [restored, setRestored] = useState<Record<string, true>>({});
  const fetchPage = useCallback(
    (cursor: string | null) => discoveryApi.dismissals(token, cursor),
    [token],
  );
  const { state, reload, refresh, loadMore } = usePagedList(
    fetchPage,
    keyOf,
    onSessionExpired,
    describeRecruiterError,
  );

  const restore = async (item: DismissedCandidate) => {
    setRestoring(item.candidate.id);
    const result = await discoveryApi.undismiss(token, item.candidate.id);
    setRestoring(null);
    if (!result.ok) {
      const view = describeRecruiterError(result.error);
      if (view.sessionExpired) onSessionExpired();
      showToast(t(view.key), { icon: "alert" });
      return;
    }
    setRestored((previous) => ({ ...previous, [item.candidate.id]: true }));
    showToast(t("discovery.restoredToast", { name: item.candidate.candidate.firstName }));
  };

  const items =
    state.status === "ready"
      ? state.page.items.filter((item) => restored[item.candidate.id] !== true)
      : [];
  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.content}
      data={items}
      keyExtractor={keyOf}
      ListHeaderComponent={
        <View style={styles.header}>
          <AppText tone="muted">{t("discovery.dismissedHint")}</AppText>
          <ListStatus
            state={state}
            loadingLabel={t("discovery.loading")}
            emptyLabel={t("discovery.dismissedEmpty")}
            onRetry={() => void reload()}
          />
        </View>
      }
      renderItem={({ item }) => {
        const { candidate, video } = item.candidate;
        return (
          <Card>
            <AppText variant="label">{`${candidate.firstName} ${candidate.lastName}`}</AppText>
            <AppText variant="caption" tone="muted">
              {[
                video.occupation === null
                  ? video.title
                  : referentialLabel(video.occupation, language),
                candidate.city === null ? null : referentialLabel(candidate.city, language),
                t("discovery.dismissedOn", { date: formatDate(item.dismissedAt) }),
              ]
                .filter((part): part is string => part !== null)
                .join(" · ")}
            </AppText>
            <View style={styles.actions}>
              <Button
                label={t("discovery.restore")}
                size="sm"
                variant="secondary"
                loading={restoring === item.candidate.id}
                onPress={() => void restore(item)}
              />
              <Button
                label={t("discovery.profileShort")}
                size="sm"
                variant="tertiary"
                onPress={() =>
                  navigation.navigate("RecruiterCandidateDetail", { videoCvId: item.candidate.id })
                }
              />
            </View>
          </Card>
        );
      }}
      ItemSeparatorComponent={() => <View style={styles.separator} />}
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
    />
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.ml,
  },
  header: {
    gap: spacing.ms,
    paddingBottom: spacing.ms,
  },
  actions: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  separator: {
    height: spacing.ms,
  },
});
