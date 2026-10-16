import { useCallback, useRef, useState } from "react";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useTranslation } from "react-i18next";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, Button, Card, useToast } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import { teamApi, type TeamShare } from "../../../services/team/teamApi.ts";
import { describeRecruiterError } from "../../../services/recruiter/index.ts";
import { createSingleFlight } from "../../../services/singleFlight.ts";
import {
  ListStatus,
  ListFooter,
  usePagedList,
  useCandidateSession,
  jobStyles,
} from "../../candidate/jobs/JobParts.tsx";
import { confirmTeamAction } from "./TeamScreen.tsx";
import { colors, spacing } from "../../../theme/tokens.ts";

type Props = NativeStackScreenProps<RootStackParamList, "RecruiterTeamShares">;
const keyOf = (item: TeamShare) => item.id;
export function TeamSharesScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const { token, onSessionExpired } = useCandidateSession();
  const { showToast } = useToast();
  const mutation = useRef(createSingleFlight());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fetchPage = useCallback((cursor: string | null) => teamApi.shares(token, cursor), [token]);
  const { state, reload, refresh, loadMore } = usePagedList(
    fetchPage,
    keyOf,
    onSessionExpired,
    describeRecruiterError,
  );
  const remove = (item: TeamShare) =>
    mutation.current.run(async () => {
      setBusy(item.id);
      setError(null);
      try {
        const result = await teamApi.unshare(token, item.id);
        if (!result.ok) {
          const view = describeRecruiterError(result.error);
          if (view.sessionExpired) onSessionExpired();
          setError(t(view.key));
          return;
        }
        showToast(t("team.unshared"));
        await refresh();
      } finally {
        setBusy(null);
      }
    });
  return (
    <SafeAreaView style={styles.safe} edges={["bottom", "left", "right"]}>
      <FlatList
        data={state.status === "ready" ? state.page.items : []}
        keyExtractor={keyOf}
        contentContainerStyle={jobStyles.list}
        renderItem={({ item }) => (
          <Card style={styles.card}>
            <AppText variant="h3">
              {item.candidate.candidate.firstName + " " + item.candidate.candidate.lastName}
            </AppText>
            <AppText>{item.candidate.video.title}</AppText>
            <AppText variant="caption" tone="muted">
              {t("team.sharedBy", { name: item.sharedBy })}
            </AppText>
            {item.note ? <AppText>{item.note}</AppText> : null}
            <Button
              label={t("team.openProfile")}
              icon="user"
              onPress={() =>
                navigation.navigate("RecruiterCandidateDetail", { videoCvId: item.candidate.id })
              }
            />
            {item.canRemove ? (
              <Button
                label={t("team.unshare")}
                variant="tertiary"
                loading={busy === item.id}
                disabled={busy !== null}
                onPress={() =>
                  confirmTeamAction(
                    t("team.unshareConfirm"),
                    t("team.unshare"),
                    t("common.close"),
                    () => void remove(item),
                  )
                }
              />
            ) : null}
          </Card>
        )}
        ListHeaderComponent={
          <View style={jobStyles.header}>
            <AppText tone="muted">{t("team.sharesHint")}</AppText>
            {error ? (
              <AppText tone="danger" accessibilityRole="alert">
                {error}
              </AppText>
            ) : null}
            <ListStatus
              state={state}
              loadingLabel={t("common.loading")}
              emptyLabel={t("team.sharesEmpty")}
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
      />
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  card: { marginBottom: spacing.md },
});
